'use client';

import {useEffect,useMemo,useState} from 'react';
import Link from 'next/link';
import {useSearchParams} from 'next/navigation';
import {Search, Bookmark, BookOpen, Flame, Target, Layers, Headphones, Camera, Sparkles, ChevronLeft, ChevronRight, Check, Compass, SlidersHorizontal, X} from 'lucide-react';
import {normalize,meaning} from '@/lib/api';
import {orderReference,topicLocked} from '@/lib/payments';
import type {Word} from '@/lib/types';
import {AudioButton,Empty,Loading,PageHeading,ProgressRing,SaveButton,useApp,WordRow} from './shared';
import {TopicBadge,TopicPayment} from './topic-payment';

function WordOrbit() {
  return <div className="word-orbit" aria-hidden="true"><div className="orbit orbit-one"/><div className="orbit orbit-two"/><div className="orbit-planet"><BookOpen size={54}/><span className="planet-spark">✦</span></div><span className="orbit-word ow-one">Hello! <span>👋</span></span><span className="orbit-word ow-two">Khám phá <span>✦</span></span><span className="orbit-word ow-three">Aa</span><span className="orbit-dot od-one"/><span className="orbit-dot od-two"/></div>;
}
export function HomePage(){
  const {user,words,topics,collection,learning,loading,detail}=useApp();
  const todayWord=words.length?words[Math.floor(Date.now()/86400000)%words.length]:null;
  const regularTopics=topics.filter(t=>!t.slug.startsWith('toeic-listening-test'));
  const preview=regularTopics.slice(0,4);
  const percent=learning?learning.today_count/Math.max(1,learning.daily_goal)*100:0;
  return <div className="home-page">
    <div className="welcome-line"><div><span className="eyebrow">MỘT NGÀY MỚI, MỘT KHÁM PHÁ MỚI</span><h1>{user?`Chào ${user.full_name||user.username}!`:'Chào bạn, cùng khám phá nhé!'} <span className="wave">✦</span></h1><p>Sẵn sàng thêm một chút tiếng Anh vào ngày của bạn?</p></div><span className="date-pill">{new Intl.DateTimeFormat('vi-VN',{day:'numeric',month:'long',timeZone:'Asia/Ho_Chi_Minh'}).format(new Date())}</span></div>
    <section className="hero"><div className="hero-copy"><span className="hero-kicker"><span/>THẾ GIỚI LÀ LỚP HỌC CỦA BẠN</span><h2>Nhìn điều quen thuộc.<br/>Học thêm <em>điều mới.</em></h2><p>Từ một hình ảnh đến một từ vựng. Khám phá, ghi nhớ và tự tin sử dụng tiếng Anh mỗi ngày.</p><div className="hero-actions"><Link href="/nhan-dien" className="button white"><Camera size={19}/>Khám phá bằng ảnh</Link><Link href="/tu-vung" className="hero-link">Khám phá kho từ</Link></div></div><WordOrbit/></section>
    <div className="stats-grid">
      <div className="stat-card"><div className="stat-icon purple"><BookOpen size={22}/></div><div><span>Kho từ vựng</span><strong>{loading?'…':words.length.toLocaleString('vi-VN')}<small>từ & cụm từ</small></strong></div></div>
      <div className="stat-card"><div className="stat-icon blue"><Bookmark size={22}/></div><div><span>Từ đã lưu</span><strong>{user?collection?.words.length??'—':'—'}<small>{user?'trong bộ sưu tập':'đăng nhập để lưu'}</small></strong></div></div>
      <div className="stat-card"><div className="stat-icon green"><Check size={22}/></div><div><span>Từ đã nắm vững</span><strong>{user?learning?.mastered_count??'—':'—'}<small>{user?'tiếp tục phát huy':'học theo nhịp của bạn'}</small></strong></div></div>
      <div className="stat-card"><div className="stat-icon orange"><Flame size={22}/></div><div><span>Chuỗi ngày học</span><strong>{user?learning?.current_streak??'—':'—'}<small>{user?'ngày liên tiếp':'bắt đầu ngay hôm nay'}</small></strong></div></div>
    </div>
    <div className="home-middle"><section className="panel practice-panel"><div className="section-heading"><div><h2>Một chút luyện tập hôm nay</h2><p>Chọn cách học mà bạn yêu thích.</p></div><Link className="text-link" href="/luyen-tap">Xem tất cả</Link></div>
      <div className="practice-grid"><Link href="/flashcard" className="practice-card flash"><span className="practice-art"><Layers size={35}/><span>Aa</span></span><div><h3>Lật thẻ, nhớ lâu</h3><p>Ôn lại những từ đã lưu với Flashcard.</p></div><span className="mini-label">FLASHCARD</span></Link><Link href="/quiz" className="practice-card quiz"><span className="practice-art"><Headphones size={37}/><span>?</span></span><div><h3>Thử thách bản thân</h3><p>Nghe, chọn và điền từ cùng Quiz.</p></div><span className="mini-label">QUIZ</span></Link></div>
    </section><section className="panel goal-panel"><div className="section-heading"><h2>Mục tiêu mỗi ngày</h2><Target size={19} className="muted"/></div><div className="goal-content"><ProgressRing value={percent}/><div><strong>{user?(learning?.today_count??0):0}<span> / {user?(learning?.daily_goal??user.daily_goal):10} lượt</span></strong><p>{percent>=100?'Bạn đã hoàn thành mục tiêu!':'Từng bước nhỏ tạo nên tiến bộ lớn.'}</p></div></div><Link className="button secondary full" href={user?'/luyen-tap':'/dang-nhap'}>{user?'Tiếp tục học':'Bắt đầu hành trình'}</Link></section></div>
    <div className="home-bottom"><section className="panel"><div className="section-heading"><div><h2>Khám phá theo chủ đề</h2><p>Những điều gần gũi, những từ mới thú vị.</p></div><Link className="text-link" href="/chu-de">Tất cả chủ đề</Link></div>{loading?<Loading/>:<div className="topic-preview-grid">{preview.map((t,i)=><Link className={`topic-preview tone-${i}`} key={t.topic_id} href={`/tu-vung?topic=${t.topic_id}`}><span>{t.symbol}</span><h3>{t.name}</h3><small>{t.is_paid && 'VIP · '}{t.vocabulary_count??words.filter(w=>w.topics.some(a=>a.topic_id===t.topic_id)).length} từ vựng</small></Link>)}</div>}</section>
    <section className="panel daily-word"><div className="section-heading"><span className="eyebrow">TỪ VỰNG HÔM NAY</span><Sparkles size={18}/></div>{todayWord?<><div className="daily-word-heading"><h2>{todayWord.word}</h2><AudioButton text={todayWord.word}/></div><span className="ipa">{todayWord.ipa||todayWord.part_of_speech||'English vocabulary'}</span><p>{meaning(todayWord)}</p>{todayWord.examples[0]&&<blockquote>{todayWord.examples[0].sentence_en}</blockquote>}<button className="button secondary full" onClick={()=>detail(todayWord)}>Khám phá từ này</button></>:<p className="muted">{loading?'Đang chọn một từ cho bạn…':'Kết nối kho từ để khám phá.'}</p>}</section></div>
    {!user&&<div className="join-banner"><div><strong>Học ở đâu, tiến độ cũng theo bạn.</strong><p>Dùng chung tài khoản với app Android để đồng bộ bộ sưu tập và hành trình học.</p></div><Link className="button primary" href="/dang-ky">Tạo tài khoản miễn phí</Link></div>}
  </div>;
}

export function VocabularyPage({words}:{words:Word[]}){
  const {topics,collection,loading,loadError,user}=useApp();
  const params=useSearchParams(),initialTopic=params.get('topic')||'all',initialSaved=params.get('saved')==='1';
  const [query,setQuery]=useState(''),[topic,setTopic]=useState(initialTopic),[savedOnly,setSavedOnly]=useState(initialSaved),[page,setPage]=useState(1),[sort,setSort]=useState('source');
  useEffect(()=>{setTopic(initialTopic);setSavedOnly(initialSaved);},[initialTopic,initialSaved]);
  const saved=useMemo(()=>{
    const visibleIds = new Set(words.map(word => word.vocabulary_id));
    return new Set(collection?.words.map(word => word.vocabulary_id).filter(id => visibleIds.has(id)));
  },[collection,words]);
  const selectedTopic=topics.find(t=>String(t.topic_id)===topic);
  const locked=selectedTopic && topicLocked(selectedTopic);
  const matches=useMemo(()=>{
    if(locked)return [];
    const filtered=words.filter(w=>(topic==='all'||w.topics.some(t=>String(t.topic_id)===topic))&&(!savedOnly||saved.has(w.vocabulary_id))&&(!query||normalize(w.word).includes(normalize(query))||w.meanings.some(m=>normalize(m.meaning_vi).includes(normalize(query)))));
    if(sort==='az')filtered.sort((a,b)=>a.word.localeCompare(b.word));
    return filtered;
  },[words,topic,savedOnly,saved,query,sort,locked]);
  useEffect(()=>setPage(1),[query,topic,savedOnly,sort]);
  const pageSize=24,totalPages=Math.max(1,Math.ceil(matches.length/pageSize));
  return <><PageHeading eyebrow="WORD EXPLORER" title="Kho từ vựng của bạn" description="Tìm một từ. Hiểu một ý nghĩa. Mở thêm một góc nhìn." action={<span className="count-pill"><BookOpen size={18}/>{words.length} từ & cụm từ</span>}/>
    <section className="panel catalog"><div className="catalog-toolbar"><label className="search-field"><Search size={20}/><input aria-label="Tìm từ vựng" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Tìm từ tiếng Anh hoặc nghĩa tiếng Việt…"/>{query&&<button className="icon-button" aria-label="Xóa tìm kiếm" onClick={()=>setQuery('')}><X size={16}/></button>}</label><label className="select-field"><SlidersHorizontal size={17}/><select aria-label="Sắp xếp từ vựng" value={sort} onChange={e=>setSort(e.target.value)}><option value="source">Thứ tự trong kho</option><option value="az">Tên từ A–Z</option></select></label></div>
      <div className="catalog-filters"><button className={`chip ${!savedOnly?'selected':''}`} onClick={()=>setSavedOnly(false)}>Tất cả từ</button><button className={`chip ${savedOnly?'selected':''}`} onClick={()=>setSavedOnly(true)}><Bookmark size={15}/>Đã lưu <span>{saved.size}</span></button><div className="filter-divider"/><select aria-label="Lọc chủ đề" value={topic} onChange={e=>setTopic(e.target.value)}><option value="all">Tất cả chủ đề</option>{topics.map(t=><option key={t.topic_id} value={t.topic_id}>{t.symbol} {t.name}{t.is_paid?' · VIP':''}</option>)}</select>{!locked&&<span className="result-count">{matches.length} kết quả</span>}</div>
      {locked && selectedTopic ? <TopicPayment key={`${user?.user_id ?? 'guest'}-${selectedTopic.topic_id}`} topic={selectedTopic}/> :
      loading?<Loading/>:matches.length?<><div className="word-table-heading"><span>TỪ VỰNG</span><span>NGHĨA TIẾNG VIỆT</span><span>CHỦ ĐỀ</span></div><div className="word-list">{matches.slice((page-1)*pageSize,page*pageSize).map(w=><WordRow word={w} key={w.vocabulary_id}/>)}</div><div className="pagination"><span>Hiển thị {(page-1)*pageSize+1}–{Math.min(page*pageSize,matches.length)} / {matches.length} từ</span><div><button aria-label="Trang trước" className="icon-button" disabled={page<=1} onClick={()=>setPage(p=>p-1)}><ChevronLeft size={19}/></button><span>Trang {page} / {totalPages}</span><button aria-label="Trang sau" className="icon-button" disabled={page>=totalPages} onClick={()=>setPage(p=>p+1)}><ChevronRight size={19}/></button></div></div></>:<Empty title={savedOnly?'Bộ sưu tập đang chờ bạn':'Chưa tìm thấy từ phù hợp'} description={loadError?'Hãy thử kết nối lại máy chủ.':savedOnly?'Bấm biểu tượng đánh dấu cạnh một từ để lưu vào đây.':'Thử từ khóa khác hoặc bỏ bộ lọc chủ đề.'} action={<button className="button secondary" onClick={()=>{setQuery('');setTopic('all');setSavedOnly(false);}}>Xem toàn bộ kho từ</button>}/>}
    </section></>;
}
export function TopicsPage(){
  const {topics,words,loading}=useApp();const [query,setQuery]=useState('');
  const value=useSearchParams().get('payment_order');
  const returnRef=value&&orderReference.test(value)?value:undefined;
  const filtered=topics.filter(t=>normalize(t.name).includes(normalize(query)));
  return <><PageHeading eyebrow="EXPLORE YOUR WORLD" title="Mỗi chủ đề, một thế giới" description="Bắt đầu từ điều bạn quan tâm. Xây vốn từ theo cách tự nhiên nhất."/>
    <TopicPayment key={returnRef ?? 'latest-order'} returnRef={returnRef}/>
    <label className="search-field topic-search"><Search size={20}/><input aria-label="Tìm chủ đề" placeholder="Tìm chủ đề bạn muốn khám phá…" value={query} onChange={e=>setQuery(e.target.value)}/></label>
    {loading?<Loading/>:<div className="topics-grid">{filtered.map((t,i)=><Link href={`/tu-vung?topic=${t.topic_id}`} key={t.topic_id} className={`topic-card tone-${i%4}`}><div className="topic-card-symbol">{t.symbol}</div><span className="topic-card-caption">{t.slug.startsWith('toeic')?'TOEIC LISTENING':'EVERYDAY ENGLISH'}</span><h2>{t.name}</h2><p>{t.vocabulary_count??words.filter(w=>w.topics.some(a=>a.topic_id===t.topic_id)).length} từ & cụm từ để khám phá</p><TopicBadge topic={t}/><span className="topic-card-link"><BookOpen size={17}/>{topicLocked(t)?'Xem giá và mở khóa':'Khám phá chủ đề'}</span></Link>)}</div>}
    {!loading&&!filtered.length&&<Empty title="Chưa tìm thấy chủ đề" description="Thử tìm bằng tên khác hoặc bỏ từ khóa."/>}
  </>;
}
