-- CreateTable
CREATE TABLE "study_notes" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL DEFAULT '',
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "message_id" UUID,
    "plan_id" UUID,
    "plan_day_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "study_notes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "study_note_references" (
    "note_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "book" TEXT NOT NULL,
    "chapter" INTEGER NOT NULL,
    "verse_start" INTEGER,
    "verse_end" INTEGER,

    CONSTRAINT "study_note_references_pkey" PRIMARY KEY ("note_id","position")
);

-- CreateIndex
CREATE INDEX "study_notes_user_id_updated_at_id_idx" ON "study_notes"("user_id", "updated_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "study_notes_tags_idx" ON "study_notes" USING GIN ("tags");

-- CreateIndex
CREATE INDEX "study_note_references_book_idx" ON "study_note_references"("book");

-- AddForeignKey
ALTER TABLE "study_notes" ADD CONSTRAINT "study_notes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "study_notes" ADD CONSTRAINT "study_notes_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "messages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "study_notes" ADD CONSTRAINT "study_notes_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "reading_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "study_notes" ADD CONSTRAINT "study_notes_plan_day_id_plan_id_fkey" FOREIGN KEY ("plan_day_id", "plan_id") REFERENCES "reading_plan_days"("id", "plan_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "study_note_references" ADD CONSTRAINT "study_note_references_note_id_fkey" FOREIGN KEY ("note_id") REFERENCES "study_notes"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Hand-written invariants.
-- ---------------------------------------------------------------------------

ALTER TABLE "study_notes" ADD CONSTRAINT "study_notes_text_check"
  CHECK (char_length(btrim("title")) BETWEEN 1 AND 200
    AND char_length("body") <= 20000
    AND cardinality("tags") <= 10);
-- A day is always linked together with its plan (MATCH SIMPLE would skip the
-- composite key if only one side were set).
ALTER TABLE "study_notes" ADD CONSTRAINT "study_notes_plan_day_check"
  CHECK ("plan_day_id" IS NULL OR "plan_id" IS NOT NULL);
ALTER TABLE "study_note_references" ADD CONSTRAINT "study_note_references_check" CHECK (
  "position" >= 0
  AND "chapter" BETWEEN 1 AND 150
  AND ("verse_start" IS NULL OR "verse_start" BETWEEN 1 AND 176)
  AND ("verse_end" IS NULL OR ("verse_start" IS NOT NULL AND "verse_end" > "verse_start" AND "verse_end" <= 176))
  AND "book" ~ '^[1-3A-Z][A-Z0-9]{2}$'
);
