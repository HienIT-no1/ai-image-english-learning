from fastapi import HTTPException
from sqlalchemy import or_, select, true
from sqlalchemy.orm import Session

from app.models.payment import TopicPurchase
from app.models.topic import Topic, vocabulary_topics
from app.models.user import User
from app.models.vocabulary import Vocabulary


PURCHASE_REQUIRED = "Topic purchase required"


def topic_access(viewer: User | None):
    if viewer is None:
        return Topic.is_paid.is_(False)
    if viewer.role == "ADMIN":
        return true()
    purchases = select(TopicPurchase.topic_id).where(TopicPurchase.user_id == viewer.user_id)
    return or_(Topic.is_paid.is_(False), Topic.topic_id.in_(purchases))


def vocabulary_access(vocabulary_id, viewer: User | None):
    if viewer is not None and viewer.role == "ADMIN":
        return true()
    membership = vocabulary_topics.c.vocabulary_id == vocabulary_id
    assigned = select(1).select_from(vocabulary_topics).where(membership).correlate_except(vocabulary_topics)
    available = (
        select(1)
        .select_from(vocabulary_topics.join(Topic))
        .where(membership, topic_access(viewer))
        .correlate_except(vocabulary_topics, Topic)
    )
    return or_(~assigned.exists(), available.exists())


def require_topic_access(db: Session, topic_id: int, viewer: User | None):
    allowed = db.scalar(select(topic_access(viewer)).select_from(Topic).where(Topic.topic_id == topic_id))
    if allowed is None:
        raise HTTPException(404, "Topic not found")
    if not allowed:
        raise HTTPException(403, PURCHASE_REQUIRED)


def require_vocabulary_access(db: Session, vocabulary_id: int, viewer: User | None):
    allowed = db.scalar(
        select(vocabulary_access(Vocabulary.vocabulary_id, viewer))
        .select_from(Vocabulary)
        .where(Vocabulary.vocabulary_id == vocabulary_id)
    )
    if allowed is None:
        raise HTTPException(404, "Vocabulary not found")
    if not allowed:
        raise HTTPException(403, PURCHASE_REQUIRED)


def locked_vocabulary_ids(db: Session, ids: set[int], viewer: User | None) -> set[int]:
    if not ids or (viewer is not None and viewer.role == "ADMIN"):
        return set()
    return set(db.scalars(
        select(Vocabulary.vocabulary_id)
        .where(Vocabulary.vocabulary_id.in_(ids), ~vocabulary_access(Vocabulary.vocabulary_id, viewer))
    ))
