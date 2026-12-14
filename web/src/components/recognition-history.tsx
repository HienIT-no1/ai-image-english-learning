'use client';

import {useCallback, useEffect, useRef, useState} from 'react';
import Link from 'next/link';
import {ArrowLeft, ArrowRight, BookOpen, Check, CheckSquare, ImageOff, LoaderCircle, Trash2, X} from 'lucide-react';
import {api} from '@/lib/api';
import type {Detection, Word} from '@/lib/types';
import {AudioButton, Empty, ErrorNotice, Loading, safeImageUrl, SaveButton, useApp} from './shared';
import styles from './recognition-history.module.css';

type RecognizedWord = Detection['vocabulary'] & {image_id?: number | null};
type Photo = {image_id: number; image_url: string; created_at: string | null; count: number | null};
type PhotoDetail = Photo & {detections: Detection[]};
type PhotoPage = {items: Photo[]; next_before_id: number | null};
type WordPage = {items: RecognizedWord[]; total: number};
type HistoryPage<T> = {items: T[]; next: number | null};
type DeleteResult = {deleted_count: number; deleted_ids: number[]};
type HistoryView = {kind: 'photos'} | {kind: 'words'} | {kind: 'detail'; photo: Photo};
type DeleteTarget = {kind: 'single'; imageId: number} | {kind: 'selected'} | {kind: 'all'};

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
  const removeWhere = useCallback((predicate: (item: T) => boolean) => {
    let emptyWithMore = false;
    setItems(previous => {
      const remaining = previous.filter(item => !predicate(item));
      emptyWithMore = remaining.length === 0 && next !== null;
      return remaining;
    });
    if (emptyWithMore) void load(0);
  }, [load, next]);
  const clearAll = useCallback(() => {
    setItems([]);
    setNext(null);
  }, []);
  return {
    items, loading, error,
    retry: () => void load(lastPosition.current),
    loadMore: next === null ? undefined : () => void load(next),
    removeWhere,
    clearAll,
  };
}

function safePhotoUrl(value: string, thumbnail: boolean) {
  const safe = safeImageUrl(value);
  if (!safe) return '';
  try {
    const url = new URL(safe);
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

function HistoryWord({word, confidence, imageId}: {word: RecognizedWord; confidence?: number; imageId?: number | null}) {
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
      {word.vocabulary_id !== null && <SaveButton word={{vocabulary_id: word.vocabulary_id, word: word.word}} imageId={imageId ?? word.image_id}/>}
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

function ConfirmDeleteBar({message, busy, onConfirm, onCancel}: {
  message: string; busy: boolean; onConfirm: () => void; onCancel: () => void;
}) {
  return <div className={styles.confirmBar} role="alertdialog" aria-label="Xác nhận xóa ảnh lịch sử">
    <div>
      <p><strong>{message}</strong></p>
      <p className="muted">Từ vựng đã lưu trong bộ sưu tập vẫn giữ nguyên, nhưng thẻ Flashcard sẽ không còn hiển thị ảnh này.</p>
    </div>
    <div className={styles.toolbarActions}>
      <button type="button" className={`button small ${styles.dangerButton}`} disabled={busy} onClick={onConfirm}>
        {busy ? <LoaderCircle size={15} className="spin"/> : <Trash2 size={15}/>} Xác nhận xóa
      </button>
      <button type="button" className="button small secondary" disabled={busy} onClick={onCancel}>Hủy</button>
    </div>
  </div>;
}

function PhotoGrid({hidden, pages, select, onDeleteOne, onDeleteMany, onDeleteAll, deleting}: {
  hidden: boolean;
  pages: ReturnType<typeof useHistoryPages<Photo>>;
  select: (photo: Photo) => void;
  onDeleteOne: (imageId: number) => Promise<void>;
  onDeleteMany: (imageIds: number[]) => Promise<void>;
  onDeleteAll: () => Promise<void>;
  deleting: boolean;
}) {
  const {items, loading, error, retry, loadMore} = pages;
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [confirming, setConfirming] = useState<DeleteTarget | null>(null);

  useEffect(() => {
    const valid = new Set(items.map(item => item.image_id));
    setSelectedIds(previous => {
      const next = new Set([...previous].filter(id => valid.has(id)));
      return next.size === previous.size ? previous : next;
    });
  }, [items]);

  const toggleSelection = (imageId: number) => {
    setSelectedIds(previous => {
      const next = new Set(previous);
      if (next.has(imageId)) next.delete(imageId);
      else next.add(imageId);
      return next;
    });
  };

  const allShownSelected = items.length > 0 && items.every(item => selectedIds.has(item.image_id));

  const executeConfirm = async () => {
    if (!confirming || deleting) return;
    if (confirming.kind === 'single') {
      await onDeleteOne(confirming.imageId);
    } else if (confirming.kind === 'selected') {
      await onDeleteMany([...selectedIds]);
      setSelectMode(false);
      setSelectedIds(new Set());
    } else {
      await onDeleteAll();
      setSelectMode(false);
      setSelectedIds(new Set());
    }
    setConfirming(null);
  };

  return <div hidden={hidden}>
    <ErrorNotice message={error} retry={retry}/>
    {items.length > 0 && <div className={styles.toolbar}>
      {selectMode ? <>
        <span className="count-pill">Đã chọn {selectedIds.size} ảnh</span>
        <div className={styles.toolbarActions}>
          <button type="button" className="button small secondary" disabled={deleting}
            onClick={() => setSelectedIds(allShownSelected ? new Set() : new Set(items.map(item => item.image_id)))}>
            {allShownSelected ? 'Bỏ chọn hết' : 'Chọn tất cả đang hiện'}
          </button>
          <button type="button" className={`button small ${styles.dangerButton}`}
            disabled={deleting || selectedIds.size === 0}
            onClick={() => setConfirming({kind: 'selected'})}>
            <Trash2 size={15}/>Xóa đã chọn ({selectedIds.size})
          </button>
          <button type="button" className="button small secondary" disabled={deleting}
            onClick={() => {setSelectMode(false); setSelectedIds(new Set()); setConfirming(null);}}>
            <X size={15}/>Hủy chọn
          </button>
        </div>
      </> : <>
        <span className="muted">{items.length} ảnh đang hiển thị</span>
        <div className={styles.toolbarActions}>
          <button type="button" className="button small secondary" disabled={deleting}
            onClick={() => {setSelectMode(true); setConfirming(null);}}>
            <CheckSquare size={15}/>Chọn nhiều ảnh
          </button>
          <button type="button" className={`button small ${styles.dangerButton}`} disabled={deleting}
            onClick={() => setConfirming({kind: 'all'})}>
            <Trash2 size={15}/>Xóa tất cả
          </button>
        </div>
      </>}
    </div>}
    {confirming && <ConfirmDeleteBar
      busy={deleting}
      message={
        confirming.kind === 'single'
          ? 'Xóa ảnh nhận diện này?'
          : confirming.kind === 'selected'
            ? `Xóa ${selectedIds.size} ảnh đã chọn?`
            : 'Xóa toàn bộ ảnh trong lịch sử nhận diện?'
      }
      onConfirm={() => void executeConfirm()}
      onCancel={() => setConfirming(null)}
    />}
    <div className={`recognition-history-grid ${styles.grid}`}>
      {items.map(photo => {
        const checked = selectedIds.has(photo.image_id);
        return <article key={photo.image_id}
          className={`${styles.card} ${selectMode && checked ? styles.cardSelected : ''}`}
          data-image-id={photo.image_id}>
          <button type="button" className={styles.cardBody}
            onClick={() => selectMode ? toggleSelection(photo.image_id) : select(photo)}
            aria-pressed={selectMode ? checked : undefined}
            aria-label={selectMode
              ? `${checked ? 'Bỏ chọn' : 'Chọn'} ảnh #${photo.image_id} · ${formatDate(photo.created_at)}`
              : `Xem ảnh nhận diện #${photo.image_id} · ${formatDate(photo.created_at)}`}>
            <div style={{position: 'relative'}}>
              {selectMode && <span className={styles.selectBadge} aria-hidden="true"><Check size={16}/></span>}
              <HistoryImage url={photo.image_url} thumbnail/>
            </div>
            <div className={styles.caption}>
              <div>
                <strong>{formatDate(photo.created_at)}</strong>
                <small>{photo.count === null ? 'Ảnh nhận diện cũ' : `${photo.count} vật thể`}</small>
              </div>
              {!selectMode && <ArrowRight size={17} aria-hidden="true"/>}
            </div>
          </button>
          {!selectMode && <div className={styles.cardFooter}>
            <span className="muted">#{photo.image_id}</span>
            <button type="button" className="icon-button danger" disabled={deleting}
              aria-label={`Xóa ảnh #${photo.image_id}`} title="Xóa ảnh này"
              onClick={() => setConfirming({kind: 'single', imageId: photo.image_id})}>
              <Trash2 size={16}/>
            </button>
          </div>}
        </article>;
      })}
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

function HistoryPhotoDetail({photo, deleting, onDelete}: {
  photo: Photo; deleting: boolean; onDelete: (imageId: number) => Promise<void>;
}) {
  const [detail, setDetail] = useState<PhotoDetail | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);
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
      <div className={styles.detailActions}>
        <p className="muted">{formatDate(photo.created_at)}</p>
        <button type="button" className={`button small ${styles.dangerButton}`} disabled={deleting}
          onClick={() => setConfirmDelete(true)}>
          <Trash2 size={15}/>Xóa ảnh này
        </button>
      </div>
      {confirmDelete && <ConfirmDeleteBar
        busy={deleting}
        message="Xóa ảnh nhận diện này?"
        onConfirm={() => void onDelete(photo.image_id)}
        onCancel={() => setConfirmDelete(false)}
      />}
      <h3>Từ nhận diện từ ảnh này</h3>
      <ErrorNotice message={error} retry={() => {setError(''); setAttempt(value => value + 1);}}/>
      {!detail && !error && <Loading text="Đang tải chi tiết ảnh…"/>}
      {detail && !detections.length && <p className="muted">
        {detail.count === null ? 'Ảnh này được lưu trước khi ứng dụng ghi từ theo từng ảnh.' : 'Ảnh này chưa có từ nhận diện.'}
      </p>}
      {!!detections.length && <div className={styles.wordList}>{detections.map(detection =>
        <HistoryWord key={wordKey(detection.vocabulary)} word={detection.vocabulary} confidence={detection.confidence} imageId={photo.image_id}/>
      )}</div>}
    </div>
  </div>;
}

function AuthenticatedHistory({userId}: {userId: number}) {
  const {notify, refreshPrivate} = useApp();
  const [view, setView] = useState<HistoryView>({kind: 'photos'});
  const [deleting, setDeleting] = useState(false);
  const heading = useRef<HTMLHeadingElement | null>(null);
  const photoPages = useHistoryPages(loadPhotos);

  const switchView = (next: HistoryView) => {
    setView(next);
    requestAnimationFrame(() => heading.current?.focus());
  };

  const deleteOne = async (imageId: number) => {
    if (deleting) return;
    setDeleting(true);
    try {
      await api<DeleteResult>(`ai/history/${imageId}`, {method: 'DELETE'});
      photoPages.removeWhere(item => item.image_id === imageId);
      if (view.kind === 'detail' && view.photo.image_id === imageId) switchView({kind: 'photos'});
      notify('Đã xóa ảnh khỏi lịch sử nhận diện.');
      await refreshPrivate();
    } catch (error) {
      notify((error as Error).message, 'error');
    } finally {
      setDeleting(false);
    }
  };

  const deleteMany = async (imageIds: number[]) => {
    if (deleting || !imageIds.length) return;
    setDeleting(true);
    try {
      const result = await api<DeleteResult>('ai/history', {
        method: 'DELETE',
        body: JSON.stringify({image_ids: imageIds, delete_all: false}),
      });
      const removed = new Set(result.deleted_ids);
      photoPages.removeWhere(item => removed.has(item.image_id));
      notify(`Đã xóa ${result.deleted_count} ảnh khỏi lịch sử nhận diện.`);
      await refreshPrivate();
    } catch (error) {
      notify((error as Error).message, 'error');
    } finally {
      setDeleting(false);
    }
  };

  const deleteAll = async () => {
    if (deleting) return;
    setDeleting(true);
    try {
      const result = await api<DeleteResult>('ai/history', {
        method: 'DELETE',
        body: JSON.stringify({delete_all: true}),
      });
      photoPages.clearAll();
      notify(`Đã xóa toàn bộ ${result.deleted_count} ảnh khỏi lịch sử nhận diện.`);
      await refreshPrivate();
    } catch (error) {
      notify((error as Error).message, 'error');
    } finally {
      setDeleting(false);
    }
  };

  return <>
    <div className={styles.header}>
      <h2 id="recognition-history-title" ref={heading} tabIndex={-1}>
        {view.kind === 'words' ? 'Tất cả từ đã nhận diện' : view.kind === 'detail' ? 'Chi tiết ảnh nhận diện' : 'Lịch sử nhận diện'}
      </h2>
      {view.kind === 'photos' && <button type="button" className="button secondary" onClick={() => switchView({kind: 'words'})}>
        <BookOpen size={18}/>Xem tất cả từ đã nhận diện
      </button>}
      {view.kind !== 'photos' && <button type="button" className="button secondary" onClick={() => switchView({kind: 'photos'})}>
        <ArrowLeft size={18}/>Quay lại danh sách ảnh
      </button>}
    </div>
    <PhotoGrid
      hidden={view.kind !== 'photos'}
      pages={photoPages}
      select={photo => switchView({kind: 'detail', photo})}
      onDeleteOne={deleteOne}
      onDeleteMany={deleteMany}
      onDeleteAll={deleteAll}
      deleting={deleting}
    />
    {view.kind === 'detail' && <HistoryPhotoDetail key={view.photo.image_id} photo={view.photo} deleting={deleting} onDelete={deleteOne}/>}
    {view.kind === 'words' && <AllRecognizedWords userId={userId}/>}
  </>;
}

export default function RecognitionHistory() {
  const {user, loading} = useApp();
  return <section id="recognition-history" className={`panel ${styles.panel}`} aria-labelledby="recognition-history-title">
    {user ? <AuthenticatedHistory userId={user.user_id}/> : <>
      <div className={styles.header}><h2 id="recognition-history-title">Lịch sử nhận diện</h2></div>
      {loading ? <Loading/> : <Empty title="Đăng nhập để xem lịch sử" description="Ảnh và các từ nhận diện được lưu theo tài khoản."
        action={<Link className="button primary" href="/dang-nhap">Đăng nhập</Link>}/>}
    </>}
  </section>;
}
