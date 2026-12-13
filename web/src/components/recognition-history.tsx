'use client';

import {useCallback, useEffect, useRef, useState} from 'react';
import Link from 'next/link';
import {ArrowLeft, ArrowRight, BookOpen, ImageOff} from 'lucide-react';
import {api} from '@/lib/api';
import type {Detection, Word} from '@/lib/types';
import {AudioButton, Empty, ErrorNotice, Loading, useApp} from './shared';
import styles from './recognition-history.module.css';

type RecognizedWord = Detection['vocabulary'];
type Photo = {image_id: number; image_url: string; created_at: string | null; count: number | null};
type PhotoDetail = Photo & {detections: Detection[]};
type PhotoPage = {items: Photo[]; next_before_id: number | null};
type WordPage = {items: RecognizedWord[]; total: number};
type HistoryPage<T> = {items: T[]; next: number | null};
type HistoryView = {kind: 'photos'} | {kind: 'words'} | {kind: 'detail'; photo: Photo};

const photoPageSize = 24;
const wordPageSize = 50;
const formatter = new Intl.DateTimeFormat('vi-VN', {dateStyle: 'medium', timeStyle: 'short'});

function formatDate(value: string | null) {
  if (!value) return 'Chưa rõ ngày nhận diện';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Chưa rõ ngày nhận diện' : formatter.format(date);
}

async function loadPhotos(cursor: number, signal: AbortSignal): Promise<HistoryPage<Photo>> {
  const params = new URLSearchParams({limit: String(photoPageSize)});
  if (cursor) params.set('before_id', String(cursor));
  const page = await api<PhotoPage>(`ai/history?${params}`, {signal});
  return {items: page.items, next: page.next_before_id};
}

async function loadWords(offset: number, signal: AbortSignal): Promise<HistoryPage<RecognizedWord>> {
  const page = await api<WordPage>(`ai/history/words?offset=${offset}&limit=${wordPageSize}`, {signal});
  const next = offset + page.items.length;
  return {items: page.items, next: page.items.length && next < page.total ? next : null};
}

function useHistoryPages<T>(loadPage: (position: number, signal: AbortSignal) => Promise<HistoryPage<T>>) {
  const [items, setItems] = useState<T[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  const lastPosition = useRef(0);
  const load = useCallback(async (position: number) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    lastPosition.current = position;
    setLoading(true);
    setError('');
    try {
      const page = await loadPage(position, controller.signal);
      if (controller.signal.aborted) return;
      setItems(previous => position === 0 ? page.items : [...previous, ...page.items]);
      setNext(page.next);
    } catch (error) {
      if (!controller.signal.aborted) setError((error as Error).message);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [loadPage]);
  useEffect(() => {
    void load(0);
    return () => request.current?.abort();
  }, [load]);
  return {
    items, loading, error,
    retry: () => void load(lastPosition.current),
    loadMore: next === null ? undefined : () => void load(next),
  };
}

function safePhotoUrl(value: string, thumbnail: boolean) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return '';
    if (thumbnail && url.hostname === 'res.cloudinary.com') {
      url.pathname = url.pathname.replace(/(\/image\/upload\/)(?=v\d+\/)/, '$1c_limit,w_480,h_480,q_auto/');
    }
    return url.href;
  } catch {
    return '';
  }
}

function HistoryImage({url, thumbnail = false}: {url: string; thumbnail?: boolean}) {
  const [failedUrl, setFailedUrl] = useState('');
  const scaled = safePhotoUrl(url, thumbnail);
  const src = scaled === failedUrl ? safePhotoUrl(url, false) : scaled;
  const [unavailable, setUnavailable] = useState(false);
  return <div className={thumbnail ? styles.thumbnail : styles.photo}>
    {!src || unavailable
      ? <span className={styles.unavailable}><ImageOff size={24}/>Không tải được ảnh</span>
      : <img src={src} alt={thumbnail ? '' : 'Ảnh gốc đã nhận diện'} loading={thumbnail ? 'lazy' : 'eager'}
          decoding="async" referrerPolicy="no-referrer"
          onError={() => {
            if (src === scaled && scaled !== safePhotoUrl(url, false)) setFailedUrl(scaled);
            else setUnavailable(true);
          }}/>}
  </div>;
}

function HistoryWord({word, confidence}: {word: RecognizedWord; confidence?: number}) {
  const {words, detail, notify} = useApp();
  const request = useRef<AbortController | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => () => request.current?.abort(), []);
  async function openWord() {
    const id = word.vocabulary_id;
    if (id === null || loading) return;
    const existing = words.find(item => item.vocabulary_id === id);
    if (existing) {detail(existing); return;}
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    try {
      const entry = await api<Word>(`vocabularies/${id}`, {signal: controller.signal});
      if (!controller.signal.aborted) detail(entry);
    } catch (error) {
      if (!controller.signal.aborted) notify((error as Error).message, 'error');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }
  return <article className={styles.word}>
    <div>
      <h4>{word.word}</h4>
      <p>{[word.ipa, word.meaning_vi].filter(Boolean).join(' · ') || 'Chưa có nghĩa trong kho'}</p>
      {confidence !== undefined && <small>Độ tin cậy {Math.round(confidence * 100)}%</small>}
    </div>
    <div className={styles.wordActions}>
      <AudioButton text={word.word}/>
      {word.vocabulary_id !== null && <button type="button" className="button small secondary" disabled={loading} onClick={() => void openWord()}>
        Xem từ
      </button>}
    </div>
  </article>;
}

function wordKey(word: RecognizedWord) {
  return word.word.trim().toLowerCase();
}

function bestDetections(items: Detection[]) {
  const byWord = new Map<string, Detection>();
  for (const detection of items) {
    const key = wordKey(detection.vocabulary);
    const previous = byWord.get(key);
    if (!previous || previous.confidence < detection.confidence) byWord.set(key, detection);
  }
  return [...byWord.values()];
}

function legacyWords(userId: number) {
  try {
    const entries: unknown = JSON.parse(localStorage.getItem(`lenslearn:recognition-history:${userId}`) ?? '[]');
    if (!Array.isArray(entries)) return [];
    const unique = new Map<string, RecognizedWord>();
    for (const entry of entries) {
      const item = entry?.vocabulary;
      if (typeof item?.word !== 'string' || !item.word.trim()) continue;
      const word: RecognizedWord = {
        vocabulary_id: Number.isSafeInteger(item.vocabulary_id) ? item.vocabulary_id : null,
        word: item.word,
        ipa: typeof item.ipa === 'string' ? item.ipa : null,
        meaning_vi: typeof item.meaning_vi === 'string' ? item.meaning_vi : null,
      };
      if (!unique.has(wordKey(word))) unique.set(wordKey(word), word);
    }
    return [...unique.values()];
  } catch {
    return [];
  }
}

function PhotoGrid({hidden, select}: {hidden: boolean; select: (photo: Photo) => void}) {
  const {items, loading, error, retry, loadMore} = useHistoryPages(loadPhotos);
  return <div hidden={hidden}>
    <ErrorNotice message={error} retry={retry}/>
    <div className={`recognition-history-grid ${styles.grid}`}>
      {items.map(photo => <button key={photo.image_id} type="button" className={styles.card}
        data-image-id={photo.image_id} onClick={() => select(photo)}
        aria-label={`Xem ảnh nhận diện #${photo.image_id} · ${formatDate(photo.created_at)}`}>
        <HistoryImage url={photo.image_url} thumbnail/>
        <div className={styles.caption}>
          <div>
            <strong>{formatDate(photo.created_at)}</strong>
            <small>{photo.count === null ? 'Ảnh nhận diện cũ' : `${photo.count} vật thể`}</small>
          </div>
          <ArrowRight size={17} aria-hidden="true"/>
        </div>
      </button>)}
    </div>
    {loading && <Loading text="Đang tải ảnh nhận diện…"/>}
    {!items.length && !loading && !error && <Empty title="Chưa có ảnh nhận diện" description="Chụp hoặc chọn ảnh và bấm Khám phá từ trong ảnh để lưu ảnh có kết quả vào lịch sử."/>}
    {loadMore && !loading && !error && <button className="button secondary" type="button" onClick={loadMore}>Xem thêm ảnh</button>}
  </div>;
}

function AllRecognizedWords({userId}: {userId: number}) {
  const {items, loading, error, retry, loadMore} = useHistoryPages(loadWords);
  const [local, setLocal] = useState<RecognizedWord[]>([]);
  useEffect(() => setLocal(legacyWords(userId)), [userId]);
  const synced = new Set(items.map(wordKey));
  const older = local.filter(word => !synced.has(wordKey(word)));
  return <>
    <ErrorNotice message={error} retry={retry}/>
    <div className={styles.wordList}>
      {items.map(word => <HistoryWord key={wordKey(word)} word={word}/>)}
    </div>
    {loading && <Loading text="Đang tải từ nhận diện…"/>}
    {!items.length && !older.length && !loading && !error && <Empty title="Chưa có từ đã nhận diện" description="Các từ trong ảnh lưu vào lịch sử sẽ xuất hiện ở đây."/>}
    {loadMore && !loading && !error && <button className="button secondary" type="button" onClick={loadMore}>Xem thêm từ</button>}
    {!!older.length && <div className={styles.legacy}>
      <h3>Từ cũ trên trình duyệt này</h3>
      <p className="muted">Những từ từng lưu trước khi đồng bộ lịch sử ảnh.</p>
      <div className={styles.wordList}>{older.map(word => <HistoryWord key={wordKey(word)} word={word}/>)}</div>
    </div>}
  </>;
}

function HistoryPhotoDetail({photo}: {photo: Photo}) {
  const [detail, setDetail] = useState<PhotoDetail | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await api<PhotoDetail>(`ai/history/${photo.image_id}`, {signal: controller.signal});
        if (!controller.signal.aborted) setDetail(response);
      } catch (error) {
        if (!controller.signal.aborted) setError((error as Error).message);
      }
    }
    void load();
    return () => controller.abort();
  }, [photo.image_id, attempt]);
  const detections = detail ? bestDetections(detail.detections) : [];
  return <div className={styles.photoDetail}>
    <HistoryImage url={detail?.image_url ?? photo.image_url}/>
    <div className={styles.words}>
      <p className="muted">{formatDate(photo.created_at)}</p>
      <h3>Từ nhận diện từ ảnh này</h3>
      <ErrorNotice message={error} retry={() => {setError(''); setAttempt(value => value + 1);}}/>
      {!detail && !error && <Loading text="Đang tải chi tiết ảnh…"/>}
      {detail && !detections.length && <p className="muted">
        {detail.count === null ? 'Ảnh này được lưu trước khi ứng dụng ghi từ theo từng ảnh.' : 'Ảnh này chưa có từ nhận diện.'}
      </p>}
      {!!detections.length && <div className={styles.wordList}>{detections.map(detection =>
        <HistoryWord key={wordKey(detection.vocabulary)} word={detection.vocabulary} confidence={detection.confidence}/>
      )}</div>}
    </div>
  </div>;
}

export default function RecognitionHistory() {
  const {user, loading} = useApp();
  const [view, setView] = useState<HistoryView>({kind: 'photos'});
  const heading = useRef<HTMLHeadingElement | null>(null);
  const switchView = (next: HistoryView) => {
    setView(next);
    requestAnimationFrame(() => heading.current?.focus());
  };
  return <section id="recognition-history" className={`panel ${styles.panel}`} aria-labelledby="recognition-history-title">
    <div className={styles.header}>
      <h2 id="recognition-history-title" ref={heading} tabIndex={-1}>
        {view.kind === 'words' ? 'Tất cả từ đã nhận diện' : view.kind === 'detail' ? 'Chi tiết ảnh nhận diện' : 'Lịch sử nhận diện'}
      </h2>
      {user && view.kind === 'photos' && <button type="button" className="button secondary" onClick={() => switchView({kind: 'words'})}>
        <BookOpen size={18}/>Xem tất cả từ đã nhận diện
      </button>}
      {view.kind !== 'photos' && <button type="button" className="button secondary" onClick={() => switchView({kind: 'photos'})}>
        <ArrowLeft size={18}/>Quay lại danh sách ảnh
      </button>}
    </div>
    {user ? <>
      <PhotoGrid hidden={view.kind !== 'photos'} select={photo => switchView({kind: 'detail', photo})}/>
      {view.kind === 'detail' && <HistoryPhotoDetail key={view.photo.image_id} photo={view.photo}/>}
      {view.kind === 'words' && <AllRecognizedWords userId={user.user_id}/>}
    </> : loading ? <Loading/> : <Empty title="Đăng nhập để xem lịch sử" description="Ảnh và các từ nhận diện được lưu theo tài khoản."
      action={<Link className="button primary" href="/dang-nhap">Đăng nhập</Link>}/>}
  </section>;
}
