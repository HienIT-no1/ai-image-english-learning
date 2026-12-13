from sqlalchemy.orm import Session

from app.models.user import User
from app.models.vocabulary import Vocabulary
from app.repositories.topic_access import require_vocabulary_access
from app.repositories.vocabulary_repository import (
    get_all_vocabularies,
    get_vocabulary_by_id,
)


def get_vocabularies(
    db: Session,
    viewer: User | None = None,
) -> list[Vocabulary]:
    return get_all_vocabularies(db, viewer=viewer)


def get_vocabulary(
    db: Session,
    vocabulary_id: int,
    viewer: User | None = None,
) -> Vocabulary | None:
    word = get_vocabulary_by_id(
        db,
        vocabulary_id,
        viewer=viewer,
    )
    if word is None:
        require_vocabulary_access(db, vocabulary_id, viewer)
    return word
