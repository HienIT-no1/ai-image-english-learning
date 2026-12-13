from sqlalchemy.orm import Session
from app.models.user import User
from app.repositories import collection_repository as repository
from app.repositories.topic_access import require_vocabulary_access
from app.schemas.collection import CollectionResponse

def read_collection(db: Session, user: User) -> CollectionResponse:
    collection = repository.get_or_create_default(db, user.user_id)
    result = CollectionResponse(collection_id=collection.collection_id,
        collection_name=collection.collection_name, words=repository.list_words(db,collection.collection_id,user))
    db.commit()
    return result

def save_word(db: Session, user: User, vocabulary_id: int) -> CollectionResponse:
    require_vocabulary_access(db,vocabulary_id,user)
    collection = repository.get_or_create_default(db,user.user_id)
    repository.add_word(db,collection.collection_id,vocabulary_id)
    return read_collection(db,user)

def unsave_word(db: Session, user: User, vocabulary_id: int) -> CollectionResponse:
    collection = repository.get_or_create_default(db,user.user_id)
    repository.remove_word(db,collection.collection_id,vocabulary_id)
    return read_collection(db,user)
