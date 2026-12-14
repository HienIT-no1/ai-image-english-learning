"""Verify saving recognition photos and bounding boxes onto collections and due flashcards."""
import json
import os
import subprocess
import sys
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.services import recognition_history
from app.services.cloudinary_service import extract_public_id
from main import app


class CollectionImageTests(unittest.TestCase):
    def setUp(self):
        self.db_name = "test_col_img_" + uuid.uuid4().hex
        url = make_url(os.environ.get("TEST_DATABASE_URL", settings.DATABASE_URL))
        self.admin = create_engine(url.set(database="postgres"), isolation_level="AUTOCOMMIT")
        with self.admin.connect() as conn:
            conn.execute(text(f'CREATE DATABASE "{self.db_name}"'))
        test_url = url.set(database=self.db_name)
        self.engine = create_engine(test_url)
        env = dict(os.environ, DATABASE_URL=test_url.render_as_string(hide_password=False))
        migrated = subprocess.run(
            [sys.executable, "-m", "alembic", "upgrade", "head"],
            env=env,
            cwd=Path(__file__).resolve().parents[1],
            capture_output=True,
            text=True,
        )
        self.assertEqual(migrated.returncode, 0, migrated.stderr)

        def override_db():
            with Session(self.engine) as db:
                yield db

        app.dependency_overrides[get_db] = override_db
        self.client = TestClient(app)

    def tearDown(self):
        app.dependency_overrides.pop(get_db, None)
        self.engine.dispose()
        with self.admin.connect() as conn:
            conn.execute(text(f'DROP DATABASE "{self.db_name}" WITH (FORCE)'))
        self.admin.dispose()

    def _register(self, username: str) -> tuple[int, dict[str, str]]:
        password = "test-password-9374"
        reg = self.client.post(
            "/auth/register",
            json={"username": username, "email": f"{username}@example.com", "password": password},
        )
        self.assertEqual(reg.status_code, 201)
        login = self.client.post("/auth/login", json={"username": username, "password": password})
        self.assertEqual(login.status_code, 200)
        return reg.json()["user"]["user_id"], {"Authorization": "Bearer " + login.json()["access_token"]}

    def test_star_save_attaches_photo_box_to_collection_and_due_flashcards(self):
        owner_id, owner_headers = self._register("photo_owner")
        other_id, other_headers = self._register("photo_other")

        with self.engine.begin() as conn:
            apple_id = conn.execute(
                text("INSERT INTO vocabularies(word, ipa) VALUES('apple', '/ˈæp.əl/') RETURNING vocabulary_id")
            ).scalar_one()
            conn.execute(
                text("INSERT INTO vocabulary_meanings(vocabulary_id, meaning_vi) VALUES(:id, 'quả táo')"),
                {"id": apple_id},
            )
            cup_id = conn.execute(
                text("INSERT INTO vocabularies(word, ipa) VALUES('cup', '/kʌp/') RETURNING vocabulary_id")
            ).scalar_one()
            conn.execute(
                text("INSERT INTO vocabulary_meanings(vocabulary_id, meaning_vi) VALUES(:id, 'cái cốc')"),
                {"id": cup_id},
            )

            first_detections = [
                {
                    "label": "apple",
                    "confidence": 0.65,
                    "box": {"x1": 10.0, "y1": 20.0, "x2": 110.0, "y2": 120.0},
                    "vocabulary": {"vocabulary_id": apple_id, "word": "apple", "ipa": "/ˈæp.əl/", "meaning_vi": "quả táo"},
                },
                {
                    "label": "apple",
                    "confidence": 0.91,
                    "box": {"x1": 200.0, "y1": 50.0, "x2": 320.0, "y2": 180.0},
                    "vocabulary": {"vocabulary_id": apple_id, "word": "apple", "ipa": "/ˈæp.əl/", "meaning_vi": "quả táo"},
                },
                {
                    "label": "cup",
                    "confidence": 0.88,
                    "box": {"x1": 400.0, "y1": 100.0, "x2": 500.0, "y2": 260.0},
                    "vocabulary": {"vocabulary_id": cup_id, "word": "cup", "ipa": "/kʌp/", "meaning_vi": "cái cốc"},
                },
            ]
            first_image_id = conn.execute(
                text(
                    "INSERT INTO images(user_id, image_url, source_type, recognition_detections) "
                    "VALUES(:uid, 'https://res.cloudinary.com/demo/image/upload/v1/first.jpg', 'UPLOAD', CAST(:det AS jsonb)) "
                    "RETURNING image_id"
                ),
                {"uid": owner_id, "det": json.dumps(first_detections)},
            ).scalar_one()

            second_detections = [
                {
                    "label": "apple",
                    "confidence": 0.95,
                    "box": {"x1": 40.0, "y1": 40.0, "x2": 140.0, "y2": 160.0},
                    "vocabulary": {"vocabulary_id": apple_id, "word": "apple", "ipa": "/ˈæp.əl/", "meaning_vi": "quả táo"},
                }
            ]
            second_image_id = conn.execute(
                text(
                    "INSERT INTO images(user_id, image_url, source_type, recognition_detections) "
                    "VALUES(:uid, 'https://res.cloudinary.com/demo/image/upload/v2/second.jpg', 'CAMERA', CAST(:det AS jsonb)) "
                    "RETURNING image_id"
                ),
                {"uid": owner_id, "det": json.dumps(second_detections)},
            ).scalar_one()

            other_image_id = conn.execute(
                text(
                    "INSERT INTO images(user_id, image_url, source_type, recognition_detections) "
                    "VALUES(:uid, 'https://res.cloudinary.com/demo/image/upload/v1/other.jpg', 'UPLOAD', '[]'::jsonb) "
                    "RETURNING image_id"
                ),
                {"uid": other_id},
            ).scalar_one()

        # Cannot attach another user's image or missing image.
        self.assertEqual(
            self.client.put(f"/collections/me/words/{apple_id}?image_id={other_image_id}", headers=owner_headers).status_code,
            404,
        )
        self.assertEqual(
            self.client.put(f"/collections/me/words/{apple_id}?image_id=999999", headers=owner_headers).status_code,
            404,
        )

        # Save apple with first image: picks highest-confidence box (200, 50, 320, 180).
        saved = self.client.put(
            f"/collections/me/words/{apple_id}?image_id={first_image_id}",
            headers=owner_headers,
        )
        self.assertEqual(saved.status_code, 200)
        word = saved.json()["words"][0]
        self.assertEqual(word["image_id"], first_image_id)
        self.assertEqual(word["image_url"], "https://res.cloudinary.com/demo/image/upload/v1/first.jpg")
        self.assertEqual(word["image_box"], {"x1": 200.0, "y1": 50.0, "x2": 320.0, "y2": 180.0})

        # Saving again without image_id keeps the existing attached photo.
        repeated = self.client.put(f"/collections/me/words/{apple_id}", headers=owner_headers)
        self.assertEqual(repeated.status_code, 200)
        self.assertEqual(repeated.json()["words"][0]["image_id"], first_image_id)

        # Due flashcards also receive the attached photo and box.
        due = self.client.get("/learning/me/due", headers=owner_headers)
        self.assertEqual(due.status_code, 200)
        self.assertEqual(due.json()[0]["image_id"], first_image_id)
        self.assertEqual(due.json()[0]["image_box"], {"x1": 200.0, "y1": 50.0, "x2": 320.0, "y2": 180.0})

        # Attaching a newer photo updates the saved word's photo & box.
        updated = self.client.put(
            f"/collections/me/words/{apple_id}?image_id={second_image_id}",
            headers=owner_headers,
        )
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(updated.json()["words"][0]["image_id"], second_image_id)
        self.assertEqual(updated.json()["words"][0]["image_box"], {"x1": 40.0, "y1": 40.0, "x2": 140.0, "y2": 160.0})

        # History words endpoint exposes latest image_id per word.
        history_words = self.client.get("/ai/history/words", headers=owner_headers)
        self.assertEqual(history_words.status_code, 200)
        by_word = {item["word"]: item for item in history_words.json()["items"]}
        self.assertEqual(by_word["apple"]["image_id"], second_image_id)
        self.assertEqual(by_word["cup"]["image_id"], first_image_id)

        # Delete tests: 1 image, multiple selected images, and delete all (with Cloudinary cleanup + collection preservation).
        self.assertEqual(self.client.delete(f"/ai/history/{first_image_id}").status_code, 401)
        self.assertEqual(self.client.delete(f"/ai/history/{other_image_id}", headers=owner_headers).status_code, 404)
        self.assertEqual(
            self.client.request("DELETE", "/ai/history", headers=owner_headers, json={"image_ids": [], "delete_all": False}).status_code,
            422,
        )

        with patch.object(recognition_history, "delete_uploaded_image") as mock_cloud_delete:
            deleted_one = self.client.delete(f"/ai/history/{second_image_id}", headers=owner_headers)
            self.assertEqual(deleted_one.status_code, 200)
            self.assertEqual(deleted_one.json(), {"deleted_count": 1, "deleted_ids": [second_image_id]})
            mock_cloud_delete.assert_called_once_with("second")

        # Apple remains saved in collection, with image cleared (ondelete=SET NULL).
        col_after_delete = self.client.get("/collections/me", headers=owner_headers).json()
        self.assertEqual(len(col_after_delete["words"]), 1)
        self.assertEqual(col_after_delete["words"][0]["word"], "apple")
        self.assertIsNone(col_after_delete["words"][0]["image_id"])
        self.assertIsNone(col_after_delete["words"][0]["image_url"])

        # Add two more photos (one Cloudinary, one non-Cloudinary legacy) to test bulk delete & delete all.
        with self.engine.begin() as conn:
            third_id = conn.execute(
                text(
                    "INSERT INTO images(user_id, image_url, source_type, recognition_detections) "
                    "VALUES(:uid, 'https://res.cloudinary.com/demo/image/upload/v99/app_img_eng/third.png', 'UPLOAD', '[]'::jsonb) "
                    "RETURNING image_id"
                ),
                {"uid": owner_id},
            ).scalar_one()
            fourth_id = conn.execute(
                text(
                    "INSERT INTO images(user_id, image_url, source_type, recognition_detections) "
                    "VALUES(:uid, 'https://example.test/legacy.jpg', 'UPLOAD', '[]'::jsonb) "
                    "RETURNING image_id"
                ),
                {"uid": owner_id},
            ).scalar_one()

        with patch.object(recognition_history, "delete_uploaded_image") as mock_cloud_delete:
            deleted_many = self.client.request(
                "DELETE",
                "/ai/history",
                headers=owner_headers,
                json={"image_ids": [first_image_id, third_id, other_image_id], "delete_all": False},
            )
            self.assertEqual(deleted_many.status_code, 200)
            self.assertEqual(deleted_many.json()["deleted_count"], 2)
            self.assertEqual(set(deleted_many.json()["deleted_ids"]), {first_image_id, third_id})
            self.assertEqual(
                {call.args[0] for call in mock_cloud_delete.call_args_list},
                {"first", "app_img_eng/third"},
            )

        with patch.object(recognition_history, "delete_uploaded_image") as mock_cloud_delete:
            deleted_all = self.client.request(
                "DELETE",
                "/ai/history",
                headers=owner_headers,
                json={"delete_all": True},
            )
            self.assertEqual(deleted_all.status_code, 200)
            self.assertEqual(deleted_all.json(), {"deleted_count": 1, "deleted_ids": [fourth_id]})
            mock_cloud_delete.assert_not_called()

        # Owner's history is empty; other user's photo is untouched.
        self.assertEqual(self.client.get("/ai/history", headers=owner_headers).json()["items"], [])
        self.assertEqual(len(self.client.get("/ai/history", headers=other_headers).json()["items"]), 1)

    def test_extract_public_id(self):
        self.assertEqual(
            extract_public_id("https://res.cloudinary.com/demo/image/upload/v1700000000/app_img_eng/abc_123.jpg"),
            "app_img_eng/abc_123",
        )
        self.assertEqual(
            extract_public_id("https://res.cloudinary.com/demo/image/upload/c_limit,w_480/v123/app_img_eng/my%20photo.png"),
            "app_img_eng/my photo",
        )
        self.assertIsNone(extract_public_id("https://example.test/legacy.jpg"))


if __name__ == "__main__":
    unittest.main()
