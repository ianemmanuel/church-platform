-- CreateEnum
CREATE TYPE "message_status" AS ENUM ('DRAFT', 'SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED', 'PUBLISHED', 'UNPUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "message_review_decision" AS ENUM ('CHANGES_REQUESTED', 'APPROVED');

-- CreateEnum
CREATE TYPE "storage_provider" AS ENUM ('SUPABASE');

-- CreateEnum
CREATE TYPE "media_purpose" AS ENUM ('MESSAGE_COVER');

-- CreateEnum
CREATE TYPE "media_upload_status" AS ENUM ('PENDING_UPLOAD', 'UPLOADED', 'ATTACHED', 'CLEANUP_PENDING', 'DELETED');

-- CreateTable
CREATE TABLE "messages" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "excerpt" TEXT NOT NULL DEFAULT '',
    "body" TEXT NOT NULL DEFAULT '',
    "reading_minutes" INTEGER NOT NULL DEFAULT 1,
    "cover_media_id" UUID,
    "cover_alt" TEXT,
    "status" "message_status" NOT NULL DEFAULT 'DRAFT',
    "author_id" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "submitted_at" TIMESTAMPTZ(6),
    "approved_at" TIMESTAMPTZ(6),
    "approved_by_id" UUID,
    "first_published_at" TIMESTAMPTZ(6),
    "live_revision_id" UUID,
    "archived_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "message_scripture_references" (
    "id" UUID NOT NULL,
    "message_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "book" TEXT NOT NULL,
    "chapter" INTEGER NOT NULL,
    "verse_start" INTEGER,
    "verse_end" INTEGER,

    CONSTRAINT "message_scripture_references_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "topics" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "topics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "message_topics" (
    "message_id" UUID NOT NULL,
    "topic_id" UUID NOT NULL,

    CONSTRAINT "message_topics_pkey" PRIMARY KEY ("message_id","topic_id")
);

-- CreateTable
CREATE TABLE "message_revisions" (
    "id" UUID NOT NULL,
    "message_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "excerpt" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "reading_minutes" INTEGER NOT NULL,
    "cover_media_id" UUID,
    "cover_alt" TEXT,
    "scripture" JSONB NOT NULL,
    "scripture_books" TEXT[],
    "topics" JSONB NOT NULL,
    "topic_slugs" TEXT[],
    "author_name" TEXT NOT NULL,
    "author_id" UUID NOT NULL,
    "approved_by_id" UUID NOT NULL,
    "approved_at" TIMESTAMPTZ(6) NOT NULL,
    "published_by_id" UUID NOT NULL,
    "published_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "message_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "message_reviews" (
    "id" UUID NOT NULL,
    "message_id" UUID NOT NULL,
    "reviewer_id" UUID NOT NULL,
    "decision" "message_review_decision" NOT NULL,
    "note" TEXT,
    "message_version" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "message_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_uploads" (
    "id" UUID NOT NULL,
    "purpose" "media_purpose" NOT NULL,
    "provider" "storage_provider" NOT NULL DEFAULT 'SUPABASE',
    "bucket" TEXT NOT NULL,
    "object_path" TEXT NOT NULL,
    "uploader_id" UUID NOT NULL,
    "expected_mime_type" TEXT NOT NULL,
    "max_bytes" INTEGER NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "status" "media_upload_status" NOT NULL DEFAULT 'PENDING_UPLOAD',
    "verified_size" INTEGER,
    "verified_mime_type" TEXT,
    "verified_width" INTEGER,
    "verified_height" INTEGER,
    "message_id" UUID,
    "attached_at" TIMESTAMPTZ(6),
    "cleanup_reason" TEXT,
    "cleanup_attempts" INTEGER NOT NULL DEFAULT 0,
    "last_cleanup_error" TEXT,
    "next_cleanup_at" TIMESTAMPTZ(6),
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "media_uploads_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "messages_slug_key" ON "messages"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "messages_live_revision_id_key" ON "messages"("live_revision_id");

-- CreateIndex
CREATE INDEX "messages_status_updated_at_idx" ON "messages"("status", "updated_at" DESC);

-- CreateIndex
CREATE INDEX "messages_author_id_updated_at_idx" ON "messages"("author_id", "updated_at" DESC);

-- CreateIndex
CREATE INDEX "messages_cover_media_id_idx" ON "messages"("cover_media_id");

-- CreateIndex
CREATE INDEX "message_scripture_references_book_idx" ON "message_scripture_references"("book");

-- CreateIndex
CREATE UNIQUE INDEX "message_scripture_references_message_id_position_key" ON "message_scripture_references"("message_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "topics_slug_key" ON "topics"("slug");

-- CreateIndex
CREATE INDEX "message_topics_topic_id_idx" ON "message_topics"("topic_id");

-- CreateIndex
CREATE INDEX "message_revisions_published_at_idx" ON "message_revisions"("published_at" DESC);

-- CreateIndex
CREATE INDEX "message_revisions_scripture_books_idx" ON "message_revisions" USING GIN ("scripture_books");

-- CreateIndex
CREATE INDEX "message_revisions_topic_slugs_idx" ON "message_revisions" USING GIN ("topic_slugs");

-- CreateIndex
CREATE INDEX "message_revisions_cover_media_id_idx" ON "message_revisions"("cover_media_id");

-- CreateIndex
CREATE UNIQUE INDEX "message_revisions_message_id_number_key" ON "message_revisions"("message_id", "number");

-- CreateIndex
CREATE INDEX "message_reviews_message_id_created_at_idx" ON "message_reviews"("message_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "media_uploads_status_expires_at_idx" ON "media_uploads"("status", "expires_at");

-- CreateIndex
CREATE INDEX "media_uploads_status_next_cleanup_at_idx" ON "media_uploads"("status", "next_cleanup_at");

-- CreateIndex
CREATE INDEX "media_uploads_uploader_id_status_idx" ON "media_uploads"("uploader_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "media_uploads_bucket_object_path_key" ON "media_uploads"("bucket", "object_path");

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_cover_media_id_fkey" FOREIGN KEY ("cover_media_id") REFERENCES "media_uploads"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "messages" ADD CONSTRAINT "messages_live_revision_id_fkey" FOREIGN KEY ("live_revision_id") REFERENCES "message_revisions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_scripture_references" ADD CONSTRAINT "message_scripture_references_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_topics" ADD CONSTRAINT "message_topics_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_topics" ADD CONSTRAINT "message_topics_topic_id_fkey" FOREIGN KEY ("topic_id") REFERENCES "topics"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_revisions" ADD CONSTRAINT "message_revisions_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "messages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_revisions" ADD CONSTRAINT "message_revisions_cover_media_id_fkey" FOREIGN KEY ("cover_media_id") REFERENCES "media_uploads"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_revisions" ADD CONSTRAINT "message_revisions_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_revisions" ADD CONSTRAINT "message_revisions_approved_by_id_fkey" FOREIGN KEY ("approved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_revisions" ADD CONSTRAINT "message_revisions_published_by_id_fkey" FOREIGN KEY ("published_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_reviews" ADD CONSTRAINT "message_reviews_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "messages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "message_reviews" ADD CONSTRAINT "message_reviews_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_uploads" ADD CONSTRAINT "media_uploads_uploader_id_fkey" FOREIGN KEY ("uploader_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_uploads" ADD CONSTRAINT "media_uploads_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "messages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Hand-written invariants (Prisma does not model CHECK constraints/triggers).
-- ---------------------------------------------------------------------------

-- URL-safe slug.
ALTER TABLE "messages" ADD CONSTRAINT "messages_slug_check"
  CHECK ("slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length("slug") <= 100);
ALTER TABLE "topics" ADD CONSTRAINT "topics_slug_check"
  CHECK ("slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length("slug") <= 100);

ALTER TABLE "messages" ADD CONSTRAINT "messages_title_check"
  CHECK (char_length(btrim("title")) BETWEEN 1 AND 200);
ALTER TABLE "messages" ADD CONSTRAINT "messages_excerpt_check"
  CHECK (char_length("excerpt") <= 500);
ALTER TABLE "messages" ADD CONSTRAINT "messages_body_check"
  CHECK (char_length("body") <= 100000);
ALTER TABLE "messages" ADD CONSTRAINT "messages_reading_minutes_check"
  CHECK ("reading_minutes" >= 1);

-- Workflow consistency: what each status must (or must not) carry.
--   * anything past DRAFT was submitted at least once;
--   * a live revision exists exactly when it is publicly readable: PUBLISHED
--     has one, UNPUBLISHED and ARCHIVED never do;
--   * a live revision implies the message was published before (slug frozen);
--   * APPROVED/PUBLISHED/UNPUBLISHED carry the approval of the working copy.
ALTER TABLE "messages" ADD CONSTRAINT "messages_workflow_check" CHECK (
  ("status" NOT IN ('SUBMITTED', 'CHANGES_REQUESTED', 'APPROVED', 'PUBLISHED', 'UNPUBLISHED')
    OR "submitted_at" IS NOT NULL)
  AND ("status" <> 'PUBLISHED' OR "live_revision_id" IS NOT NULL)
  AND ("status" NOT IN ('UNPUBLISHED', 'ARCHIVED') OR "live_revision_id" IS NULL)
  AND ("live_revision_id" IS NULL OR "first_published_at" IS NOT NULL)
  AND ("status" NOT IN ('APPROVED', 'PUBLISHED', 'UNPUBLISHED')
    OR ("approved_at" IS NOT NULL AND "approved_by_id" IS NOT NULL))
  AND (("approved_at" IS NULL) = ("approved_by_id" IS NULL))
  AND (("status" = 'ARCHIVED') = ("archived_at" IS NOT NULL))
);

-- Structured Scripture references.
ALTER TABLE "message_scripture_references" ADD CONSTRAINT "message_scripture_references_check" CHECK (
  "position" >= 0
  AND "chapter" BETWEEN 1 AND 150
  AND ("verse_start" IS NULL OR "verse_start" BETWEEN 1 AND 176)
  AND ("verse_end" IS NULL OR ("verse_start" IS NOT NULL AND "verse_end" > "verse_start" AND "verse_end" <= 176))
  AND "book" ~ '^[1-3A-Z][A-Z0-9]{2}$'
);

ALTER TABLE "message_revisions" ADD CONSTRAINT "message_revisions_number_check"
  CHECK ("number" >= 1);

-- Published revisions are immutable: no UPDATE, no DELETE, for anyone.
CREATE FUNCTION "message_revisions_immutable"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'message_revisions rows are immutable (% refused)', TG_OP;
END;
$$;
CREATE TRIGGER "message_revisions_no_change"
  BEFORE UPDATE OR DELETE ON "message_revisions"
  FOR EACH ROW EXECUTE FUNCTION "message_revisions_immutable"();

-- A reviewer must say what to change.
ALTER TABLE "message_reviews" ADD CONSTRAINT "message_reviews_note_check" CHECK (
  "decision" <> 'CHANGES_REQUESTED' OR char_length(btrim(coalesce("note", ''))) > 0
);
ALTER TABLE "message_reviews" ADD CONSTRAINT "message_reviews_note_length_check"
  CHECK ("note" IS NULL OR char_length("note") <= 2000);

-- Media: only a small allow-list of image types, server-shaped object paths,
-- and a state machine whose states imply the data they need.
ALTER TABLE "media_uploads" ADD CONSTRAINT "media_uploads_mime_check"
  CHECK ("expected_mime_type" IN ('image/jpeg', 'image/png', 'image/webp'));
ALTER TABLE "media_uploads" ADD CONSTRAINT "media_uploads_verified_mime_check"
  CHECK ("verified_mime_type" IS NULL OR "verified_mime_type" = "expected_mime_type");
ALTER TABLE "media_uploads" ADD CONSTRAINT "media_uploads_path_check"
  CHECK ("object_path" ~ '^[a-z0-9-]+/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$');
ALTER TABLE "media_uploads" ADD CONSTRAINT "media_uploads_size_check"
  CHECK ("max_bytes" BETWEEN 1 AND 52428800
    AND ("verified_size" IS NULL OR ("verified_size" BETWEEN 1 AND "max_bytes")));
ALTER TABLE "media_uploads" ADD CONSTRAINT "media_uploads_state_check" CHECK (
  ("status" NOT IN ('UPLOADED', 'ATTACHED')
    OR ("verified_size" IS NOT NULL AND "verified_mime_type" IS NOT NULL))
  AND ("status" <> 'ATTACHED' OR ("message_id" IS NOT NULL AND "attached_at" IS NOT NULL))
  AND (("status" = 'DELETED') = ("deleted_at" IS NOT NULL))
  AND ("status" <> 'CLEANUP_PENDING' OR "cleanup_reason" IS NOT NULL)
);
