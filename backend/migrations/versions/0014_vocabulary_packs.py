"""Add ten themed English–Vietnamese vocabulary packs."""
from collections import Counter
from pathlib import Path

from alembic import op
from sqlalchemy import text


revision = "0014_vocabulary_packs"
down_revision = "0013_payment_status_lookup"
branch_labels = None
depends_on = None


def load_packs():
    rows = []
    topic = None
    source = Path(__file__).with_suffix(".txt")
    for line in source.read_text(encoding="utf-8").splitlines():
        if line.startswith("# "):
            slug, name, symbol = line[2:].split("|")
            topic = {"slug": f"pack-{slug}", "name": name, "symbol": symbol}
        else:
            if topic is None:
                raise ValueError("Missing topic header in vocabulary pack data")
            word, ipa, meaning, definition, sentence, translation = line.split("|")
            rows.append({**topic, "word": word, "ipa": f"/{ipa}/", "meaning": meaning,
                         "definition": definition, "sentence": sentence, "translation": translation})
    counts = Counter(row["slug"] for row in rows)
    if len(counts) != 10 or set(counts.values()) != {30} or len({row["word"] for row in rows}) != 300:
        raise ValueError("Expected ten packs containing thirty distinct entries each")
    return rows


def upgrade():
    connection = op.get_bind()
    connection.execute(text("""
        CREATE TEMP TABLE vocabulary_pack_seed (
            slug text, name text, symbol text, word text PRIMARY KEY, ipa text,
            meaning text, definition text, sentence text, translation text, vocabulary_id bigint
        ) ON COMMIT DROP
    """))
    connection.execute(text("""
        INSERT INTO vocabulary_pack_seed (slug, name, symbol, word, ipa, meaning, definition, sentence, translation)
        VALUES (:slug, :name, :symbol, :word, :ipa, :meaning, :definition, :sentence, :translation)
    """), load_packs())

    connection.execute(text("""
        INSERT INTO vocabularies (word, ipa, part_of_speech, level)
        SELECT seed.word, seed.ipa, 'noun', 'INTERMEDIATE'
        FROM vocabulary_pack_seed AS seed
        WHERE NOT EXISTS (SELECT 1 FROM vocabularies v WHERE lower(btrim(v.word)) = seed.word)
        ON CONFLICT (word) DO NOTHING
    """))
    connection.execute(text("""
        UPDATE vocabulary_pack_seed AS seed SET vocabulary_id = (
            SELECT v.vocabulary_id FROM vocabularies v WHERE lower(btrim(v.word)) = seed.word
            ORDER BY (v.word = seed.word) DESC, v.vocabulary_id LIMIT 1
        )
    """))
    protected = connection.execute(text("""
        SELECT s.word FROM vocabulary_pack_seed s
        LEFT JOIN topics new_topic ON new_topic.slug = s.slug
        WHERE coalesce(new_topic.is_paid, false) = false
          AND EXISTS (SELECT 1 FROM vocabulary_topics vt JOIN topics t USING (topic_id)
                      WHERE vt.vocabulary_id = s.vocabulary_id AND t.is_paid)
          AND NOT EXISTS (SELECT 1 FROM vocabulary_topics vt JOIN topics t USING (topic_id)
                          WHERE vt.vocabulary_id = s.vocabulary_id AND NOT t.is_paid)
        ORDER BY s.word
    """)).scalars().all()
    if protected:
        raise RuntimeError(f"Vocabulary pack migration would publish paid-only entries: {', '.join(protected)}")

    connection.execute(text("""
        INSERT INTO topics (slug, name, symbol)
        SELECT DISTINCT slug, name, symbol FROM vocabulary_pack_seed ORDER BY slug
        ON CONFLICT (slug) DO NOTHING
    """))
    connection.execute(text("""
        UPDATE vocabularies v SET
            ipa = coalesce(nullif(btrim(v.ipa), ''), s.ipa),
            part_of_speech = coalesce(nullif(btrim(v.part_of_speech), ''), 'noun'),
            level = coalesce(nullif(btrim(v.level), ''), 'INTERMEDIATE')
        FROM vocabulary_pack_seed s WHERE v.vocabulary_id = s.vocabulary_id
    """))
    connection.execute(text("""
        UPDATE vocabulary_meanings m SET definition_en = s.definition
        FROM vocabulary_pack_seed s
        WHERE m.vocabulary_id = s.vocabulary_id AND lower(btrim(m.meaning_vi)) = lower(s.meaning)
          AND nullif(btrim(m.definition_en), '') IS NULL
    """))
    connection.execute(text("""
        INSERT INTO vocabulary_meanings (vocabulary_id, meaning_vi, definition_en)
        SELECT s.vocabulary_id, s.meaning, s.definition FROM vocabulary_pack_seed s
        WHERE NOT EXISTS (SELECT 1 FROM vocabulary_meanings m WHERE m.vocabulary_id = s.vocabulary_id
                          AND lower(btrim(m.meaning_vi)) = lower(s.meaning))
    """))
    connection.execute(text("""
        UPDATE vocabulary_examples e SET sentence_vi = s.translation
        FROM vocabulary_pack_seed s
        WHERE e.vocabulary_id = s.vocabulary_id AND lower(btrim(e.sentence_en)) = lower(s.sentence)
          AND nullif(btrim(e.sentence_vi), '') IS NULL
    """))
    connection.execute(text("""
        INSERT INTO vocabulary_examples (vocabulary_id, sentence_en, sentence_vi)
        SELECT s.vocabulary_id, s.sentence, s.translation FROM vocabulary_pack_seed s
        WHERE NOT EXISTS (SELECT 1 FROM vocabulary_examples e WHERE e.vocabulary_id = s.vocabulary_id
                          AND lower(btrim(e.sentence_en)) = lower(s.sentence))
    """))
    connection.execute(text("""
        INSERT INTO vocabulary_topics (topic_id, vocabulary_id)
        SELECT t.topic_id, s.vocabulary_id FROM vocabulary_pack_seed s JOIN topics t USING (slug)
        ON CONFLICT DO NOTHING
    """))


def downgrade():
    # Preserve imported words, admin edits, and any learner data linked to the packs.
    pass
