export type Topic = {
  topic_id: number; slug: string; name: string; symbol: string; vocabulary_count?: number;
  is_paid?: boolean; price_vnd?: number; has_access?: boolean;
};
export type PaymentOrder = {
  order_ref: string; topic_id: number; amount_vnd: number;
  status: 'PENDING' | 'PAID' | 'FAILED' | 'EXPIRED';
  retry_after?: string | null;
  payment_url: string | null; paid_at: string | null;
};
export type RevenueReport = {
  days: number; total_revenue_vnd: number; paid_orders: number;
  daily: {date: string; revenue_vnd: number; paid_orders: number}[];
  topics: {topic_id: number; topic_name: string; revenue_vnd: number; paid_orders: number}[];
};
export type Meaning = { meaning_id?: number; meaning_vi: string; definition_en?: string | null };
export type Example = { example_id?: number; sentence_en: string; sentence_vi?: string | null };
export type BoundingBox = {x1: number; y1: number; x2: number; y2: number};
export type Word = {
  vocabulary_id: number; word: string; ipa?: string | null; part_of_speech?: string | null;
  level?: string | null; audio_url?: string | null; topics: Topic[]; meanings: Meaning[]; examples: Example[];
  relations: { relation_type: string; related_text?: string | null; related_vocabulary_id?: number | null }[];
  image_id?: number | null; image_url?: string | null; image_box?: BoundingBox | null;
};
export type Profile = {
  user_id: number; username: string; email: string; full_name: string | null;
  role: 'USER' | 'ADMIN'; cefr_level: string | null; daily_goal: number;
  reminders_enabled: boolean; reminder_minutes: number; onboarding_completed: boolean;
};
export type Learning = {
  today: string; due_count: number; daily_goal: number; saved_count: number; mastered_count: number;
  needs_review: number; review_count: number; today_count: number; current_streak: number;
  longest_streak: number; quiz_runs: number; quiz_correct: number; quiz_total: number;
  days: { date: string; count: number }[];
  progress: { vocabulary_id: number; status: string; review_count: number; correct_count: number;
    incorrect_count: number; next_review_at: string | null; review_interval_days: number }[];
};
export type Collection = { collection_id: number; collection_name: string; words: Word[] };
export type QuizType = 'MIXED' | 'IMAGE_TO_WORD' | 'WORD_TO_IMAGE' | 'LISTENING' | 'FILL_BLANK';
export type QuizFeedback = {
  question_id: string; user_answer: string; is_correct: boolean; correct_answer: string;
  correct_choice_key: string; word: Word;
};
export type Quiz = {
  attempt_id: number; quiz_type: QuizType; total_questions: number; correct_answers: number;
  answered_count: number; completed: boolean; aborted: boolean;
  questions: { question_id: string; question_type: QuizType; word: Word; options: Word[] }[];
  answers: QuizFeedback[];
};
export type Detection = { label: string; confidence: number; box: BoundingBox;
  vocabulary: { vocabulary_id: number | null; word: string; meaning_vi: string | null; ipa?: string | null } };
export type DetectionResult = {
  image_id?: number | null; image_url?: string;
  image_width: number; image_height: number; count: number; detections: Detection[];
};
export type Notice = { notification_id: number; title: string; body: string; created_at: string; read_at: string | null };
export type Game = { run_id: number; completed: boolean; total_score: number; remaining_count: number; pool_count: number;
  source: string; topic_id: number | null;
  round: { round_id: number; stage: number; words: Word[]; status: string; correct_count: number;
    missed_count: number; max_combo: number; score: number } };
