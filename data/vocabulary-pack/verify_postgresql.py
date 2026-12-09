"""Integration check in disposable schemas; the outer transaction always rolls back.

Run using the existing backend venv, with cwd=backend so app settings read its .env.
Production catalog is SELECTed only. No production sequence is used.
"""
from __future__ import annotations

import hashlib
import json
import sys
import uuid
from pathlib import Path

from sqlalchemy import create_engine, text

ROOT = Path(__file__).resolve().parent
BACKEND = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else Path.cwd()
sys.path.insert(0, str(BACKEND))
from app.core.config import settings

PACK = json.loads((ROOT / 'vocabulary.json').read_text(encoding='utf-8'))
SQL = (ROOT / 'import_postgresql.sql').read_text(encoding='utf-8')
assert SQL.count('\nBEGIN;\n') == 1 and SQL.endswith('COMMIT;\n')
BODY = SQL.replace('\nBEGIN;\n', '\n', 1).removesuffix('COMMIT;\n')

DDL = '''
CREATE SCHEMA {s};
CREATE TABLE {s}.topics (
 topic_id bigserial PRIMARY KEY, slug varchar(50) UNIQUE NOT NULL,
 name varchar(100) NOT NULL, symbol varchar(20) NOT NULL,
 created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE {s}.vocabularies (
 vocabulary_id bigserial PRIMARY KEY, word varchar(100) UNIQUE NOT NULL,
 ipa varchar(100), part_of_speech varchar(30), level varchar(20), audio_url text,
 created_at timestamptz DEFAULT CURRENT_TIMESTAMP,
 CHECK (level IN ('BEGINNER','INTERMEDIATE','ADVANCED'))
);
CREATE TABLE {s}.vocabulary_meanings (
 meaning_id bigserial PRIMARY KEY,
 vocabulary_id bigint NOT NULL REFERENCES {s}.vocabularies(vocabulary_id),
 meaning_vi text NOT NULL, definition_en text
);
CREATE TABLE {s}.vocabulary_examples (
 example_id bigserial PRIMARY KEY,
 vocabulary_id bigint NOT NULL REFERENCES {s}.vocabularies(vocabulary_id),
 sentence_en text NOT NULL, sentence_vi text
);
CREATE TABLE {s}.vocabulary_topics (
 vocabulary_id bigint NOT NULL REFERENCES {s}.vocabularies(vocabulary_id),
 topic_id bigint NOT NULL REFERENCES {s}.topics(topic_id),
 PRIMARY KEY(vocabulary_id,topic_id)
);
'''
TABLES = {
 'vocabularies': ('vocabulary_id', 'word', 'ipa', 'part_of_speech', 'level', 'audio_url', 'created_at'),
 'topics': ('topic_id', 'slug', 'name', 'symbol', 'created_at'),
 'vocabulary_meanings': ('meaning_id', 'vocabulary_id', 'meaning_vi', 'definition_en'),
 'vocabulary_examples': ('example_id', 'vocabulary_id', 'sentence_en', 'sentence_vi'),
 'vocabulary_topics': ('vocabulary_id', 'topic_id'),
}


def snapshot(c, schema):
    return {table: [dict(row) for row in c.execute(text(
        f'SELECT {",".join(columns)} FROM {schema}.{table} ORDER BY {",".join(columns[:1])}'
    )).mappings()] for table, columns in TABLES.items()}


def count_rows(state):
    return {table: len(rows) for table, rows in state.items()}


def fingerprint(state):
    return hashlib.sha256(json.dumps(state, sort_keys=True, ensure_ascii=True, default=str).encode()).hexdigest()


def run_import(c, schema):
    c.exec_driver_sql(BODY.replace('public.', f'{schema}.'))
    # A real COMMIT drops these ON COMMIT DROP staging tables.
    c.exec_driver_sql('DROP TABLE lenslearn_pack_words, lenslearn_pack_topics')


def main():
    engine = create_engine(settings.DATABASE_URL, connect_args={'connect_timeout': 5})
    report = {
        'production_writes': False, 'production_sequences_used': False,
        'tested_sql_sha256': hashlib.sha256((ROOT / 'import_postgresql.sql').read_bytes()).hexdigest(),
        'tested_dataset_sha256': hashlib.sha256((ROOT / 'vocabulary.json').read_bytes()).hexdigest(),
    }
    schemas = []
    with engine.connect().execution_options(isolation_level='REPEATABLE READ') as c:
        transaction = c.begin()
        try:
            c.execute(text("SET LOCAL statement_timeout = '60s'"))
            report['database'] = c.scalar(text('SELECT current_database()'))
            report['checked_at'] = str(c.scalar(text('SELECT current_timestamp')))
            before = snapshot(c, 'public')
            report['current_catalog'] = count_rows(before)
            pack_words = {row['word'] for row in PACK['words']}
            existing = {row['word'].strip().lower(): row for row in before['vocabularies']}
            report['existing_words_covered'] = len(set(existing) & pack_words)
            report['words_to_add'] = len(pack_words - set(existing))
            report['existing_words_outside_pack'] = sorted(set(existing) - pack_words)
            report['existing_level_differences_preserved'] = [
                {'word': row['word'], 'existing': existing[row['word']]['level'], 'pack': row['level']}
                for row in PACK['words'] if row['word'] in existing
                and existing[row['word']]['level'] and existing[row['word']]['level'] != row['level']
            ]
            report['cases'] = {}
            for case in ('existing_catalog_copy', 'empty_catalog'):
                schema = 'lenslearn_pack_check_' + uuid.uuid4().hex
                schemas.append(schema)
                c.exec_driver_sql(DDL.format(s=schema))
                if case == 'existing_catalog_copy':
                    for table in ('vocabularies', 'topics', 'vocabulary_meanings', 'vocabulary_examples', 'vocabulary_topics'):
                        columns = ','.join(TABLES[table])
                        c.exec_driver_sql(f'INSERT INTO {schema}.{table} ({columns}) SELECT {columns} FROM public.{table}')
                        if table != 'vocabulary_topics':
                            ident = TABLES[table][0]
                            c.exec_driver_sql(f"SELECT setval('{schema}.{table}_{ident}_seq',greatest(coalesce(max({ident}),0),1),count(*)>0) FROM {schema}.{table}")
                run_import(c, schema)
                first = snapshot(c, schema)
                expected_words = len(existing) + report['words_to_add'] if case == 'existing_catalog_copy' else 525
                assert len(first['vocabularies']) == expected_words
                by_word = {row['word'].strip().lower(): row for row in first['vocabularies']}
                meanings = {row['vocabulary_id'] for row in first['vocabulary_meanings'] if row['meaning_vi'].strip()}
                examples = {row['vocabulary_id'] for row in first['vocabulary_examples'] if row['sentence_en'].strip() and (row['sentence_vi'] or '').strip()}
                for word in pack_words:
                    row = by_word[word]
                    assert all(row[key] and row[key].strip() for key in ('ipa', 'part_of_speech', 'level'))
                    assert row['vocabulary_id'] in meanings and row['vocabulary_id'] in examples
                if case == 'existing_catalog_copy':
                    for old in before['vocabularies']:
                        updated = by_word[old['word'].strip().lower()]
                        assert old['vocabulary_id'] == updated['vocabulary_id']
                        for field in ('word', 'ipa', 'part_of_speech', 'level', 'audio_url'):
                            if old[field] and str(old[field]).strip():
                                assert updated[field] == old[field], (old['word'], field)
                    for table, field in [('vocabulary_meanings', 'meaning_vi'), ('vocabulary_examples', 'sentence_en')]:
                        new_by_id = {row[TABLES[table][0]]: row for row in first[table]}
                        for old in before[table]:
                            if old[field].strip():
                                assert new_by_id[old[TABLES[table][0]]] == old
                run_import(c, schema)
                second = snapshot(c, schema)
                assert fingerprint(first) == fingerprint(second), 'Second import changed content'
                report['cases'][case] = {
                    'after_first_import': count_rows(first), 'complete_pack_words': 525,
                    'second_import_identical': True, 'nonempty_existing_fields_preserved': True,
                    'old_ids_preserved': True,
                }
            assert fingerprint(snapshot(c, 'public')) == fingerprint(before), 'Production data changed'
        finally:
            transaction.rollback()
        for schema in schemas:
            assert c.scalar(text('SELECT count(*) FROM pg_namespace WHERE nspname=:name'), {'name': schema}) == 0
        c.rollback()
    report['temporary_schemas_removed'] = True
    report['status'] = 'passed'
    (ROOT / 'postgresql_validation.json').write_text(json.dumps(report, ensure_ascii=False, indent=2, default=str) + '\n', encoding='utf-8')
    print(json.dumps(report, ensure_ascii=True, default=str, indent=2))


if __name__ == '__main__':
    main()
