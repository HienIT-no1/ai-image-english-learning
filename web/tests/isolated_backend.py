"""Run the real FastAPI app on port 8011 with an isolated, disposable database.

Start from the existing backend folder using its venv Python. Only the public
vocabulary catalog is read from the configured app database. User data stays out.
Create tests/stop-backend to shut down normally and remove the temporary DB.
"""
from pathlib import Path
import json
import os
import subprocess
import sys
import time
import uuid

from sqlalchemy import MetaData, Table, create_engine, insert, text
from sqlalchemy.engine import make_url

BACKEND = Path.cwd()
ROOT = Path(__file__).resolve().parent
RESULTS = ROOT.parent / 'test-results'
RESULTS.mkdir(exist_ok=True)
sys.path.insert(0, str(BACKEND))
from app.core.config import settings
from app.core.security import hash_password

# Exercise real inference and database writes without uploading test photos.
TEST_SERVER = """
from uuid import uuid4
import uvicorn
from app.services import ai_service
from app.services.cloudinary_service import UploadedImage

def fake_upload(image_bytes, folder):
    public_id = f"{folder}/{uuid4().hex}"
    return UploadedImage(f"https://res.cloudinary.com/lenslearn-test/image/upload/v1/{public_id}.jpg", public_id)

ai_service.upload_image_bytes = fake_upload
ai_service.delete_uploaded_image = lambda public_id: None
uvicorn.run("main:app", host="127.0.0.1", port=8011)
"""


def main():
    name = 'lenslearn_web_test_' + uuid.uuid4().hex
    source_url = make_url(settings.DATABASE_URL)
    url = source_url.set(database=name)
    admin = create_engine(source_url.set(database='postgres'), isolation_level='AUTOCOMMIT')
    source = create_engine(source_url)
    test = None
    child = None
    stop = ROOT / 'stop-backend'
    stop.unlink(missing_ok=True)
    with admin.connect() as c:
        c.execute(text(f'CREATE DATABASE "{name}"'))
    try:
        env = dict(os.environ, DATABASE_URL=url.render_as_string(hide_password=False),
                   JWT_SECRET_KEY=uuid.uuid4().hex + uuid.uuid4().hex, PYTHONDONTWRITEBYTECODE='1')
        migrated = subprocess.run([sys.executable, '-B', '-m', 'alembic', 'upgrade', 'head'],
                                 cwd=BACKEND, env=env, capture_output=True, text=True)
        if migrated.returncode:
            raise RuntimeError('Test DB migration failed: ' + migrated.stderr[-1500:])
        test = create_engine(url)
        names = ['topics', 'vocabularies', 'vocabulary_meanings', 'vocabulary_examples', 'vocabulary_topics']
        with source.connect() as src:
            src.execute(text('SET TRANSACTION READ ONLY'))
            catalog = {table: [dict(r) for r in src.execute(text(f'SELECT * FROM public.{table}')).mappings()] for table in names}
        with test.begin() as c:
            c.execute(text('TRUNCATE vocabulary_topics,topics CASCADE'))
            metadata = MetaData()
            for table in names:
                target = Table(table, metadata, autoload_with=c)
                if catalog[table]:
                    c.execute(insert(target), catalog[table])
                ident = {'topics':'topic_id','vocabularies':'vocabulary_id','vocabulary_meanings':'meaning_id','vocabulary_examples':'example_id'}.get(table)
                if ident:
                    c.execute(text(f"SELECT setval(pg_get_serial_sequence('{table}','{ident}'),greatest(coalesce(max({ident}),0),1),count(*)>0) FROM {table}"))
            for username, role in [('web_test_user', 'USER'), ('web_test_admin', 'ADMIN')]:
                c.execute(text("INSERT INTO users(username,email,password_hash,role,full_name,cefr_level,english_level,onboarding_completed) VALUES(:u,:e,:p,:r,:n,'A1','BEGINNER',true)"),
                          {'u':username,'e':f'{username}@example.com','p':hash_password('LensLearnTest123!'),'r':role,'n':'Web Test' if role=='USER' else 'Web Admin'})
        with (RESULTS / 'backend.log').open('w', encoding='utf-8') as log:
            child = subprocess.Popen([sys.executable, '-B', '-c', TEST_SERVER],
                                     cwd=BACKEND, env=env, stdout=log, stderr=subprocess.STDOUT,
                                     creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
            print(json.dumps({'test_backend_port':8011,'catalog_words':len(catalog['vocabularies']),'isolated':True}), flush=True)
            while child.poll() is None and not stop.exists():
                time.sleep(1)
    finally:
        if child and child.poll() is None:
            child.terminate()
            child.wait(timeout=15)
        if test:
            test.dispose()
        source.dispose()
        assert name.startswith('lenslearn_web_test_') and len(name) == len('lenslearn_web_test_')+32
        with admin.connect() as c:
            c.execute(text(f'DROP DATABASE "{name}" WITH (FORCE)'))
        admin.dispose()
        stop.unlink(missing_ok=True)
        (RESULTS / 'backend-cleanup.json').write_text(json.dumps({'isolated_database_removed':True,'production_user_data_untouched':True}),encoding='utf-8')
        print('Isolated test database removed.', flush=True)


if __name__ == '__main__':
    main()
