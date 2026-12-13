from sqlalchemy import or_, select
from sqlalchemy.orm import Session, selectinload

from app.models.user import User
from app.models.vocabulary import Vocabulary, VocabularyRelation
from app.repositories.topic_access import vocabulary_access


def vocabulary_load_options(viewer: User | None = None, *, unrestricted: bool = False):
    relations = Vocabulary.relations
    if not unrestricted:
        related_id = VocabularyRelation.related_vocabulary_id
        relations = relations.and_(or_(related_id.is_(None), vocabulary_access(related_id, viewer)))
    return (
        selectinload(Vocabulary.topics),
        selectinload(Vocabulary.meanings),
        selectinload(Vocabulary.examples),
        selectinload(relations),
    )


def get_all_vocabularies(
    db: Session,
    topic_id: int | None = None,
    *,
    viewer: User | None = None,
    unrestricted: bool = False,
) -> list[Vocabulary]:

    statement = (
        select(Vocabulary)
        .options(*vocabulary_load_options(viewer, unrestricted=unrestricted))
        .order_by(Vocabulary.vocabulary_id)
    )

    if topic_id is not None:
        statement = statement.where(Vocabulary.topics.any(topic_id=topic_id))
    if not unrestricted:
        statement = statement.where(vocabulary_access(Vocabulary.vocabulary_id, viewer))

    return list(
        db.execute(statement).scalars().all()
    )


def get_vocabulary_by_id(
    db: Session,
    vocabulary_id: int,
    *,
    viewer: User | None = None,
    unrestricted: bool = False,
) -> Vocabulary | None:

    statement = (
        select(Vocabulary)
        .options(*vocabulary_load_options(viewer, unrestricted=unrestricted))
        .where(
            Vocabulary.vocabulary_id == vocabulary_id
        )
    )
    if not unrestricted:
        statement = statement.where(vocabulary_access(Vocabulary.vocabulary_id, viewer))

    return db.execute(statement).scalar_one_or_none()
