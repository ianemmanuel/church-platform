-- Phase 5: full-text and Scripture-reference discovery.

-- Generated from the immutable revision columns, so it can never drift.
-- Adding it rewrites the table without firing the immutability trigger.
-- Weights: title, then summary and author, then body.
ALTER TABLE "message_revisions" ADD COLUMN "search_vector" tsvector
  GENERATED ALWAYS AS (
    setweight(to_tsvector('english'::regconfig, "title"), 'A')
    || setweight(to_tsvector('english'::regconfig, "excerpt"), 'B')
    || setweight(to_tsvector('english'::regconfig, "author_name"), 'B')
    || setweight(to_tsvector('english'::regconfig, "body"), 'C')
  ) STORED;

-- CreateTable
CREATE TABLE "message_revision_references" (
    "revision_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "book" TEXT NOT NULL,
    "chapter" INTEGER NOT NULL,
    "verse_start" INTEGER,
    "verse_end" INTEGER,

    CONSTRAINT "message_revision_references_pkey" PRIMARY KEY ("revision_id","position")
);

-- CreateIndex
CREATE INDEX "message_revision_references_book_chapter_idx" ON "message_revision_references"("book", "chapter");

-- CreateIndex
CREATE INDEX "messages_first_published_at_id_idx" ON "messages"("first_published_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "message_revisions_search_vector_idx" ON "message_revisions" USING GIN ("search_vector");

-- AddForeignKey
ALTER TABLE "message_revision_references" ADD CONSTRAINT "message_revision_references_revision_id_fkey" FOREIGN KEY ("revision_id") REFERENCES "message_revisions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "message_revision_references" ADD CONSTRAINT "message_revision_references_check" CHECK (
  "position" >= 0
  AND "chapter" BETWEEN 1 AND 150
  AND ("verse_start" IS NULL OR "verse_start" BETWEEN 1 AND 176)
  AND ("verse_end" IS NULL OR ("verse_start" IS NOT NULL AND "verse_end" > "verse_start" AND "verse_end" <= 176))
  AND "book" ~ '^[1-3A-Z][A-Z0-9]{2}$'
);

-- Backfill from the existing snapshots. Revisions themselves are not touched.
INSERT INTO "message_revision_references"
  ("revision_id", "position", "book", "chapter", "verse_start", "verse_end")
SELECT r."id", (t.ordinality - 1)::int, t.item->>'book', (t.item->>'chapter')::int,
       (t.item->>'verseStart')::int, (t.item->>'verseEnd')::int
FROM "message_revisions" r
CROSS JOIN LATERAL jsonb_array_elements(r."scripture") WITH ORDINALITY AS t(item, ordinality)
WHERE jsonb_typeof(r."scripture") = 'array';
