"""Read and delete the Cloudinary photo references and detection snapshots owned by a learner."""
import logging
from fastapi import HTTPException
from sqlalchemy import BigInteger, Float, String, cast, column, delete, func, select, true
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Session

from app.models.image import Image
from app.schemas.ai import (
    RecognitionHistoryDeleteRequest,
    RecognitionHistoryDeleteResponse,
    RecognitionHistoryPage,
    RecognitionPhotoDetail,
    RecognitionWordsPage,
)
from app.services.cloudinary_service import ImageStorageError, delete_uploaded_image, extract_public_id

logger = logging.getLogger(__name__)


def photo_page(db: Session, user_id: int, before_id: int | None, limit: int) -> RecognitionHistoryPage:
    query = select(
        Image.image_id, Image.image_url, Image.created_at,
        func.jsonb_array_length(Image.recognition_detections).label("count"),
    ).where(Image.user_id == user_id)
    if before_id is not None:
        query = query.where(Image.image_id < before_id)
    rows = db.execute(query.order_by(Image.image_id.desc()).limit(limit + 1)).mappings().all()
    return RecognitionHistoryPage(
        items=rows[:limit],
        next_before_id=rows[limit - 1]["image_id"] if len(rows) > limit else None,
    )


def photo_detail(db: Session, user_id: int, image_id: int) -> RecognitionPhotoDetail:
    image = db.scalar(select(Image).where(Image.user_id == user_id, Image.image_id == image_id))
    if image is None:
        raise HTTPException(404, "Ảnh nhận diện không còn hoặc không thuộc tài khoản này.")
    detections = image.recognition_detections
    return RecognitionPhotoDetail(
        image_id=image.image_id,
        image_url=image.image_url,
        created_at=image.created_at,
        count=len(detections) if detections is not None else None,
        detections=detections or [],
    )


def word_page(db: Session, user_id: int, offset: int, limit: int) -> RecognitionWordsPage:
    detection = func.jsonb_array_elements(Image.recognition_detections).table_valued(
        column("value", JSONB), with_ordinality="ordinality",
    ).lateral()
    vocabulary = detection.c.value["vocabulary"]
    vocabulary_id = vocabulary["vocabulary_id"].astext
    word = vocabulary["word"].astext
    # A later capture is authoritative even if the catalog's meaning changed in between.
    identity = func.coalesce("id:" + cast(vocabulary_id, String), "word:" + func.lower(func.btrim(word), type_=String))
    ranked = (
        select(
            Image.image_id,
            cast(vocabulary_id, BigInteger).label("vocabulary_id"),
            word.label("word"),
            vocabulary["ipa"].astext.label("ipa"),
            vocabulary["meaning_vi"].astext.label("meaning_vi"),
            func.row_number().over(
                partition_by=identity,
                order_by=(
                    Image.image_id.desc(),
                    cast(detection.c.value["confidence"].astext, Float).desc(),
                    detection.c.ordinality,
                ),
            ).label("rank"),
        )
        .select_from(Image)
        .join(detection, true())
        .where(Image.user_id == user_id, func.length(func.btrim(word)) > 0)
        .subquery()
    )
    latest = ranked.c.rank == 1
    rows = db.execute(
        select(
            ranked.c.image_id, ranked.c.vocabulary_id, ranked.c.word, ranked.c.ipa, ranked.c.meaning_vi,
            func.count().over().label("total"),
        ).where(latest).order_by(
            ranked.c.image_id.desc(), ranked.c.word, ranked.c.vocabulary_id,
        ).offset(offset).limit(limit)
    ).mappings().all()
    total = rows[0]["total"] if rows else (
        db.scalar(select(func.count()).select_from(ranked).where(latest)) if offset else 0
    )
    return RecognitionWordsPage(items=rows, total=total)


def _delete_images(db: Session, user_id: int, images: list[Image]) -> RecognitionHistoryDeleteResponse:
    if not images:
        return RecognitionHistoryDeleteResponse(deleted_count=0, deleted_ids=[])
    deleted_ids = [image.image_id for image in images]
    urls = [image.image_url for image in images]
    db.execute(delete(Image).where(Image.user_id == user_id, Image.image_id.in_(deleted_ids)))
    db.commit()
    for url in urls:
        public_id = extract_public_id(url)
        if not public_id:
            continue
        try:
            delete_uploaded_image(public_id)
        except ImageStorageError as exc:
            logger.warning("Failed to remove Cloudinary image %s: %s", public_id, exc)
    return RecognitionHistoryDeleteResponse(deleted_count=len(deleted_ids), deleted_ids=deleted_ids)


def delete_photo(db: Session, user_id: int, image_id: int) -> RecognitionHistoryDeleteResponse:
    image = db.scalar(select(Image).where(Image.user_id == user_id, Image.image_id == image_id))
    if image is None:
        raise HTTPException(404, "Ảnh nhận diện không còn hoặc không thuộc tài khoản này.")
    return _delete_images(db, user_id, [image])


def delete_photos(db: Session, user_id: int, request: RecognitionHistoryDeleteRequest) -> RecognitionHistoryDeleteResponse:
    query = select(Image).where(Image.user_id == user_id)
    if not request.delete_all:
        ids = list(dict.fromkeys(request.image_ids))
        query = query.where(Image.image_id.in_(ids))
    images = list(db.scalars(query.order_by(Image.image_id.desc())).all())
    return _delete_images(db, user_id, images)
