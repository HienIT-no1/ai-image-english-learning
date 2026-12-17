'use client';

import {useCallback, useEffect, useRef, useState} from 'react';
import {LetterShotLayer, useLetterShots} from './letter-shots';
import {api, meaning, ApiError, needsTopicPurchase} from '@/lib/api';
import {topicLocked} from '@/lib/payments';
import type {Game} from '@/lib/types';
import {DefenseEngine, type DefenseState} from '@/lib/defense-engine';
import {ErrorNotice, Loading, useApp} from './shared';

type DefenseGame = Game & {learning_mode: string; checkpoint: boolean};
type StartRequest = {client_session_id: string; source: string; learning_mode: string; topic_id?: number};
type Saved = {request?: StartRequest; runId?: number; state?: DefenseState; showSetup?: boolean};

export function DefensePage() {
  const {user, topics, refresh, refreshPrivate} = useApp();
  const [game, setGame] = useState<DefenseGame|null>(null);
  const [source, setSource] = useState('RANDOM');
  const [mode, setMode] = useState('RECALL');
  const [topic, setTopic] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [showSetup, setShowSetup] = useState(false);
  const [, render] = useState(0);
  const shots = useLetterShots();
  const field = useRef<HTMLDivElement>(null);
  const engine = useRef<DefenseEngine|null>(null);
  const current = useRef<DefenseGame|null>(null);
  const saved = useRef<Saved>({});
  const startDraft = useRef<StartRequest|null>(null);
  const alive = useRef(true);
  const working = useRef(false);
  const key = `lenslearn-defense-${user?.user_id}`;
  const reportError = useCallback((error: unknown) => {
    if (needsTopicPurchase(error)) {
      current.current = null;
      engine.current = null;
      saved.current = {};
      localStorage.removeItem(key);
      setGame(null);
      setSource('RANDOM');
      setTopic('');
      void refresh();
    }
    setError((error as Error).message);
  }, [key, refresh]);
  const save = useCallback(() => {
    const snapshot: Saved = {...saved.current, runId: current.current?.run_id ?? saved.current.runId,
      state: engine.current?.state ?? saved.current.state};
    saved.current = snapshot;
    localStorage.setItem(key, JSON.stringify(snapshot));
  }, [key]);
  const accept = useCallback((data: DefenseGame) => {
    current.current = data;
    if (data.round.status === 'PLAYING') {
      const snapshot = saved.current.state;
      engine.current = new DefenseEngine(data.round.words, data.round.stage, data.round.round_id,
        snapshot && DefenseEngine.valid(snapshot, data.round.words, data.round.round_id) ? snapshot : undefined);
    } else engine.current = null;
    setGame(data);
    save();
  }, [save]);

  useEffect(() => {
    alive.current = true;
    void (async () => {
      try {
        saved.current = JSON.parse(localStorage.getItem(key) || '{}');
        const s = saved.current;
        let data: DefenseGame|undefined;
        if (s.runId) data = await api<DefenseGame>(`games/word-defense/${s.runId}`);
        else if (s.request) data = await api<DefenseGame>('games/word-defense', {method: 'POST', body: JSON.stringify(s.request)});
        if (alive.current && data) {
          setSource(data.source);
          setTopic(data.topic_id ? String(data.topic_id) : '');
          setMode(data.learning_mode);
          setShowSetup(s.showSetup === true);
          accept(data);
          if (s.showSetup && engine.current) engine.current.paused = true;
        }
      } catch (e) { if (alive.current) reportError(e); }
      finally { if (alive.current) setLoading(false); }
    })();
    const hide = () => { if (document.hidden && engine.current) { engine.current.paused = true; save(); render(n => n+1); } };
    document.addEventListener('visibilitychange', hide);
    return () => { alive.current = false; if (engine.current) engine.current.paused = true; save(); document.removeEventListener('visibilitychange', hide); };
  }, [key, accept, save, reportError]);

  const action = useCallback(async (operation: () => Promise<DefenseGame>, beforeAccept?: () => void) => {
    if (working.current) return;
    working.current = true; setBusy(true); setError('');
    try {
      const response = await operation();
      if (alive.current) { beforeAccept?.(); accept(response); await refreshPrivate(); }
    } catch (e) {
      if (alive.current) {
        if (!current.current && e instanceof ApiError && e.status < 500) {
          saved.current = {};
          localStorage.removeItem(key);
        }
        reportError(e);
      }
    }
    finally { working.current = false; if (alive.current) setBusy(false); }
  }, [accept, refreshPrivate, key, reportError]);
  const finish = useCallback(() => {
    const g = current.current, e = engine.current;
    if (!g || !e?.ended) return;
    e.paused = true; save();
    void action(() => api<DefenseGame>(`games/word-defense/${g.run_id}/rounds/${g.round.round_id}/finish`,
      {method: 'POST', body: JSON.stringify({results: e.state.outcomes})}));
  }, [action, save]);
  useEffect(() => {
    let previous = performance.now(), lastSaved = previous;
    const timer = setInterval(() => {
      const now = performance.now(), e = engine.current;
      if (e && !working.current && !saved.current.showSetup) {
        e.tick(Math.min(.1, (now-previous)/1000));
        render(n => n+1);
        if (now-lastSaved > 500) { save(); lastSaved = now; }
        if (e.ended && !error) finish();
      }
      previous = now;
    }, 50);
    return () => clearInterval(timer);
  }, [save, finish, error]);
  const fire = useCallback((letter: string) => {
    if (working.current || !engine.current || saved.current.showSetup) return;
    const target = engine.current?.target;
    const card = target ? field.current?.querySelector(`[data-monster="${target.index}"]`) : null;
    const cannon = card?.closest('.defense-lane')?.querySelector('.defense-cannon');
    const shot = engine.current?.shoot(letter);
    if (shot && shot !== 'ignored') shots.shoot(letter, cannon ?? null, card ?? null,
      shot !== 'wrong', shot === 'complete', engine.current?.combo);
    if (shot === 'wrong') setMessage('Sai chữ — giữ nguyên chữ đã đúng');
    if (shot === 'correct') setMessage(`➤ ${letter.toUpperCase()}`);
    if (shot === 'complete') setMessage(engine.current!.combo >= 5 ? `COMBO ${engine.current!.combo}!` : 'Hạ quái!');
    save(); render(n => n+1);
  }, [save, shots.shoot]);
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || /INPUT|SELECT|TEXTAREA/.test((event.target as HTMLElement)?.tagName)) return;
      if (engine.current && !saved.current.showSetup && /^[a-z]$/i.test(event.key)) { event.preventDefault(); fire(event.key); }
    };
    window.addEventListener('keydown', keyboard);
    return () => window.removeEventListener('keydown', keyboard);
  }, [fire]);
  const start = () => {
    if (working.current) return;
    const topicId = source === 'TOPIC' ? Number(topic) : undefined;
    const previous = startDraft.current ?? (!game ? saved.current.request : undefined);
    const request = previous?.source === source && previous.learning_mode === mode && previous.topic_id === topicId
      ? previous : {client_session_id: crypto.randomUUID(), source, learning_mode: mode, topic_id: topicId};
    startDraft.current = request;
    if (!game) { saved.current = {request}; save(); }
    void action(() => api<DefenseGame>('games/word-defense', {method: 'POST', body: JSON.stringify(request)}), () => {
      saved.current = {};
      startDraft.current = null;
      setShowSetup(false);
    });
  };
  const showOptions = (value: boolean) => {
    if (engine.current) engine.current.paused = value;
    saved.current.showSetup = value;
    save();
    setShowSetup(value);
    setError('');
  };
  const e = engine.current;
  if (loading) return <Loading text="Đang phục hồi phòng tuyến…"/>;
  return <section className="panel defense-panel">
    {game && !showSetup && <button type="button" className="button secondary" disabled={busy} onClick={() => showOptions(true)}>‹ Quay lại chọn chế độ</button>}
    <h2>Phòng tuyến từ vựng</h2>
    <p>4 đường • 20 từ mỗi màn • Lọt căn cứ lần thứ 4 sẽ thua • Boss ba lớp mỗi màn thứ 5.</p>
    <ErrorNotice message={error} retry={e?.ended ? finish : undefined}/>
    {(!game || showSetup) ? <div className="game-setup">
      <label>Cách luyện<select value={mode} onChange={event => setMode(event.target.value)} disabled={busy}>
        <option value="RECALL">Luyện nhớ — nghĩa Việt và ô trống</option><option value="TYPING">Luyện gõ — hiện từ tiếng Anh</option>
      </select></label>
      <label>Nguồn từ<select value={source} onChange={event => setSource(event.target.value)} disabled={busy}>
        <option value="RANDOM">Ngẫu nhiên</option><option value="TOPIC">Theo chủ đề</option><option value="SAVED">Đã lưu</option><option value="DIFFICULT">Từ khó</option><option value="REVIEW">Đã lưu và từ khó</option>
      </select></label>
      {source === 'TOPIC' && <label>Chủ đề<select value={topic} onChange={event => setTopic(event.target.value)}><option value="">Chọn chủ đề</option>{topics.map(t => <option key={t.topic_id} value={t.topic_id} disabled={topicLocked(t)}>{t.name}{topicLocked(t) ? ' · VIP chưa mở' : ''}</option>)}</select></label>}
      <button className="button primary" disabled={busy || (source === 'TOPIC' && !topic)} onClick={start}>{game && !game.completed ? 'Bắt đầu lượt mới' : 'Bắt đầu phòng tuyến'}</button>
      {game && !game.completed && <button className="button secondary" disabled={busy} onClick={() => showOptions(false)}>Tiếp tục lượt trước</button>}
    </div> : e ? <>
      <div className="defense-hud"><strong>Màn {game.round.stage} • {e.state.outcomes.length}/{e.words.length} từ • Combo {e.combo} • Lọt {e.misses}/3</strong>
        <button className="button secondary" disabled={busy || e.ended} onClick={() => { e.paused = !e.paused; save(); render(n => n+1); }}>{e.paused ? 'Tiếp tục' : 'Tạm dừng'}</button>
        <button className="button secondary" disabled={busy || e.paused || e.state.energy < 100 || e.state.slowRemaining > 0} onClick={() => { e.slow(); save(); render(n => n+1); }}>❄ {e.state.slowRemaining > 0 ? `Chậm ${Math.ceil(e.state.slowRemaining)}s` : `Làm chậm ${e.state.energy}%`}</button>
      </div>
      <div ref={field} className={`defense-field ${e.state.slowRemaining > 0 ? 'is-slow' : ''}`} aria-label="Chiến trường bốn đường">
        {[0,1,2,3].map(lane => <div className="defense-lane" key={lane}><span className="defense-cannon">🌿</span>{e.state.active.filter(m => m.lane === lane).map(m => <button key={m.index} data-monster={m.index}
          className={`defense-monster ${e.kind(m.index)} ${m.index === e.state.targetIndex ? 'selected' : ''}`}
          style={{left: `${8+(1-m.progress)*66}%`}} onClick={() => { e.select(m.index); save(); render(n => n+1); }}>
          <span>{game.learning_mode === 'TYPING' ? game.round.words[m.index].word : meaning(game.round.words[m.index])}</span>
          <strong>{e.mask(m).split('').join(' ')}</strong><span>{e.kind(m.index) === 'boss' ? `👑 ${e.words.length-m.index} lớp` : e.kind(m.index) === 'armored' ? '🛡' : '👾'}</span>
        </button>)}</div>)}
        {(e.paused || e.state.breakRemaining > 0) && <div className="defense-overlay">{e.paused ? 'Bấm Tiếp tục để giữ thành' : `Nghỉ giữa đợt ${Math.ceil(e.state.breakRemaining)}s`}</div>}
      </div>
      {e.target && <div className="defense-focus"><strong>Đang ngắm • {meaning(game.round.words[e.target.index])}</strong><p>{e.mask(e.target).split('').join(' ')}</p></div>}
      <p role="status">{message || 'Chạm quái để ngắm, gõ từng chữ để bắn. Hạ 5 từ tích đủ một lần làm chậm.'}</p>
      <div className="defense-keyboard">{['QWERTYUIOP','ASDFGHJKL','ZXCVBNM'].map(row => <div key={row}>{row.split('').map(char => <button className="button secondary" key={char} disabled={busy || e.paused || e.ended} onClick={() => fire(char)} aria-label={`Bắn chữ ${char}`}>{char}</button>)}</div>)}</div>
      {e.ended && <button className="button primary" disabled={busy} onClick={finish}>{busy ? 'Đang lưu kết quả…' : 'Gửi lại kết quả'}</button>}
    </> : <div className="completion">
      <h2>{game.completed ? 'Chặng chơi hoàn thành!' : game.round.status === 'PASSED' ? 'Vượt màn!' : 'Thử lại nhé!'}</h2>
      <p>{game.round.correct_count}/{game.round.words.length} từ đúng • Combo {game.round.max_combo} • {game.round.score} điểm • Tổng {game.total_score}</p>
      {!game.completed && <div className="completion-actions">
        {game.checkpoint && <button className="button secondary" disabled={busy} onClick={() => void action(() => api<DefenseGame>(`games/word-defense/${game.run_id}/complete`, {method: 'POST'}))}>Kết thúc chặng</button>}
        <button className="button primary" disabled={busy} onClick={() => { saved.current.state = undefined; void action(() => api<DefenseGame>(`games/word-defense/${game.run_id}/rounds/${game.round.round_id}/next`, {method: 'POST'})); }}>{game.round.status === 'PASSED' ? 'Màn tiếp theo' : 'Chơi lại màn này'}</button>
      </div>}
      {game.completed && <button className="button primary" onClick={() => { current.current = null; saved.current = {}; localStorage.removeItem(key); setGame(null); }}>Chọn chặng mới</button>}
    </div>}
    <LetterShotLayer layer={shots.layer}/>
  </section>;
}
