'use client';

import {useEffect,useState} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {AtSign, LockKeyhole, UserRound, Eye, EyeOff, BookOpen, Sparkles, Check, Flame, Target, Trophy, Bookmark, CalendarDays, Bell, CheckCheck, LoaderCircle} from 'lucide-react';
import {api} from '@/lib/api';
import {paymentReturnTarget} from '@/lib/payments';
import type {Notice} from '@/lib/types';
import {Empty,ErrorNotice,Loading,PageHeading,ProgressRing,useApp,useBusy} from './shared';

export function AuthPage({register}:{register:boolean}){
  const {refresh,user}=useApp(),router=useRouter();
  const [username,setUsername]=useState(''),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[visible,setVisible]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const submit=async(e:React.FormEvent)=>{
    e.preventDefault();if(busy)return;setBusy(true);setError('');
    try{
      if(register)await api('auth/register',{method:'POST',body:JSON.stringify({username,email,password})});
      await api('auth/login',{method:'POST',body:JSON.stringify({username,password})});
      const target=paymentReturnTarget(new URLSearchParams(window.location.search));
      await refresh();router.push(register?'/ho-so':target??'/');
    }catch(e){setError((e as Error).message);}finally{setBusy(false);}
  };
  if(user)return <Empty title="Bạn đã sẵn sàng học rồi!" description={`Đang đăng nhập với tài khoản ${user.username}.`} action={<Link className="button primary" href="/">Về không gian học tập</Link>}/>;
  return <div className="auth-layout"><div className="auth-story"><span className="eyebrow">LENSLEARN · SEE IT. LEARN IT.</span><h1>Thế giới rộng lớn.<br/>Bắt đầu bằng<br/><em>một từ mới.</em></h1><p>Học từ cuộc sống, ghi nhớ qua trải nghiệm và tiến bộ từng ngày cùng LensLearn.</p><div className="auth-illustration"><div className="auth-orbit"/><div className="auth-book"><BookOpen size={74}/></div><span className="floating-card fc-one">Aa <small>English</small></span><span className="floating-card fc-two"><Sparkles size={25}/> Khám phá</span></div><div className="auth-benefits"><span><Check size={17}/>Kho từ TOEIC & đời sống</span><span><Check size={17}/>Đồng bộ với Android</span><span><Check size={17}/>Luyện tập theo nhịp riêng</span></div></div>
    <section className="auth-form-panel"><div className="auth-form-title"><div className="auth-icon"><UserRound size={25}/></div><h2>{register?'Bắt đầu hành trình':'Chào mừng trở lại'}</h2><p>{register?'Tạo tài khoản và mở thế giới từ vựng của bạn.':'Tiếp tục hành trình tiếng Anh của bạn hôm nay.'}</p></div><ErrorNotice message={error}/>
      <form onSubmit={submit}><label>Tên đăng nhập<div className="input-icon"><UserRound size={18}/><input required minLength={3} maxLength={50} autoComplete="username" value={username} onChange={e=>setUsername(e.target.value)} placeholder="Nhập tên đăng nhập"/></div></label>
        {register&&<label>Email<div className="input-icon"><AtSign size={18}/><input type="email" required autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="ban@example.com"/></div></label>}
        <label>Mật khẩu<div className="input-icon"><LockKeyhole size={18}/><input required minLength={8} maxLength={128} type={visible?'text':'password'} autoComplete={register?'new-password':'current-password'} value={password} onChange={e=>setPassword(e.target.value)} placeholder="Tối thiểu 8 ký tự"/><button type="button" className="icon-button" aria-label={visible?'Ẩn mật khẩu':'Hiện mật khẩu'} onClick={()=>setVisible(!visible)}>{visible?<EyeOff size={18}/>:<Eye size={18}/>}</button></div></label>
        <button className="button primary full" disabled={busy}>{busy?<LoaderCircle className="spin" size={18}/>:null}{busy?'Đang kết nối…':register?'Tạo tài khoản':'Đăng nhập'}</button>
      </form><p className="auth-switch">{register?'Đã có tài khoản?':'Chưa có tài khoản?'} <Link href={register?'/dang-nhap':'/dang-ky'}>{register?'Đăng nhập':'Đăng ký ngay'}</Link></p><div className="auth-note">Một tài khoản cho web và Android.<br/>Từ đã lưu và tiến độ luôn theo bạn.</div>
    </section></div>;
}

export function ProfilePage(){
  const {user,refresh,notify}=useApp();
  const [name,setName]=useState(user?.full_name||''),[level,setLevel]=useState(user?.cefr_level||'A1'),[goal,setGoal]=useState(user?.daily_goal||10),[reminders,setReminders]=useState(user?.reminders_enabled||false),[time,setTime]=useState(()=>{const m=user?.reminder_minutes??1200;return`${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`;});
  const {busy,run}=useBusy();
  return <><PageHeading eyebrow="YOUR LEARNING JOURNEY" title={user?.onboarding_completed?'Hồ sơ & cài đặt':'Thiết kế hành trình của bạn'} description="Một mục tiêu vừa sức. Một thói quen nhỏ. Một phiên bản tự tin hơn."/>
    <div className="profile-grid"><section className="panel profile-card"><div className="profile-avatar">{(user?.full_name||user?.username||'L')[0].toUpperCase()}</div><h2>{user?.full_name||user?.username}</h2><p>{user?.email}</p><span className="tag">{user?.role==='ADMIN'?'Quản trị viên':'Người học LensLearn'}</span><div className="profile-divider"/><p className="muted">Hồ sơ này dùng chung trên web và ứng dụng Android.</p></section>
    <section className="panel profile-form"><h2>Thông tin học tập</h2><form onSubmit={e=>{e.preventDefault();void run(async()=>{
      const [h,m]=time.split(':').map(Number);
      await api('users/me',{method:'PATCH',body:JSON.stringify({full_name:name.trim(),cefr_level:level,daily_goal:goal,reminders_enabled:reminders,reminder_minutes:h*60+m})});
      await refresh();notify('Đã lưu hồ sơ và mục tiêu học tập.');
    });}}><label>Tên hiển thị<input required minLength={1} maxLength={100} value={name} onChange={e=>setName(e.target.value)} placeholder="Bạn muốn LensLearn gọi mình là gì?"/></label>
    <label>Trình độ hiện tại</label><div className="level-grid">{[['A1','Mới bắt đầu'],['A2','Nền tảng cơ bản'],['B1','Giao tiếp độc lập'],['B2','Tự tin mở rộng']].map(([key,label])=><button type="button" className={`level-option ${level===key?'selected':''}`} key={key} onClick={()=>setLevel(key)} aria-pressed={level===key}><strong>{key}</strong><span>{label}</span>{level===key&&<Check size={17}/>}</button>)}</div>
    <label>Mục tiêu mỗi ngày <span className="muted">(lượt luyện tập)</span><input required type="number" min={1} max={200} value={goal} onChange={e=>setGoal(Number(e.target.value))}/></label>
    <div className="setting-row"><div><strong>Nhắc học mỗi ngày</strong><p>Thông báo học tập được lưu theo tài khoản.</p></div><input className="toggle" aria-label="Bật nhắc học" type="checkbox" checked={reminders} onChange={e=>setReminders(e.target.checked)}/></div>
    {reminders&&<label>Giờ nhắc học<input required type="time" value={time} onChange={e=>setTime(e.target.value)}/><small className="muted">Theo giờ Việt Nam. Xem nhắc học trong mục Thông báo.</small></label>}
    <button className="button primary" disabled={busy}>{busy?<LoaderCircle className="spin" size={18}/>:<Check size={18}/>}Lưu thay đổi</button></form></section></div>
  </>;
}

export function ProgressPage(){
  const {learning,words,loading,refreshPrivate}=useApp();
  if(!learning)return loading?<Loading/>:<Empty title="Chưa tải được tiến độ" description="Kết nối lại để xem hành trình học tập của bạn." action={<button className="button primary" onClick={()=>void refreshPrivate()}>Tải lại</button>}/>;
  const accuracy=learning.quiz_total?Math.round(learning.quiz_correct/learning.quiz_total*100):null;
  const max=Math.max(...learning.days.map(d=>d.count),1);
  const progress=learning.progress.filter(p=>p.review_count>0).sort((a,b)=>b.review_count-a.review_count).slice(0,8);
  return <><PageHeading eyebrow="SMALL STEPS, REAL PROGRESS" title="Nhìn lại những bước tiến" description="Mỗi lượt học đều có ý nghĩa. Đây là hành trình của riêng bạn."/>
    <div className="stats-grid"><div className="stat-card"><div className="stat-icon orange"><Flame/></div><div><span>Chuỗi học hiện tại</span><strong>{learning.current_streak}<small>ngày liên tiếp</small></strong></div></div><div className="stat-card"><div className="stat-icon green"><Trophy/></div><div><span>Đã nắm vững</span><strong>{learning.mastered_count}<small>từ vựng</small></strong></div></div><div className="stat-card"><div className="stat-icon purple"><LayersIcon/></div><div><span>Tổng lượt luyện tập</span><strong>{learning.review_count}<small>lượt đã ghi nhận</small></strong></div></div><div className="stat-card"><div className="stat-icon blue"><Target/></div><div><span>Độ chính xác Quiz</span><strong>{accuracy===null?'—':`${accuracy}%`}<small>{learning.quiz_runs} bài hoàn thành</small></strong></div></div></div>
    <div className="progress-grid"><section className="panel"><div className="section-heading"><div><h2>Nhịp học của bạn</h2><p>Số lượt luyện tập trong các ngày gần đây.</p></div><CalendarDays size={21} className="muted"/></div><div className="study-chart">{learning.days.map(d=><div className="chart-column" key={d.date}><span>{d.count}</span><div className="chart-track"><div style={{height:`${Math.max(d.count/max*100,d.count?6:0)}%`}}/></div><small>{new Intl.DateTimeFormat('vi-VN',{weekday:'short',timeZone:'Asia/Ho_Chi_Minh'}).format(new Date(d.date+'T12:00:00+07:00'))}</small><small>{d.date.slice(8)}/{d.date.slice(5,7)}</small></div>)}</div></section>
    <section className="panel goal-panel"><h2>Mục tiêu hôm nay</h2><div className="goal-centered"><ProgressRing value={learning.today_count/Math.max(1,learning.daily_goal)*100}/><strong>{learning.today_count} / {learning.daily_goal} lượt</strong><p>{learning.today_count>=learning.daily_goal?'Hoàn thành rồi! Bạn đang làm rất tốt.':'Thêm một chút nữa, bạn sẽ đến đích.'}</p></div><Link className="button primary full" href="/luyen-tap">Luyện tập ngay</Link></section></div>
    <div className="progress-grid"><section className="panel"><div className="section-heading"><h2>Những từ bạn đang luyện</h2><Link href="/tu-vung?saved=1" className="text-link">Bộ sưu tập</Link></div>{progress.length?<div className="progress-word-list">{progress.map(p=>{const w=words.find(w=>w.vocabulary_id===p.vocabulary_id);return <div key={p.vocabulary_id}><span><strong>{w?.word||`Từ #${p.vocabulary_id}`}</strong><small>{p.review_count} lượt luyện tập</small></span><span className={`tag ${p.status==='MASTERED'?'success':''}`}>{p.status==='MASTERED'?'Đã nắm vững':'Đang học'}</span></div>;})}</div>:<Empty title="Bước tiến đầu tiên đang chờ" description="Luyện Flashcard hoặc hoàn thành một câu Quiz để bắt đầu ghi nhận tiến độ."/>}</section>
    <section className="panel review-summary"><h2>Đến lúc ôn tập</h2><div className="big-number">{learning.due_count}<span>từ đến hạn ôn</span></div><p>Ôn lại đúng lúc giúp bạn ghi nhớ lâu hơn.</p><Link className="button secondary full" href="/flashcard?source=due">Ôn các từ đến hạn</Link><div className="review-meta"><span><Bookmark size={16}/>{learning.saved_count} từ đã lưu</span><span><Flame size={16}/>Kỷ lục {learning.longest_streak} ngày</span></div></section></div>
  </>;
}
function LayersIcon(){return <BookOpen/>;}

export function NotificationsPage(){
  const [items,setItems]=useState<Notice[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState('');const {busy,run}=useBusy();
  const load=async()=>{setLoading(true);try{const r=await api<{items:Notice[]}>('notifications?limit=100');setItems(r.items);setError('');}catch(e){setError((e as Error).message);}finally{setLoading(false);}};
  useEffect(()=>{void load();},[]);
  return <><PageHeading eyebrow="A GENTLE REMINDER" title="Thông báo của bạn" description="Một lời nhắc nhỏ để giữ nhịp học mỗi ngày." action={<button className="button secondary" disabled={busy||!items.some(n=>!n.read_at)} onClick={()=>void run(async()=>{await api('notifications/read-all',{method:'POST'});await load();})}><CheckCheck size={18}/>Đánh dấu đã đọc</button>}/><ErrorNotice message={error} retry={()=>void load()}/>
    <section className="panel">{loading?<Loading/>:items.length?<div className="notifications-list">{items.map(n=><button key={n.notification_id} className={`notification-item ${!n.read_at?'unread':''}`} disabled={busy} onClick={()=>void run(async()=>{if(!n.read_at){await api(`notifications/${n.notification_id}/read`,{method:'POST'});await load();}})}><span className="stat-icon purple"><Bell size={21}/></span><div><strong>{n.title}</strong><p>{n.body}</p><small>{new Date(n.created_at).toLocaleString('vi-VN')}</small></div>{!n.read_at&&<span className="unread-dot"/>}</button>)}</div>:<Empty title="Mọi thứ đã được cập nhật" description="Các thông báo và nhắc học của bạn sẽ xuất hiện tại đây." action={<Link href="/ho-so" className="button secondary">Cài đặt nhắc học</Link>}/>}</section></>;
}
