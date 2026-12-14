from datetime import datetime

from pydantic import BaseModel, Field, model_validator


class BoundingBox(BaseModel):
    x1: float
    y1: float
    x2: float
    y2: float


class VocabularyDetail(BaseModel):
    vocabulary_id: int | None = None
    word: str
    ipa: str | None = None
    part_of_speech: str | None = None
    meaning_vi: str | None = None
    audio_url: str | None = None


class DetectionItem(BaseModel):
    label: str
    confidence: float
    box: BoundingBox
    vocabulary: VocabularyDetail


class RealtimeDetectResponse(BaseModel):
    image_width: int
    image_height: int
    count: int
    detections: list[DetectionItem]


class CaptureDetectResponse(BaseModel):
    image_id: int | None = None
    image_url: str
    image_width: int
    image_height: int
    count: int
    detections: list[DetectionItem]


class RecognitionPhotoSummary(BaseModel):
    image_id: int
    image_url: str
    created_at: datetime | None
    count: int | None


class RecognitionPhotoDetail(RecognitionPhotoSummary):
    detections: list[DetectionItem]


class RecognitionHistoryPage(BaseModel):
    items: list[RecognitionPhotoSummary]
    next_before_id: int | None


class RecognitionHistoryWord(BaseModel):
    image_id: int | None = None
    vocabulary_id: int | None
    word: str
    ipa: str | None
    meaning_vi: str | None


class RecognitionWordsPage(BaseModel):
    items: list[RecognitionHistoryWord]
    total: int


class RecognitionHistoryDeleteRequest(BaseModel):
    image_ids: list[int] = Field(default_factory=list, max_length=500)
    delete_all: bool = False

    @model_validator(mode="after")
    def validate_selection(self):
        if any(item <= 0 for item in self.image_ids):
            raise ValueError("Mã ảnh phải là số nguyên dương.")
        if not self.delete_all and not self.image_ids:
            raise ValueError("Hãy chọn ít nhất một ảnh để xóa.")
        return self


class RecognitionHistoryDeleteResponse(BaseModel):
    deleted_count: int
    deleted_ids: list[int]
