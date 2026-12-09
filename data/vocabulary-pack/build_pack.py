"""Build offline learning data and PostgreSQL import; standard library only."""
from __future__ import annotations

import csv
import hashlib
import io
import json
import re
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PHONES = {
    'AA': 'ɑ', 'AE': 'æ', 'AH': 'ʌ', 'AO': 'ɔ', 'AW': 'aʊ', 'AY': 'aɪ',
    'B': 'b', 'CH': 'tʃ', 'D': 'd', 'DH': 'ð', 'EH': 'ɛ', 'ER': 'ɝ',
    'EY': 'eɪ', 'F': 'f', 'G': 'ɡ', 'HH': 'h', 'IH': 'ɪ', 'IY': 'i',
    'JH': 'dʒ', 'K': 'k', 'L': 'l', 'M': 'm', 'N': 'n', 'NG': 'ŋ',
    'OW': 'oʊ', 'OY': 'ɔɪ', 'P': 'p', 'R': 'ɹ', 'S': 's', 'SH': 'ʃ',
    'T': 't', 'TH': 'θ', 'UH': 'ʊ', 'UW': 'u', 'V': 'v', 'W': 'w',
    'Y': 'j', 'Z': 'z', 'ZH': 'ʒ',
}
# Select the pronunciation matching the authored example for heteronyms.
PRONUNCIATION_OVERRIDES = {
    'read': 'R IY1 D', 'wind': 'W IH1 N D', 'wound': 'W UW1 N D',
    'close': 'K L OW1 Z', 'live': 'L IH1 V',
    # Editorial stress correction; the default CMU entry reverses the two stresses.
    'accountability': 'AH0 K AW2 N T AH0 B IH1 L IH0 T IY0',
}
POS_OVERRIDES = {word: 'adverb' for word in ('today', 'yesterday', 'tomorrow')}
POS_OVERRIDES.update({word: 'number' for word in (
    'one two three four five six seven eight nine ten eleven twelve twenty hundred thousand'
).split()})


def read_dictionary():
    pronunciations = {}
    onsets = set()
    for line in (ROOT / 'sources/cmudict.dict').read_text(encoding='utf-8').splitlines():
        parts = line.split('#', 1)[0].split()
        if len(parts) < 2:
            continue
        word, phones = parts[0], parts[1:]
        pronunciations.setdefault(re.sub(r'\(\d+\)$', '', word), phones)
        first_vowel = next((i for i, phone in enumerate(phones) if phone[-1:].isdigit()), None)
        if first_vowel is not None:
            onset = tuple(phones[:first_vowel])
            if all(phone in PHONES for phone in onset) and 'NG' not in onset:
                onsets.add(onset)
    for word, phones in PRONUNCIATION_OVERRIDES.items():
        pronunciations[word] = phones.split()
    # This compound is absent from CMUdict; combine its attested components.
    pronunciations['stomachache'] = pronunciations['stomach'] + [
        phone.replace('1', '2') for phone in pronunciations['ache']
    ]
    # Proper-name onsets in CMUdict include clusters such as /dm/. Restrict
    # automatic syllabification to ordinary English onsets.
    clusters = '''P R|P L|B R|B L|T R|D R|K R|K L|G R|G L|F R|F L|TH R|SH R|
    S K|S L|S M|S N|S P|S T|S W|T W|K W|D W|G W|HH W|
    S P R|S P L|S T R|S K R|S K W|S K L|
    P Y|B Y|K Y|G Y|F Y|V Y|M Y|N Y|HH Y|T Y|D Y|S Y|TH Y'''
    onsets = {(), *((phone,) for phone in PHONES if phone not in {
        'AA', 'AE', 'AH', 'AO', 'AW', 'AY', 'EH', 'ER', 'EY', 'IH', 'IY',
        'OW', 'OY', 'UH', 'UW', 'NG', 'ZH'
    })}
    onsets.update(tuple(cluster.split()) for cluster in clusters.split('|') if cluster.strip())
    return pronunciations, onsets


def to_ipa(phones, onsets):
    vowels = [i for i, phone in enumerate(phones) if phone[-1:].isdigit()]
    if not vowels:
        raise ValueError(f'No vowel: {phones}')
    starts = [0]
    for left, right in zip(vowels, vowels[1:]):
        start = right
        # Longest valid onset gives a readable broad phonemic transcription.
        for candidate in range(left + 1, right + 1):
            if tuple(phones[candidate:right]) in onsets:
                start = candidate
                break
        starts.append(start)
    stress = {}
    if len(vowels) > 1:
        for start, vowel in zip(starts, vowels):
            digit = phones[vowel][-1]
            if digit in ('1', '2'):
                stress[start] = 'ˈ' if digit == '1' else 'ˌ'
    result = []
    for index, phone in enumerate(phones):
        base = phone.rstrip('012')
        value = PHONES[base]
        if phone == 'AH0':
            value = 'ə'
        elif phone == 'ER0':
            value = 'ɚ'
        result.append(stress.get(index, '') + value)
    return ''.join(result)


def parse_content():
    rows, topics = [], []
    section = None
    for number, raw in enumerate((ROOT / 'content.txt').read_text(encoding='utf-8').splitlines(), 1):
        line = raw.strip()
        if not line or line.startswith('#'):
            continue
        if line.startswith('[') and line.endswith(']'):
            slug, name, symbol, level, pos = line[1:-1].split('|')
            section = {'slug': slug, 'name': name, 'symbol': symbol, 'level': level, 'pos': pos}
            topics.append({key: section[key] for key in ('slug', 'name', 'symbol')})
            continue
        if section is None:
            raise ValueError(f'Missing topic on line {number}')
        cells = line.split('|')
        if len(cells) != 4:
            raise ValueError(f'Expected four cells on line {number}')
        word, meaning, example, translation = cells
        rows.append(dict(word=word, meaning_vi=meaning, sentence_en=example, sentence_vi=translation,
                         topic_slug=section['slug'], level=section['level'],
                         part_of_speech=POS_OVERRIDES.get(word, section['pos'])))
    return topics, rows


def sql_literal(value):
    return "'" + value.replace("'", "''") + "'"


def build_sql(topics, rows):
    topic_json = sql_literal(json.dumps(topics, ensure_ascii=False))
    row_json = sql_literal(json.dumps(rows, ensure_ascii=False))
    return f"""-- LensLearn vocabulary pack v1: 525 words; UTF-8; PostgreSQL.
-- Target: existing project schema after Alembic 0002 or later.
-- Preserves existing nonempty vocabulary fields, meanings and examples.
-- Examples from this pack are appended only if the sentence is absent.
-- Run the complete file in the intended database's pgAdmin Query Tool.
-- Uses a single transaction; stop and ROLLBACK on error.
BEGIN;
SET LOCAL lock_timeout = '10s';
SET LOCAL statement_timeout = '60s';
SET LOCAL standard_conforming_strings = on;
LOCK TABLE public.vocabularies IN SHARE ROW EXCLUSIVE MODE;

CREATE TEMP TABLE lenslearn_pack_topics (
    slug text PRIMARY KEY, name text NOT NULL, symbol text NOT NULL
) ON COMMIT DROP;
INSERT INTO lenslearn_pack_topics
SELECT * FROM jsonb_to_recordset({topic_json}::jsonb)
AS x(slug text, name text, symbol text);

CREATE TEMP TABLE lenslearn_pack_words (
    word text PRIMARY KEY, meaning_vi text NOT NULL, sentence_en text NOT NULL,
    sentence_vi text NOT NULL, topic_slug text NOT NULL, level text NOT NULL,
    part_of_speech text NOT NULL, ipa text NOT NULL
) ON COMMIT DROP;
INSERT INTO lenslearn_pack_words
SELECT word, meaning_vi, sentence_en, sentence_vi, topic_slug, level, part_of_speech, ipa
FROM jsonb_to_recordset({row_json}::jsonb)
AS x(word text, meaning_vi text, sentence_en text, sentence_vi text,
     topic_slug text, level text, part_of_speech text, ipa text);

DO $pack$
BEGIN
    IF EXISTS (
        SELECT 1 FROM public.vocabularies v
        JOIN lenslearn_pack_words p ON lower(btrim(v.word)) = p.word
        GROUP BY p.word HAVING count(*) > 1
    ) THEN
        RAISE EXCEPTION 'Duplicate normalized vocabulary in target; resolve before import';
    END IF;
END
$pack$;

INSERT INTO public.topics (slug, name, symbol)
SELECT slug, name, symbol FROM lenslearn_pack_topics
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.vocabularies (word, ipa, part_of_speech, level)
SELECT p.word, p.ipa, p.part_of_speech, p.level FROM lenslearn_pack_words p
WHERE NOT EXISTS (
    SELECT 1 FROM public.vocabularies v WHERE lower(btrim(v.word)) = p.word
);

UPDATE public.vocabularies v SET
    ipa = coalesce(nullif(btrim(v.ipa), ''), p.ipa),
    part_of_speech = coalesce(nullif(btrim(v.part_of_speech), ''), p.part_of_speech),
    level = coalesce(nullif(btrim(v.level), ''), p.level)
FROM lenslearn_pack_words p
WHERE lower(btrim(v.word)) = p.word
  AND (nullif(btrim(v.ipa), '') IS NULL OR nullif(btrim(v.part_of_speech), '') IS NULL
       OR nullif(btrim(v.level), '') IS NULL);

-- Repair one empty meaning row if present; meaningful existing meanings stay intact.
UPDATE public.vocabulary_meanings m SET meaning_vi = p.meaning_vi
FROM public.vocabularies v JOIN lenslearn_pack_words p ON lower(btrim(v.word)) = p.word
WHERE m.vocabulary_id = v.vocabulary_id
  AND nullif(btrim(m.meaning_vi), '') IS NULL
  AND m.meaning_id = (
      SELECT min(m2.meaning_id) FROM public.vocabulary_meanings m2
      WHERE m2.vocabulary_id = v.vocabulary_id AND nullif(btrim(m2.meaning_vi), '') IS NULL
  )
  AND NOT EXISTS (
      SELECT 1 FROM public.vocabulary_meanings valid
      WHERE valid.vocabulary_id = v.vocabulary_id AND nullif(btrim(valid.meaning_vi), '') IS NOT NULL
  );

INSERT INTO public.vocabulary_meanings (vocabulary_id, meaning_vi)
SELECT v.vocabulary_id, p.meaning_vi FROM public.vocabularies v
JOIN lenslearn_pack_words p ON lower(btrim(v.word)) = p.word
WHERE NOT EXISTS (
    SELECT 1 FROM public.vocabulary_meanings m
    WHERE m.vocabulary_id = v.vocabulary_id AND nullif(btrim(m.meaning_vi), '') IS NOT NULL
);

INSERT INTO public.vocabulary_examples (vocabulary_id, sentence_en, sentence_vi)
SELECT v.vocabulary_id, p.sentence_en, p.sentence_vi FROM public.vocabularies v
JOIN lenslearn_pack_words p ON lower(btrim(v.word)) = p.word
WHERE NOT EXISTS (
    SELECT 1 FROM public.vocabulary_examples e
    WHERE e.vocabulary_id = v.vocabulary_id AND btrim(e.sentence_en) = p.sentence_en
);

INSERT INTO public.vocabulary_topics (vocabulary_id, topic_id)
SELECT v.vocabulary_id, t.topic_id FROM lenslearn_pack_words p
JOIN public.vocabularies v ON lower(btrim(v.word)) = p.word
JOIN public.topics t ON t.slug = p.topic_slug
ON CONFLICT DO NOTHING;

-- Keep this result: every coverage count should equal 525.
SELECT count(*) AS pack_words,
    count(*) FILTER (WHERE nullif(btrim(v.ipa), '') IS NOT NULL) AS with_ipa,
    count(*) FILTER (WHERE nullif(btrim(v.part_of_speech), '') IS NOT NULL) AS with_part_of_speech,
    count(*) FILTER (WHERE EXISTS (
        SELECT 1 FROM public.vocabulary_meanings m WHERE m.vocabulary_id=v.vocabulary_id
        AND nullif(btrim(m.meaning_vi), '') IS NOT NULL
    )) AS with_meaning,
    count(*) FILTER (WHERE EXISTS (
        SELECT 1 FROM public.vocabulary_examples e WHERE e.vocabulary_id=v.vocabulary_id
        AND nullif(btrim(e.sentence_en), '') IS NOT NULL
    )) AS with_example
FROM public.vocabularies v JOIN lenslearn_pack_words p ON lower(btrim(v.word))=p.word;
COMMIT;
"""


def main():
    topics, rows = parse_content()
    dictionary, onsets = read_dictionary()
    missing, selected = [], {}
    for row in rows:
        parts = row['word'].split()
        if not all(part in dictionary for part in parts):
            missing.append(row['word'])
            continue
        selected[row['word']] = [dictionary[part] for part in parts]
        row['ipa'] = '/' + ' '.join(to_ipa(dictionary[part], onsets) for part in parts) + '/'
        if row['word'] == 'stomachache':
            row['ipa'] = '/' + to_ipa(dictionary['stomach'], onsets) + 'ˌ' + to_ipa(dictionary['ache'], onsets) + '/'
    if missing:
        raise ValueError(f'Missing pronunciation source: {missing}')
    words = [row['word'] for row in rows]
    assert len(rows) == 525, len(rows)
    assert len(set(words)) == len(rows), [word for word, n in Counter(words).items() if n > 1]
    assert len(topics) == len({t['slug'] for t in topics}) == 21
    assert set(Counter(r['topic_slug'] for r in rows).values()) == {25}
    issues = []
    for row in rows:
        word = row['word']
        if not all(isinstance(value, str) and value.strip() for value in row.values()):
            issues.append([word, 'empty field'])
        if not re.fullmatch(r"[a-z]+(?:[ '\-][a-z]+)*", word):
            issues.append([word, 'unsupported game spelling'])
        if len(word) > 100 or len(row['ipa']) > 100 or len(row['part_of_speech']) > 30:
            issues.append([word, 'schema field too long'])
        if sum(ch.isalpha() for ch in word) > 24:
            issues.append([word, 'too long for game'])
        if not re.search(r'\b' + re.escape(word) + r'\b', row['sentence_en'], re.I):
            issues.append([word, 'example must contain exact target word'])
        if row['level'] not in {'BEGINNER', 'INTERMEDIATE', 'ADVANCED'}:
            issues.append([word, 'unsupported database level'])
    if issues:
        raise ValueError(issues)
    metadata = {
        'pack_id': 'lenslearn-vocabulary-v1', 'prepared_on': '2026-10-22',
        'word_count': len(rows), 'topic_count': len(topics),
        'level_policy': 'Editorial teaching bands, not certified CEFR assignments.',
        'pronunciation': 'Broad US IPA automatically converted from pinned CMUdict ARPABET, with documented heteronym/stress selections and stomach+ache compound; not a recording or a certified dictionary.',
        'content': 'Original authored Vietnamese meanings and bilingual examples; no dictionary prose copied.',
        'audio': 'No audio files or invented audio URLs; use existing Android TTS.',
    }
    (ROOT / 'vocabulary.json').write_text(json.dumps({'metadata': metadata, 'topics': topics, 'words': rows}, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    stream = io.StringIO(newline='')
    writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
    writer.writeheader()
    writer.writerows(rows)
    (ROOT / 'vocabulary.csv').write_text(stream.getvalue(), encoding='utf-8-sig', newline='')
    (ROOT / 'import_postgresql.sql').write_text(build_sql(topics, rows), encoding='utf-8')
    (ROOT / 'sources/selected_pronunciations.json').write_text(json.dumps(selected, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    checks = {
        'metadata': metadata, 'levels': dict(Counter(r['level'] for r in rows)),
        'topics': {t['slug']: {'name': t['name'], 'words': 25} for t in topics},
        'checks': {'unique_words': True, 'nonempty_fields': True, 'examples_contain_target': True,
                   'schema_limits': True, 'game_spellings': True, 'source_pronunciations': len(selected)},
        'sha256': {name: hashlib.sha256((ROOT / name).read_bytes()).hexdigest()
                   for name in ['content.txt', 'vocabulary.csv', 'vocabulary.json', 'import_postgresql.sql', 'sources/cmudict.dict']},
    }
    (ROOT / 'validation.json').write_text(json.dumps(checks, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'words': len(rows), 'topics': len(topics), 'levels': checks['levels'], 'checks': 'passed'}))


if __name__ == '__main__':
    main()
