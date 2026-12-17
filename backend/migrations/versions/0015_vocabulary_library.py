"""Merge the 2026-12-17 vocabulary library without restoring account data."""
from pathlib import Path

from alembic import op
from sqlalchemy import text

revision = "0015_vocabulary_library"
down_revision = "0014_vocabulary_packs"
branch_labels = None
depends_on = None


def upgrade():
    db = op.get_bind()
    source = Path(__file__).with_suffix(".json").read_text(encoding="utf-8")
    db.execute(text("""
        INSERT INTO topics (slug, name, symbol, is_paid, price_vnd)
        SELECT slug, name, symbol, is_paid, price_vnd
        FROM jsonb_to_recordset(CAST(:data AS jsonb)->'topics')
          AS t(slug text, name text, symbol text, is_paid boolean, price_vnd integer)
        ON CONFLICT (slug) DO NOTHING
    """), {"data": source})
    db.execute(text("""
        CREATE TEMP TABLE library_seed ON COMMIT DROP AS
        SELECT *, lower(trim(word)) AS key_word
        FROM jsonb_to_recordset(CAST(:data AS jsonb)->'words')
          AS w(word text, ipa text, part_of_speech text, level text, audio_url text,
               topics jsonb, meanings jsonb, examples jsonb, relations jsonb)
    """), {"data": source})
    db.execute(text("""
        INSERT INTO vocabularies (word, ipa, part_of_speech, level, audio_url)
        SELECT word, ipa, part_of_speech, level, audio_url FROM library_seed s
        WHERE NOT EXISTS (SELECT FROM vocabularies v WHERE lower(trim(v.word)) = s.key_word)
        ON CONFLICT (word) DO NOTHING
    """))
    db.execute(text("""
        CREATE TEMP TABLE library_words ON COMMIT DROP AS
        SELECT DISTINCT ON (s.key_word) s.*, v.vocabulary_id
        FROM library_seed s JOIN vocabularies v ON lower(trim(v.word)) = s.key_word
        ORDER BY s.key_word, (v.word = s.word) DESC, v.vocabulary_id
    """))
    db.execute(text("""
        UPDATE vocabularies v SET
            ipa = coalesce(nullif(trim(v.ipa), ''), s.ipa),
            part_of_speech = coalesce(nullif(trim(v.part_of_speech), ''), s.part_of_speech),
            level = coalesce(nullif(trim(v.level), ''), s.level),
            audio_url = coalesce(nullif(trim(v.audio_url), ''), s.audio_url)
        FROM library_words s WHERE v.vocabulary_id = s.vocabulary_id
    """))
    # Do not unlock existing VIP-only words through the free TOEIC/common lists.
    db.execute(text("""
        WITH protected AS (
            SELECT vocabulary_id FROM vocabulary_topics JOIN topics USING (topic_id)
            GROUP BY vocabulary_id HAVING bool_and(is_paid)
        )
        INSERT INTO vocabulary_topics (vocabulary_id, topic_id)
        SELECT s.vocabulary_id, t.topic_id FROM library_words s
        CROSS JOIN LATERAL jsonb_array_elements_text(s.topics) AS a(slug)
        JOIN topics t ON t.slug = a.slug
        WHERE t.is_paid OR NOT EXISTS (
            SELECT FROM protected p WHERE p.vocabulary_id = s.vocabulary_id
        )
        ON CONFLICT DO NOTHING
    """))
    for field, primary, secondary in [
        ("meanings", "meaning_vi", "definition_en"),
        ("examples", "sentence_en", "sentence_vi"),
    ]:
        db.execute(text(f"""
            WITH entries AS (
                SELECT vocabulary_id, item->>0 AS label, item->>1 AS detail
                FROM library_words CROSS JOIN LATERAL jsonb_array_elements({field}) item
            ), enriched AS (
                UPDATE vocabulary_{field} x SET {secondary} = e.detail FROM entries e
                WHERE x.vocabulary_id = e.vocabulary_id AND e.detail IS NOT NULL
                  AND lower(trim(x.{primary})) = lower(trim(e.label))
                  AND nullif(trim(x.{secondary}), '') IS NULL
            )
            INSERT INTO vocabulary_{field} (vocabulary_id, {primary}, {secondary})
            SELECT vocabulary_id, label, detail FROM entries e
            WHERE NOT EXISTS (
                SELECT FROM vocabulary_{field} x WHERE x.vocabulary_id = e.vocabulary_id
                  AND lower(trim(x.{primary})) = lower(trim(e.label))
            )
        """))
    db.execute(text("""
        INSERT INTO vocabulary_relations
            (vocabulary_id, related_vocabulary_id, related_text, relation_type)
        SELECT s.vocabulary_id, r.vocabulary_id, item->>1, item->>2
        FROM library_words s CROSS JOIN LATERAL jsonb_array_elements(s.relations) item
        LEFT JOIN library_words r ON r.word = item->>0
        WHERE NOT EXISTS (
            SELECT FROM vocabulary_relations x WHERE x.vocabulary_id = s.vocabulary_id
              AND x.related_vocabulary_id IS NOT DISTINCT FROM r.vocabulary_id
              AND x.related_text IS NOT DISTINCT FROM (item->>1)
              AND x.relation_type = item->>2
        )
    """))


def downgrade():
    # Words can be referenced by learning history and purchases after the merge.
    pass
