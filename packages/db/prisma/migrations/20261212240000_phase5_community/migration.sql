-- CreateEnum
CREATE TYPE "comment_status" AS ENUM ('VISIBLE', 'HIDDEN', 'REMOVED', 'DELETED');

-- CreateEnum
CREATE TYPE "announcement_status" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateTable
CREATE TABLE "comments" (
    "id" UUID NOT NULL,
    "public_id" UUID NOT NULL,
    "message_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "parent_id" UUID,
    "body" TEXT NOT NULL,
    "status" "comment_status" NOT NULL DEFAULT 'VISIBLE',
    "edited_at" TIMESTAMPTZ(6),
    "moderated_by_id" UUID,
    "moderated_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "comment_reports" (
    "id" UUID NOT NULL,
    "comment_id" UUID NOT NULL,
    "reporter_id" UUID NOT NULL,
    "reason" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMPTZ(6),
    "resolved_by_id" UUID,

    CONSTRAINT "comment_reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "comment_restrictions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "active_user_id" UUID,
    "reason" TEXT,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lifted_by_id" UUID,
    "lifted_at" TIMESTAMPTZ(6),

    CONSTRAINT "comment_restrictions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "announcements" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL DEFAULT '',
    "status" "announcement_status" NOT NULL DEFAULT 'DRAFT',
    "publish_at" TIMESTAMPTZ(6),
    "expires_at" TIMESTAMPTZ(6),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "announcements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "comments_public_id_key" ON "comments"("public_id");

-- CreateIndex
CREATE INDEX "comments_message_id_parent_id_created_at_idx" ON "comments"("message_id", "parent_id", "created_at");

-- CreateIndex
CREATE INDEX "comments_parent_id_idx" ON "comments"("parent_id");

-- CreateIndex
CREATE INDEX "comments_author_id_created_at_idx" ON "comments"("author_id", "created_at");

-- CreateIndex
CREATE INDEX "comments_created_at_idx" ON "comments"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "comments_id_message_id_key" ON "comments"("id", "message_id");

-- CreateIndex
CREATE INDEX "comment_reports_resolved_at_idx" ON "comment_reports"("resolved_at");

-- CreateIndex
CREATE UNIQUE INDEX "comment_reports_comment_id_reporter_id_key" ON "comment_reports"("comment_id", "reporter_id");

-- CreateIndex
CREATE UNIQUE INDEX "comment_restrictions_active_user_id_key" ON "comment_restrictions"("active_user_id");

-- CreateIndex
CREATE INDEX "comment_restrictions_user_id_idx" ON "comment_restrictions"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "announcements_slug_key" ON "announcements"("slug");

-- CreateIndex
CREATE INDEX "announcements_status_publish_at_idx" ON "announcements"("status", "publish_at" DESC);

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "messages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_parent_id_message_id_fkey" FOREIGN KEY ("parent_id", "message_id") REFERENCES "comments"("id", "message_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_moderated_by_id_fkey" FOREIGN KEY ("moderated_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comment_reports" ADD CONSTRAINT "comment_reports_comment_id_fkey" FOREIGN KEY ("comment_id") REFERENCES "comments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comment_reports" ADD CONSTRAINT "comment_reports_reporter_id_fkey" FOREIGN KEY ("reporter_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comment_reports" ADD CONSTRAINT "comment_reports_resolved_by_id_fkey" FOREIGN KEY ("resolved_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comment_restrictions" ADD CONSTRAINT "comment_restrictions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comment_restrictions" ADD CONSTRAINT "comment_restrictions_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comment_restrictions" ADD CONSTRAINT "comment_restrictions_lifted_by_id_fkey" FOREIGN KEY ("lifted_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Hand-written invariants.
-- ---------------------------------------------------------------------------

-- Deleted and removed comments keep no text; others are 1 to 2000 characters.
ALTER TABLE "comments" ADD CONSTRAINT "comments_body_check" CHECK (
  CASE WHEN "status" IN ('REMOVED', 'DELETED') THEN "body" = ''
       ELSE char_length("body") BETWEEN 1 AND 2000 END
);
ALTER TABLE "comment_reports" ADD CONSTRAINT "comment_reports_check"
  CHECK (("reason" IS NULL OR char_length("reason") <= 500)
    AND ("resolved_at" IS NULL) = ("resolved_by_id" IS NULL));
ALTER TABLE "comment_restrictions" ADD CONSTRAINT "comment_restrictions_check" CHECK (
  ("reason" IS NULL OR char_length("reason") <= 500)
  AND ("active_user_id" IS NULL) = ("lifted_at" IS NOT NULL)
  AND ("lifted_at" IS NULL) = ("lifted_by_id" IS NULL)
  AND ("active_user_id" IS NULL OR "active_user_id" = "user_id")
);
ALTER TABLE "announcements" ADD CONSTRAINT "announcements_check" CHECK (
  "slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
  AND char_length(btrim("title")) BETWEEN 1 AND 160
  AND char_length("body") <= 5000
  AND ("status" <> 'PUBLISHED' OR "publish_at" IS NOT NULL)
  AND ("expires_at" IS NULL OR "publish_at" IS NULL OR "expires_at" > "publish_at")
);

-- One level of replies: a reply's parent is never itself a reply.
CREATE FUNCTION "comments_one_reply_level"() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
  IF NEW."parent_id" IS NOT NULL AND (
    NEW."parent_id" = NEW."id"
    OR EXISTS (SELECT 1 FROM "comments" WHERE "id" = NEW."parent_id" AND "parent_id" IS NOT NULL)
    OR EXISTS (SELECT 1 FROM "comments" WHERE "parent_id" = NEW."id")
  ) THEN
    RAISE EXCEPTION 'comments allow one level of replies';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "comments_reply_depth"
  BEFORE INSERT OR UPDATE OF "parent_id" ON "comments"
  FOR EACH ROW EXECUTE FUNCTION "comments_one_reply_level"();
