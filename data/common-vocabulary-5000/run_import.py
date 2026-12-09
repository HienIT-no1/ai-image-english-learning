"""Validate in a rollback-only schema; --apply commits the authorized expansion."""
from __future__ import annotations
import argparse
import hashlib
import json
import re
import sys
import uuid
from datetime import datetime
from pathlib import Path
from sqlalchemy import create_engine,text

ROOT=Path(__file__).resolve().parent
sys.path.insert(0,str(Path.cwd()))
from app.core.config import settings

DATA=json.loads((ROOT/'selected_words.json').read_text(encoding='utf-8'))
SQL=(ROOT/'import_common.sql').read_text(encoding='utf-8')
BODY=SQL.replace('\nBEGIN;\n','\n',1).removesuffix('COMMIT;\n')
TABLES=['topics','vocabularies','vocabulary_meanings','vocabulary_examples','vocabulary_topics']
IDS={'topics':'topic_id','vocabularies':'vocabulary_id','vocabulary_meanings':'meaning_id','vocabulary_examples':'example_id'}


def save(name,value):
    (ROOT/name).write_text(json.dumps(value,ensure_ascii=False,default=str,indent=2)+'\n',encoding='utf-8')


def digest(value):
    return hashlib.sha256(json.dumps(value,ensure_ascii=True,sort_keys=True,default=str).encode()).hexdigest()


def snapshot(c,schema='public'):
    assert re.fullmatch('[a-z0-9_]+',schema)
    return {t:[dict(r) for r in c.execute(text(f'SELECT * FROM {schema}.{t} ORDER BY 1,2')).mappings()] for t in TABLES}


def fingerprints(c):
    result={}
    for name in c.scalars(text("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")):
        if name in TABLES:continue
        quoted='"'+name.replace('"','""')+'"'
        result[name]=dict(c.execute(text(f"SELECT count(*) AS rows,md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' ORDER BY md5(to_jsonb(t)::text)),'')) AS checksum FROM public.{quoted} t")).mappings().one())
    return result


def preserve(before,after):
    for table in TABLES:
        keys=('vocabulary_id','topic_id') if table=='vocabulary_topics' else (IDS[table],)
        by_id={tuple(r[k] for k in keys):r for r in after[table]}
        for old in before[table]:
            new=by_id[tuple(old[k] for k in keys)]
            if table=='vocabularies' and not (old['ipa'] or '').strip():new=dict(new,ipa=old['ipa'])
            # Saved JSON timestamps and live SQLAlchemy datetime values compare canonically.
            assert digest(new)==digest(old),('Old catalog content changed',table,tuple(old[k] for k in keys))


def coverage(state):
    words={' '.join(w['word'].strip().lower().split()):w for w in state['vocabularies']}
    meanings={(m['vocabulary_id'],m['meaning_vi']) for m in state['vocabulary_meanings']}
    examples={(e['vocabulary_id'],e['sentence_en'],e['sentence_vi']) for e in state['vocabulary_examples']}
    topics={t['slug']:t['topic_id'] for t in state['topics']}
    links={(r['vocabulary_id'],r['topic_id']) for r in state['vocabulary_topics']}
    assert len(words)==len(state['vocabularies'])==5000
    for n in DATA['new_words']:
        w=words[n['lookup_key']];ident=w['vocabulary_id']
        assert w['ipa']==n['ipa'] and w['part_of_speech']==n['part_of_speech'],n['word']
        assert w['level'] is None and w['audio_url'] is None
        assert all((ident,m['meaning_vi']) in meanings for m in n['meanings']),n['word']
        assert all((ident,e['sentence_en'],e['sentence_vi']) in examples for e in n['examples']),n['word']
        assert (ident,topics['common-english']) in links
        assert (ident,topics[f"common-english-{n['batch']:02}"]) in links
    for n in DATA['backfill']:
        w=words[n['lookup_key']];ident=w['vocabulary_id']
        assert all((ident,m['meaning_vi']) in meanings for m in n['meanings'])
        assert all((ident,e['sentence_en'],e['sentence_vi']) in examples for e in n['examples'])
    return {'total_words':len(words),'new_words_verified':len(DATA['new_words']),
            'words_with_ipa':sum(bool((w['ipa'] or '').strip()) for w in words.values()),
            'words_with_meaning':len({v for v,m in meanings if m.strip()}),
            'words_with_examples':len({v for v,en,vi in examples}),
            'batch_sizes':{f'{b:02}':sum((v['vocabulary_id'],topics[f'common-english-{b:02}']) in links for v in words.values()) for b in range(1,10)}}


def execute(c,schema='public'):
    assert re.fullmatch('[a-z0-9_]+',schema)
    c.exec_driver_sql(BODY.replace('public.',schema+'.'))


def counts(state):return {t:len(r) for t,r in state.items()}


def validate(engine):
    report={'mode':'rollback_only_schema','sql_sha256':hashlib.sha256(SQL.encode()).hexdigest()}
    schema='common_check_'+uuid.uuid4().hex
    with engine.connect().execution_options(isolation_level='REPEATABLE READ') as c:
        tx=c.begin()
        try:
            before=snapshot(c);protected=fingerprints(c)
            report['database']=c.scalar(text('SELECT current_database()'))
            assert report['database']=='english_learning'
            assert len(before['vocabularies'])==903
            report['baseline_sha256']=digest(before)
            c.exec_driver_sql(f'CREATE SCHEMA {schema}')
            for table in TABLES:
                c.exec_driver_sql(f'CREATE TABLE {schema}.{table} (LIKE public.{table} INCLUDING ALL)')
                if table in IDS:
                    ident=IDS[table];seq=f'{schema}.{table}_{ident}_seq'
                    c.exec_driver_sql(f'CREATE SEQUENCE {seq}')
                    c.exec_driver_sql(f"ALTER TABLE {schema}.{table} ALTER COLUMN {ident} SET DEFAULT nextval('{seq}'::regclass)")
                c.exec_driver_sql(f'INSERT INTO {schema}.{table} SELECT * FROM public.{table}')
                if table in IDS:c.exec_driver_sql(f"SELECT setval('{seq}',greatest(coalesce(max({ident}),0),1),count(*)>0) FROM {schema}.{table}")
            for child in ('vocabulary_meanings','vocabulary_examples','vocabulary_topics'):
                c.exec_driver_sql(f'ALTER TABLE {schema}.{child} ADD FOREIGN KEY(vocabulary_id) REFERENCES {schema}.vocabularies(vocabulary_id)')
            c.exec_driver_sql(f'ALTER TABLE {schema}.vocabulary_topics ADD FOREIGN KEY(topic_id) REFERENCES {schema}.topics(topic_id)')
            execute(c,schema)
            first=snapshot(c,schema);preserve(before,first)
            report['coverage']=coverage(first)
            execute(c,schema)
            assert digest(first)==digest(snapshot(c,schema)),'Repeated import changes content'
            assert digest(before)==digest(snapshot(c))
            assert protected==fingerprints(c)
            report.update(before=counts(before),after=counts(first),old_rows_preserved=True,
                          protected_tables_unchanged=True,repeated_import_identical=True)
        finally:tx.rollback()
        assert not c.scalar(text('SELECT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname=:s)'),{'s':schema})
        c.rollback()
    report.update(status='passed',temporary_schema_removed=True)
    save('database_validation.json',report)
    print(json.dumps(report,ensure_ascii=True,indent=2))


def apply(engine):
    validation=json.loads((ROOT/'database_validation.json').read_text(encoding='utf-8'))
    assert validation['status']=='passed'
    assert validation['sql_sha256']==hashlib.sha256(SQL.encode()).hexdigest()
    stamp=datetime.now().strftime('%Y%m%d_%H%M%S')
    backup=f'catalog_backup_{stamp}.json'
    with engine.connect().execution_options(isolation_level='REPEATABLE READ') as c:
        tx=c.begin()
        try:
            c.exec_driver_sql("SET LOCAL lock_timeout='10s'")
            c.exec_driver_sql('LOCK TABLE '+','.join('public.'+t for t in TABLES)+' IN SHARE ROW EXCLUSIVE MODE')
            database=c.scalar(text('SELECT current_database()'))
            assert database==validation['database']=='english_learning'
            before=snapshot(c);protected=fingerprints(c)
            assert digest(before)==validation['baseline_sha256'],'Catalog changed since validation; validate again'
            save(backup,{'database':database,'tables':before,'protected_table_fingerprints':protected})
            execute(c)
            after=snapshot(c);preserve(before,after)
            info=coverage(after)
            execute(c)
            assert digest(after)==digest(snapshot(c))
            assert protected==fingerprints(c)
            report={'database':database,'imported_at':str(c.scalar(text('SELECT current_timestamp'))),
                    'before':counts(before),'after':counts(after),
                    'added':{t:len(after[t])-len(before[t]) for t in TABLES},
                    'existing_ipa_filled':sum(not (o['ipa'] or '').strip() and bool(next(w['ipa'] for w in after['vocabularies'] if w['vocabulary_id']==o['vocabulary_id'])) for o in before['vocabularies']),
                    'coverage':info,'backup_file':backup,'old_rows_preserved':True,
                    'protected_tables_unchanged':True,'repeated_import_identical':True,
                    'sql_sha256':validation['sql_sha256']}
            tx.commit()
        except Exception:
            tx.rollback();raise
    with engine.connect() as c:
        c.exec_driver_sql('SET TRANSACTION READ ONLY')
        committed=snapshot(c)
        assert digest(committed)==digest(after)
        assert protected==fingerprints(c)
        report['committed_coverage']=coverage(committed)
    report['status']='committed_and_verified'
    save('latest_import_result.json',report)
    print(json.dumps(report,ensure_ascii=True,indent=2))


if __name__=='__main__':
    p=argparse.ArgumentParser();mode=p.add_mutually_exclusive_group();mode.add_argument('--apply',action='store_true');mode.add_argument('--verify',action='store_true');args=p.parse_args()
    engine=create_engine(settings.DATABASE_URL,connect_args={'connect_timeout':5})
    if args.verify:
        with engine.connect() as c:
            c.exec_driver_sql('SET TRANSACTION READ ONLY')
            assert c.scalar(text('SELECT current_database()'))=='english_learning'
            state=snapshot(c)
            baseline=json.loads((ROOT/'catalog_before.json').read_text(encoding='utf-8'))['tables']
            preserve(baseline,state)
            print(json.dumps({'status':'verified_read_only','counts':counts(state),'coverage':coverage(state),'old_rows_preserved':True},ensure_ascii=True,indent=2))
    else:(apply if args.apply else validate)(engine)
