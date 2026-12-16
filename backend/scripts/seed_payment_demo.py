"""Create one priced demo topic without changing existing topics or vocabulary."""
from pathlib import Path
import sys

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import main  # Register all mapped models used by the admin service.
from sqlalchemy import func, select
from app.core.database import SessionLocal
from app.models.topic import Topic
from app.models.vocabulary import Vocabulary
from app.schemas.admin import TopicInput, VocabularyInput
from app.services.admin_service import save_topic, save_vocabulary

SLUG='demo-vip-thanh-toan'
WORDS=[
    ('bioluminescence','sự phát quang sinh học','Some sea animals produce bioluminescence.','Một số động vật biển có khả năng phát quang sinh học.'),
    ('echolocation','khả năng định vị bằng tiếng vang','Bats use echolocation to find food.','Dơi dùng tiếng vang để tìm thức ăn.'),
    ('electromagnetism','điện từ học; hiện tượng điện từ','We study electromagnetism in physics.','Chúng tôi học về điện từ trong môn vật lý.'),
]

def main_demo():
    with SessionLocal() as db:
        topic=db.scalar(select(Topic).where(Topic.slug==SLUG))
        if topic is None:
            data=save_topic(db,TopicInput(name='Demo VIP - Khoa học thú vị',slug=SLUG,symbol='VIP',is_paid=True,price_vnd=10000))
            topic=db.get(Topic,data.topic_id)
        if not topic.is_paid:
            raise RuntimeError('Existing demo topic is free; review it in admin instead of changing it automatically.')
        created=0
        for word,meaning,en,vi in WORDS:
            existing=db.scalar(select(Vocabulary).where(func.lower(Vocabulary.word)==word))
            if existing is None:
                save_vocabulary(db,VocabularyInput(word=word,meaning_vi=meaning,sentence_en=en,sentence_vi=vi,topic_ids=[topic.topic_id]))
                created+=1
        db.expire_all()
        print(f'Demo VIP topic {topic.topic_id}: {topic.name}; price {topic.price_vnd} VND; created {created} new words.')

if __name__=='__main__':
    main_demo()
