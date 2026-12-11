'use client';

import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {Camera, Upload, ScanLine, LoaderCircle, ImagePlus, X, Play, Pause, Heart, Trophy, RotateCcw, Keyboard, Check, Volume2, History} from 'lucide-react';
import {api,meaning,ApiError} from '@/lib/api';
import type {Detection,DetectionResult,Game} from '@/lib/types';
import {LetterShotLayer, useLetterShots} from './letter-shots';
import {DefensePage} from './defense';
import {AudioButton,Empty,ErrorNotice,Loading,PageHeading,useApp} from './shared';

type RecognitionEntry = {
  id: string;
  detectedAt: string;
  vocabulary: Detection['vocabulary'];
  confidence: number;
};

function readRecognitionHistory(key: string): RecognitionEntry[] {
  const entries = JSON.parse(localStorage.getItem(key) ?? '[]');
  return Array.isArray(entries) ? entries : [];
}

export function RecognitionPage(){
  const {words,detail,user}=useApp();
  const [live,setLive]=useState(true);
  const historyKey = user ? `lenslearn:recognition-history:${user.user_id}` : null;
  const [showHistory, setShowHistory] = useState(false);
  const [history, setHistory] = useState<RecognitionEntry[]>([]);
  const [historyError, setHistoryError] = useState('');
  const [file,setFile]=useState<File|null>(null),[preview,setPreview]=useState(''),[result,setResult]=useState<DetectionResult|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[camera,setCamera]=useState(false),[confidence,setConfidence]=useState(60);
  const cameraGeneration=useRef(0);
  const stream=useRef<MediaStream|null>(null),video=useRef<HTMLVideoElement>(null),fileInput=useRef<HTMLInputElement>(null);
  const stopCamera=useCallback(()=>{cameraGeneration.current++;setResult(null);stream.current?.getTracks().forEach(t=>t.stop());stream.current=null;setCamera(false);},[]);
  useEffect(()=>()=>{cameraGeneration.current++;stream.current?.getTracks().forEach(t=>t.stop());},[]);
  useEffect(()=>{if(camera&&video.current&&stream.current){video.current.srcObject=stream.current;void video.current.play();}},[camera]);
  useEffect(() => {
    if (!camera || !live) return;
    let stopped = false;
    const generation = cameraGeneration.current;
    let timer: ReturnType<typeof setTimeout>;
    const controller = new AbortController();
    const scan = async () => {
      try {
        const v = video.current;
        if (!document.hidden && v && v.readyState >= 2 && v.videoWidth) {
          const scale = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight));
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(v.videoWidth * scale);
          canvas.height = Math.round(v.videoHeight * scale);
          canvas.getContext('2d')?.drawImage(v, 0, 0, canvas.width, canvas.height);
          const blob = await new Promise<Blob|null>(resolve => canvas.toBlob(resolve, 'image/jpeg', .75));
          if (blob && !stopped) {
            const form = new FormData();
            form.append('file', blob, 'frame.jpg');
            const response = await api<DetectionResult>(`ai/detect/realtime?conf=${confidence/100}`,
              {method: 'POST', body: form, signal: controller.signal});
            if (!stopped && generation === cameraGeneration.current) { setResult(response); setError(''); }
          }
        }
      } catch (e) {
        if (!stopped) { setError((e as Error).message); setLive(false); }
      } finally {
        if (!stopped) timer = setTimeout(() => void scan(), 300);
      }
    };
    void scan();
    return () => { stopped = true; controller.abort(); clearTimeout(timer); };
  }, [camera, live, confidence]);
  useEffect(()=>{if(!file){setPreview('');return;}const url=URL.createObjectURL(file);setPreview(url);return()=>URL.revokeObjectURL(url);},[file]);
  const select=(f:File|undefined)=>{
    if(!f)return;if(!f.type.startsWith('image/')){setError('Hãy chọn một file ảnh.');return;}
    if(f.size>10*1024*1024){setError('Ảnh cần nhỏ hơn 10 MB.');return;}
    stopCamera();setFile(f);setResult(null);setError('');
  };
  const openCamera=async()=>{
    setError('');
    const generation=++cameraGeneration.current;
    try{if(!navigator.mediaDevices?.getUserMedia)throw new Error('Camera cần HTTPS hoặc địa chỉ localhost và trình duyệt hỗ trợ.');const acquired=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'},audio:false});if(generation!==cameraGeneration.current){acquired.getTracks().forEach(t=>t.stop());return;}stream.current=acquired;setLive(true);setCamera(true);setResult(null);}
    catch(e){setError((e as Error).name==='NotAllowedError'?'Bạn chưa cấp quyền camera. Có thể chọn ảnh từ thiết bị để tiếp tục.':(e as Error).message);}
  };
  const capture=async()=>{
    const v=video.current;if(!v?.videoWidth)return;
    const canvas=document.createElement('canvas');canvas.width=v.videoWidth;canvas.height=v.videoHeight;canvas.getContext('2d')?.drawImage(v,0,0);
    canvas.toBlob(blob=>{if(blob)select(new File([blob],'lenslearn-camera.jpg',{type:'image/jpeg'}));},'image/jpeg',.9);
  };
  const detect=async()=>{
    if(!file||busy)return;setBusy(true);setError('');setResult(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const response = await api<DetectionResult>(`ai/detect/realtime?conf=${confidence/100}`, {method:'POST',body:form});
      setResult(response);
      if (historyKey && response.detections.length) {
        const detectedAt = new Date().toISOString();
        const unique = new Map<string, Detection>();
        for (const detection of response.detections) {
          const key = detection.vocabulary.word.trim().toLowerCase();
          if ((unique.get(key)?.confidence ?? -1) < detection.confidence) unique.set(key, detection);
        }
        const entries = [...unique.values()].map(({vocabulary, confidence}, index) => ({
          id: `${detectedAt}:${index}`, detectedAt, vocabulary, confidence,
        }));
        try {
          const updated = [...entries, ...readRecognitionHistory(historyKey)].slice(0, 50);
          localStorage.setItem(historyKey, JSON.stringify(updated));
          setHistory(updated);
          setHistoryError('');
        } catch {
          setHistoryError('Trình duyệt không lưu được lịch sử lần nhận diện này.');
        }
      }
    }
    catch(e){setError((e as Error).message);}finally{setBusy(false);}
  };
  const toggleHistory = () => {
    if (!showHistory && historyKey) {
      try { setHistory(readRecognitionHistory(historyKey)); }
      catch { setHistoryError('Trình duyệt không đọc được lịch sử nhận diện.'); }
    }
    setShowHistory(!showHistory);
  };
  return <><PageHeading eyebrow="SEE IT. LEARN IT." title="Thế giới là lớp học của bạn" description="Chụp hoặc chọn một hình ảnh. Khám phá những từ tiếng Anh ngay quanh mình." action={
    <button type="button" className="button secondary" aria-expanded={showHistory} aria-controls="recognition-history" onClick={toggleHistory}>
      <History size={18}/>{showHistory ? 'Ẩn lịch sử nhận diện' : 'Lịch sử nhận diện'}
    </button>
  }/>
    <section id="recognition-history" className="panel image-workspace" style={{marginBottom:24}} hidden={!showHistory}>
      <div className="section-heading"><h2>Lịch sử nhận diện</h2>{historyKey && <span className="count-pill">{history.length} lượt gặp từ</span>}</div>
      {historyKey ? <>
        <p className="muted">Tối đa 50 kết quả gần nhất trên trình duyệt này.</p>
        <ErrorNotice message={historyError}/>
        {history.length ? <div className="detection-list" style={{maxHeight:480,overflowY:'auto'}} tabIndex={0} aria-label="Các từ đã nhận diện">{history.map(entry => {
          const word = words.find(item => item.vocabulary_id === entry.vocabulary.vocabulary_id);
          return <article className="detection-card" key={entry.id}>
            <div className="detection-card-heading">
              <time className="muted" dateTime={entry.detectedAt}>{new Date(entry.detectedAt).toLocaleString('vi-VN')}</time>
              <AudioButton text={entry.vocabulary.word}/>
            </div>
            <h3>{entry.vocabulary.word}</h3>
            <p>{[entry.vocabulary.ipa, entry.vocabulary.meaning_vi].filter(Boolean).join(' · ') || 'Chưa có nghĩa trong kho'}</p>
            <small className="muted">Độ tin cậy {Math.round(entry.confidence * 100)}%</small>
            {word && <button type="button" className="button small secondary full" onClick={()=>detail(word)}>Xem từ & lưu vào bộ sưu tập</button>}
          </article>;
        })}</div> : <Empty title="Chưa có từ đã nhận diện" description="Chọn hoặc chụp ảnh rồi bấm Khám phá từ trong ảnh để bắt đầu."/>}
      </> : <Empty title="Đăng nhập để lưu lịch sử" description="Các từ bạn nhận diện sau khi đăng nhập sẽ xuất hiện ở đây."
        action={<Link className="button primary" href="/dang-nhap">Đăng nhập</Link>}/>}
    </section>
    <div className="recognition-grid"><section className="panel image-workspace"><div className="section-heading"><h2>Một hình ảnh, nhiều khám phá</h2><span className="tag"><ScanLine size={15}/>Nhận diện vật thể</span></div>
      <div className={`image-dropzone ${preview||camera?'has-image':''}`} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();if(!busy)select(e.dataTransfer.files[0]);}}>
        {camera?<div className="detection-image" style={{width:'100%',position:'relative'}}><video ref={video} playsInline muted style={{display:'block',width:'100%',height:'auto',maxHeight:'none'}}/>{result?.detections.map((d,i)=><div key={i} className="detection-box" style={{left:`${d.box.x1/result.image_width*100}%`,top:`${d.box.y1/result.image_height*100}%`,width:`${(d.box.x2-d.box.x1)/result.image_width*100}%`,height:`${(d.box.y2-d.box.y1)/result.image_height*100}%`}}><span>{d.vocabulary.word} {Math.round(d.confidence*100)}%</span></div>)}</div>:preview?<div className="detection-image"><img src={preview} alt="Ảnh bạn chọn để học từ vựng"/>{result?.detections.map((d,i)=><div key={i} className="detection-box" style={{left:`${d.box.x1/result.image_width*100}%`,top:`${d.box.y1/result.image_height*100}%`,width:`${(d.box.x2-d.box.x1)/result.image_width*100}%`,height:`${(d.box.y2-d.box.y1)/result.image_height*100}%`}}><span>{d.vocabulary.word} {Math.round(d.confidence*100)}%</span></div>)}</div>:<><div className="scan-frame"><ImagePlus size={52}/><span/></div><h3>Bắt đầu từ một điều quen thuộc</h3><p>Kéo thả ảnh vào đây hoặc chọn từ thiết bị.<br/>Ảnh rõ nét giúp nhận diện tốt hơn.</p><span className="muted">Ảnh JPG, PNG hoặc WebP · Tối đa 10 MB</span></>}
      </div>
      <input ref={fileInput} type="file" accept="image/*" className="sr-only" aria-label="Chọn ảnh nhận diện" onChange={e=>select(e.target.files?.[0])}/>
      <div className="image-actions">{camera?<><button className="button secondary" onClick={()=>{setLive(v=>!v);setResult(null);}}>{live?'Dừng nhận diện liên tục':'Bật nhận diện liên tục'}</button><button className="button primary" onClick={()=>void capture()}><Camera size={18}/>Chụp ảnh này</button><button className="button secondary" onClick={stopCamera}><X size={18}/>Tắt camera</button></>:<><button className="button secondary" disabled={busy} onClick={()=>void openCamera()}><Camera size={18}/>Mở camera</button><button className="button secondary" disabled={busy} onClick={()=>fileInput.current?.click()}><Upload size={18}/>Chọn ảnh</button></>}</div>
      <label className="confidence-label">Độ tin cậy tối thiểu <strong>{confidence}%</strong><input type="range" min={20} max={90} step={5} disabled={busy} value={confidence} onChange={e=>setConfidence(Number(e.target.value))}/></label>
      <ErrorNotice message={error} retry={file?()=>void detect():undefined}/><button className="button primary full" disabled={!file||busy||camera} onClick={()=>void detect()}>{busy?<LoaderCircle size={19} className="spin"/>:<ScanLine size={19}/>} {busy?'Đang khám phá hình ảnh…':'Khám phá từ trong ảnh'}</button><p className="image-privacy">Ảnh được gửi đến máy chủ để nhận diện. Khi đăng nhập, web lưu thông tin các từ tìm thấy trên trình duyệt này.</p>
    </section><section className="panel recognition-results"><div className="section-heading"><h2>Những từ bạn tìm thấy</h2>{result&&<span className="count-pill">{result.count} vật thể</span>}</div>
      {busy?<Loading text="Đang tìm những điều thú vị trong ảnh…"/>:result?.detections.length?<div className="detection-list">{result.detections.map((d,i)=>{const word=words.find(w=>w.vocabulary_id===d.vocabulary.vocabulary_id);return <div className="detection-card" key={i}><div className="detection-card-heading"><span className="detected-tag">{Math.round(d.confidence*100)}% phù hợp</span><AudioButton text={d.vocabulary.word}/></div><h3>{d.vocabulary.word}</h3><p>{d.vocabulary.meaning_vi||'Chưa có nghĩa trong kho'}</p>{word?<button className="button small secondary full" onClick={()=>detail(word)}>Xem từ & lưu vào bộ sưu tập</button>:<small className="muted">Nhãn nhận diện: {d.label}</small>}</div>;})}</div>:<Empty title={result?'Chưa tìm thấy vật thể phù hợp':'Mỗi bức ảnh là một bài học'} description={result?'Thử ảnh rõ hơn hoặc giảm ngưỡng tin cậy.':'Kết quả nhận diện sẽ xuất hiện tại đây. Bạn có thể nghe phát âm và khám phá từng từ.'}/>}
      <div className="photo-tip"><span>✦</span><div><strong>Mẹo nhỏ cho bạn</strong><p>Chọn đồ vật rõ ràng, đủ ánh sáng và ít bị che khuất để nhận diện tốt hơn.</p></div></div>
    </section></div></>;
}

type Outcome={vocabulary_id:number;outcome:'SOLVED'|'MISSED';answer?:string};
export function GamePage(){
  const [selected,setSelected]=useState('shooter');
  return <><div className="admin-tabs" role="group" aria-label="Chọn trò chơi">
    <button className={`chip ${selected==='shooter'?'selected':''}`} onClick={()=>setSelected('shooter')}>Bắn chữ</button>
    <button className={`chip ${selected==='defense'?'selected':''}`} onClick={()=>setSelected('defense')}>Phòng tuyến từ vựng</button>
  </div>{selected==='defense'?<DefensePage/>:<ShooterPage/>}</>;
}
function ShooterPage(){
  const shots=useLetterShots();
  const arena=useRef<HTMLElement>(null);
  const {user,topics,refreshPrivate}=useApp();
  const [game,setGame]=useState<Game|null>(null),[source,setSource]=useState('RANDOM'),[topic,setTopic]=useState(''),[results,setResults]=useState<Outcome[]>([]),[input,setInput]=useState(''),[elapsed,setElapsed]=useState(0),[paused,setPaused]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[restoring,setRestoring]=useState(true);
  const startKey=useRef<string|null>(null),resultsRef=useRef<Outcome[]>([]),gameRef=useRef<Game|null>(null),resolved=useRef(false),inputRef=useRef<HTMLInputElement>(null);
  const storeKey=`lenslearn-shooter-${user?.user_id}`;const duration=15000;
  useEffect(()=>{resultsRef.current=results;gameRef.current=game;},[results,game]);
  useEffect(()=>{
    let alive=true;
    const restore=async()=>{
      try{const s=JSON.parse(localStorage.getItem(storeKey)||'null');if(s?.run_id){const g=await api<Game>(`games/word-shooter/${s.run_id}`);if(alive&&!g.completed){setGame(g);gameRef.current=g;if(g.round.round_id===s.round_id&&g.round.status==='PLAYING'){setResults(s.results||[]);resultsRef.current=s.results||[];setElapsed(Math.min(s.elapsed||0,duration));setInput(s.input||'');setPaused(true);}}else localStorage.removeItem(storeKey);}}
      catch(e){if(alive)setError((e as Error).message);}finally{if(alive)setRestoring(false);}
    };void restore();return()=>{alive=false;};
  },[storeKey]);
  useEffect(()=>{
    if(!game)return;
    if(game.completed){localStorage.removeItem(storeKey);return;}
    localStorage.setItem(storeKey,JSON.stringify({run_id:game.run_id,round_id:game.round.round_id,results,elapsed,input}));
  },[game,results,elapsed,input,storeKey]);
  const misses=results.filter(r=>r.outcome==='MISSED').length;
  const roundDone=!!game&&(results.length>=game.round.words.length||misses>=4);
  const target=game?.round.words[results.length];
  const resolve=useCallback((outcome:'SOLVED'|'MISSED', expectedWordId?: number)=>{
    const g=gameRef.current;const word=g?.round.words[resultsRef.current.length];
    if(!word||resolved.current||(expectedWordId!==undefined&&word.vocabulary_id!==expectedWordId))return;resolved.current=true;
    const next=[...resultsRef.current,{vocabulary_id:word.vocabulary_id,outcome,...(outcome==='SOLVED'?{answer:word.word}: {})}];
    resultsRef.current=next;setResults(next);setInput('');setElapsed(0);
  },[]);
  useLayoutEffect(()=>{
    resolved.current=false;
    if(game?.round.status==='PLAYING'&&!paused&&!busy) inputRef.current?.focus();
  },[game?.round.round_id,results.length,paused,busy,game?.round.status]);
  const changeInput=(value: string, composing: boolean)=>{
    if(target&&value!==input&&value.length>=input.length){
      let commonPrefix=0;
      while(commonPrefix<input.length&&input[commonPrefix]===value[commonPrefix]) commonPrefix++;
      const offset=Math.max(commonPrefix,value.length-12);
      const added=value.slice(offset);
      const card=arena.current?.querySelector('.falling-word');
      for(let i=0;i<added.length;i++){
        const prefix=value.slice(0,offset+i+1).toLowerCase();
        shots.shoot(added[i],inputRef.current,card??null,target.word.toLowerCase().startsWith(prefix),
          prefix.trim()===target.word.toLowerCase());
      }
    }
    setInput(value);
    if(!composing&&target&&value.trim().toLowerCase()===target.word.toLowerCase()) {
      resolve('SOLVED',target.vocabulary_id);
    }
  };
  useEffect(()=>{
    if(!game||game.round.status!=='PLAYING'||roundDone||paused||busy)return;
    const timer=setInterval(()=>setElapsed(e=>Math.min(e+100,duration)),100);
    return()=>clearInterval(timer);
  },[game,roundDone,paused,busy,results.length]);
  useEffect(()=>{if(elapsed>=duration&&!paused)resolve('MISSED');},[elapsed,paused,resolve]);
  useEffect(()=>{const change=()=>{if(document.hidden)setPaused(true);};document.addEventListener('visibilitychange',change);return()=>document.removeEventListener('visibilitychange',change);},[]);
  const start=async()=>{
    if(busy)return;setBusy(true);setError('');const key=startKey.current??crypto.randomUUID();startKey.current=key;
    try{const g=await api<Game>('games/word-shooter',{method:'POST',body:JSON.stringify({client_session_id:key,source,...(source==='TOPIC'?{topic_id:Number(topic)}:{})})});setGame(g);gameRef.current=g;setResults([]);resultsRef.current=[];setElapsed(0);setInput('');setPaused(false);startKey.current=null;}
    catch(e){if(e instanceof ApiError&&e.status<500)startKey.current=null;setError((e as Error).message);}finally{setBusy(false);}
  };
  const finish=async()=>{
    if(!game||busy)return;setBusy(true);setError('');
    try{const g=await api<Game>(`games/word-shooter/${game.run_id}/rounds/${game.round.round_id}/finish`,{method:'POST',body:JSON.stringify({results})});setGame(g);await refreshPrivate();}
    catch(e){setError((e as Error).message);}finally{setBusy(false);}
  };
  const next=async()=>{
    if(!game||busy)return;setBusy(true);setError('');
    try{const g=await api<Game>(`games/word-shooter/${game.run_id}/rounds/${game.round.round_id}/next`,{method:'POST'});setGame(g);gameRef.current=g;setResults([]);resultsRef.current=[];setElapsed(0);setInput('');setPaused(false);}
    catch(e){setError((e as Error).message);}finally{setBusy(false);}
  };
  if(restoring)return <Loading text="Đang khôi phục màn chơi…"/>;
  return <><PageHeading eyebrow="PLAY. TYPE. REMEMBER." title="Bắn chữ — chạm tới từ mới" description="Gõ đúng từ trước khi nó chạm đáy. Mỗi từ là một cơ hội ghi nhớ." action={game&&game.round.status==='PLAYING'&&!roundDone?<button className="button secondary" onClick={()=>setPaused(p=>!p)}>{paused?<Play size={18}/>:<Pause size={18}/>} {paused?'Tiếp tục':'Tạm dừng'}</button>:undefined}/>
    <ErrorNotice message={error}/>
    {!game?<section className="panel game-intro"><div className="game-intro-art"><Keyboard size={64}/><span>Aa</span></div><h2>Một bàn phím. Một thử thách mới.</h2><p>Gõ chính xác từ đang rơi. Từ trả lời đúng và kết quả màn chơi được lưu vào tiến độ học của bạn.</p><div className="game-setup"><label>Nguồn từ<select value={source} disabled={busy||!!startKey.current} onChange={e=>setSource(e.target.value)}><option value="RANDOM">Ngẫu nhiên theo trình độ</option><option value="TOPIC">Theo chủ đề</option><option value="SAVED">Từ đã lưu</option><option value="DIFFICULT">Từ hay sai</option><option value="REVIEW">Ôn tập cá nhân</option></select></label>{source==='TOPIC'&&<label>Chủ đề<select value={topic} disabled={busy||!!startKey.current} onChange={e=>setTopic(e.target.value)}><option value="">Chọn một chủ đề</option>{topics.map(t=><option value={t.topic_id} key={t.topic_id}>{t.symbol} {t.name}</option>)}</select></label>}</div><button className="button primary" disabled={busy||(source==='TOPIC'&&!topic)} onClick={()=>void start()}>{busy?<LoaderCircle className="spin" size={18}/>:<Play size={18}/>}Bắt đầu chơi</button><small className="muted">20 từ mỗi màn · 4 lần bỏ lỡ kết thúc màn · Có thể tạm dừng</small></section>
    :game.completed?<div className="completion panel"><div className="completion-icon"><Trophy size={48}/></div><h1>Hoàn thành chặng chơi!</h1><div className="quiz-result-score">{game.total_score}<span>điểm</span></div><p>Mỗi từ đã gõ là một bước tiến mới.</p><div className="completion-actions"><button className="button primary" onClick={()=>{setGame(null);localStorage.removeItem(storeKey);}}>Chọn chặng mới</button><Link href="/tien-do" className="button secondary">Xem tiến độ</Link></div></div>
    :game.round.status!=='PLAYING'?<div className="completion panel"><div className="completion-icon">{game.round.status==='PASSED'?<Trophy size={48}/>:<RotateCcw size={48}/>}</div><h1>{game.round.status==='PASSED'?'Màn chơi hoàn thành!':'Cùng thử lại nhé!'}</h1><div className="quiz-result-score">{game.round.score}<span>điểm</span></div><p>{game.round.correct_count} từ đúng · {game.round.missed_count} từ bỏ lỡ · Combo cao nhất {game.round.max_combo}</p><button className="button primary" disabled={busy} onClick={()=>void next()}>{busy?<LoaderCircle className="spin" size={18}/>:<Play size={18}/>} {game.round.status==='PASSED'?'Tiếp tục chặng chơi':'Chơi lại màn này'}</button></div>
    :<section ref={arena} className="game-arena"><div className="game-hud"><span>MÀN <strong>{game.round.stage}</strong></span><span>{results.length} / {game.round.words.length} từ</span><span className="game-lives" aria-label={`Còn ${4-misses} lượt bỏ lỡ`}>{[0,1,2,3].map(i=><Heart key={i} size={20} fill={i<4-misses?'currentColor':'none'} className={i<4-misses?'':'lost'}/>)}</span></div>
      <div className="falling-field">{roundDone?<div className="game-round-ready"><Check size={44}/><h2>{misses>=4?'Màn chơi đã dừng':'Bạn đã đi hết bộ từ!'}</h2><p>Gửi kết quả để lưu điểm và tiến độ.</p><button className="button primary" disabled={busy} onClick={()=>void finish()}>{busy?<LoaderCircle className="spin" size={18}/>:<Trophy size={18}/>}Lưu kết quả màn chơi</button></div>:paused?<div className="game-pause-overlay"><Pause size={42}/><h2>Dừng một chút, nhớ lâu hơn.</h2><button className="button primary" onClick={()=>{setPaused(false);setTimeout(()=>inputRef.current?.focus(),0);}}>Tiếp tục chơi</button></div>:target?<div className="falling-word" style={{top:`${8+elapsed/duration*62}%`}}><strong>{target.word}</strong><span>{meaning(target)}</span></div>:null}<div className="ground-line"/><span className="field-hint">Gõ từ tiếng Anh trước khi chạm vạch</span></div>
      <LetterShotLayer layer={shots.layer}/>
      <div className="game-input-row"><Keyboard size={23}/><input key={`${game.round.round_id}:${target?.vocabulary_id ?? "done"}`} ref={inputRef} autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} aria-label="Gõ từ đang rơi" placeholder="Gõ từ đang rơi…" disabled={paused||busy||roundDone} value={input} onChange={e=>changeInput(e.currentTarget.value,(e.nativeEvent as InputEvent).isComposing===true)} onCompositionEnd={e=>changeInput(e.currentTarget.value,false)}/><span className={input&&target&&!target.word.toLowerCase().startsWith(input.toLowerCase())?'typing-error':''}>{input&&target&&!target.word.toLowerCase().startsWith(input.toLowerCase())?'Kiểm tra lại chữ vừa gõ':'Gõ đúng để ghi điểm'}</span></div>
    </section>}
  </>;
}
