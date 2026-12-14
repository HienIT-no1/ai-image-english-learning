'use client';

import { createContext, useContext, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Bookmark, Check, Volume2, X, BookOpen, LoaderCircle, RefreshCw, LogIn } from 'lucide-react';
import { meaning, speak } from '@/lib/api';
import type { Collection, Learning, Profile, Topic, Word } from '@/lib/types';

export function safeImageUrl(value: string | null | undefined): string {
  if (!value) return '';
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return '';
    return url.href;
  } catch {
    return '';
  }
}

export type AppState = {
  words: Word[]; topics: Topic[]; user: Profile|null; collection: Collection|null;
  learning: Learning|null; loading: boolean; loadError: string; privateError: string;
  refresh: () => Promise<void>; refreshPrivate: () => Promise<void>;
  saveWord: (word: {vocabulary_id: number; word: string}, imageId?: number | null) => Promise<void>; saving: number|null;
  notify: (message: string, type?: 'success'|'error') => void;
  detail: (word: Word) => void;
};
export const AppContext = createContext<AppState|null>(null);
export function useApp() { const c=useContext(AppContext); if(!c) throw new Error('Missing app context'); return c; }

export function AudioButton({text, large=false}:{text:string;large?:boolean}) {
  const {notify}=useApp();
  return <button className={`icon-button ${large?'audio-large':''}`} title={`Nghe phát âm ${text}`} aria-label={`Nghe phát âm ${text}`}
    onClick={e=>{e.stopPropagation();try{speak(text);}catch(error){notify((error as Error).message,'error');}}}><Volume2 size={large?24:18}/></button>;
}
export function SaveButton({word, imageId}:{word:{vocabulary_id:number; word:string}; imageId?:number|null}) {
  const {collection,saveWord,saving}=useApp();
  const existing=collection?.words.find(w=>w.vocabulary_id===word.vocabulary_id);
  const saved=!!existing;
  const attachOnly=saved&&imageId!=null&&existing?.image_id!==imageId;
  const title=!saved?'Lưu từ':attachOnly?`Gắn ảnh này cho “${word.word}”`:'Bỏ lưu từ';
  return <button type="button" className={`icon-button bookmark ${saved?'active':''}`} title={title}
    aria-label={`${saved?(attachOnly?'Gắn ảnh cho':'Bỏ lưu'):'Lưu'} ${word.word}`} aria-pressed={saved}
    disabled={saving===word.vocabulary_id} onClick={e=>{e.stopPropagation();void saveWord(word,imageId);}}>
    {saving===word.vocabulary_id?<LoaderCircle size={18} className="spin"/>:<Bookmark size={18} fill={saved?'currentColor':'none'}/>}</button>;
}
export function WordRow({word,index}:{word:Word;index?:number}) {
  const {detail}=useApp();
  return <div className="word-row"><span className="word-symbol">{word.topics[0]?.symbol||'Aa'}</span>
    <button className="word-label" onClick={()=>detail(word)}><strong>{word.word}</strong><span>{word.ipa||word.part_of_speech||'Từ vựng tiếng Anh'}</span></button>
    <span className="word-meaning">{meaning(word)}</span><span className="word-topic">{word.topics.find(t=>!t.slug.startsWith('toeic-listening-test'))?.name||'Từ vựng'}</span>
    <AudioButton text={word.word}/><SaveButton word={word}/></div>;
}
export function Loading({text='Đang tải dữ liệu học tập…'}:{text?:string}) {return <div className="loading"><LoaderCircle className="spin" size={26}/><p>{text}</p></div>;}
export function Empty({title,description,action}:{title:string;description:string;action?:React.ReactNode}) {
  return <div className="empty"><div className="empty-icon"><BookOpen size={30}/></div><h3>{title}</h3><p>{description}</p>{action}</div>;
}
export function ErrorNotice({message,retry}:{message:string;retry?:()=>void}) {
  if(!message)return null;
  return <div className="error-notice" role="alert"><span>{message}</span>{retry&&<button className="button small secondary" onClick={retry}><RefreshCw size={16}/>Thử lại</button>}</div>;
}
export function RequireLogin({children}:{children:React.ReactNode}) {
  const {user,loading}=useApp();
  if(loading&&!user)return <Loading/>;
  if(!user)return <Empty title="Hành trình của riêng bạn" description="Đăng nhập để lưu từ, luyện tập và đồng bộ tiến độ với ứng dụng Android."
    action={<Link className="button primary" href="/dang-nhap"><LogIn size={18}/>Đăng nhập</Link>}/>;
  return <>{children}</>;
}
export function Modal({title,children,close,wide=false}:{title:string;children:React.ReactNode;close:()=>void;wide?:boolean}) {
  const ref=useRef<HTMLDivElement>(null);
  const closeRef=useRef(close);
  useEffect(()=>{closeRef.current=close;},[close]);
  useEffect(()=>{
    const previous=document.activeElement as HTMLElement|null;
    const oldOverflow=document.body.style.overflow;
    document.body.style.overflow='hidden';ref.current?.focus();
    function key(e:KeyboardEvent){
      if(e.key==='Escape')closeRef.current();
      if(e.key==='Tab'){
        const focusable=ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input:not(:disabled),select,textarea,[tabindex="0"]');
        if(!focusable?.length)return;
        const first=focusable[0],last=focusable[focusable.length-1];
        if(e.shiftKey&&(document.activeElement===first||document.activeElement===ref.current)){e.preventDefault();last.focus();}
        else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
      }
    }
    document.addEventListener('keydown',key);
    return()=>{document.body.style.overflow=oldOverflow;document.removeEventListener('keydown',key);previous?.focus();};
  },[]);
  return <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)close();}}>
    <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className={`modal ${wide?'wide':''}`}>
      <div className="modal-heading"><h2>{title}</h2><button className="icon-button" onClick={close} aria-label="Đóng"><X size={22}/></button></div>{children}
    </div></div>;
}
export function WordDetail({word,close}:{word:Word;close:()=>void}) {
  const {collection,saveWord}=useApp();const saved=!!collection?.words.some(w=>w.vocabulary_id===word.vocabulary_id);
  return <Modal title="Một từ mới, một khám phá mới" close={close} wide>
    <div className="detail-hero"><div><div className="eyebrow">WORD EXPLORER</div><h1>{word.word}</h1><div className="muted">{word.ipa||'Chưa có phiên âm'} {word.part_of_speech&&<span className="tag">{word.part_of_speech}</span>}</div></div><AudioButton text={word.word} large/></div>
    <div className="tag-list">{word.topics.map(t=><span className="tag" key={t.topic_id}>{t.symbol} {t.name}</span>)}</div>
    <h3 className="detail-label">Nghĩa tiếng Việt</h3><div className="meaning-list">{word.meanings.length?word.meanings.map((m,i)=><div key={m.meaning_id??i}><span className="meaning-dot"/><div><p>{m.meaning_vi}</p>{m.definition_en&&<small>{m.definition_en}</small>}</div></div>):<p className="muted">Từ này chưa có nghĩa.</p>}</div>
    <h3 className="detail-label">Đặt từ vào ngữ cảnh</h3>{word.examples.length?word.examples.map((e,i)=><div className="example" key={e.example_id??i}><div><p>{e.sentence_en}</p>{e.sentence_vi&&<span>{e.sentence_vi}</span>}</div><AudioButton text={e.sentence_en}/></div>):<p className="muted">Chưa có câu ví dụ cho từ này.</p>}
    {!!word.relations.length&&<><h3 className="detail-label">Từ liên quan</h3><div className="tag-list">{word.relations.map((r,i)=><span className="tag" key={i}>{r.relation_type}: {r.related_text||`#${r.related_vocabulary_id}`}</span>)}</div></>}
    <button className="button primary full" onClick={()=>void saveWord(word)}>{saved?<Check size={18}/>:<Bookmark size={18}/>} {saved?'Đã có trong bộ sưu tập':'Lưu vào bộ sưu tập'}</button>
  </Modal>;
}
export function PageHeading({eyebrow,title,description,action}:{eyebrow:string;title:string;description:string;action?:React.ReactNode}) {
  return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1><p>{description}</p></div>{action}</div>;
}
export function ProgressRing({value=0}:{value?:number}) {
  const bounded=Math.min(100,Math.max(0,value));
  return <div className="progress-ring" style={{background:`conic-gradient(var(--green) ${bounded*3.6}deg, #333b4d 0)`}}><span>{Math.round(bounded)}<small>%</small></span></div>;
}
export function useBusy() {
  const [busy,setBusy]=useState(false);const {notify}=useApp();
  const run=async(fn:()=>Promise<void>)=>{if(busy)return;setBusy(true);try{await fn();}catch(e){notify((e as Error).message,'error');}finally{setBusy(false);}};
  return {busy,run};
}
