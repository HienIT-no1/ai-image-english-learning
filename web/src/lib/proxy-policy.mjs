// Shared by the Route Handler and focused security tests.
export function allowedPath(path) {
  return /^(health|auth\/(login|register|logout|session)|users\/me|vocabularies(?:\/\d+)?|topics(?:\/\d+\/vocabularies)?|collections\/me(?:\/words\/\d+)?|learning\/me(?:\/(reviews|due))?|quizzes(?:\/\d+(?:\/(answers|complete|abort))?)?|notifications(?:\/(read-all|reminders|\d+\/read))?|ai\/detect\/(realtime|capture)|games\/word-(?:shooter|defense)(?:\/\d+(?:\/rounds\/\d+\/(?:finish|next)|\/complete)?)?|admin\/(?:summary|users(?:\/\d+(?:\/lock)?)?|topics(?:\/\d+)?|vocabularies(?:\/\d+)?|quizzes(?:\/(?:summary|\d+))?|analytics\/(?:learning|games)))$/.test(path);
}
export function isMutation(method) { return !['GET', 'HEAD', 'OPTIONS'].includes(method); }
export function sameOrigin(origin, url) {
  if (!origin) return false;
  try { return new URL(origin).origin === new URL(url).origin; } catch { return false; }
}
