from typing import Literal

from fastapi import APIRouter, Depends, File, HTTPException, Path, Query, UploadFile
from sqlalchemy.orm import Session
from app.core.auth import get_current_user, get_optional_current_user
from app.core.database import get_db
from app.models.user import User
from app.schemas.ai import (
    CaptureDetectResponse, RealtimeDetectResponse, RecognitionHistoryDeleteRequest,
    RecognitionHistoryDeleteResponse, RecognitionHistoryPage, RecognitionPhotoDetail,
    RecognitionWordsPage,
)
from app.services import ai_service, recognition_history
from app.services.ai_detection import MAX_IMAGE_BYTES, InvalidImageError, DetectionUnavailableError
from app.services.cloudinary_service import ImageStorageError

router=APIRouter(prefix="/ai",tags=["AI Object Detection"])

def read_image(file: UploadFile):
    data=file.file.read(MAX_IMAGE_BYTES+1)
    if not data:raise HTTPException(400,"Ảnh đang trống.")
    if len(data)>MAX_IMAGE_BYTES:raise HTTPException(413,"Ảnh vượt quá giới hạn 10 MB.")
    return data

@router.post("/detect/realtime",response_model=RealtimeDetectResponse)
def detect_realtime(file: UploadFile=File(...),conf: float=Query(.60,ge=.1,le=1.0),db: Session=Depends(get_db),
                    user: User | None=Depends(get_optional_current_user)):
    """Read-only scanning in the worker pool, without database writes or cloud uploads."""
    data=read_image(file)
    try:
        detections,width,height=ai_service.detect_objects_from_bytes(data,db,conf,user)
    except InvalidImageError as exc:raise HTTPException(400,str(exc)) from exc
    except DetectionUnavailableError as exc:raise HTTPException(503,str(exc)) from exc
    return {"image_width":width,"image_height":height,"count":len(detections),"detections":detections}

@router.post("/detect/capture",response_model=CaptureDetectResponse)
def detect_and_capture(file: UploadFile=File(...),conf: float=Query(.60,ge=.1,le=1.0),
                       source_type: Literal["CAMERA", "UPLOAD"]="CAMERA",
                       user: User=Depends(get_current_user),db: Session=Depends(get_db)):
    """Validate the account before inference, upload or vocabulary creation."""
    data=read_image(file)
    try:
        return ai_service.capture_and_save(data,user.user_id,db,conf,source_type=source_type)
    except InvalidImageError as exc:raise HTTPException(400,str(exc)) from exc
    except (DetectionUnavailableError,ImageStorageError) as exc:raise HTTPException(503,str(exc)) from exc


@router.get("/history", response_model=RecognitionHistoryPage)
def history(
    before_id: int | None = Query(None, gt=0),
    limit: int = Query(24, ge=1, le=50),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return recognition_history.photo_page(db, user.user_id, before_id, limit)


@router.get("/history/words", response_model=RecognitionWordsPage)
def history_words(
    offset: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return recognition_history.word_page(db, user.user_id, offset, limit)


@router.get("/history/{image_id}", response_model=RecognitionPhotoDetail)
def history_photo(
    image_id: int = Path(gt=0),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return recognition_history.photo_detail(db, user.user_id, image_id)


@router.delete("/history/{image_id}", response_model=RecognitionHistoryDeleteResponse)
def delete_history_photo(
    image_id: int = Path(gt=0),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return recognition_history.delete_photo(db, user.user_id, image_id)


@router.delete("/history", response_model=RecognitionHistoryDeleteResponse)
def delete_history_photos(
    payload: RecognitionHistoryDeleteRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return recognition_history.delete_photos(db, user.user_id, payload)
