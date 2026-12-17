from datetime import datetime,timezone
from uuid import UUID,uuid4
import random
from fastapi import HTTPException
from sqlalchemy import func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session
from app.models.quiz import QuizAttempt,QuizAnswer
from app.models.user import User
from app.models.vocabulary import Vocabulary
from app.models.collection import Collection,CollectionWord
from app.repositories.topic_access import PURCHASE_REQUIRED, locked_vocabulary_ids
from app.repositories.vocabulary_repository import get_all_vocabularies
from app.repositories.learning_repository import record_event,summary
from app.schemas.quiz import QuizStart,QuizSubmit,QuizResponse,QuizFeedback,AnswerResponse
from app.schemas.quiz import QuizHistoryEntry, QuizHistoryPage
from app.schemas.vocabulary import VocabularyResponse

KINDS=['IMAGE_TO_WORD','WORD_TO_IMAGE','LISTENING','FILL_BLANK']


def history(db: Session, user_id: int, offset: int, limit: int) -> QuizHistoryPage:
    end_time = func.coalesce(QuizAttempt.completed_at, QuizAttempt.aborted_at).label("finished_at")
    answered = select(func.count(QuizAnswer.answer_id)).where(
        QuizAnswer.attempt_id == QuizAttempt.attempt_id
    ).correlate(QuizAttempt).scalar_subquery().label("answered_count")
    rows = db.execute(select(
        QuizAttempt.attempt_id, QuizAttempt.quiz_type, QuizAttempt.total_questions, QuizAttempt.correct_answers,
        answered, end_time, QuizAttempt.completed_at.is_not(None).label("completed"),
    ).where(QuizAttempt.user_id == user_id, or_(QuizAttempt.completed_at.is_not(None), QuizAttempt.aborted_at.is_not(None)))
        .order_by(end_time.desc(), QuizAttempt.attempt_id.desc()).offset(offset).limit(limit + 1)).mappings().all()
    return QuizHistoryPage(items=[QuizHistoryEntry.model_validate(row) for row in rows[:limit]], has_more=len(rows) > limit)

def owned(db:Session,user_id:int,attempt_id:int,lock=False)->QuizAttempt:
    query=select(QuizAttempt).where(QuizAttempt.attempt_id==attempt_id,QuizAttempt.user_id==user_id)
    if lock: query=query.with_for_update()
    attempt=db.scalar(query)
    if attempt is None: raise HTTPException(404,'Quiz not found')
    return attempt

def feedback(answer:QuizAnswer,question:dict)->QuizFeedback:
    return QuizFeedback(question_id=question['question_id'],user_answer=answer.user_answer,
        is_correct=answer.is_correct,correct_answer=answer.correct_answer,
        correct_choice_key=str(question['word']['vocabulary_id']),word=question['word'])

def accessible_questions(db: Session, attempt: QuizAttempt, user: User):
    questions=attempt.question_payload.get('questions',[])
    words=[word for question in questions for word in [question['word'], *question['options']]]
    word_ids={word['vocabulary_id'] for word in words}
    related_ids={relation['related_vocabulary_id'] for word in words for relation in word.get('relations', [])
                 if relation.get('related_vocabulary_id') is not None}
    locked=locked_vocabulary_ids(db,word_ids|related_ids,user)
    if locked & word_ids:
        raise HTTPException(403,PURCHASE_REQUIRED)
    if not locked:
        return questions

    def visible_word(word):
        return {**word, 'relations': [row for row in word.get('relations', [])
                                      if row.get('related_vocabulary_id') not in locked]}

    return [{**question, 'word': visible_word(question['word']),
             'options': [visible_word(word) for word in question['options']]} for question in questions]

def response(db:Session,attempt:QuizAttempt,user:User)->QuizResponse:
    questions=accessible_questions(db,attempt,user)
    by_id={q['question_id']:q for q in questions}
    answers=list(db.scalars(select(QuizAnswer).where(QuizAnswer.attempt_id==attempt.attempt_id)
        .order_by(QuizAnswer.question_index,QuizAnswer.answer_id)).all())
    return QuizResponse(attempt_id=attempt.attempt_id,quiz_type=attempt.quiz_type,
        total_questions=attempt.total_questions,correct_answers=attempt.correct_answers,
        answered_count=len(answers),completed=attempt.completed_at is not None,aborted=attempt.aborted_at is not None,
        questions=questions,answers=[feedback(a,by_id[a.question_id]) for a in answers if a.question_id in by_id])

def start(db:Session,user:User,data:QuizStart)->QuizResponse:
    existing=db.scalar(select(QuizAttempt).where(QuizAttempt.user_id==user.user_id,QuizAttempt.client_session_id==data.client_session_id))
    if existing is not None:
        if existing.quiz_type!=data.quiz_type or existing.question_payload.get('requested_count')!=data.count:
            raise HTTPException(409,'Quiz session key already used for different data')
        return response(db,existing,user)
    catalog=[v for v in get_all_vocabularies(db,viewer=user) if v.meanings and v.word.strip()]
    if not catalog: raise HTTPException(400,'No vocabulary with meanings available')
    rng=random.SystemRandom()
    saved=set(db.scalars(select(CollectionWord.vocabulary_id).join(Collection,
        Collection.collection_id==CollectionWord.collection_id).where(Collection.user_id==user.user_id,Collection.is_default.is_(True))).all())
    priority=[v for v in catalog if v.vocabulary_id in saved];rest=[v for v in catalog if v.vocabulary_id not in saved]
    rng.shuffle(priority);rng.shuffle(rest)
    questions=[]
    for index,word in enumerate((priority+rest)[:data.count]):
        kind=KINDS[index%4] if data.quiz_type=='MIXED' else data.quiz_type
        alternatives=[v for v in catalog if v.vocabulary_id!=word.vocabulary_id and v.word.casefold()!=word.word.casefold()]
        rng.shuffle(alternatives)
        seen={word.meanings[0].meaning_vi.strip().casefold() if kind=='WORD_TO_IMAGE' else word.word.strip().casefold()}
        options=[word]
        for candidate in alternatives:
            label=candidate.meanings[0].meaning_vi if kind=='WORD_TO_IMAGE' else candidate.word
            if label.strip().casefold() not in seen:
                options.append(candidate);seen.add(label.strip().casefold())
            if len(options)==4: break
        rng.shuffle(options)
        questions.append({'question_id':str(uuid4()),'question_type':kind,
            'word':VocabularyResponse.model_validate(word).model_dump(mode='json'),
            'options':[VocabularyResponse.model_validate(v).model_dump(mode='json') for v in options]})
    db.execute(insert(QuizAttempt).values(user_id=user.user_id,quiz_type=data.quiz_type,total_questions=len(questions),
        correct_answers=0,client_session_id=data.client_session_id,question_payload={'requested_count':data.count,'questions':questions})
        .on_conflict_do_nothing(constraint='uq_quiz_user_session'))
    db.flush()
    attempt=db.scalar(select(QuizAttempt).where(QuizAttempt.user_id==user.user_id,QuizAttempt.client_session_id==data.client_session_id))
    if attempt.quiz_type!=data.quiz_type or attempt.question_payload.get('requested_count')!=data.count:
        raise HTTPException(409,'Quiz session key already used for different data')
    result=response(db,attempt,user);db.commit();return result

def answer(db:Session,user:User,attempt_id:int,data:QuizSubmit)->AnswerResponse:
    attempt=owned(db,user.user_id,attempt_id,lock=True)
    questions=accessible_questions(db,attempt,user)
    position=next((i for i,q in enumerate(questions) if q['question_id']==str(data.question_id)),None)
    if position is None: raise HTTPException(404,'Question not found')
    question=questions[position]
    prior=db.scalar(select(QuizAnswer).where(QuizAnswer.attempt_id==attempt_id,QuizAnswer.question_id==str(data.question_id)))
    submitted=data.answer.strip()
    if prior is not None:
        if (prior.user_answer or '').strip().casefold()!=submitted.casefold():
            raise HTTPException(409,'Question already answered differently')
        return AnswerResponse(feedback=feedback(prior,question),progress=summary(db,user))
    if attempt.completed_at or attempt.aborted_at: raise HTTPException(409,'Quiz is closed')
    answered=len(list(db.scalars(select(QuizAnswer.answer_id).where(QuizAnswer.attempt_id==attempt_id)).all()))
    if position!=answered: raise HTTPException(409,'Answer questions in order')
    word=question['word'];word_id=word['vocabulary_id']
    if db.get(Vocabulary,word_id) is None: raise HTTPException(404,'Vocabulary not found')
    if question['question_type']=='FILL_BLANK': correct=submitted.casefold()==word['word'].strip().casefold()
    else:
        if submitted not in {str(option['vocabulary_id']) for option in question['options']}:
            raise HTTPException(422,'Answer must be one of the provided choices')
        correct=submitted==str(word_id)
    row=QuizAnswer(attempt_id=attempt_id,vocabulary_id=word_id,question_type=question['question_type'],
        user_answer=submitted,correct_answer=word['word'],is_correct=correct,
        question_id=str(data.question_id),question_index=position)
    db.add(row);attempt.correct_answers+=int(correct)
    record_event(db,user.user_id,word_id,data.question_id,'QUIZ',correct)
    db.flush()
    progress=summary(db,user)
    user.current_streak=progress.current_streak;user.longest_streak=progress.longest_streak
    result=AnswerResponse(feedback=feedback(row,question),progress=progress)
    db.commit();return result

def complete(db:Session,user:User,attempt_id:int)->QuizResponse:
    attempt=owned(db,user.user_id,attempt_id,lock=True)
    result=response(db,attempt,user)
    if attempt.aborted_at: raise HTTPException(409,'Quiz is closed')
    if result.answered_count!=attempt.total_questions or not attempt.total_questions:
        raise HTTPException(409,'Quiz incomplete')
    if attempt.completed_at is None: attempt.completed_at=datetime.now(timezone.utc)
    db.flush();result=response(db,attempt,user);db.commit();return result

def abort(db:Session,user:User,attempt_id:int)->QuizResponse:
    attempt=owned(db,user.user_id,attempt_id,lock=True)
    if attempt.completed_at is None and attempt.aborted_at is None: attempt.aborted_at=datetime.now(timezone.utc)
    db.flush();result=response(db,attempt,user);db.commit();return result
