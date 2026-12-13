from sqlalchemy import select, func, true
from sqlalchemy.orm import Session
from app.models.topic import Topic, vocabulary_topics
from app.models.user import User
from app.repositories.topic_access import topic_access

def list_topics(db: Session, viewer: User | None = None, *, unrestricted: bool = False):
    allowed = true() if unrestricted else topic_access(viewer)
    return db.execute(
        select(Topic, func.count(vocabulary_topics.c.vocabulary_id), allowed.label("has_access"))
        .outerjoin(vocabulary_topics, Topic.topic_id == vocabulary_topics.c.topic_id)
        .group_by(Topic.topic_id).order_by(Topic.topic_id)
    ).all()
