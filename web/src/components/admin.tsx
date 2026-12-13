'use client';

import {useCallback,useEffect,useState} from 'react';
import {BookOpen, Users, Layers, Trophy, Search, Plus, Pencil, Trash2, ShieldCheck, LoaderCircle, X, Check} from 'lucide-react';
import {api,meaning,normalize} from '@/lib/api';
import {formatVnd,maxTopicPrice,minTopicPrice} from '@/lib/payments';
import type {Word,Meaning,Example,Topic,RevenueReport} from '@/lib/types';
import {Empty,ErrorNotice,Loading,Modal,PageHeading,useApp,useBusy} from './shared';

type AdminUser={user_id:number;username:string;email:string;full_name:string|null;role:string;is_locked:boolean};
type Summary={users:number;admins:number;topics:number;vocabularies:number;completed_quizzes:number};
export function AdminPage(){
  const {user,words,topics,refresh,notify}=useApp();
  const [tab,setTab]=useState('words'),[query,setQuery]=useState(''),[page,setPage]=useState(1),[summary,setSummary]=useState<Summary|null>(null),[users,setUsers]=useState<AdminUser[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState('');
  const [editingWord,setEditingWord]=useState<Word|null|undefined>(undefined),[editingTopic,setEditingTopic]=useState<Topic|null|undefined>(undefined);
  const {busy,run}=useBusy();
  const load=useCallback(async()=>{
    if(user?.role!=='ADMIN'){setLoading(false);return;}
    setLoading(true);setError('');try{const [s,u]=await Promise.all([api<Summary>('admin/summary'),api<AdminUser[]>('admin/users?limit=100')]);setSummary(s);setUsers(u);}catch(e){setError((e as Error).message);}finally{setLoading(false);}
  },[user?.role]);
  useEffect(()=>{void load();},[load]);
  const closeWord=useCallback(()=>setEditingWord(undefined),[]),closeTopic=useCallback(()=>setEditingTopic(undefined),[]);
  const afterSave=async()=>{await refresh();await load();notify('Đã lưu thay đổi vào hệ thống.');};
  if(user?.role!=='ADMIN')return <Empty title="Không gian dành cho quản trị viên" description="Tài khoản hiện tại không có quyền quản trị hệ thống."/>;
  const matches=words.filter(w=>normalize(w.word).includes(normalize(query))||w.meanings.some(m=>normalize(m.meaning_vi).includes(normalize(query))));
  return <><PageHeading eyebrow="LENSLEARN ADMIN" title="Chăm chút từng nội dung học" description="Quản lý kho từ và chủ đề dùng chung trên web và Android." action={<span className="tag"><ShieldCheck size={16}/>Quản trị viên</span>}/><ErrorNotice message={error} retry={()=>void load()}/>
    <div className="stats-grid">{[[Users,'Người dùng',summary?.users],[BookOpen,'Từ vựng',summary?.vocabularies],[Layers,'Chủ đề',summary?.topics],[Trophy,'Quiz hoàn thành',summary?.completed_quizzes]].map(([Icon,label,value],i)=>{const I=Icon as typeof Users;return <div className="stat-card" key={i}><span className="stat-icon purple"><I size={22}/></span><div><span>{String(label)}</span><strong>{value===undefined?'—':String(value)}</strong></div></div>;})}</div>
    <div className="admin-tabs">{[['words','Kho từ vựng'],['topics','Chủ đề'],['users','Người dùng'],['revenue','Doanh thu']].map(([key,label])=><button className={`chip ${tab===key?'selected':''}`} key={key} onClick={()=>{setTab(key);setPage(1);}}>{label}</button>)}</div>
    <section className="panel">
      {tab==='words'&&<><div className="catalog-toolbar"><label className="search-field"><Search size={19}/><input aria-label="Tìm từ trong quản trị" value={query} onChange={e=>{setQuery(e.target.value);setPage(1);}} placeholder="Tìm từ vựng cần chỉnh sửa…"/></label><button className="button primary" onClick={()=>setEditingWord(null)}><Plus size={18}/>Thêm từ mới</button></div><div className="admin-table-wrap"><table><thead><tr><th>Từ tiếng Anh</th><th>Nghĩa tiếng Việt</th><th>Nội dung</th><th>Thao tác</th></tr></thead><tbody>{matches.slice((page-1)*20,page*20).map(w=><tr key={w.vocabulary_id}><td><strong>{w.word}</strong><small>{w.ipa}</small></td><td>{meaning(w)}</td><td><span className="tag">{w.meanings.length} nghĩa · {w.examples.length} ví dụ</span></td><td><button className="button small secondary" onClick={()=>setEditingWord(w)} aria-label={`Chỉnh sửa ${w.word}`}><Pencil size={15}/>Sửa</button></td></tr>)}</tbody></table></div><div className="pagination"><span>{matches.length} từ · Trang {page}</span><div><button className="button small secondary" disabled={page<=1} onClick={()=>setPage(n=>n-1)}>Trang trước</button><button className="button small secondary" disabled={page*20>=matches.length} onClick={()=>setPage(n=>n+1)}>Trang sau</button></div></div></>}
      {tab==='topics'&&<><div className="section-heading"><h2>Chủ đề học tập</h2><button className="button primary" onClick={()=>setEditingTopic(null)}><Plus size={18}/>Thêm chủ đề</button></div><div className="admin-topic-list">{topics.map(t=><div key={t.topic_id}><span className="topic-small-symbol">{t.symbol}</span><span><strong>{t.name}</strong><small>{t.slug} · {t.is_paid?`VIP · ${formatVnd(t.price_vnd ?? 0)}`:'Miễn phí'}</small></span><span className="tag">{t.vocabulary_count??words.filter(w=>w.topics.some(a=>a.topic_id===t.topic_id)).length} từ</span><button className="icon-button" aria-label={`Sửa chủ đề ${t.name}`} onClick={()=>setEditingTopic(t)}><Pencil size={17}/></button><button className="icon-button danger" aria-label={`Xóa chủ đề ${t.name}`} disabled={busy} onClick={()=>{if(window.confirm(`Xóa chủ đề “${t.name}”? Hệ thống chỉ cho phép xóa chủ đề đang trống.`))void run(async()=>{await api(`admin/topics/${t.topic_id}`,{method:'DELETE'});await afterSave();});}}><Trash2 size={17}/></button></div>)}</div></>}
      {tab==='revenue'&&<RevenuePanel/>}
      {tab==='users'&&(loading?<Loading/>:<><div className="section-heading"><h2>Tài khoản trong hệ thống</h2><span className="tag">{users.length} tài khoản đang hiển thị</span></div><div className="admin-table-wrap"><table><thead><tr><th>Người dùng</th><th>Email</th><th>Vai trò</th><th>Trạng thái</th></tr></thead><tbody>{users.map(u=><tr key={u.user_id}><td><strong>{u.full_name||u.username}</strong><small>@{u.username}</small></td><td>{u.email}</td><td><span className="tag">{u.role==='ADMIN'?'Quản trị viên':'Người học'}</span></td><td><span className={`tag ${u.is_locked?'':'success'}`}>{u.is_locked?'Đã khóa':'Hoạt động'}</span></td></tr>)}</tbody></table></div>{users.length%100===0&&users.length>0&&<button className="button secondary" disabled={busy} onClick={()=>void run(async()=>{const next=await api<AdminUser[]>(`admin/users?offset=${users.length}&limit=100`);setUsers(old=>[...old,...next]);})}>Tải thêm tài khoản</button>}</>)}
    </section>
    {editingWord!==undefined&&<WordEditor word={editingWord} close={closeWord} saved={afterSave}/>}
    {editingTopic!==undefined&&<TopicEditor topic={editingTopic} close={closeTopic} saved={afterSave}/>}
  </>;
}

function WordEditor({word,close,saved}:{word:Word|null;close:()=>void;saved:()=>Promise<void>}){
  const {topics}=useApp();const [english,setEnglish]=useState(word?.word||''),[ipa,setIpa]=useState(word?.ipa||'');
  const [meanings,setMeanings]=useState<Meaning[]>(word?.meanings.map(m=>({...m}))||[{meaning_vi:''}]),[examples,setExamples]=useState<Example[]>(word?.examples.map(e=>({...e}))||[]),[selected,setSelected]=useState<number[]>(word?.topics.map(t=>t.topic_id)||[]),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const submit=async(e:React.FormEvent)=>{
    e.preventDefault();if(busy)return;setBusy(true);setError('');
    try{await api(word?`admin/vocabularies/${word.vocabulary_id}`:'admin/vocabularies',{method:word?'PUT':'POST',body:JSON.stringify({word:english.trim(),ipa:ipa.trim(),topic_ids:selected,meanings,examples})});await saved();close();}
    catch(e){setError((e as Error).message);}finally{setBusy(false);}
  };
  return <Modal title={word?`Chỉnh sửa “${word.word}”`:'Thêm một từ mới'} close={()=>{if(!busy)close();}} wide><ErrorNotice message={error}/><form className="editor-form" onSubmit={submit}><div className="form-two-col"><label>Từ tiếng Anh<input required maxLength={100} value={english} onChange={e=>setEnglish(e.target.value)}/></label><label>Phiên âm IPA<input maxLength={100} value={ipa} onChange={e=>setIpa(e.target.value)} placeholder="Có thể để trống"/></label></div>
    <div className="section-heading"><h3>Nghĩa tiếng Việt</h3><button type="button" className="button small secondary" onClick={()=>setMeanings(m=>[...m,{meaning_vi:''}])}><Plus size={15}/>Thêm nghĩa</button></div>
    {meanings.map((m,i)=><div className="editor-sense" key={m.meaning_id??`new-${i}`}><label>Nghĩa {i+1}<textarea aria-label={`Nghĩa ${i+1}`} required maxLength={2000} value={m.meaning_vi} onChange={e=>setMeanings(rows=>rows.map((v,j)=>j===i?{...v,meaning_vi:e.target.value}:v))}/></label>{m.definition_en&&<label>Giải nghĩa tiếng Anh<input maxLength={2000} value={m.definition_en} onChange={e=>setMeanings(rows=>rows.map((v,j)=>j===i?{...v,definition_en:e.target.value}:v))}/></label>}<button type="button" className="icon-button danger" disabled={meanings.length<=1} aria-label={`Bỏ nghĩa ${i+1}`} onClick={()=>setMeanings(rows=>rows.filter((_,j)=>j!==i))}><Trash2 size={17}/></button></div>)}
    <div className="section-heading"><h3>Câu ví dụ</h3><button type="button" className="button small secondary" onClick={()=>setExamples(e=>[...e,{sentence_en:'',sentence_vi:''}])}><Plus size={15}/>Thêm ví dụ</button></div>
    {examples.map((ex,i)=><div className="editor-example" key={ex.example_id??`new-${i}`}><label>Câu tiếng Anh<input required maxLength={2000} value={ex.sentence_en} onChange={e=>setExamples(rows=>rows.map((v,j)=>j===i?{...v,sentence_en:e.target.value}:v))}/></label><label>Bản dịch tiếng Việt<input maxLength={2000} value={ex.sentence_vi||''} onChange={e=>setExamples(rows=>rows.map((v,j)=>j===i?{...v,sentence_vi:e.target.value}:v))}/></label><button type="button" className="button small secondary" onClick={()=>setExamples(rows=>rows.filter((_,j)=>j!==i))}>Bỏ ví dụ này</button></div>)}
    <h3>Chủ đề</h3><div className="topic-checkboxes">{topics.map(t=><label key={t.topic_id}><input type="checkbox" checked={selected.includes(t.topic_id)} onChange={e=>setSelected(a=>e.target.checked?[...a,t.topic_id]:a.filter(v=>v!==t.topic_id))}/>{t.symbol} {t.name}</label>)}</div>
    <button className="button primary full" disabled={busy}>{busy?<LoaderCircle size={18} className="spin"/>:<Check size={18}/>}Lưu nội dung từ vựng</button>
    </form></Modal>;
}
function TopicEditor({topic,close,saved}:{topic:Topic|null;close:()=>void;saved:()=>Promise<void>}){
  const [name,setName]=useState(topic?.name||''),[slug,setSlug]=useState(topic?.slug||''),[symbol,setSymbol]=useState(topic?.symbol||'📚'),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [paid,setPaid]=useState(topic?.is_paid===true),[price,setPrice]=useState(topic?.price_vnd?String(topic.price_vnd):'');
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api(topic?`admin/topics/${topic.topic_id}`:'admin/topics',{
        method:topic?'PUT':'POST', body:JSON.stringify({name,slug,symbol,is_paid:paid,price_vnd:paid?Number(price):0}),
      });
      await saved();
      close();
    } catch(e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <Modal title={topic?'Chỉnh sửa chủ đề':'Thêm chủ đề học tập'} close={()=>{if(!busy)close();}}>
    <ErrorNotice message={error}/>
    <form onSubmit={submit}>
      <label>Tên chủ đề<input required maxLength={100} value={name} onChange={e=>setName(e.target.value)}/></label>
      <label>Mã chủ đề<input required pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={50} value={slug} placeholder="vi-du-chu-de" onChange={e=>setSlug(e.target.value)}/><small className="muted">Chữ thường không dấu, có thể nối bằng dấu gạch ngang.</small></label>
      <label>Biểu tượng<input required maxLength={20} value={symbol} onChange={e=>setSymbol(e.target.value)}/></label>
      <label>Quyền truy cập<select value={String(paid)} onChange={e=>setPaid(e.target.value==='true')}><option value="false">Miễn phí</option><option value="true">VIP · Trả phí</option></select></label>
      {paid&&<label>Giá (VNĐ)<input type="number" required min={minTopicPrice} max={maxTopicPrice} step={1} value={price} onChange={e=>setPrice(e.target.value)}/></label>}
      <button className="button primary full" disabled={busy}>{busy?<LoaderCircle className="spin" size={18}/>:<Check size={18}/>}Lưu chủ đề</button>
    </form>
  </Modal>;
}

function RevenuePanel() {
  const [days,setDays]=useState(30),[report,setReport]=useState<RevenueReport|null>(null),[error,setError]=useState('');
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const value = await api<RevenueReport>(`admin/payments/revenue?days=${days}`, {signal: controller.signal});
        if (!controller.signal.aborted) { setReport(value); setError(''); }
      } catch (err) {
        if (!controller.signal.aborted) setError((err as Error).message);
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(refreshWhenVisible, 5000);
      }
    }
    function refreshWhenVisible() {
      if (document.hidden) timer = setTimeout(refreshWhenVisible, 5000);
      else void load();
    }
    setReport(null);setError('');
    void load();
    return()=>{controller.abort();clearTimeout(timer);};
  },[days,retry]);
  return <>
    <div className="section-heading"><h2>Doanh thu VNPay Sandbox</h2><select value={days} onChange={e=>setDays(Number(e.target.value))} aria-label="Khoảng thời gian doanh thu">
      {[7,30,90].map(value=><option key={value} value={value}>{value} ngày</option>)}
    </select></div>
    <ErrorNotice message={error} retry={()=>setRetry(value=>value+1)}/>
    {!report&&!error&&<Loading/>}
    {report&&<>
      <div className="section-heading"><strong>{formatVnd(report.total_revenue_vnd)}</strong><span className="tag">{report.paid_orders} đơn đã thanh toán</span></div>
      <h3>Theo chủ đề</h3>
      {report.topics.length?<div className="admin-table-wrap"><table><thead><tr><th>Chủ đề</th><th>Đơn đã thanh toán</th><th>Doanh thu</th></tr></thead>
        <tbody>{report.topics.map(item=><tr key={item.topic_id}><td>{item.topic_name}</td><td>{item.paid_orders}</td><td>{formatVnd(item.revenue_vnd)}</td></tr>)}</tbody></table></div>:<p>Chưa có giao dịch đã thanh toán trong kỳ.</p>}
      <details><summary>Theo ngày · Giờ Việt Nam</summary>
        <div className="admin-table-wrap"><table><thead><tr><th>Ngày</th><th>Đơn đã thanh toán</th><th>Doanh thu</th></tr></thead>
        <tbody>{report.daily.map(day=><tr key={day.date}><td>{day.date}</td><td>{day.paid_orders}</td><td>{formatVnd(day.revenue_vnd)}</td></tr>)}</tbody></table></div>
      </details>
    </>}
  </>;
}
