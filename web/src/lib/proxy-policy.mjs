// Shared by the Route Handler and focused security tests.
export function allowedPath(path) {
  if (/^ai\/history(?:\/(?:[1-9]\d*|words))?$/.test(path)) return true;
  if (paymentMethod(path)) return true;
  return /^(health|auth\/(login|register|logout|session)|users\/me|vocabularies(?:\/\d+)?|topics(?:\/\d+\/vocabularies)?|collections\/me(?:\/words\/\d+)?|learning\/me(?:\/(reviews|due))?|quizzes(?:\/(?:history|\d+(?:\/(answers|complete|abort))?))?|notifications(?:\/(read-all|reminders|\d+\/read))?|ai\/detect\/(realtime|capture)|games\/word-(?:shooter|defense)(?:\/\d+(?:\/rounds\/\d+\/(?:finish|next)|\/complete)?)?|admin\/(?:summary|users(?:\/\d+(?:\/lock)?)?|topics(?:\/\d+)?|vocabularies(?:\/\d+)?|quizzes(?:\/(?:summary|\d+))?|analytics\/(?:learning|games)))$/.test(path);
}
export function paymentMethod(path) {
  if (path === 'payments/orders') return 'POST';
  if (path === 'admin/payments/revenue' || /^payments\/orders\/[0-9a-f]{32}$/.test(path)) return 'GET';
  return null;
}
export function historyPath(path) {
  return path === 'ai/history' || path.startsWith('ai/history/');
}
export function historyMethodAllowed(path, method) {
  if (!historyPath(path)) return true;
  if (path === 'ai/history/words') return method === 'GET';
  return method === 'GET' || method === 'DELETE';
}
export function isMutation(method) { return !['GET', 'HEAD', 'OPTIONS'].includes(method); }
export function sameOrigin(origin, url) {
  if (!origin) return false;
  try { return new URL(origin).origin === new URL(url).origin; } catch { return false; }
}
