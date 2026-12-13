from sqlalchemy.orm import Session
from app.models.user import User
from app.repositories.topic_access import require_topic_access
from app.repositories.topic_repository import list_topics
from app.repositories.vocabulary_repository import get_all_vocabularies
from app.schemas.topic import TopicResponse

def get_topics(db: Session, viewer: User | None = None, *, unrestricted: bool = False) -> list[TopicResponse]:
    return [
        TopicResponse(topic_id=topic.topic_id, slug=topic.slug, name=topic.name,
                      symbol=topic.symbol, is_paid=topic.is_paid, price_vnd=topic.price_vnd,
                      vocabulary_count=count, has_access=has_access)
        for topic, count, has_access in list_topics(db, viewer, unrestricted=unrestricted)]

def get_topic_vocabularies(db: Session, topic_id: int, viewer: User | None = None):
    require_topic_access(db, topic_id, viewer)
    return get_all_vocabularies(db, topic_id=topic_id, viewer=viewer)
