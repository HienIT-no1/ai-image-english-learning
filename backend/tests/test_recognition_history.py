from sqlalchemy import text

from app.services import ai_service
from app.services.ai_detection import Candidate
from app.services.cloudinary_service import UploadedImage
from tests.test_ai_flow import capture, photo
from tests.test_session_collection import api, register
from tests.test_topic_flow import isolated_db


def test_recognition_history_is_private_and_preserves_per_photo_results(api, monkeypatch):
    client, engine, _ = api
    owner_id, owner = register(client, "history_owner")
    _, other = register(client, "history_other")
    photos = iter(("owner-first", "owner-second", "other-first"))
    uploads = []

    def upload(image_bytes, folder):
        name = next(photos)
        uploads.append(name)
        return UploadedImage(f"https://example.test/{name}.jpg", f"{folder}/{name}")

    monkeypatch.setattr(ai_service, "upload_image_bytes", upload)
    box = (1, 2, 20, 30)
    candidates = [Candidate("Laptop", .8, box), Candidate("laptop", .7, box), Candidate("backpack", .85, box)]
    monkeypatch.setattr(ai_service, "detect_candidates", lambda image, conf: candidates)

    first = capture(client, owner)
    assert first.status_code == 200
    first = first.json()
    laptop_id = first["detections"][0]["vocabulary"]["vocabulary_id"]
    assert laptop_id is not None
    with engine.begin() as connection:
        connection.execute(text("UPDATE vocabulary_meanings SET meaning_vi='laptop cá nhân' WHERE vocabulary_id=:id"),
                           {"id": laptop_id})
    candidates[:] = [Candidate("Laptop", .9, box), Candidate("apple", .88, box)]
    second = client.post(
        "/ai/detect/capture", headers=owner, params={"source_type": "UPLOAD"},
        files={"file": ("photo.png", photo(), "image/png")},
    )
    assert second.status_code == 200
    second = second.json()
    candidates[:] = [Candidate("chair", .9, box)]
    other_capture = capture(client, other)
    assert other_capture.status_code == 200
    other_capture = other_capture.json()
    with engine.begin() as connection:
        assert connection.scalar(text("SELECT source_type FROM images WHERE image_id=:id"),
                                 {"id": second["image_id"]}) == "UPLOAD"
        legacy_id = connection.scalar(text(
            "INSERT INTO images(user_id,image_url,source_type) VALUES(:uid,'https://example.test/legacy.jpg','UPLOAD') "
            "RETURNING image_id"
        ), {"uid": owner_id})

    for endpoint in ("/ai/history", "/ai/history/words", f"/ai/history/{first['image_id']}"):
        assert client.get(endpoint).status_code == 401
    assert client.get(f"/ai/history/{first['image_id']}", headers=other).status_code == 404
    assert client.get(f"/ai/history/{other_capture['image_id']}", headers=owner).status_code == 404
    assert client.get(f"/ai/history?user_id={owner_id}", headers=other).json()["items"][0]["image_id"] == other_capture["image_id"]

    page = client.get("/ai/history", headers=owner, params={"limit": 2}).json()
    assert [item["image_id"] for item in page["items"]] == [legacy_id, second["image_id"]]
    assert [item["count"] for item in page["items"]] == [None, 2]
    assert all(item["created_at"] for item in page["items"])
    assert page["next_before_id"] == second["image_id"]
    next_page = client.get("/ai/history", headers=owner, params={"before_id": page["next_before_id"], "limit": 2}).json()
    assert [item["image_id"] for item in next_page["items"]] == [first["image_id"]]
    assert next_page["items"][0]["count"] == 3 and next_page["next_before_id"] is None

    first_detail = client.get(f"/ai/history/{first['image_id']}", headers=owner).json()
    assert first_detail["image_url"] == first["image_url"]
    assert first_detail["detections"] == first["detections"]
    assert first_detail["detections"][0]["vocabulary"]["meaning_vi"] == "máy tính xách tay"
    assert client.get(f"/ai/history/{second['image_id']}", headers=owner).json()["detections"] == second["detections"]
    legacy = client.get(f"/ai/history/{legacy_id}", headers=owner).json()
    assert legacy["image_url"] == "https://example.test/legacy.jpg" and legacy["count"] is None
    assert legacy["detections"] == []

    words = client.get("/ai/history/words", headers=owner, params={"limit": 2}).json()
    assert words["total"] == 3
    assert [word["word"] for word in words["items"]] == ["apple", "laptop"]
    assert words["items"][1]["meaning_vi"] == "laptop cá nhân"
    assert [word["word"] for word in client.get("/ai/history/words", headers=owner, params={"offset": 2}).json()["items"]] == ["backpack"]
    assert client.get("/ai/history/words", headers=owner, params={"offset": 10}).json() == {"total": 3, "items": []}
    assert [word["word"] for word in client.get("/ai/history/words", headers=other).json()["items"]] == ["chair"]

    preview = client.post("/ai/detect/realtime", headers=owner, files={"file": ("photo.png", photo(), "image/png")})
    assert preview.status_code == 200
    candidates.clear()
    assert capture(client, owner).json()["image_id"] is None
    assert uploads == ["owner-first", "owner-second", "other-first"]
    assert len(client.get("/ai/history", headers=owner).json()["items"]) == 3


def test_recognition_history_migration_keeps_old_photo_reference(isolated_db):
    engine, migrate = isolated_db
    migrate("0010_user_management")
    with engine.begin() as connection:
        owner_id = connection.scalar(text(
            "INSERT INTO users(username,email,password_hash) VALUES('old_history','history@example.com','fixture') "
            "RETURNING user_id"
        ))
        connection.execute(text(
            "INSERT INTO images(user_id,image_url,source_type) VALUES(:uid,'https://example.test/old.jpg','CAMERA')"
        ), {"uid": owner_id})
    migrate()
    with engine.connect() as connection:
        row = connection.execute(text("SELECT user_id,image_url,recognition_detections FROM images")).one()
        assert row == (owner_id, "https://example.test/old.jpg", None)
