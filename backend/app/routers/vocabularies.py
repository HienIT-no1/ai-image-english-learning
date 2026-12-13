from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.auth import get_optional_current_user
from app.core.database import get_db
from app.models.user import User
from app.schemas.vocabulary import VocabularyResponse
from app.services.vocabulary_service import (
    get_vocabulary,
    get_vocabularies,
)


router = APIRouter(
    prefix="/vocabularies",
    tags=["Vocabularies"]
)


@router.get(
    "",
    response_model=list[VocabularyResponse]
)
def get_all_vocabularies(
    db: Session = Depends(get_db),
    user: User | None = Depends(get_optional_current_user),
):
    return get_vocabularies(db, user)


@router.get(
    "/{vocabulary_id}",
    response_model=VocabularyResponse
)
def get_vocabulary_detail(
    vocabulary_id: int,
    db: Session = Depends(get_db),
    user: User | None = Depends(get_optional_current_user),
):
    vocabulary = get_vocabulary(
        db,
        vocabulary_id,
        user,
    )

    if vocabulary is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Vocabulary not found"
        )

    return vocabulary
