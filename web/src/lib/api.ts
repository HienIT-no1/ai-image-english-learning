export class ApiError extends Error {
  constructor(message: string, public status: number, public detail?: string) { super(message); }
}

const topicPurchaseRequired = 'Topic purchase required';
export function needsTopicPurchase(error: unknown) {
  return error instanceof ApiError && error.status === 403 && error.detail === topicPurchaseRequired;
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData)) headers.set('Content-Type', 'application/json');
  const response = await fetch(`/api/${path.replace(/^\//, '')}`, {
    ...options, headers, cache: 'no-store', credentials: 'same-origin',
  });
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = body?.detail;
    const message = detail === topicPurchaseRequired ? 'Nội dung thuộc chủ đề VIP. Hãy mở khóa trong mục Khám phá chủ đề.' : typeof detail === 'string' ? detail : Array.isArray(detail)
      ? detail.map((d: { loc?: string[]; msg?: string }) => `${d.loc?.slice(1).join('.') ?? ''}: ${d.msg ?? 'Dữ liệu không hợp lệ'}`).join('; ')
      : `Không thực hiện được yêu cầu (${response.status}).`;
    if (response.status === 401 && !path.startsWith('auth/')) window.dispatchEvent(new Event('session-expired'));
    throw new ApiError(message, response.status, typeof detail === 'string' ? detail : undefined);
  }
  return body as T;
}

export function normalize(text: string) {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').toLowerCase();
}
export function meaning(word: {meanings: {meaning_vi: string}[]}) { return word.meanings[0]?.meaning_vi || 'Chưa có nghĩa'; }
export function speak(text: string) {
  if (!('speechSynthesis' in window)) throw new Error('Trình duyệt chưa hỗ trợ đọc phát âm.');
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'en-US'; utterance.rate = 0.85;
  const voice = window.speechSynthesis.getVoices().find(v => v.lang.startsWith('en-US'));
  if (voice) utterance.voice = voice;
  window.speechSynthesis.speak(utterance);
}
