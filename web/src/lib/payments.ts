import type {Topic} from './types';

export const minTopicPrice = 5000;
export const maxTopicPrice = 100_000_000;
export const orderReference = /^[0-9a-f]{32}$/;
export const topicLocked = (topic: Topic) => topic.is_paid === true && topic.has_access !== true;

const currency = new Intl.NumberFormat('vi-VN', {style: 'currency', currency: 'VND'});
export const formatVnd = (amount: number) => currency.format(amount);

export function sandboxCheckout(value: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.origin === 'https://sandbox.vnpayment.vn' &&
        url.pathname === '/paymentv2/vpcpay.html' && !url.username && !url.password) return url.href;
  } catch { /* Ignore an invalid checkout URL. */ }
  return null;
}

export function paymentReturnTarget(params: URLSearchParams) {
  const order = params.get('payment_order');
  if (order && orderReference.test(order)) return `/chu-de?payment_order=${order}`;
  const topic = params.get('topic');
  if (topic && /^[1-9]\d{0,9}$/.test(topic)) return `/tu-vung?topic=${topic}`;
  return null;
}
