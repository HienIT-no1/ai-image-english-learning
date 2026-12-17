'use client';

import {Suspense, useCallback, useEffect, useMemo, useRef, useState} from 'react';
import Link from 'next/link';
import {usePathname, useRouter} from 'next/navigation';
import {LayoutDashboard, BookOpen, Layers, Sparkles, ChartNoAxesCombined, Camera, Gamepad2, UserRound, ShieldCheck, Bell, Search, Menu, X, LogOut, ChevronDown, CheckCircle2, AlertCircle, Flame, Compass} from 'lucide-react';
import {api, ApiError} from '@/lib/api';
import type {Collection, Learning, Profile, Topic, Word} from '@/lib/types';
import {topicLocked} from '@/lib/payments';
import {AppContext, ErrorNotice, Loading, RequireLogin, WordDetail} from './shared';
import {HomePage, VocabularyPage, TopicsPage} from './vocabulary';
import {AuthPage, ProfilePage, ProgressPage, NotificationsPage} from './account';
import {PracticePage, FlashcardPage, QuizPage} from './practice';
import {RecognitionPage, GamePage} from './explore';
import {AdminPage} from './admin';

const navigation=[
  {href:'/',label:'Tổng quan',icon:LayoutDashboard},
  {href:'/tu-vung',label:'Kho từ vựng',icon:BookOpen},
  {href:'/chu-de',label:'Khám phá chủ đề',icon:Compass},
  {href:'/luyen-tap',label:'Luyện tập',icon:Layers},
  {href:'/nhan-dien',label:'Học qua hình ảnh',icon:Camera},
  {href:'/tro-choi',label:'Trò chơi',icon:Gamepad2},
  {href:'/tien-do',label:'Tiến độ học tập',icon:ChartNoAxesCombined},
];
export default function LensLearnApp() {
  const router=useRouter(),pathname=usePathname();
  const [words,setWords]=useState<Word[]>([]),[topics,setTopics]=useState<Topic[]>([]);
  const [user,setUser]=useState<Profile|null>(null),[collection,setCollection]=useState<Collection|null>(null),[learning,setLearning]=useState<Learning|null>(null);
  const [loading,setLoading]=useState(true),[loadError,setLoadError]=useState(''),[privateError,setPrivateError]=useState('');
  const [saving,setSaving]=useState<number|null>(null),[selected,setSelected]=useState<Word|null>(null);
  const [toast,setToast]=useState<{message:string;type:string}|null>(null),[menu,setMenu]=useState(false);
  const generation=useRef(0),savingRef=useRef(false);const userRef=useRef<Profile|null>(null);
  const notify=useCallback((message:string,type='success')=>setToast({message,type}),[]);
  useEffect(()=>{if(!toast)return;const t=setTimeout(()=>setToast(null),5000);return()=>clearTimeout(t);},[toast]);
  const refreshPrivate=useCallback(async()=>{
    const ticket=generation.current;
    if(!userRef.current)return;
    const results=await Promise.allSettled([api<Collection>('collections/me'),api<Learning>('learning/me')]);
    if(ticket!==generation.current)return;
    const [c,l]=results;const errors=[];
    if(c.status==='fulfilled')setCollection(c.value);else errors.push(c.reason.message);
    if(l.status==='fulfilled')setLearning(l.value);else errors.push(l.reason.message);
    setPrivateError(errors.join(' '));
  },[]);
  const refresh=useCallback(async()=>{
    const ticket=++generation.current;setLoading(true);setLoadError('');setPrivateError('');
    const [catalog,groups,session]=await Promise.allSettled([
      api<Word[]>('vocabularies'),api<Topic[]>('topics'),api<Profile>('auth/session'),
    ]);
    if(ticket!==generation.current)return;
    const errors=[];
    if(catalog.status==='fulfilled')setWords(catalog.value);else errors.push(catalog.reason.message);
    if(groups.status==='fulfilled')setTopics(groups.value);else errors.push(groups.reason.message);
    if(session.status==='fulfilled'){
      setUser(session.value);userRef.current=session.value;
    }else if(session.reason instanceof ApiError&&session.reason.status===401){
      setUser(null);userRef.current=null;setCollection(null);setLearning(null);
    }else errors.push(session.reason.message);
    setLoadError([...new Set(errors)].join(' '));setLoading(false);
    if(session.status==='fulfilled')await refreshPrivate();
  },[refreshPrivate]);
  const inVocabulary = pathname === '/tu-vung';
  useEffect(() => {
    void refresh();
    if (inVocabulary) {
      const revalidate = () => { if (!document.hidden) void refresh(); };
      document.addEventListener('visibilitychange', revalidate);
      return () => { document.removeEventListener('visibilitychange', revalidate); generation.current++; };
    }
    return () => { generation.current++; };
  }, [inVocabulary, refresh]);
  useEffect(()=>{
    const expire=()=>{
      if(!userRef.current)return;
      userRef.current=null;setUser(null);setCollection(null);setLearning(null);setWords([]);setTopics([]);setSelected(null);
      notify('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.','error');void refresh();
    };
    window.addEventListener('session-expired',expire);return()=>window.removeEventListener('session-expired',expire);
  },[notify,refresh]);
  useEffect(()=>{setMenu(false);setSelected(null);window.speechSynthesis?.cancel();},[pathname]);
  const saveWord=useCallback(async(word:{vocabulary_id:number;word:string}, imageId?:number|null)=>{
    if(!user){notify('Đăng nhập để lưu từ vào bộ sưu tập.','error');router.push('/dang-nhap');return;}
    if(savingRef.current)return;savingRef.current=true;setSaving(word.vocabulary_id);
    const ticket=generation.current;
    const existing=collection?.words.find(w=>w.vocabulary_id===word.vocabulary_id);
    const attachOnly=!!existing&&imageId!=null&&existing.image_id!==imageId;
    const remove=!!existing&&!attachOnly;
    const query=!remove&&imageId!=null?`?image_id=${imageId}`:'';
    try{
      const c=await api<Collection>(`collections/me/words/${word.vocabulary_id}${query}`,{method:remove?'DELETE':'PUT'});
      if(ticket!==generation.current)return;
      setCollection(c);
      notify(remove?'Đã bỏ lưu từ.':attachOnly?`Đã gắn ảnh này cho “${word.word}”.`:`Đã lưu “${word.word}” vào bộ sưu tập.`);
      await refreshPrivate();
    }catch(e){if(ticket===generation.current)notify((e as Error).message,'error');}
    finally{savingRef.current=false;setSaving(null);}
  },[user,collection,notify,router,refreshPrivate]);
  const logout=async()=>{
    try{await api('auth/logout',{method:'POST'});userRef.current=null;setUser(null);setCollection(null);setLearning(null);setWords([]);setTopics([]);setSelected(null);router.push('/');notify('Đã đăng xuất. Tiến độ vẫn được lưu trên tài khoản.');await refresh();}
    catch(e){notify((e as Error).message,'error');}
  };
  const closeDetail=useCallback(()=>setSelected(null),[]);
  const catalogWords = useMemo(() => {
    if (loadError) return [];
    const accessible = new Set(topics.filter(topic => !topicLocked(topic)).map(topic => topic.topic_id));
    return words.flatMap(word => {
      const visibleTopics = word.topics.filter(topic => accessible.has(topic.topic_id));
      return visibleTopics.length ? [{...word, topics: visibleTopics}] : [];
    });
  }, [loadError, topics, words]);
  const detailWord = selected && inVocabulary
    ? (loading ? undefined : catalogWords.find(word => word.vocabulary_id === selected.vocabulary_id))
    : selected;
  const active=pathname==='/flashcard'||pathname==='/quiz'?'/luyen-tap':pathname;
  const currentLabel=navigation.find(n=>n.href===active)?.label||({'/ho-so':'Hồ sơ cá nhân','/quan-tri':'Quản trị','/dang-nhap':'Chào mừng trở lại','/dang-ky':'Bắt đầu hành trình','/thong-bao':'Thông báo'} as Record<string,string>)[pathname]||'LensLearn';
  const authPage=pathname==='/dang-nhap'||pathname==='/dang-ky';
  return <AppContext.Provider value={{words,topics,user,collection,learning,loading,loadError,privateError,refresh,refreshPrivate,saveWord,saving,notify,detail:setSelected}}>
    <div className="app-shell" data-ready={loading?'loading':'ready'}>
      {menu&&<button className="sidebar-shade" aria-label="Đóng menu" onClick={()=>setMenu(false)}/>}
      <aside className={`sidebar ${menu?'is-open':''}`}>
        <Link href="/" className="brand"><span className="brand-mark"><BookOpen size={23}/><span/></span><span>Lens<span>Learn</span><small>SEE IT. LEARN IT.</small></span></Link>
        <div className="nav-caption">KHÔNG GIAN HỌC TẬP</div>
        <nav aria-label="Điều hướng chính">{navigation.map(n=><Link key={n.href} href={n.href} className={`nav-item ${active===n.href?'active':''}`} aria-current={active===n.href?'page':undefined}><n.icon size={20}/><span>{n.label}</span>{n.href==='/tu-vung'&&!loading&&catalogWords.length>0&&<small>{catalogWords.length}</small>}</Link>)}</nav>
        <div className="sidebar-bottom"><div className="sidebar-note"><Sparkles size={20}/><strong>Mỗi ngày, một bước tiến.</strong><p>Chỉ vài phút luyện tập cũng tạo nên khác biệt.</p><Link href="/luyen-tap">Bắt đầu học hôm nay</Link></div>
          {user?.role==='ADMIN'&&<Link className={`nav-item ${pathname==='/quan-tri'?'active':''}`} href="/quan-tri"><ShieldCheck size={19}/>Quản trị hệ thống</Link>}
          <Link className={`nav-item ${pathname==='/ho-so'?'active':''}`} href={user?'/ho-so':'/dang-nhap'}><UserRound size={19}/>{user?'Hồ sơ & cài đặt':'Đăng nhập tài khoản'}</Link>
          <div className="sidebar-footer"><span className="tiny-orbit"/>LensLearn · Web</div>
        </div>
      </aside>
      <div className="workspace">
        <header className="topbar"><div className="topbar-left"><button className="icon-button mobile-menu" aria-label="Mở menu" onClick={()=>setMenu(!menu)}>{menu?<X/>:<Menu/>}</button><span className="breadcrumb">Không gian của bạn <span>/</span> <strong>{currentLabel}</strong></span></div>
          <div className="topbar-actions"><Link href="/tu-vung" className="icon-button search-shortcut" aria-label="Mở trang tìm từ"><Search size={20}/></Link>
            {user&&<Link href="/thong-bao" className="icon-button" aria-label="Thông báo"><Bell size={20}/></Link>}
            {user?<><Link className="user-menu" href="/ho-so"><span className="avatar">{(user.full_name||user.username).slice(0,1).toUpperCase()}</span><span><strong>{user.full_name||user.username}</strong><small>{user.cefr_level||'Người học'} · {user.role==='ADMIN'?'Quản trị viên':'Tài khoản học tập'}</small></span><ChevronDown size={15}/></Link><button className="icon-button logout" onClick={()=>void logout()} aria-label="Đăng xuất"><LogOut size={18}/></button></>:<Link className="button small secondary" href="/dang-nhap">Đăng nhập</Link>}
          </div>
        </header>
        <main id="main-content" className={`main-content ${authPage?'auth-content':''}`}>
          {loadError&&<ErrorNotice message={loadError} retry={()=>void refresh()}/>}
          {privateError&&<ErrorNotice message={privateError} retry={()=>void refreshPrivate()}/>}
          {pathname==='/'&&<HomePage/>}
          {inVocabulary&&<Suspense fallback={<Loading/>}><VocabularyPage key={user?.user_id ?? 'guest'} words={catalogWords}/></Suspense>}
          {pathname==='/chu-de'&&<Suspense fallback={<Loading/>}><TopicsPage key={user?.user_id ?? 'guest'}/></Suspense>}
          {pathname==='/luyen-tap'&&<PracticePage/>}
          {pathname==='/flashcard'&&<RequireLogin><FlashcardPage key={user?.user_id}/></RequireLogin>}
          {pathname==='/quiz'&&<RequireLogin><QuizPage key={user?.user_id}/></RequireLogin>}
          {pathname==='/tien-do'&&<RequireLogin><ProgressPage/></RequireLogin>}
          {pathname==='/ho-so'&&<RequireLogin><ProfilePage key={user?.user_id}/></RequireLogin>}
          {pathname==='/nhan-dien'&&<RecognitionPage key={user?.user_id ?? 'guest'}/>}
          {pathname==='/tro-choi'&&<RequireLogin><GamePage key={user?.user_id}/></RequireLogin>}
          {pathname==='/quan-tri'&&<RequireLogin><AdminPage/></RequireLogin>}
          {pathname==='/thong-bao'&&<RequireLogin><NotificationsPage/></RequireLogin>}
          {authPage&&<AuthPage register={pathname==='/dang-ky'}/>}
        </main><footer className="page-footer"><span>LensLearn</span> · Biến thế giới quanh bạn thành bài học. · <Link href="/nguon-du-lieu">Nguồn dữ liệu</Link></footer>
      </div>
    </div>
    {detailWord&&<WordDetail word={detailWord} close={closeDetail}/>}
    {toast&&<div className={`toast ${toast.type}`} role={toast.type==='error'?'alert':'status'}>{toast.type==='error'?<AlertCircle size={20}/>:<CheckCircle2 size={20}/>}<span>{toast.message}</span><button aria-label="Đóng thông báo" onClick={()=>setToast(null)}><X size={16}/></button></div>}
  </AppContext.Provider>;
}
