"""An uploaded photo and its vocabulary recognition snapshot."""
from datetime import datetime
from sqlalchemy import BigInteger, DateTime, ForeignKey, Index, String, Text, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column
from app.core.database import Base

class Image(Base):
    __tablename__ = "images"
    image_id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.user_id",ondelete="CASCADE"), nullable=False)
    image_url: Mapped[str] = mapped_column(Text,nullable=False)
    source_type: Mapped[str] = mapped_column(String(20),nullable=False)
    created_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True),server_default=func.now())
    recognition_detections: Mapped[list[dict] | None] = mapped_column(JSONB(none_as_null=True))

    __table_args__ = (Index("ix_images_user_image_id", "user_id", "image_id"),)
