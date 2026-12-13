from datetime import datetime
from uuid import UUID

from sqlalchemy import BigInteger, CheckConstraint, DateTime, ForeignKey, Index, Integer, String, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class PaymentOrder(Base):
    __tablename__ = "payment_orders"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    order_ref: Mapped[str] = mapped_column(String(32), nullable=False, unique=True)
    client_order_id: Mapped[UUID] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    user_id: Mapped[int | None] = mapped_column(BigInteger, ForeignKey("users.user_id", ondelete="SET NULL"))
    topic_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("topics.topic_id", ondelete="RESTRICT"))
    topic_name: Mapped[str] = mapped_column(String(100))
    amount_vnd: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(10), server_default="PENDING")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    last_query_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    paid_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    provider_transaction: Mapped[str | None] = mapped_column(String(32), unique=True)
    response_code: Mapped[str | None] = mapped_column(String(2))

    __table_args__ = (
        UniqueConstraint("user_id", "client_order_id", name="uq_payment_order_client"),
        CheckConstraint("amount_vnd BETWEEN 5000 AND 100000000", name="payment_order_amount_check"),
        CheckConstraint("status IN ('PENDING', 'PAID', 'FAILED')", name="payment_order_status_check"),
        CheckConstraint(
            "(status = 'PAID' AND paid_at IS NOT NULL AND provider_transaction IS NOT NULL) "
            "OR (status != 'PAID' AND paid_at IS NULL AND provider_transaction IS NULL)",
            name="payment_order_confirmation_check",
        ),
        Index("ix_payment_orders_user_topic", "user_id", "topic_id", "created_at"),
        Index("ix_payment_orders_topic", "topic_id"),
        Index("ix_payment_orders_paid_at", "paid_at"),
    )


class TopicPurchase(Base):
    __tablename__ = "topic_purchases"

    user_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("users.user_id", ondelete="CASCADE"), primary_key=True)
    topic_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("topics.topic_id", ondelete="RESTRICT"), primary_key=True)
    order_id: Mapped[int] = mapped_column(BigInteger, ForeignKey("payment_orders.id", ondelete="RESTRICT"), unique=True)
    granted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
