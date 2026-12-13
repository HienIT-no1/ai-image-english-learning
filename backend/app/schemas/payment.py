from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class CheckoutRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    topic_id: int = Field(gt=0)
    client_order_id: UUID
    channel: Literal["web", "android"] = "web"


class CheckoutOrder(BaseModel):
    order_ref: str
    topic_id: int
    amount_vnd: int
    status: Literal["PENDING", "PAID", "FAILED", "EXPIRED"]
    payment_url: str | None = None
    paid_at: datetime | None = None
    retry_after: datetime | None = None


class RevenueDay(BaseModel):
    date: date
    revenue_vnd: int
    paid_orders: int


class RevenueTopic(BaseModel):
    topic_id: int
    topic_name: str
    revenue_vnd: int
    paid_orders: int


class RevenueReport(BaseModel):
    days: int
    total_revenue_vnd: int
    paid_orders: int
    daily: list[RevenueDay]
    topics: list[RevenueTopic]
