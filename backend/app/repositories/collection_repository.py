from sqlalchemy import select, delete, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session
from app.models.collection import Collection, CollectionWord
from app.models.image import Image
from app.models.user import User
from app.models.vocabulary import Vocabulary
from app.repositories.topic_access import vocabulary_access
from app.repositories.vocabulary_repository import vocabulary_load_options
from app.schemas.ai import BoundingBox
from app.schemas.vocabulary import VocabularyResponse

def get_or_create_default(db: Session, user_id: int) -> Collection:
    collection = db.scalar(select(Collection).where(Collection.user_id==user_id, Collection.is_default.is_(True)))
    if collection is None:
        db.execute(insert(Collection).values(user_id=user_id,collection_name="Từ đã lưu",is_default=True)
            .on_conflict_do_nothing(index_elements=[Collection.user_id],index_where=text("is_default")))
        db.flush()
        collection = db.scalar(select(Collection).where(Collection.user_id==user_id, Collection.is_default.is_(True)))
    return collection

def list_words(db: Session, collection_id: int, viewer: User) -> list[Vocabulary]:
    return list(db.scalars(select(Vocabulary).join(CollectionWord, CollectionWord.vocabulary_id==Vocabulary.vocabulary_id)
        .where(CollectionWord.collection_id==collection_id, vocabulary_access(Vocabulary.vocabulary_id, viewer))
        .options(*vocabulary_load_options(viewer))
        .order_by(CollectionWord.added_at, Vocabulary.vocabulary_id)).all())

def _extract_box(detections: list[dict] | None, vocabulary_id: int, word: str) -> BoundingBox | None:
    """Pick the highest-confidence bounding box matching the saved vocabulary item."""
    if not detections:
        return None
    normalized = word.strip().lower()
    best_conf = -1.0
    best_box: BoundingBox | None = None
    for item in detections:
        vocab = item.get("vocabulary") or {}
        det_id = vocab.get("vocabulary_id")
        det_word = str(vocab.get("word") or "").strip().lower()
        if det_id != vocabulary_id and det_word != normalized:
            continue
        raw_box = item.get("box")
        if not isinstance(raw_box, dict):
            continue
        try:
            conf = float(item.get("confidence") or 0.0)
            parsed = BoundingBox.model_validate(raw_box)
        except Exception:
            continue
        if conf >= best_conf:
            best_conf = conf
            best_box = parsed
    return best_box

def attach_collection_images(db: Session, user_id: int, vocabularies: list[Vocabulary]) -> list[VocabularyResponse]:
    """Attach each saved word's linked recognition photo and bounding box when owned by the user."""
    if not vocabularies:
        return []
    ids = [word.vocabulary_id for word in vocabularies]
    rows = db.execute(
        select(CollectionWord.vocabulary_id, Image.image_id, Image.image_url, Image.recognition_detections)
        .join(Collection, Collection.collection_id == CollectionWord.collection_id)
        .join(Image, Image.image_id == CollectionWord.image_id)
        .where(
            Collection.user_id == user_id,
            Collection.is_default.is_(True),
            Image.user_id == user_id,
            CollectionWord.vocabulary_id.in_(ids),
        )
    ).all()
    attached = {row.vocabulary_id: row for row in rows}
    responses: list[VocabularyResponse] = []
    for word in vocabularies:
        model = VocabularyResponse.model_validate(word)
        photo = attached.get(word.vocabulary_id)
        if photo is not None:
            model = model.model_copy(update={
                "image_id": photo.image_id,
                "image_url": photo.image_url,
                "image_box": _extract_box(photo.recognition_detections, word.vocabulary_id, word.word),
            })
        responses.append(model)
    return responses

def add_word(db: Session, collection_id: int, vocabulary_id: int, image_id: int | None = None):
    # Preserve any previously linked image unless an explicit image_id is attached.
    if image_id is None:
        db.execute(text("""INSERT INTO collection_words(collection_id,vocabulary_id)
            VALUES(:collection,:word) ON CONFLICT(collection_id,vocabulary_id) DO NOTHING"""),
            {"collection": collection_id, "word": vocabulary_id})
    else:
        db.execute(text("""INSERT INTO collection_words(collection_id,vocabulary_id,image_id)
            VALUES(:collection,:word,:image)
            ON CONFLICT(collection_id,vocabulary_id) DO UPDATE SET image_id = EXCLUDED.image_id"""),
            {"collection": collection_id, "word": vocabulary_id, "image": image_id})

def remove_word(db: Session, collection_id: int, vocabulary_id: int):
    db.execute(delete(CollectionWord).where(CollectionWord.collection_id==collection_id,
        CollectionWord.vocabulary_id==vocabulary_id))
