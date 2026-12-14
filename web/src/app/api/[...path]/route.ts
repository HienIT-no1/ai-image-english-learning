import { NextRequest, NextResponse } from 'next/server';
import { allowedPath, historyMethodAllowed, isMutation, paymentMethod, sameOrigin } from '@/lib/proxy-policy.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const cookie = 'lenslearn_session';

async function handle(request: NextRequest, context: { params: Promise<{path: string[]}> }) {
  const { path: parts } = await context.params;
  const path = parts.join('/');
  if (!allowedPath(path)) return NextResponse.json({detail: 'Không tìm thấy API.'}, {status: 404});
  const payment = paymentMethod(path);
  if ((payment && request.method !== payment) || !historyMethodAllowed(path, request.method) ||
      (path.startsWith('auth/') && request.method !== (path === 'auth/session' ? 'GET' : 'POST'))) {
    return NextResponse.json({detail:'Phương thức không được hỗ trợ.'}, {status:405});
  }
  // Next may normalize 127.0.0.1 to localhost in request.url. Compare with the
  // actual Host used by this browser request, not that internal normalized URL.
  const browserOrigin = `${request.nextUrl.protocol}//${request.headers.get('host') || request.nextUrl.host}`;
  if (isMutation(request.method) && !sameOrigin(request.headers.get('origin'), browserOrigin)) {
    return NextResponse.json({detail: 'Nguồn yêu cầu không hợp lệ.'}, {status: 403});
  }
  if (path === 'auth/logout') {
    const response = NextResponse.json({ok: true});
    response.cookies.delete(cookie); return response;
  }
  const backend = process.env.BACKEND_URL || 'http://127.0.0.1:8000';
  const upstreamPath = path === 'auth/session' ? 'users/me' : path;
  const url = new URL(`${backend.replace(/\/$/, '')}/${upstreamPath}`);
  url.search = request.nextUrl.search;
  const headers = new Headers({Accept: 'application/json'});
  const token = request.cookies.get(cookie)?.value;
  if (token && !path.startsWith('auth/login') && !path.startsWith('auth/register')) headers.set('Authorization', `Bearer ${token}`);
  const contentType = request.headers.get('content-type');
  if (contentType) headers.set('Content-Type', contentType);
  try {
    const body = isMutation(request.method) ? await request.arrayBuffer() : undefined;
    if (body && body.byteLength > 11 * 1024 * 1024) return NextResponse.json({detail:'Ảnh vượt quá giới hạn 10 MB.'}, {status:413});
    const upstream = await fetch(url, { method: request.method, headers, body, cache: 'no-store',
      redirect: 'error', signal: AbortSignal.timeout(path.startsWith('ai/') ? 90000 : 20000) });
    const data = await upstream.json().catch(() => ({detail: 'Máy chủ trả dữ liệu không hợp lệ.'}));
    if (path === 'auth/login' && upstream.ok) {
      if (typeof data.access_token !== 'string') return NextResponse.json({detail:'Phản hồi đăng nhập không hợp lệ.'}, {status:502});
      const response = NextResponse.json({ok: true}, {headers:{'Cache-Control':'no-store'}});
      let maxAge = 3600;
      try {
        const payload = JSON.parse(Buffer.from(data.access_token.split('.')[1], 'base64url').toString());
        maxAge = Math.max(1, Number(payload.exp) - Math.floor(Date.now()/1000));
      } catch { /* Backend still validates every subsequent request. */ }
      response.cookies.set(cookie, data.access_token, {httpOnly:true, sameSite:'lax', secure:request.nextUrl.protocol==='https:', path:'/', maxAge});
      return response;
    }
    const response = NextResponse.json(data, {status:upstream.status, headers:{'Cache-Control':'no-store'}});
    if (upstream.status===401 && !path.startsWith('auth/login')) response.cookies.delete(cookie);
    return response;
  } catch {
    return NextResponse.json({detail:'Máy chủ học tập tạm thời chưa phản hồi. Vui lòng thử lại sau.'}, {status:502});
  }
}
export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
