"""Validate or apply the TOEIC import using the existing backend environment.

Run from backend, using its .venv Python. Default: disposable-schema validation.
Use --apply only for the user-authorized live import. No secrets are logged.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
import uuid
from datetime import datetime
from pathlib import Path

from sqlalchemy import create_engine, text

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(Path.cwd()))
from app.core.config import settings

DATA = json.loads((ROOT / 'import_data.json').read_text(encoding='utf-8'))
SQL_PATH = ROOT / 'import_toeic.sql'
SQL = SQL_PATH.read_text(encoding='utf-8')
assert SQL.count('\nBEGIN;\n') == 1 and SQL.endswith('COMMIT;\n')
BODY = SQL.replace('\nBEGIN;\n', '\n', 1).removesuffix('COMMIT;\n')
TABLES = ['topics', 'vocabularies', 'vocabulary_meanings', 'vocabulary_examples', 'vocabulary_topics']
IDS = {'topics': 'topic_id', 'vocabularies': 'vocabulary_id',
       'vocabulary_meanings': 'meaning_id', 'vocabulary_examples': 'example_id'}


def save(name, value):
    (ROOT / name).write_text(json.dumps(value, ensure_ascii=False, default=str, indent=2) + '\n', encoding='utf-8')


def digest(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=True, sort_keys=True, default=str).encode()).hexdigest()


def snapshot(c, schema='public'):
    assert re.fullmatch(r'[a-z0-9_]+', schema)
    return {table: [dict(row) for row in c.execute(text(
        f'SELECT * FROM {schema}.{table} ORDER BY 1,2'
    )).mappings()] for table in TABLES}


def business_fingerprints(c):
    names = c.scalars(text("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).all()
    result = {}
    for name in names:
        if name in ('topics', 'vocabularies', 'vocabulary_meanings', 'vocabulary_topics'):
            continue
        quoted = '"' + name.replace('"', '""') + '"'
        result[name] = dict(c.execute(text(
            f"SELECT count(*) AS rows, md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY md5(to_jsonb(t)::text)),'')) AS checksum FROM public.{quoted} t"
        )).mappings().one())
    return result


def verify_preservation(before, after):
    for table in TABLES:
        if table == 'vocabulary_topics':
            keys = ('vocabulary_id', 'topic_id')
        else:
            keys = (IDS[table],)
        by_id = {tuple(row[key] for key in keys): row for row in after[table]}
        for old in before[table]:
            key = tuple(old[k] for k in keys)
            new = by_id[key]
            if table == 'vocabularies' and not (old['part_of_speech'] or '').strip():
                # The import may fill an empty POS only when no old meaning exists.
                had_meaning = any(m['vocabulary_id'] == old['vocabulary_id'] and m['meaning_vi'].strip()
                                  for m in before['vocabulary_meanings'])
                if not had_meaning:
                    new = dict(new, part_of_speech=old['part_of_speech'])
            assert new == old, ('Existing row modified', table, key)


def coverage(state):
    words = {' '.join(w['word'].strip().lower().split()): w for w in state['vocabularies']}
    meanings = {(m['vocabulary_id'], m['meaning_vi'].strip()) for m in state['vocabulary_meanings']}
    topics = {t['slug']: t['topic_id'] for t in state['topics']}
    links = {(r['vocabulary_id'], r['topic_id']) for r in state['vocabulary_topics']}
    for row in DATA['rows']:
        word = words[row['word']]
        ident = word['vocabulary_id']
        assert (ident, row['typed_meaning']) in meanings, row
        assert (ident, topics['toeic-listening']) in links
        assert (ident, topics[f"toeic-listening-test-{row['test']:02}"]) in links
    return {
        'source_rows_verified': len(DATA['rows']),
        'unique_source_words_verified': len({r['word'] for r in DATA['rows']}),
        'test_word_counts': {f'{t:02}': sum((w['vocabulary_id'], topics[f'toeic-listening-test-{t:02}']) in links
                                             for w in state['vocabularies']) for t in range(1, 11)},
        'umbrella_word_count': sum((w['vocabulary_id'], topics['toeic-listening']) in links for w in state['vocabularies']),
    }


def execute(c, schema='public'):
    assert re.fullmatch(r'[a-z0-9_]+', schema)
    c.exec_driver_sql(BODY.replace('public.', schema + '.'))
    c.exec_driver_sql('DROP TABLE toeic_source_rows, toeic_source_topics')


def counts(state):
    return {k: len(v) for k, v in state.items()}


def validate(engine):
    report = {'mode': 'disposable_schema_validation', 'sql_sha256': hashlib.sha256(SQL_PATH.read_bytes()).hexdigest()}
    schemas = []
    with engine.connect().execution_options(isolation_level='REPEATABLE READ') as c:
        transaction = c.begin()
        try:
            before = snapshot(c)
            protected = business_fingerprints(c)
            report['database'] = c.scalar(text('SELECT current_database()'))
            report['checked_at'] = str(c.scalar(text('SELECT current_timestamp')))
            report['before'] = counts(before)
            report['cases'] = {}
            for copy_existing in (True, False):
                schema = 'toeic_check_' + uuid.uuid4().hex
                schemas.append(schema)
                c.exec_driver_sql(f'CREATE SCHEMA {schema}')
                for table in TABLES:
                    c.exec_driver_sql(f'CREATE TABLE {schema}.{table} (LIKE public.{table} INCLUDING ALL)')
                    if table in IDS:
                        ident = IDS[table]
                        seq = f'{schema}.{table}_{ident}_seq'
                        c.exec_driver_sql(f'CREATE SEQUENCE {seq}')
                        c.exec_driver_sql(f"ALTER TABLE {schema}.{table} ALTER COLUMN {ident} SET DEFAULT nextval('{seq}'::regclass)")
                    if copy_existing:
                        c.exec_driver_sql(f'INSERT INTO {schema}.{table} SELECT * FROM public.{table}')
                    if table in IDS:
                        c.exec_driver_sql(f"SELECT setval('{seq}',greatest(coalesce(max({ident}),0),1),count(*)>0) FROM {schema}.{table}")
                # LIKE does not copy foreign keys; include the relevant production relationships.
                c.exec_driver_sql(f'ALTER TABLE {schema}.vocabulary_meanings ADD FOREIGN KEY(vocabulary_id) REFERENCES {schema}.vocabularies(vocabulary_id)')
                c.exec_driver_sql(f'ALTER TABLE {schema}.vocabulary_topics ADD FOREIGN KEY(vocabulary_id) REFERENCES {schema}.vocabularies(vocabulary_id), ADD FOREIGN KEY(topic_id) REFERENCES {schema}.topics(topic_id)')
                execute(c, schema)
                first = snapshot(c, schema)
                info = coverage(first)
                if copy_existing:
                    verify_preservation(before, first)
                execute(c, schema)
                second = snapshot(c, schema)
                assert digest(first) == digest(second), 'Repeated import changed rows'
                report['cases']['existing_copy' if copy_existing else 'empty'] = {
                    'after': counts(first), 'coverage': info, 'repeated_import_identical': True,
                    'old_rows_preserved': True,
                }
            assert digest(before) == digest(snapshot(c)), 'Production catalog changed during test'
            assert protected == business_fingerprints(c), 'Unrelated production data changed during test'
        finally:
            transaction.rollback()
        for schema in schemas:
            assert not c.scalar(text('SELECT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname=:s)'), {'s': schema})
        c.rollback()
    report.update(status='passed', production_tables_unchanged=True, temporary_schemas_removed=True)
    save('database_validation.json', report)
    print(json.dumps(report, ensure_ascii=True, indent=2))


def apply(engine):
    validation = json.loads((ROOT / 'database_validation.json').read_text(encoding='utf-8'))
    assert validation['status'] == 'passed'
    assert validation['sql_sha256'] == hashlib.sha256(SQL_PATH.read_bytes()).hexdigest(), 'SQL differs from tested version'
    stamp = datetime.now().strftime('%Y%m%d_%H%M%S')
    report_path = f'import_result_{stamp}.json'
    backup_path = f'catalog_backup_{stamp}.json'
    with engine.connect().execution_options(isolation_level='REPEATABLE READ') as c:
        transaction = c.begin()
        try:
            c.exec_driver_sql("SET LOCAL lock_timeout='10s'")
            c.exec_driver_sql('LOCK TABLE public.topics, public.vocabularies, public.vocabulary_meanings, public.vocabulary_topics IN SHARE ROW EXCLUSIVE MODE')
            database = c.scalar(text('SELECT current_database()'))
            assert database == validation['database'] == 'english_learning', 'Unexpected target database'
            before = snapshot(c)
            protected = business_fingerprints(c)
            save(backup_path, {'database': database, 'saved_at': str(c.scalar(text('SELECT current_timestamp'))),
                               'tables': before, 'protected_table_fingerprints': protected})
            execute(c)
            after = snapshot(c)
            verify_preservation(before, after)
            info = coverage(after)
            # Validate idempotency inside the same transaction before committing once.
            execute(c)
            assert digest(after) == digest(snapshot(c)), 'Repeated import is not idempotent'
            assert protected == business_fingerprints(c), 'Unrelated tables changed'
            report = {
                'database': database, 'imported_at': str(c.scalar(text('SELECT current_timestamp'))),
                'source_pdf': DATA['source'], 'source_sha256': DATA['source_sha256'],
                'sql_sha256': validation['sql_sha256'], 'before': counts(before), 'after': counts(after),
                'added': {table: len(after[table])-len(before[table]) for table in TABLES},
                'coverage': info, 'old_rows_preserved': True, 'repeated_import_identical': True,
                'protected_tables_unchanged': True, 'backup_file': backup_path,
                'new_words_without_invented_metadata': True,
                'retained_accented_headwords': ['résumé'],
            }
            transaction.commit()
        except Exception:
            transaction.rollback()
            raise
    # A fresh connection verifies what is actually committed, not just staged.
    with engine.connect() as c:
        c.exec_driver_sql('SET TRANSACTION READ ONLY')
        committed = snapshot(c)
        report['committed_coverage'] = coverage(committed)
        assert digest(committed) == digest(after)
        assert business_fingerprints(c) == protected
    report['status'] = 'committed_and_verified'
    save(report_path, report)
    save('latest_import_result.json', report)
    print(json.dumps(report, ensure_ascii=True, indent=2))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    assert hashlib.sha256(Path(DATA['source']).read_bytes()).hexdigest() == DATA['source_sha256'], 'Source PDF changed'
    engine = create_engine(settings.DATABASE_URL, connect_args={'connect_timeout': 5})
    (apply if args.apply else validate)(engine)


if __name__ == '__main__':
    main()
