'use client';

import {useCallback, useEffect, useRef, useState} from 'react';
import Link from 'next/link';
import {BookOpen, Check, CreditCard, LoaderCircle, LockKeyhole, RefreshCw} from 'lucide-react';
import {api} from '@/lib/api';
import {formatVnd, orderReference, sandboxCheckout, topicLocked} from '@/lib/payments';
import type {PaymentOrder, Topic} from '@/lib/types';
import {ErrorNotice, useApp} from './shared';
import styles from './topic-payment.module.css';

type Attempt = {clientOrderId: string; orderRef?: string};

function latestKey(userId: number) { return `lenslearn.payment.latest.${userId}`; }
function attemptKey(userId: number, topicId: number) { return `lenslearn.payment.${userId}.${topicId}`; }
function readAttempt(key: string): Attempt | undefined {
  try { return JSON.parse(sessionStorage.getItem(key) ?? 'null') ?? undefined; } catch { return undefined; }
}
function readLatest(userId: number) {
  try { return sessionStorage.getItem(latestKey(userId)); } catch { return null; }
}
function writeSession(key: string, value: string | null) {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
  } catch { /* The returned reference also allows status checks when storage is unavailable. */ }
}

const messages: Record<PaymentOrder['status'], string> = {
  PENDING: 'VNPay chưa xác nhận đơn. Nếu bạn đã thanh toán, hãy kiểm tra lại trạng thái.',
  PAID: 'Thanh toán thành công. Chủ đề đã được mở khóa.',
  FAILED: 'Thanh toán chưa hoàn tất. Bạn có thể tạo đơn mới.',
  EXPIRED: 'Đơn đã hết hạn. Bạn có thể tạo đơn mới.',
};

export function TopicBadge({topic}: {topic: Topic}) {
  if (!topic.is_paid) return null;
  const locked = topicLocked(topic);
  return <span className={styles.badge}>{locked ? <LockKeyhole size={13}/> : <Check size={13}/>}
    VIP · {locked ? formatVnd(topic.price_vnd ?? 0) : 'Đã mở khóa'}</span>;
}

export function TopicPayment({topic, returnRef}: {topic?: Topic; returnRef?: string}) {
  const {user, topics, refresh} = useApp();
  const userId = user?.user_id;
  const topicId = topic?.topic_id;
  const [reference, setReference] = useState<string | null>(returnRef ?? null);
  const [order, setOrder] = useState<PaymentOrder | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const running = useRef(false), active = useRef(true);
  const attempt = useRef<Attempt>(undefined);
  const refreshed = useRef<string>(undefined);
  const returnChecks = useRef(0);
  const retryAt = order?.retry_after ? Date.parse(order.retry_after) : 0;
  const retryBlocked = retryAt > Date.now();

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  const acceptOrder = useCallback((result: PaymentOrder) => {
    if (!userId || !active.current) return;
    const key = attemptKey(userId, result.topic_id);
    const previous = attempt.current ?? readAttempt(key);
    if (result.status === 'PENDING') {
      if (previous && (!previous.orderRef || previous.orderRef === result.order_ref)) {
        attempt.current = {...previous, orderRef: result.order_ref};
        writeSession(key, JSON.stringify(attempt.current));
      }
      writeSession(latestKey(userId), result.order_ref);
    } else {
      if (previous?.orderRef === result.order_ref || (previous && topicId === result.topic_id && !previous.orderRef)) {
        attempt.current = undefined;
        writeSession(key, null);
      }
      if (result.status !== 'EXPIRED' && readLatest(userId) === result.order_ref) writeSession(latestKey(userId), null);
    }
    setOrder(result);
    setReference(result.order_ref);
    if (result.status === 'PAID' && refreshed.current !== result.order_ref) {
      refreshed.current = result.order_ref;
      void refresh();
    }
  }, [userId, topicId, refresh]);

  const checkOrder = useCallback(async (ref: string, signal?: AbortSignal) => {
    if (!orderReference.test(ref) || running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await api<PaymentOrder>(`payments/orders/${ref}`, {signal});
      if (!signal?.aborted) acceptOrder(result);
    } catch (err) {
      if (!signal?.aborted && active.current) setError((err as Error).message);
    } finally {
      if (!signal?.aborted) {
        running.current = false;
        if (active.current) setBusy(false);
      }
    }
  }, [acceptOrder]);

  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    const saved = topicId ? readAttempt(attemptKey(userId, topicId)) : undefined;
    attempt.current = saved;
    const ref = returnRef ?? (topicId ? saved?.orderRef : readLatest(userId));
    if (ref && orderReference.test(ref)) {
      setReference(ref);
      void checkOrder(ref, controller.signal);
    }
    return () => { controller.abort(); running.current = false; };
  }, [userId, topicId, returnRef, checkOrder]);

  useEffect(() => {
    if (!returnRef || order?.status !== 'PENDING' || returnChecks.current >= 5) return;
    const timer = setTimeout(() => {
      returnChecks.current++;
      void checkOrder(returnRef);
    }, 3000);
    return () => clearTimeout(timer);
  }, [returnRef, order, checkOrder]);

  useEffect(() => {
    if (!reference || !retryBlocked) return;
    const timer = setTimeout(() => void checkOrder(reference), retryAt - Date.now() + 300);
    return () => clearTimeout(timer);
  }, [reference, retryAt, retryBlocked, checkOrder]);

  async function startPayment() {
    if (!userId || !topic || running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      const key = attemptKey(userId, topic.topic_id);
      const current = attempt.current ?? {clientOrderId: window.crypto.randomUUID()};
      attempt.current = current;
      writeSession(key, JSON.stringify(current));
      const result = await api<PaymentOrder>('payments/orders', {
        method: 'POST', body: JSON.stringify({topic_id: topic.topic_id, client_order_id: current.clientOrderId}),
      });
      acceptOrder(result);
      const url = sandboxCheckout(result.payment_url);
      if (active.current && result.status === 'PENDING' && url && result.amount_vnd === topic.price_vnd) window.location.assign(url);
    } catch (err) {
      if (active.current) setError((err as Error).message);
    } finally {
      running.current = false;
      if (active.current) setBusy(false);
    }
  }

  if (!topic && !reference) return null;
  const title = topic?.name ?? topics.find(t => t.topic_id === order?.topic_id)?.name ?? 'Thanh toán chủ đề';
  const signIn = topic ? `/dang-nhap?topic=${topic.topic_id}` : `/dang-nhap?payment_order=${reference}`;
  const url = order?.status === 'PENDING' ? sandboxCheckout(order.payment_url) : null;
  const newOrder = topic && (!reference || order?.status === 'FAILED' || order?.status === 'EXPIRED');
  return <section className={`panel ${styles.payment}`} aria-label={topic ? `Mở khóa ${topic.name}` : 'Kết quả thanh toán'}>
    <div className={styles.heading}>
      {topic && <TopicBadge topic={topic}/>}
      <h2>{title}</h2>
      {topic && <p>Mua một lần để học chủ đề này trên web và ứng dụng Android bằng cùng tài khoản.</p>}
      {user && topic && <p>Thanh toán thử nghiệm qua VNPay Sandbox.</p>}
      {!user && <p>Đăng nhập để {topic ? 'mua chủ đề VIP' : 'xem kết quả thanh toán'}.</p>}
    </div>
    {user && <>
      <ErrorNotice message={error}/>
      {order && <div className={styles.status} role="status">
        <strong>{retryBlocked ? 'Đơn đã hết hạn. Bạn có thể kiểm tra đơn này ngay.' : messages[order.status]}</strong>
        <small>Mã đơn {order.order_ref} · {formatVnd(order.amount_vnd)}</small>
        {retryBlocked && <small>Có thể tạo đơn khác sau {new Date(retryAt).toLocaleTimeString('vi-VN', {timeZone: 'Asia/Ho_Chi_Minh'})} (giờ Việt Nam).</small>}
      </div>}
    </>}
    <div className={styles.actions}>
      {!user && <Link className="button primary" href={signIn}>Đăng nhập</Link>}
      {user && newOrder && !retryBlocked && <button className="button primary" type="button" disabled={busy} onClick={() => void startPayment()}>
        {busy ? <LoaderCircle size={18} className="spin"/> : <CreditCard size={18}/>}
        {order ? 'Tạo đơn mới' : `Mua chủ đề qua VNPay · ${formatVnd(topic.price_vnd ?? 0)}`}
      </button>}
      {user && url && !returnRef && <a href={url} className="button primary"><CreditCard size={18}/>Tiếp tục thanh toán</a>}
      {user && reference && (!order || order.status === 'PENDING' || order.status === 'EXPIRED') && <button className="button secondary" type="button" disabled={busy} onClick={() => void checkOrder(reference)}>
        <RefreshCw size={17} className={busy ? 'spin' : undefined}/>Kiểm tra thanh toán
      </button>}
      {user && order?.status === 'PAID' && <Link href={`/tu-vung?topic=${order.topic_id}`} className="button primary"><BookOpen size={18}/>Học ngay</Link>}
      {user && !topic && (order?.status === 'FAILED' || order?.status === 'EXPIRED') && <Link href={`/tu-vung?topic=${order.topic_id}`} className="button secondary">Quay lại chủ đề</Link>}
    </div>
  </section>;
}
