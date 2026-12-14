from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.models.image import Image
from app.models.user import User
from app.repositories import collection_repository as repository
from app.repositories.topic_access import require_vocabulary_access
from app.schemas.collection import CollectionResponse

def read_collection(db: Session, user: User) -> CollectionResponse:
    collection = repository.get_or_create_default(db, user.user_id)
    words = repository.list_words(db, collection.collection_id, user)
    result = CollectionResponse(
        collection_id=collection.collection_id,
        collection_name=collection.collection_name,
        words=repository.attach_collection_images(db, user.user_id, words),
    )
    db.commit()
    return result

def save_word(db: Session, user: User, vocabulary_id: int, image_id: int | None = None) -> CollectionResponse:
    require_vocabulary_access(db, vocabulary_id, user)
    if image_id is not None:
        owned = db.scalar(select(Image.image_id).where(Image.image_id == image_id, Image.user_id == user.user_id))
        if owned is None:
            raise HTTPException(404, "Ảnh nhận diện không còn hoặc không thuộc tài khoản này.")
    collection = repository.get_or_create_default(db, user.user_id)
    repository.add_word(db, collection.collection_id, vocabulary_id, image_id=image_id)
    return read_collection(db, user)

def unsave_word(db: Session, user: User, vocabulary_id: int) -> CollectionResponse:
    collection = repository.get_or_create_default(db,user.user_id)
    repository.remove_word(db,collection.collection_id,vocabulary_id)
    return read_collection(db,user)
