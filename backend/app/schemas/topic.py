from pydantic import BaseModel, ConfigDict

class TopicSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    topic_id: int
    slug: str
    name: str
    symbol: str
    is_paid: bool = False
    price_vnd: int = 0

class TopicResponse(TopicSummary):
    vocabulary_count: int
    has_access: bool
