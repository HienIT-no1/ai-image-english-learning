from datetime import datetime, timezone
from sqlalchemy import select, or_, and_, func
from app.models.collection import Collection, CollectionWord
from app.models.learning import LearningProgress
from app.models.user import User
from app.models.vocabulary import Vocabulary
from app.repositories.topic_access import vocabulary_access
from app.repositories.vocabulary_repository import vocabulary_load_options

def due_ids(user: User, now=None):
    user_id=user.user_id
    now=now or datetime.now(timezone.utc)
    saved=select(CollectionWord.vocabulary_id).join(Collection,
        Collection.collection_id==CollectionWord.collection_id).where(Collection.user_id==user_id)
    return select(Vocabulary.vocabulary_id,LearningProgress.next_review_at).outerjoin(LearningProgress,
        and_(LearningProgress.vocabulary_id==Vocabulary.vocabulary_id,LearningProgress.user_id==user_id)).where(
            vocabulary_access(Vocabulary.vocabulary_id,user),
            or_(LearningProgress.next_review_at<=now,
                and_(LearningProgress.next_review_at.is_(None),Vocabulary.vocabulary_id.in_(saved))))

def due_count(db,user: User,now=None):
    return db.scalar(select(func.count()).select_from(due_ids(user,now).subquery())) or 0

def due_words(db,user: User,limit=100):
    ids=list(db.execute(due_ids(user).order_by(LearningProgress.next_review_at.asc().nullsfirst(),
        Vocabulary.vocabulary_id).limit(limit)).scalars())
    if not ids: return []
    words=list(db.scalars(select(Vocabulary).where(
        Vocabulary.vocabulary_id.in_(ids), vocabulary_access(Vocabulary.vocabulary_id,user),
    ).options(*vocabulary_load_options(user))).all())
    by_id={w.vocabulary_id:w for w in words}
    return [by_id[i] for i in ids if i in by_id]
