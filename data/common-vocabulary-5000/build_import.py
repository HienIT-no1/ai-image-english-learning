"""Build a self-contained, repeatable PostgreSQL import from the reviewed pack."""
import hashlib
import json
from pathlib import Path

ROOT=Path(__file__).resolve().parent
data=json.loads((ROOT/'selected_words.json').read_text(encoding='utf-8'))
old=json.loads((ROOT/'catalog_before.json').read_text(encoding='utf-8'))
data['existing_lookup_keys']=[' '.join(r['word'].strip().lower().split()) for r in old['tables']['vocabularies']]
data['topics']=[{'slug':'common-english','name':'Tiếng Anh thông dụng','symbol':'📚'}]+[
    {'slug':f'common-english-{n:02}','name':f'Thông dụng {n:02} · {sum(w["batch"]==n for w in data["new_words"])} từ','symbol':'📖'}
    for n in range(1,10)]
payload=json.dumps(data,ensure_ascii=False,separators=(',',':'))
assert '$lenslearn_data$' not in payload
body="""
SET LOCAL lock_timeout='10s';
SET LOCAL statement_timeout='120s';
LOCK TABLE public.topics,public.vocabularies,public.vocabulary_meanings,
    public.vocabulary_examples,public.vocabulary_topics IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE common_pack (payload jsonb) ON COMMIT DROP;
INSERT INTO common_pack VALUES ($lenslearn_data$PAYLOAD$lenslearn_data$::jsonb);
CREATE TEMP TABLE common_new ON COMMIT DROP AS
SELECT * FROM jsonb_to_recordset((SELECT payload->'new_words' FROM common_pack))
AS x(word text,lookup_key text,ipa text,part_of_speech text,meanings jsonb,examples jsonb,batch integer,frequency_rank integer);
CREATE TEMP TABLE common_backfill ON COMMIT DROP AS
SELECT * FROM jsonb_to_recordset((SELECT payload->'backfill' FROM common_pack))
AS x(word text,lookup_key text,ipa text,meanings jsonb,examples jsonb);
CREATE UNIQUE INDEX ON common_new(lookup_key);
CREATE UNIQUE INDEX ON common_backfill(lookup_key);
CREATE TEMP TABLE common_baseline ON COMMIT DROP AS
SELECT k.value AS lookup_key FROM common_pack p,
jsonb_array_elements_text(p.payload->'existing_lookup_keys') k;
CREATE UNIQUE INDEX ON common_baseline(lookup_key);
DO $guard$
BEGIN
    IF (SELECT count(*) FROM common_new)<>4097 OR
       (SELECT count(DISTINCT lookup_key) FROM common_new)<>4097 THEN
        RAISE EXCEPTION 'Incomplete or duplicate source pack';
    END IF;
    IF EXISTS (SELECT lower(regexp_replace(btrim(word),'\\s+',' ','g'))
               FROM public.vocabularies GROUP BY 1 HAVING count(*)>1) THEN
        RAISE EXCEPTION 'Existing normalized duplicate headwords';
    END IF;
    IF (SELECT count(*) FROM public.vocabularies v WHERE NOT EXISTS
        (SELECT 1 FROM common_new n WHERE n.lookup_key=lower(regexp_replace(btrim(v.word),'\\s+',' ','g'))))<>903
       OR EXISTS (
        SELECT 1 FROM public.vocabularies v WHERE NOT EXISTS (
            SELECT 1 FROM common_baseline k
            WHERE k.lookup_key=lower(regexp_replace(btrim(v.word),'\\s+',' ','g')))
        AND NOT EXISTS (SELECT 1 FROM common_new n WHERE n.lookup_key=lower(regexp_replace(btrim(v.word),'\\s+',' ','g')))
       ) THEN RAISE EXCEPTION 'Catalog differs from the intended 903-word baseline';
    END IF;
END $guard$;
INSERT INTO public.topics(slug,name,symbol)
SELECT x.slug,x.name,x.symbol FROM common_pack p,
jsonb_to_recordset(p.payload->'topics') AS x(slug text,name text,symbol text)
WHERE NOT EXISTS(SELECT 1 FROM public.topics t WHERE t.slug=x.slug) ORDER BY x.slug;
INSERT INTO public.vocabularies(word,ipa,part_of_speech)
SELECT n.word,n.ipa,n.part_of_speech FROM common_new n
WHERE NOT EXISTS(SELECT 1 FROM public.vocabularies v
 WHERE lower(regexp_replace(btrim(v.word),'\\s+',' ','g'))=n.lookup_key)
ORDER BY n.frequency_rank;
CREATE TEMP TABLE common_word_ids ON COMMIT DROP AS
SELECT lower(regexp_replace(btrim(word),'\\s+',' ','g')) AS lookup_key,vocabulary_id FROM public.vocabularies;
CREATE UNIQUE INDEX ON common_word_ids(lookup_key);
UPDATE public.vocabularies v SET ipa=b.ipa FROM common_backfill b
JOIN common_word_ids ids ON ids.lookup_key=b.lookup_key
WHERE v.vocabulary_id=ids.vocabulary_id
AND nullif(btrim(v.ipa),'') IS NULL AND nullif(btrim(b.ipa),'') IS NOT NULL;
INSERT INTO public.vocabulary_meanings(vocabulary_id,meaning_vi)
SELECT v.vocabulary_id,m.value->>'meaning_vi'
FROM common_new n JOIN common_word_ids v ON v.lookup_key=n.lookup_key
CROSS JOIN LATERAL jsonb_array_elements(n.meanings) WITH ORDINALITY AS m(value,ordinality)
WHERE NOT EXISTS(SELECT 1 FROM public.vocabulary_meanings old
 WHERE old.vocabulary_id=v.vocabulary_id AND btrim(old.meaning_vi)=m.value->>'meaning_vi')
ORDER BY v.vocabulary_id,m.ordinality;
INSERT INTO public.vocabulary_meanings(vocabulary_id,meaning_vi)
SELECT v.vocabulary_id,m.value->>'meaning_vi'
FROM common_backfill b JOIN common_word_ids v ON v.lookup_key=b.lookup_key
CROSS JOIN LATERAL jsonb_array_elements(b.meanings) AS m(value)
WHERE NOT EXISTS(SELECT 1 FROM public.vocabulary_meanings old
 WHERE old.vocabulary_id=v.vocabulary_id AND nullif(btrim(old.meaning_vi),'') IS NOT NULL)
ORDER BY v.vocabulary_id;
INSERT INTO public.vocabulary_examples(vocabulary_id,sentence_en,sentence_vi)
SELECT DISTINCT v.vocabulary_id,e.value->>'sentence_en',e.value->>'sentence_vi'
FROM (SELECT lookup_key,examples FROM common_new UNION ALL SELECT lookup_key,examples FROM common_backfill) x
JOIN common_word_ids v ON v.lookup_key=x.lookup_key
CROSS JOIN LATERAL jsonb_array_elements(x.examples) AS e(value)
WHERE NOT EXISTS(SELECT 1 FROM public.vocabulary_examples old WHERE old.vocabulary_id=v.vocabulary_id
 AND old.sentence_en=e.value->>'sentence_en' AND old.sentence_vi IS NOT DISTINCT FROM e.value->>'sentence_vi')
ORDER BY v.vocabulary_id;
INSERT INTO public.vocabulary_topics(vocabulary_id,topic_id)
SELECT v.vocabulary_id,t.topic_id FROM common_new n
JOIN common_word_ids v ON v.lookup_key=n.lookup_key
JOIN public.topics t ON t.slug='common-english' OR t.slug='common-english-'||lpad(n.batch::text,2,'0')
WHERE NOT EXISTS(SELECT 1 FROM public.vocabulary_topics old
 WHERE old.vocabulary_id=v.vocabulary_id AND old.topic_id=t.topic_id);
DO $complete$
BEGIN
    IF (SELECT count(*) FROM public.vocabularies)<>5000 THEN
        RAISE EXCEPTION 'Expected exactly 5000 vocabulary rows';
    END IF;
    IF EXISTS(SELECT 1 FROM common_new n WHERE NOT EXISTS(
        SELECT 1 FROM common_word_ids ids JOIN public.vocabularies v USING(vocabulary_id)
        WHERE ids.lookup_key=n.lookup_key AND v.ipa=n.ipa
        AND v.part_of_speech=n.part_of_speech
        AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(n.meanings) m
          WHERE NOT EXISTS(SELECT 1 FROM public.vocabulary_meanings vm
            WHERE vm.vocabulary_id=v.vocabulary_id AND vm.meaning_vi=m->>'meaning_vi'))
        AND EXISTS(SELECT 1 FROM public.vocabulary_topics vt JOIN public.topics t USING(topic_id)
          WHERE vt.vocabulary_id=v.vocabulary_id AND t.slug='common-english')
        AND EXISTS(SELECT 1 FROM public.vocabulary_topics vt JOIN public.topics t USING(topic_id)
          WHERE vt.vocabulary_id=v.vocabulary_id AND t.slug='common-english-'||lpad(n.batch::text,2,'0'))
    )) THEN RAISE EXCEPTION 'New word coverage failed'; END IF;
END $complete$;
DROP TABLE common_word_ids,common_baseline,common_backfill,common_new,common_pack;
""".replace('PAYLOAD',payload)
sql='-- LensLearn common vocabulary expansion. Retain ATTRIBUTION.md and CC-BY-SA-4.0.\nBEGIN;\n'+body+'COMMIT;\n'
(ROOT/'import_common.sql').write_text(sql,encoding='utf-8')
print(json.dumps({'new_words':len(data['new_words']),'sql_bytes':len(sql.encode()),'sha256':hashlib.sha256(sql.encode()).hexdigest()}))
