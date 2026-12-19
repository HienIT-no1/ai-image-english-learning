export type PronunciationResult = {
  isCorrect: boolean;
  scorePercent: number;
  heardText: string;
  matchedCandidate?: string;
};

export const MAX_PRONUNCIATION_ATTEMPTS = 3;

export type PronunciationAttemptOutcome = {
  attempts: number;
  shouldAutoSkip: boolean;
  result: PronunciationResult;
};

export function recordPronunciationAttempt(
  targetWord: string,
  candidates: string[],
  previousAttempts: number,
  maxAttempts: number = MAX_PRONUNCIATION_ATTEMPTS
): PronunciationAttemptOutcome {
  const result = evaluatePronunciation(targetWord, candidates);
  if (result.isCorrect) {
    return {attempts: previousAttempts, shouldAutoSkip: false, result};
  }
  const attempts = previousAttempts + 1;
  return {
    attempts,
    shouldAutoSkip: attempts >= maxAttempts,
    result,
  };
}

export function collectMissedWords<T extends {is_correct: boolean; word: {vocabulary_id: number}}>(
  answers: T[]
): Array<T['word']> {
  const seen = new Set<number>();
  const missed: Array<T['word']> = [];
  for (const answer of answers) {
    if (answer.is_correct) continue;
    const id = answer.word.vocabulary_id;
    if (seen.has(id)) continue;
    seen.add(id);
    missed.push(answer.word);
  }
  return missed;
}

const nonWordSpacing = /[^a-z0-9\s]/g;
const multiSpace = /\s+/g;

export function normalizePronunciation(text: string): string {
  return text
    .toLowerCase()
    .replaceAll('-', ' ')
    .replace(nonWordSpacing, '')
    .replace(multiSpace, ' ')
    .trim();
}

function levenshtein(a: string, b: string): number {
  const prev = Array.from({length: b.length + 1}, (_, i) => i);
  const curr = new Array<number>(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

export function pronunciationSimilarity(a: string, b: string): number {
  const left = normalizePronunciation(a);
  const right = normalizePronunciation(b);
  if (left === right) return 1;
  if (!left || !right) return 0;
  const maxLen = Math.max(left.length, right.length);
  const distance = levenshtein(left, right);
  return Math.max(0, Math.min(1, 1 - distance / maxLen));
}

export function evaluatePronunciation(targetWord: string, candidates: string[]): PronunciationResult {
  const target = normalizePronunciation(targetWord);
  const cleaned = candidates.map(c => c.trim()).filter(Boolean);
  if (!target || cleaned.length === 0) {
    return {isCorrect: false, scorePercent: 0, heardText: ''};
  }

  const exact = cleaned.find(c => normalizePronunciation(c) === target);
  if (exact) {
    return {isCorrect: true, scorePercent: 100, heardText: exact, matchedCandidate: exact};
  }

  if (!target.includes(' ')) {
    const containing = cleaned.find(c => normalizePronunciation(c).split(' ').includes(target));
    if (containing) {
      return {isCorrect: true, scorePercent: 95, heardText: containing, matchedCandidate: containing};
    }
  }

  let bestCandidate = cleaned[0];
  let bestScore = 0;
  for (const candidate of cleaned) {
    const score = pronunciationSimilarity(target, candidate);
    if (score > bestScore) {
      bestScore = score;
      bestCandidate = candidate;
    }
  }

  const scorePercent = Math.max(0, Math.min(100, Math.round(bestScore * 100)));
  const threshold = target.length <= 3 ? 1 : 0.8;
  const isCorrect = bestScore >= threshold;
  return {
    isCorrect,
    scorePercent,
    heardText: isCorrect ? bestCandidate : cleaned[0],
    matchedCandidate: isCorrect ? bestCandidate : undefined,
  };
}

export function submissionAnswer(targetWord: string, result: PronunciationResult): string {
  if (result.isCorrect) return targetWord.trim();
  const heard = result.heardText.trim();
  if (!heard || heard.toLowerCase() === targetWord.trim().toLowerCase()) {
    return '[pronunciation_skipped]';
  }
  return heard.slice(0, 100);
}
