from uuid import uuid4

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.services.ai_service import lookup_vocabulary
from tests.test_admin_flow import admin
from tests.test_session_collection import api, register
from tests.test_topic_flow import isolated_db


def test_vip_pricing_and_purchase_isolation(api):
    client, engine, cat = api
    _, admin_headers = admin(client, engine)
    buyer_id, buyer_headers = register(client, "topic_buyer")
    _, other_headers = register(client, "topic_other")
    form = {"name": "VIP animals", "slug": "vip-animals", "symbol": "🐾"}
    assert client.post("/admin/topics", headers=admin_headers, json={**form, "is_paid": True}).status_code == 422
    assert client.post("/admin/topics", headers=admin_headers,
                       json={**form, "is_paid": True, "price_vnd": 4999}).status_code == 422
    assert client.post("/admin/topics", headers=admin_headers,
                       json={**form, "price_vnd": 5000}).status_code == 422
    result = client.post("/admin/topics", headers=admin_headers,
                         json={**form, "is_paid": True, "price_vnd": 20000})
    assert result.status_code == 201
    topic_id = result.json()["topic_id"]
    update = client.put(f"/admin/topics/{topic_id}", headers=admin_headers, json={**form, "name": "Updated VIP"})
    assert update.json()["is_paid"] and update.json()["price_vnd"] == 20000
    with engine.begin() as conn:
        conn.execute(text("DELETE FROM vocabulary_topics WHERE vocabulary_id=:v"), {"v": cat})
        conn.execute(text("INSERT INTO vocabulary_topics VALUES (:t, :v)"), {"t": topic_id, "v": cat})

    def topic(headers=None):
        return next(item for item in client.get("/topics", headers=headers).json() if item["topic_id"] == topic_id)

    assert topic()["is_paid"] and topic()["price_vnd"] == 20000 and not topic()["has_access"]
    assert not topic(buyer_headers)["has_access"]
    path = f"/topics/{topic_id}/vocabularies"
    assert client.get(path, headers=buyer_headers).json()["detail"] == "Topic purchase required"
    assert client.get(f"/vocabularies/{cat}").status_code == 403
    assert client.get("/vocabularies", headers=buyer_headers).json() == []
    assert client.put(f"/collections/me/words/{cat}", headers=buyer_headers).status_code == 403
    assert client.post("/learning/me/reviews", headers=buyer_headers,
                       json={"vocabulary_id": cat, "remembered": True, "event_key": str(uuid4())}).status_code == 403
    assert client.post("/games/word-shooter", headers=buyer_headers, json={
        "source": "TOPIC", "topic_id": topic_id, "client_session_id": str(uuid4()),
    }).status_code == 403
    assert client.post("/quizzes", headers=buyer_headers, json={
        "quiz_type": "MIXED", "count": 1, "client_session_id": str(uuid4()),
    }).status_code == 400
    assert client.get("/admin/vocabularies", headers=admin_headers).json()[0]["vocabulary_id"] == cat
    with Session(engine) as db:
        assert lookup_vocabulary(db, "cat").vocabulary_id is None

    with engine.begin() as conn:
        order_id = conn.execute(text("""
            INSERT INTO payment_orders (order_ref, client_order_id, user_id, topic_id, topic_name,
                amount_vnd, status, expires_at, paid_at, provider_transaction)
            VALUES ('vip-access-confirmed', :request, :u, :t, 'Updated VIP',
                20000, 'PAID', now(), now(), 'vip-access-confirmed')
            RETURNING id
        """), {"request": uuid4(), "u": buyer_id, "t": topic_id}).scalar_one()
        conn.execute(text("INSERT INTO topic_purchases(user_id,topic_id,order_id) VALUES (:u,:t,:o)"),
                     {"u": buyer_id, "t": topic_id, "o": order_id})
    assert topic(buyer_headers)["has_access"]
    assert client.get(path, headers=buyer_headers).json()[0]["vocabulary_id"] == cat
    assert [word["vocabulary_id"] for word in client.get("/vocabularies", headers=buyer_headers).json()] == [cat]
    assert client.get("/vocabularies", headers=other_headers).json() == []
    assert client.get(f"/vocabularies/{cat}", headers=buyer_headers).status_code == 200
    assert client.put(f"/collections/me/words/{cat}", headers=buyer_headers).status_code == 200
    assert client.get("/learning/me/due", headers=buyer_headers).json()[0]["vocabulary_id"] == cat
    assert client.get(path, headers=other_headers).status_code == 403

    with engine.begin() as conn:
        conn.execute(text("""
            INSERT INTO vocabulary_topics (topic_id, vocabulary_id)
            SELECT topic_id, :v FROM topics WHERE slug='animals'
        """), {"v": cat})
    assert client.get(f"/vocabularies/{cat}", headers=other_headers).status_code == 200
    assert client.get(path, headers=other_headers).status_code == 403
    with engine.begin() as conn:
        conn.execute(text("DELETE FROM vocabulary_topics WHERE topic_id=:t"), {"t": topic_id})
    assert client.delete(f"/admin/topics/{topic_id}", headers=admin_headers).status_code == 409


def test_preexisting_collection_quiz_and_game_respect_current_access(api):
    client, engine, cat = api
    _, learner = register(client, "topic_legacy")
    _, admin_headers = admin(client, engine)
    topic = next(item for item in client.get("/topics").json() if item["slug"] == "animals")
    topic_id = topic["topic_id"]
    with engine.begin() as conn:
        conn.execute(text("INSERT INTO vocabulary_topics VALUES (:t, :v)"), {"t": topic_id, "v": cat})
        free = conn.execute(text("INSERT INTO vocabularies(word) VALUES('pet') RETURNING vocabulary_id")).scalar_one()
        conn.execute(text("""
            INSERT INTO vocabulary_relations (vocabulary_id, related_vocabulary_id, related_text, relation_type)
            VALUES (:free, :cat, 'cat', 'SYNONYM')
        """), {"free": free, "cat": cat})
    assert client.get(f"/vocabularies/{free}", headers=learner).json()["relations"]
    assert client.put(f"/collections/me/words/{cat}", headers=learner).status_code == 200
    quiz = client.post("/quizzes", headers=learner, json={
        "quiz_type": "MIXED", "count": 1, "client_session_id": str(uuid4()),
    }).json()
    game = client.post("/games/word-defense", headers=learner, json={
        "source": "TOPIC", "topic_id": topic_id, "client_session_id": str(uuid4()),
    }).json()
    assert client.put(f"/admin/topics/{topic_id}", headers=admin_headers, json={
        "name": topic["name"], "slug": topic["slug"], "symbol": topic["symbol"],
        "is_paid": True, "price_vnd": 5000,
    }).status_code == 200
    assert client.get("/collections/me", headers=learner).json()["words"] == []
    assert client.get("/learning/me/due", headers=learner).json() == []
    assert client.get(f"/quizzes/{quiz['attempt_id']}", headers=learner).status_code == 403
    assert client.get(f"/games/word-defense/{game['run_id']}", headers=learner).status_code == 403
    assert client.get(f"/vocabularies/{free}", headers=learner).json()["relations"] == []
    assert client.get(f"/vocabularies/{cat}", headers=admin_headers).status_code == 200
    assert cat not in {word["vocabulary_id"] for word in client.get("/vocabularies", headers=learner).json()}
