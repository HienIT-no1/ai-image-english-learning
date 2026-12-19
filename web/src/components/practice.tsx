'use client';

import {useCallback,useEffect,useRef,useState} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {Layers, Headphones, SpellCheck, ListChecks, Sparkles, RotateCcw, Check, X, Trophy, Volume2, LoaderCircle, Bookmark, Clock3, Mic, Square} from 'lucide-react';
import {api,meaning,needsTopicPurchase,speak} from '@/lib/api';
import {
  MAX_PRONUNCIATION_ATTEMPTS,
  collectMissedWords,
  evaluatePronunciation,
  recordPronunciationAttempt,
  submissionAnswer,
  type PronunciationResult,
} from '@/lib/pronunciation';
import type {Learning,Quiz,QuizFeedback,QuizType,Word} from '@/lib/types';
import {AudioButton,Empty,ErrorNotice,Loading,PageHeading,safeImageUrl,useApp} from './shared';

type QuizHistoryEntry = {
  attempt_id: number; quiz_type: QuizType; total_questions: number; correct_answers: number;
  answered_count: number; finished_at: string; completed: boolean;
};
type QuizHistoryData = {items: QuizHistoryEntry[]; has_more: boolean};

type QuizUiMode = QuizType | 'PRONUNCIATION';
type BrowserSpeechRecognition = {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: {error?: string}) => void) | null;
  onresult: ((event: {results: ArrayLike<ArrayLike<{transcript?: string}> & {isFinal?: boolean}>}) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

const quizModes:{type:QuizUiMode;apiType:QuizType;label:string;description:string;icon:typeof Layers}[]=[
  {type:'MIXED',apiType:'MIXED',label:'Thử thách tổng hợp',description:'Đa dạng cách hỏi, củng cố cả nghe và ghi nhớ.',icon:Sparkles},
  {type:'IMAGE_TO_WORD',apiType:'IMAGE_TO_WORD',label:'Từ nghĩa đến từ',description:'Đọc nghĩa tiếng Việt và chọn từ tiếng Anh.',icon:ListChecks},
  {type:'WORD_TO_IMAGE',apiType:'WORD_TO_IMAGE',label:'Hiểu đúng ý nghĩa',description:'Chọn nghĩa phù hợp với từ được đưa ra.',icon:Layers},
  {type:'LISTENING',apiType:'LISTENING',label:'Lắng nghe & ghi nhớ',description:'Nghe phát âm và nhận ra từ chính xác.',icon:Headphones},
  {type:'FILL_BLANK',apiType:'FILL_BLANK',label:'Viết để nhớ lâu',description:'Đọc nghĩa và tự viết từ tiếng Anh.',icon:SpellCheck},
  {type:'PRONUNCIATION',apiType:'FILL_BLANK',label:'Luyện phát âm',description:'Đọc to từ tiếng Anh để kiểm tra phát âm.',icon:Mic},
];
export function PracticePage(){
  const {collection,learning}=useApp();
  return <><PageHeading eyebrow="PRACTICE MAKES PROGRESS" title="Học theo cách của bạn" description="Lật một thẻ, trả lời một câu. Mỗi lần luyện tập là một bước tiến."/>
    <div className="practice-feature-grid"><Link href="/flashcard" className="practice-feature green-feature"><Layers size={42}/><span className="eyebrow">FLASHCARD</span><h2>Lật thẻ. Ghi nhớ.<br/>Tự tin hơn.</h2><p>Ôn {collection?.words.length??0} từ trong bộ sưu tập. Tự đánh giá để hệ thống lên lịch ôn phù hợp.</p><span className="button white">Bắt đầu Flashcard</span></Link><Link href="/flashcard?source=due" className="practice-feature purple-feature"><Clock3 size={42}/><span className="eyebrow">ĐÚNG LÚC, ĐÚNG TỪ</span><h2>Ôn lại hôm nay,<br/>nhớ lâu ngày mai.</h2><p>{learning?.due_count??0} từ đến hạn ôn. Dành vài phút củng cố những điều bạn đã học.</p><span className="button white">Ôn từ đến hạn</span></Link></div>
    <div className="section-heading section-spaced"><h2>Chọn một thử thách Quiz</h2><Link href="/quiz?history=1" className="button secondary">Lịch sử Quiz</Link></div>
    <div className="quiz-modes">{quizModes.map((m,i)=><Link className={`panel quiz-mode tone-${i%4}`} href={`/quiz?type=${m.type}`} key={m.type}><span className="stat-icon purple"><m.icon size={26}/></span><h3>{m.label}</h3><p>{m.description}</p><span className="text-link">Bắt đầu luyện tập</span></Link>)}</div>
  </>;
}

function QuizMistakes({quiz}: {quiz: Quiz}) {
  const mistakes = quiz.answers.filter(answer => !answer.is_correct);
  const count = quiz.completed ? quiz.total_questions : quiz.answered_count;
  return <section className="panel quiz-question"><h2>Từ trả lời sai</h2>
    {mistakes.length === 0 ? <p>{count === quiz.correct_answers ? 'Bạn không có câu trả lời sai.' : 'Không có chi tiết câu sai để hiển thị.'}</p> : <ul>{mistakes.map(answer =>
      <li key={answer.question_id}><strong>{answer.word.word}</strong> · {meaning(answer.word)}
        <p>Đáp án đúng · {answer.correct_answer}</p><AudioButton text={answer.word.word}/></li>)}</ul>}
  </section>;
}

function QuizHistory({back}: {back: () => void}) {
  const [offset,setOffset] = useState(0), [selected,setSelected] = useState<number|null>(null);
  const [page,setPage] = useState<QuizHistoryData|null>(null), [quiz,setQuiz] = useState<Quiz|null>(null);
  const [error,setError] = useState(''), [retry,setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError(''); setQuiz(null); setPage(null);
    const options = {signal: controller.signal};
    const request = selected === null
      ? api<QuizHistoryData>(`quizzes/history?offset=${offset}&limit=20`,options).then(setPage)
      : api<Quiz>(`quizzes/${selected}`,options).then(setQuiz);
    void request.catch((error: Error) => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [offset,selected,retry]);
  return <><PageHeading eyebrow="QUIZ" title="Lịch sử Quiz" description="" action={<button className="button secondary" onClick={selected === null ? back : () => setSelected(null)}>{selected === null ? 'Quay lại Quiz' : 'Về lịch sử'}</button>}/>
    <ErrorNotice message={error} retry={()=>setRetry(value=>value+1)}/>
    {!page&&!quiz&&!error&&<Loading/>}
    {quiz&&<><p>{quiz.completed ? 'Hoàn thành' : 'Đã dừng'} · Đúng {quiz.correct_answers}/{quiz.completed ? quiz.total_questions : quiz.answered_count} câu</p><QuizMistakes quiz={quiz}/></>}
    {page&&<section className="panel quiz-question">
      {page.items.length === 0 && <p>Chưa có lượt Quiz đã hoàn thành hoặc đã dừng.</p>}
      {page.items.map(item=><div className="section-heading" key={item.attempt_id}>
        <div><strong>{quizModes.find(mode=>mode.type===item.quiz_type)?.label ?? 'Quiz'}</strong>
          <p>{new Date(item.finished_at).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})} · {item.completed ? 'Hoàn thành' : 'Đã dừng'} · Đúng {item.correct_answers}/{item.completed ? item.total_questions : item.answered_count} câu</p></div>
        <button className="button secondary" onClick={()=>setSelected(item.attempt_id)}>Xem kết quả</button>
      </div>)}
      {(offset>0||page.has_more)&&<div className="completion-actions">
        <button className="button secondary" disabled={offset===0} onClick={()=>setOffset(offset-20)}>Trang trước</button>
        <button className="button secondary" disabled={!page.has_more} onClick={()=>setOffset(offset+20)}>Trang sau</button>
      </div>}
    </section>}
  </>;
}

function FlashcardPhoto({word}:{word:Word}) {
  const url = safeImageUrl(word.image_url);
  const imgRef = useRef<HTMLImageElement|null>(null);
  const [dims, setDims] = useState<{w: number; h: number}|null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
      setDims({w: img.naturalWidth, h: img.naturalHeight});
    }
  }, [url]);

  if (!url || failed) return null;

  let boxStyle: {left: string; top: string; width: string; height: string} | null = null;
  const box = word.image_box;
  if (dims && box && box.x2 > box.x1 && box.y2 > box.y1 && box.x2 <= dims.w * 1.05 && box.y2 <= dims.h * 1.05) {
    const x1 = Math.max(0, Math.min(100, box.x1 / dims.w * 100));
    const y1 = Math.max(0, Math.min(100, box.y1 / dims.h * 100));
    const x2 = Math.max(x1, Math.min(100, box.x2 / dims.w * 100));
    const y2 = Math.max(y1, Math.min(100, box.y2 / dims.h * 100));
    if (x2 > x1 && y2 > y1) {
      boxStyle = {left: `${x1}%`, top: `${y1}%`, width: `${x2 - x1}%`, height: `${y2 - y1}%`};
    }
  }

  return <span className="flashcard-photo">
    <span className="flashcard-photo-frame">
      <img ref={imgRef} src={url} alt={`Ảnh nhận diện của ${word.word}`} referrerPolicy="no-referrer"
        onLoad={e => setDims({w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight})}
        onError={() => setFailed(true)}/>
      {boxStyle && <span className="flashcard-focus-box" style={boxStyle} aria-hidden="true"/>}
    </span>
  </span>;
}

export function FlashcardPage(){
  const {collection,user,refreshPrivate,notify}=useApp();
  const [deck,setDeck]=useState<Word[]>([]),[index,setIndex]=useState(0),[flipped,setFlipped]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[source,setSource]=useState('saved'),[loading,setLoading]=useState(true),[remembered,setRemembered]=useState(0);
  const started=useRef(false),eventKey=useRef(crypto.randomUUID()),pending=useRef<boolean|null>(null);
  useEffect(()=>{
    if(started.current)return;
    let alive=true;const due=new URLSearchParams(window.location.search).get('source')==='due';setSource(due?'due':'saved');
    if(due){api<Word[]>('learning/me/due?limit=200').then(d=>{if(alive){started.current=true;setDeck(d);setLoading(false);}}).catch(e=>{if(alive){setError(e.message);setLoading(false);}});}
    else if(collection&&!started.current){setDeck(collection.words);setLoading(false);started.current=true;}
    return()=>{alive=false;};
  },[collection]);
  const word=deck[index];
  const review=async(value:boolean)=>{
    if(busy||!word)return;const outcome=pending.current??value;pending.current=outcome;setBusy(true);setError('');
    try{
      await api<Learning>('learning/me/reviews',{method:'POST',body:JSON.stringify({vocabulary_id:word.vocabulary_id,remembered:outcome,event_key:eventKey.current})});
      await refreshPrivate();
      if(outcome)setRemembered(n=>n+1);setIndex(n=>n+1);setFlipped(false);eventKey.current=crypto.randomUUID();pending.current=null;
    }catch(e){setError((e as Error).message);}finally{setBusy(false);}
  };
  if(loading)return <Loading/>;
  if(!deck.length)return <><PageHeading eyebrow="FLASHCARD" title={source==='due'?'Bạn đang theo đúng nhịp!':'Bộ thẻ của bạn đang chờ'} description={source==='due'?'Hiện chưa có từ nào đến hạn ôn.':'Lưu những từ bạn muốn học để bắt đầu lật thẻ.'}/><ErrorNotice message={error}/><Empty title={source==='due'?'Chưa có từ đến hạn':'Chưa có thẻ để học'} description="Bạn có thể khám phá thêm từ hoặc ôn bộ sưu tập của mình." action={<Link className="button primary" href="/tu-vung">Khám phá kho từ</Link>}/></>;
  if(index>=deck.length)return <div className="completion panel"><div className="completion-icon"><Trophy size={48}/></div><div className="eyebrow">MỖI BƯỚC NHỎ ĐỀU CÓ Ý NGHĨA</div><h1>Bạn đã hoàn thành bộ thẻ!</h1><p>Đã luyện {deck.length} từ · {remembered} từ tự đánh giá đã nhớ.</p><div className="completion-actions"><button className="button primary" onClick={()=>{setIndex(0);setFlipped(false);setRemembered(0);eventKey.current=crypto.randomUUID();}}><RotateCcw size={18}/>Ôn thêm một lượt</button><Link className="button secondary" href="/tien-do">Xem tiến độ</Link></div></div>;
  return <><PageHeading eyebrow="FLIP. LEARN. REMEMBER." title="Một từ mỗi lần lật thẻ" description={source==='due'?'Bộ từ đến hạn ôn tập của bạn.':'Những từ bạn đã chọn cho hành trình của mình.'} action={<span className="count-pill">Thẻ {index+1} / {deck.length}</span>}/>
    <div className="flashcard-container"><div className="linear-progress"><span style={{width:`${index/deck.length*100}%`}}/></div>
      <button className={`flashcard ${flipped?'flipped':''}`} disabled={busy} onClick={()=>{if(!busy)setFlipped(!flipped);}} aria-label={flipped?'Xem mặt tiếng Anh':'Lật thẻ xem nghĩa'}><span className="flashcard-tag">{flipped?'Ý NGHĨA CỦA TỪ':'BẠN CÓ NHỚ TỪ NÀY?'}</span><FlashcardPhoto key={`${word.vocabulary_id}:${word.image_url??''}`} word={word}/>{!safeImageUrl(word.image_url)&&<span className="flashcard-symbol">{word.topics[0]?.symbol||'Aa'}</span>}<h2>{flipped?meaning(word):word.word}</h2><p>{flipped?(word.examples[0]?.sentence_en||'Hãy thử tự đặt một câu với từ này.'):word.ipa||word.part_of_speech||'English vocabulary'}</p>{flipped&&word.examples[0]?.sentence_vi&&<small>{word.examples[0].sentence_vi}</small>}<span className="flip-hint"><RotateCcw size={15}/>Chạm để lật thẻ</span></button>
      <div className="flashcard-audio"><AudioButton text={word.word} large/><span>Nghe phát âm</span></div>
      <ErrorNotice message={error} retry={pending.current!==null?()=>void review(pending.current!):undefined}/>
      {flipped?<div className="review-actions"><button className="button secondary" disabled={busy||pending.current!==null} onClick={()=>void review(false)}><RotateCcw size={18}/>Cần ôn lại</button><button className="button green" disabled={busy||pending.current!==null} onClick={()=>void review(true)}>{busy?<LoaderCircle className="spin" size={18}/>:<Check size={19}/>}Đã nhớ từ này</button></div>:<p className="flashcard-instruction">Nghĩ về ý nghĩa của từ, rồi lật thẻ để kiểm tra.</p>}
    </div></>;
}

export function QuizPage(){
  const {user,refresh,refreshPrivate,notify}=useApp();
  const [type,setType]=useState<QuizUiMode>('MIXED'),[activeMode,setActiveMode]=useState<QuizUiMode>('MIXED'),[count,setCount]=useState(8),[quiz,setQuiz]=useState<Quiz|null>(null),[feedback,setFeedback]=useState<QuizFeedback|null>(null),[answer,setAnswer]=useState(''),[busy,setBusy]=useState(false),[restoring,setRestoring]=useState(true),[error,setError]=useState('');
  const [pronunciationAttempts,setPronunciationAttempts]=useState(0),[autoSkipped,setAutoSkipped]=useState(false),[pronunciationResult,setPronunciationResult]=useState<PronunciationResult|null>(null);
  const pendingStart=useRef<{type:QuizUiMode;count:number;key:string}|null>(null),pendingAnswer=useRef<{question_id:string;answer:string}|null>(null);
  const storageKey=`lenslearn-quiz-${user?.user_id}`;
  const [showHistory,setShowHistory]=useState(false);
  const {listening,speechPartial,speechError,toggleSpeak,stopListening,resetSpeech}=useSpeechRecognition();
  const resetPronunciationState=useCallback(()=>{
    resetSpeech();
    setPronunciationAttempts(0);
    setAutoSkipped(false);
    setPronunciationResult(null);
  },[resetSpeech]);
  const reportError=useCallback((error:unknown)=>{
    if(needsTopicPurchase(error)){
      localStorage.removeItem(storageKey);
      pendingStart.current=null;pendingAnswer.current=null;
      setQuiz(null);setFeedback(null);setAnswer('');
      void refresh();
    }
    setError((error as Error).message);
  },[storageKey,refresh]);
  useEffect(()=>{
    setShowHistory(new URLSearchParams(window.location.search).get('history') === '1');
    const kind=new URLSearchParams(window.location.search).get('type') as QuizUiMode;
    if(quizModes.some(m=>m.type===kind))setType(kind);
    let alive=true;
    async function restore(){
      try{
        const saved=JSON.parse(localStorage.getItem(storageKey)||'null');
        if(saved?.attempt_id){
          const q=await api<Quiz>(`quizzes/${saved.attempt_id}`);
          if(alive&&!q.completed&&!q.aborted){
            setQuiz(q);
            setActiveMode(saved.uiMode==='PRONUNCIATION'?'PRONUNCIATION':q.quiz_type);
          }else localStorage.removeItem(storageKey);
        }
        else if(saved?.key&&saved?.type&&saved?.count){pendingStart.current=saved;if(alive){setType(saved.type);setCount(saved.count);}}
      }catch(e){if(alive)reportError(e);}finally{if(alive)setRestoring(false);}
    }
    void restore();return()=>{alive=false;};
  },[storageKey,reportError]);
  const start=async()=>{
    if(busy)return;setBusy(true);setError('');resetPronunciationState();
    const request=pendingStart.current??{type,count,key:crypto.randomUUID()};pendingStart.current=request;
    const apiType=quizModes.find(m=>m.type===request.type)?.apiType??'MIXED';
    try{
      localStorage.setItem(storageKey,JSON.stringify(request));
      const q=await api<Quiz>('quizzes',{method:'POST',body:JSON.stringify({quiz_type:apiType,count:request.count,client_session_id:request.key})});
      setQuiz(q);setActiveMode(request.type);localStorage.setItem(storageKey,JSON.stringify({attempt_id:q.attempt_id,uiMode:request.type}));pendingStart.current=null;setFeedback(null);setAnswer('');
    }catch(e){reportError(e);}finally{setBusy(false);}
  };
  const question=quiz?.questions[quiz.answered_count];
  const submitAnswer=useCallback(async(overrideAnswer?:string)=>{
    const value=(overrideAnswer??answer).trim();
    if(busy||!quiz||!question||!value)return;
    setBusy(true);setError('');
    const body=pendingAnswer.current??{question_id:question.question_id,answer:value};pendingAnswer.current=body;
    try{
      const result=await api<{feedback:QuizFeedback;progress:Learning}>(`quizzes/${quiz.attempt_id}/answers`,{method:'POST',body:JSON.stringify(body)});
      setFeedback(result.feedback);pendingAnswer.current=null;await refreshPrivate();
    }catch(e){reportError(e);}finally{setBusy(false);}
  },[answer,busy,question,quiz,refreshPrivate,reportError]);
  const submit=async()=>submitAnswer();
  const handlePronunciationSpeak=useCallback((targetWord:string)=>{
    setPronunciationResult(null);
    toggleSpeak(candidates=>{
      const outcome=recordPronunciationAttempt(targetWord,candidates,pronunciationAttempts);
      setPronunciationResult(outcome.result);
      if(outcome.result.isCorrect){
        setAutoSkipped(false);
        void submitAnswer(submissionAnswer(targetWord,outcome.result));
        return;
      }
      setPronunciationAttempts(outcome.attempts);
      if(outcome.shouldAutoSkip){
        setAutoSkipped(true);
        void submitAnswer(submissionAnswer(targetWord,outcome.result));
      }
    });
  },[pronunciationAttempts,submitAnswer,toggleSpeak]);
  const next=async()=>{
    if(!quiz||busy)return;setBusy(true);setError('');resetPronunciationState();
    try{
      let q=await api<Quiz>(`quizzes/${quiz.attempt_id}`);
      if(q.answered_count>=q.total_questions){q=await api<Quiz>(`quizzes/${q.attempt_id}/complete`,{method:'POST'});localStorage.removeItem(storageKey);await refreshPrivate();}
      setQuiz(q);setFeedback(null);setAnswer('');
    }catch(e){reportError(e);}finally{setBusy(false);}
  };
  const abort=async()=>{
    if(!quiz||busy)return;if(!window.confirm('Dừng bài Quiz này? Các câu đã trả lời vẫn được lưu.'))return;
    resetPronunciationState();
    setBusy(true);try{await api(`quizzes/${quiz.attempt_id}/abort`,{method:'POST'});localStorage.removeItem(storageKey);setQuiz(null);setFeedback(null);pendingAnswer.current=null;setAnswer('');await refreshPrivate();}catch(e){reportError(e);}finally{setBusy(false);}
  };
  if(showHistory)return <QuizHistory back={()=>setShowHistory(false)}/>;
  if(restoring)return <Loading text="Đang kiểm tra bài Quiz đang học…"/>;
  if(quiz?.completed){
    const missedWords=activeMode==='PRONUNCIATION'?collectMissedWords(quiz.answers):[];
    return <><div className="completion panel"><div className="completion-icon"><Trophy size={48}/></div><div className="eyebrow">THÊM MỘT BƯỚC TIẾN MỚI</div><h1>Bạn đã hoàn thành thử thách!</h1><div className="quiz-result-score">{quiz.correct_answers}<span> / {quiz.total_questions}</span></div><p>{quiz.correct_answers===quiz.total_questions?'Tuyệt vời! Bạn đã trả lời đúng tất cả.':'Mỗi câu hỏi là một cơ hội để ghi nhớ thêm.'}</p><div className="completion-actions"><button className="button primary" onClick={()=>{setQuiz(null);setError('');setAnswer('');resetPronunciationState();}}>Luyện thêm một bài</button><button className="button secondary" onClick={()=>setShowHistory(true)}>Lịch sử Quiz</button><Link className="button secondary" href="/tien-do">Xem tiến độ</Link></div></div>{missedWords.length>0&&<PronunciationRetryPanel words={missedWords}/>}<QuizMistakes quiz={quiz}/></>;
  }
  if(!quiz)return <><PageHeading eyebrow="A LITTLE CHALLENGE, A LITTLE GROWTH" title="Sẵn sàng cho một thử thách?" description="Chọn cách luyện tập và số câu phù hợp với bạn." action={<button className="button secondary" onClick={()=>setShowHistory(true)}>Lịch sử Quiz</button>}/><ErrorNotice message={error} retry={pendingStart.current?()=>void start():undefined}/><div className="quiz-selection panel"><div className="quiz-choice-grid">{quizModes.map(m=><button disabled={busy||!!pendingStart.current} aria-pressed={type===m.type} className={`quiz-choice ${type===m.type?'selected':''}`} key={m.type} onClick={()=>setType(m.type)}><m.icon size={25}/><div><h3>{m.label}</h3><p>{m.description}</p></div>{type===m.type&&<Check size={19}/>}</button>)}</div><div className="quiz-start-row"><label>Số câu hỏi<select value={count} disabled={busy||!!pendingStart.current} onChange={e=>setCount(Number(e.target.value))}>{[4,8,12,20].map(n=><option value={n} key={n}>{n} câu</option>)}</select></label><button className="button primary" disabled={busy} onClick={()=>void start()}>{busy?<LoaderCircle className="spin" size={18}/>:<Sparkles size={18}/>}Bắt đầu Quiz</button></div><p className="muted">Bài luyện ưu tiên từ đã lưu và dùng những từ có nghĩa trong kho.</p></div></>;
  if(!question)return <div className="panel completion"><h2>Bạn đã trả lời hết các câu hỏi.</h2><ErrorNotice message={error}/><button className="button primary" disabled={busy} onClick={()=>void next()}>Hoàn thành bài Quiz</button></div>;
  const isSpeak=activeMode==='PRONUNCIATION',isListening=question.question_type==='LISTENING',fill=!isSpeak&&question.question_type==='FILL_BLANK',englishToMeaning=question.question_type==='WORD_TO_IMAGE';
  return <><PageHeading eyebrow="FOCUS ON ONE WORD" title="Thử thách từ vựng" description={quizModes.find(m=>m.type===(isSpeak?'PRONUNCIATION':quiz.quiz_type))?.label||'Quiz'} action={<button className="button small secondary" disabled={busy} onClick={()=>void abort()}>Dừng bài</button>}/>
    <div className="quiz-container"><div className="quiz-progress-label"><span>Câu {quiz.answered_count+1} / {quiz.total_questions}</span><span>{quiz.correct_answers} câu đúng</span></div><div className="linear-progress"><span style={{width:`${quiz.answered_count/quiz.total_questions*100}%`}}/></div>
    <section className="panel quiz-question"><span className="quiz-question-type">{isSpeak?'ĐỌC TO TỪ TIẾNG ANH':isListening?'LẮNG NGHE VÀ CHỌN TỪ':fill?'VIẾT TỪ TIẾNG ANH':englishToMeaning?'CHỌN NGHĨA PHÙ HỢP':'CHỌN TỪ TIẾNG ANH'}</span>
      {isSpeak?<div className="listening-prompt"><h2>{question.word.word}</h2>{question.word.ipa&&<p>{question.word.ipa}</p>}<p>{meaning(question.word)}</p><AudioButton text={question.word.word} large/><p>Nhấn biểu tượng loa để nghe mẫu</p></div>:isListening?<div className="listening-prompt"><AudioButton text={question.word.word} large/><p>Nhấn biểu tượng để nghe phát âm</p></div>:<><h2>{englishToMeaning?question.word.word:meaning(question.word)}</h2>{englishToMeaning&&<AudioButton text={question.word.word}/>}</>}
      {isSpeak?(!feedback&&!pendingAnswer.current&&<div style={{display:'grid',gap:'12px'}}>
        {pronunciationAttempts>0&&<p className="muted">Lần thử {pronunciationAttempts} / {MAX_PRONUNCIATION_ATTEMPTS}</p>}
        <button type="button" className="button primary full" disabled={busy} onClick={()=>handlePronunciationSpeak(question.word.word)}>{listening?<><Square size={18}/>Đang nghe… (Chạm để dừng)</>:<><Mic size={18}/>Nhấn để nói</>}</button>
        {listening&&speechPartial&&<p className="muted">Đang nhận diện: &ldquo;{speechPartial}&rdquo;</p>}
        {speechError&&<div className="quiz-feedback incorrect" role="status"><RotateCcw size={22}/><div><strong>Chưa nhận diện được</strong><p>{speechError}</p></div></div>}
        {pronunciationResult&&!pronunciationResult.isCorrect&&<div className="quiz-feedback incorrect" role="status"><RotateCcw size={22}/><div><strong>Chưa khớp (lần {pronunciationAttempts}/{MAX_PRONUNCIATION_ATTEMPTS} · {pronunciationResult.scorePercent}%)</strong><p>Máy nghe được: &ldquo;{pronunciationResult.heardText||'…'}&rdquo;. Hãy bấm Nhấn để nói lại.</p></div></div>}
        <button type="button" className="button secondary full" disabled={busy||listening} onClick={()=>{stopListening();void submitAnswer(pronunciationResult?submissionAnswer(question.word.word,pronunciationResult):'[pronunciation_skipped]');}}>Bỏ qua câu này (tính sai)</button>
      </div>):fill?<form onSubmit={e=>{e.preventDefault();void submit();}}><input autoComplete="off" autoCapitalize="none" spellCheck={false} className="answer-input" aria-label="Câu trả lời tiếng Anh" placeholder="Nhập từ tiếng Anh…" value={answer} disabled={busy||!!feedback||!!pendingAnswer.current} onChange={e=>setAnswer(e.target.value)}/></form>:<div className="answer-options">{question.options.map((w,i)=>{const id=String(w.vocabulary_id);const correct=feedback?.correct_choice_key===id;return <button key={id} disabled={busy||!!feedback||!!pendingAnswer.current} onClick={()=>setAnswer(id)} className={`answer-option ${answer===id?'selected':''} ${feedback&&correct?'correct':''} ${feedback&&answer===id&&!correct?'incorrect':''}`}><span>{String.fromCharCode(65+i)}</span><strong>{englishToMeaning?meaning(w):w.word}</strong>{feedback&&correct&&<Check size={20}/>}</button>;})}</div>}
      {feedback&&<div className={`quiz-feedback ${feedback.is_correct?'correct':'incorrect'}`} role="status">{feedback.is_correct?<Check size={24}/>:<RotateCcw size={24}/>}<div><strong>{feedback.is_correct?'Chính xác! Thêm một từ bạn đã nhớ.':autoSkipped?'Sai 3 lần — hệ thống đã bỏ qua và tính sai.':'Một cơ hội để nhớ thêm.'}</strong><p>Đáp án: {feedback.correct_answer} · {meaning(feedback.word)}{autoSkipped?' · Từ này sẽ được luyện lại ở cuối bài.':''}</p></div></div>}
      <ErrorNotice message={error} retry={pendingAnswer.current?()=>void submit():undefined}/>
      {(!isSpeak||feedback)&&<button className="button primary full" disabled={busy||(!feedback&&!answer.trim())} onClick={()=>void(feedback?next():submit())}>{busy?<LoaderCircle className="spin" size={18}/>:null}{feedback?(quiz.answered_count+1>=quiz.total_questions?'Xem kết quả':'Câu tiếp theo'):'Kiểm tra đáp án'}</button>}
    </section></div></>;
}

function useSpeechRecognition() {
  const [listening,setListening]=useState(false),[speechPartial,setSpeechPartial]=useState(''),[speechError,setSpeechError]=useState('');
  const recognitionRef=useRef<BrowserSpeechRecognition|null>(null);
  const stopListening=useCallback(()=>{
    const rec=recognitionRef.current;
    recognitionRef.current=null;
    if(rec){try{rec.onstart=null;rec.onend=null;rec.onerror=null;rec.onresult=null;rec.abort();}catch{}}
    setListening(false);
  },[]);
  const resetSpeech=useCallback(()=>{
    stopListening();
    setSpeechPartial('');
    setSpeechError('');
  },[stopListening]);
  useEffect(()=>()=>stopListening(),[stopListening]);
  const toggleSpeak=useCallback((onCandidates:(candidates:string[])=>void)=>{
    if(listening){
      try{recognitionRef.current?.stop();}catch{stopListening();}
      return;
    }
    const win=window as unknown as {SpeechRecognition?:SpeechRecognitionCtor;webkitSpeechRecognition?:SpeechRecognitionCtor};
    const SpeechRecognitionApi=win.SpeechRecognition||win.webkitSpeechRecognition;
    if(!SpeechRecognitionApi){
      setSpeechError('Trình duyệt này chưa hỗ trợ nhận diện giọng nói. Hãy dùng Chrome/Edge hoặc bấm Bỏ qua.');
      return;
    }
    stopListening();
    setSpeechError('');setSpeechPartial('');
    const recognition=new SpeechRecognitionApi();
    recognition.lang='en-US';
    recognition.interimResults=true;
    recognition.maxAlternatives=5;
    recognition.onstart=()=>setListening(true);
    recognition.onend=()=>{
      if(recognitionRef.current===recognition)recognitionRef.current=null;
      setListening(false);
    };
    recognition.onerror=event=>{
      if(recognitionRef.current===recognition)recognitionRef.current=null;
      setListening(false);
      const code=event?.error;
      setSpeechError(
        code==='not-allowed'||code==='service-not-allowed'?'Bạn chưa cấp quyền Micro. Hãy cho phép Micro trên trình duyệt để luyện phát âm.':
        code==='no-speech'?'Chưa nghe thấy giọng nói. Hãy bấm nói lại gần micro hơn.':
        code==='network'?'Cần kết nối mạng để trình duyệt nhận diện giọng nói.':
        code==='aborted'?'':'Không nhận diện được giọng nói. Hãy thử lại.'
      );
    };
    recognition.onresult=event=>{
      const last=event.results[event.results.length-1];
      if(!last)return;
      const candidates:string[]=[];
      for(let i=0;i<last.length;i++){
        const t=last[i]?.transcript?.trim();
        if(t)candidates.push(t);
      }
      if(!last.isFinal){
        if(candidates[0])setSpeechPartial(candidates[0]);
        return;
      }
      setSpeechPartial('');
      onCandidates(candidates);
    };
    recognitionRef.current=recognition;
    try{recognition.start();}
    catch{stopListening();setSpeechError('Không khởi động được micro nhận diện giọng nói.');}
  },[listening,stopListening]);
  return {listening,speechPartial,speechError,toggleSpeak,stopListening,resetSpeech};
}

function PronunciationRetryPanel({words}: {words: Word[]}) {
  const [index,setIndex]=useState(0),[passedCount,setPassedCount]=useState(0),[done,setDone]=useState(false),[result,setResult]=useState<PronunciationResult|null>(null);
  const {listening,speechPartial,speechError,toggleSpeak,resetSpeech}=useSpeechRecognition();
  const word=words[index];
  const advance=(fixed:boolean)=>{
    resetSpeech();
    setResult(null);
    if(fixed)setPassedCount(n=>n+1);
    if(index+1>=words.length){
      setDone(true);
    }else{
      setIndex(n=>n+1);
    }
  };
  if(done)return <section className="panel quiz-question" aria-label="Hoàn tất luyện lại từ phát âm sai">
    <span className="quiz-question-type">HOÀN TẤT LUYỆN LẠI</span>
    <h2>Bạn đã luyện lại xong {words.length} từ phát âm sai</h2>
    <p>Đã đọc đúng lại {passedCount} / {words.length} từ.</p>
    <button type="button" className="button secondary" onClick={()=>{resetSpeech();setIndex(0);setPassedCount(0);setDone(false);setResult(null);}}>Luyện lại thêm lần nữa</button>
  </section>;
  if(!word)return null;
  const matched=result?.isCorrect===true;
  return <section className="panel quiz-question" aria-label="Luyện tập lại các từ phát âm sai">
    <div className="quiz-progress-label"><span>Luyện lại từ phát âm sai · Từ {index+1} / {words.length}</span><span>Đã sửa {passedCount} từ</span></div>
    <div className="linear-progress"><span style={{width:`${index/words.length*100}%`}}/></div>
    <span className="quiz-question-type">LUYỆN LẠI TỪ SAI Ở CUỐI BÀI</span>
    <div className="listening-prompt"><h2>{word.word}</h2>{word.ipa&&<p>{word.ipa}</p>}<p>{meaning(word)}</p><AudioButton text={word.word} large/><p>Nghe mẫu rồi bấm nút bên dưới để đọc lại</p></div>
    <div style={{display:'grid',gap:'12px'}}>
      {!matched&&<button type="button" className="button primary full" onClick={()=>{setResult(null);toggleSpeak(candidates=>setResult(evaluatePronunciation(word.word,candidates)));}}>{listening?<><Square size={18}/>Đang nghe… (Chạm để dừng)</>:<><Mic size={18}/>Nhấn để nói lại</>}</button>}
      {listening&&speechPartial&&<p className="muted">Đang nhận diện: &ldquo;{speechPartial}&rdquo;</p>}
      {speechError&&<div className="quiz-feedback incorrect" role="status"><RotateCcw size={22}/><div><strong>Chưa nhận diện được</strong><p>{speechError}</p></div></div>}
      {result&&!result.isCorrect&&<div className="quiz-feedback incorrect" role="status"><RotateCcw size={22}/><div><strong>Chưa khớp ({result.scorePercent}%)</strong><p>Máy nghe được: &ldquo;{result.heardText||'…'}&rdquo;. Hãy bấm nói lại.</p></div></div>}
      {matched&&<div className="quiz-feedback correct" role="status"><Check size={24}/><div><strong>Chính xác! Bạn đã phát âm đúng từ này.</strong><p>{word.word} · {meaning(word)}</p></div></div>}
      {matched
        ?<button type="button" className="button primary full" onClick={()=>advance(true)}>{index+1>=words.length?'Hoàn tất luyện lại':'Từ tiếp theo'}</button>
        :<button type="button" className="button secondary full" disabled={listening} onClick={()=>advance(false)}>Bỏ qua từ này</button>}
    </div>
  </section>;
}
