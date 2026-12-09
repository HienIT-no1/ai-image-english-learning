"""Build a repeatable PostgreSQL import from the PDF's extracted content only."""
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
POS = {
    'n.': 'noun', 'v.': 'verb', 'adj.': 'adjective', 'adv.': 'adverb',
    'prep.': 'preposition', 'phr.': 'phrase', 'v.phr.': 'phrasal verb',
    'adj.phr.': 'adjectival phrase', 'adv.phr.': 'adverbial phrase',
}


def canonical_pos(source):
    result = '/'.join(dict.fromkeys(POS[p] for p in source.split('/')))
    assert len(result) <= 30, result
    return result


def main():
    extracted = json.loads((ROOT / 'extracted_vocabulary.json').read_text(encoding='utf-8'))
    rows = [dict(row, word=row['word'].casefold(), part_of_speech=canonical_pos(row['pos_source']),
                 typed_meaning=f"({row['pos_source']}) {row['meaning_vi']}") for row in extracted['rows']]
    assert len(rows) == 800 and len({row['word'] for row in rows}) == 799
    topics = [{'slug': 'toeic-listening', 'name': 'TOEIC Listening', 'symbol': '🎧'}]
    topics += [{'slug': f'toeic-listening-test-{t:02}', 'name': f'TOEIC Listening - Test {t:02}', 'symbol': '🎧'} for t in range(1, 11)]
    payload = {'source': extracted['source'], 'source_sha256': extracted['source_sha256'],
               'row_count': 800, 'unique_words': 799, 'topics': topics, 'rows': rows,
               'policy': 'Only PDF content. No inferred IPA, CEFR level, audio URL or example sentence.'}
    (ROOT / 'import_data.json').write_text(json.dumps(payload, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    def literal(data):
        return "'" + json.dumps(data, ensure_ascii=False).replace("'", "''") + "'::jsonb"
    topic_data = literal(topics)
    row_data = literal(rows)
    sql = f"""-- TOEIC Listening PDF import. Source SHA-256: {extracted['source_sha256']}
-- 800 source entries, 799 unique headwords. Repeated printed pages are excluded.
-- Existing catalog IDs/content stay unchanged. All source POS labels are retained
-- with their Vietnamese senses; no audio, IPA, level or examples are invented.
-- Run the COMPLETE file in the correct project's database, after migrations.
BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '90s';
SET LOCAL standard_conforming_strings = on;
LOCK TABLE public.topics, public.vocabularies, public.vocabulary_meanings,
           public.vocabulary_topics IN SHARE ROW EXCLUSIVE MODE;

CREATE TEMP TABLE toeic_source_topics (slug text PRIMARY KEY, name text, symbol text) ON COMMIT DROP;
INSERT INTO toeic_source_topics
SELECT * FROM jsonb_to_recordset({topic_data}) AS x(slug text, name text, symbol text);

CREATE TEMP TABLE toeic_source_rows (
    test integer, number integer, page integer, word text, pos_source text,
    meaning_vi text, part_of_speech text, typed_meaning text,
    PRIMARY KEY(test, number)
) ON COMMIT DROP;
INSERT INTO toeic_source_rows
SELECT test, number, page, word, pos_source, meaning_vi, part_of_speech, typed_meaning
FROM jsonb_to_recordset({row_data})
AS x(test integer, number integer, page integer, word text, pos_source text,
     meaning_vi text, part_of_speech text, typed_meaning text);

DO $check$
BEGIN
    IF (SELECT count(*) FROM toeic_source_rows) <> 800
       OR (SELECT count(DISTINCT word) FROM toeic_source_rows) <> 799 THEN
        RAISE EXCEPTION 'Incomplete TOEIC source data';
    END IF;
    IF EXISTS (
        SELECT 1 FROM public.vocabularies v
        JOIN (SELECT DISTINCT word FROM toeic_source_rows) p
          ON lower(regexp_replace(btrim(v.word), '\\s+', ' ', 'g'))=p.word
        GROUP BY p.word HAVING count(*)>1
    ) THEN
        RAISE EXCEPTION 'Ambiguous existing headwords; resolve duplicate rows before import';
    END IF;
END
$check$;

INSERT INTO public.topics (slug,name,symbol)
SELECT p.slug,p.name,p.symbol FROM toeic_source_topics p
WHERE NOT EXISTS (SELECT 1 FROM public.topics t WHERE t.slug=p.slug)
ORDER BY p.slug;

INSERT INTO public.vocabularies (word,part_of_speech)
SELECT p.word,p.part_of_speech FROM (
    SELECT word,string_agg(DISTINCT part_of_speech,'/' ORDER BY part_of_speech) AS part_of_speech,
           min(test*100+number) AS source_order
    FROM toeic_source_rows GROUP BY word
) p
WHERE NOT EXISTS (
    SELECT 1 FROM public.vocabularies v
    WHERE lower(regexp_replace(btrim(v.word), '\\s+', ' ', 'g'))=p.word
)
ORDER BY p.source_order;

-- Do not globally relabel an existing word that already has another meaning.
-- For example, book keeps its old noun meaning; the new verb sense is separate.
UPDATE public.vocabularies v SET part_of_speech=p.part_of_speech
FROM (
    SELECT word,string_agg(DISTINCT part_of_speech,'/' ORDER BY part_of_speech) AS part_of_speech
    FROM toeic_source_rows GROUP BY word
) p
WHERE lower(regexp_replace(btrim(v.word), '\\s+', ' ', 'g'))=p.word
  AND nullif(btrim(v.part_of_speech),'') IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.vocabulary_meanings m
    WHERE m.vocabulary_id=v.vocabulary_id AND nullif(btrim(m.meaning_vi),'') IS NOT NULL
  );

INSERT INTO public.vocabulary_meanings (vocabulary_id,meaning_vi)
SELECT v.vocabulary_id,p.typed_meaning FROM (
    SELECT DISTINCT word,typed_meaning FROM toeic_source_rows
) p JOIN public.vocabularies v
  ON lower(regexp_replace(btrim(v.word), '\\s+', ' ', 'g'))=p.word
WHERE NOT EXISTS (
    SELECT 1 FROM public.vocabulary_meanings m
    WHERE m.vocabulary_id=v.vocabulary_id AND btrim(m.meaning_vi)=p.typed_meaning
)
ORDER BY v.vocabulary_id,p.typed_meaning;

INSERT INTO public.vocabulary_topics (vocabulary_id,topic_id)
SELECT DISTINCT v.vocabulary_id,t.topic_id FROM toeic_source_rows p
JOIN public.vocabularies v ON lower(regexp_replace(btrim(v.word), '\\s+', ' ', 'g'))=p.word
JOIN public.topics t ON t.slug='toeic-listening'
    OR t.slug='toeic-listening-test-'||lpad(p.test::text,2,'0')
WHERE NOT EXISTS (
    SELECT 1 FROM public.vocabulary_topics vt
    WHERE vt.vocabulary_id=v.vocabulary_id AND vt.topic_id=t.topic_id
);

-- Completeness assertion: every PDF occurrence has its word, typed meaning,
-- umbrella topic and correct Test topic. A failure rolls back the whole import.
DO $coverage$
BEGIN
    IF EXISTS (
        SELECT 1 FROM toeic_source_rows p WHERE NOT EXISTS (
            SELECT 1 FROM public.vocabularies v
            WHERE lower(regexp_replace(btrim(v.word), '\\s+', ' ', 'g'))=p.word
              AND EXISTS (SELECT 1 FROM public.vocabulary_meanings m
                          WHERE m.vocabulary_id=v.vocabulary_id AND btrim(m.meaning_vi)=p.typed_meaning)
              AND EXISTS (SELECT 1 FROM public.vocabulary_topics vt JOIN public.topics t USING(topic_id)
                          WHERE vt.vocabulary_id=v.vocabulary_id AND t.slug='toeic-listening')
              AND EXISTS (SELECT 1 FROM public.vocabulary_topics vt JOIN public.topics t USING(topic_id)
                          WHERE vt.vocabulary_id=v.vocabulary_id
                          AND t.slug='toeic-listening-test-'||lpad(p.test::text,2,'0'))
        )
    ) THEN
        RAISE EXCEPTION 'TOEIC source coverage verification failed';
    END IF;
END
$coverage$;
SELECT 800 AS source_entries,799 AS distinct_pdf_headwords,
       (SELECT count(*) FROM public.vocabularies) AS total_catalog_words;
COMMIT;
"""
    (ROOT / 'import_toeic.sql').write_text(sql, encoding='utf-8')
    (ROOT / 'build_validation.json').write_text(json.dumps({
        'source_sha256': extracted['source_sha256'], 'words': 799, 'source_entries': 800,
        'printed_entries': 1600, 'paired_pages_identical': True, 'tests': 10,
        'sql_sha256': hashlib.sha256(sql.encode('utf-8')).hexdigest(),
        'all_fields_present': all(r['word'] and r['meaning_vi'] and r['part_of_speech'] for r in rows),
        'maximum_pos_length': max(len(r['part_of_speech']) for r in rows),
    }, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'words':799,'source_rows':800,'topics':11,'sql_ready':True}))


if __name__ == '__main__':
    main()
