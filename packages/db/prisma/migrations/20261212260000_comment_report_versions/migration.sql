-- A report is about one version of a comment's text.
ALTER TABLE "comment_reports" ADD COLUMN "content_at" TIMESTAMPTZ(6);

-- Millisecond precision, matching what the API writes.
UPDATE "comment_reports" AS r
SET "content_at" = date_trunc('milliseconds', COALESCE(c."edited_at", c."created_at"))
FROM "comments" AS c
WHERE c."id" = r."comment_id";

ALTER TABLE "comment_reports" ALTER COLUMN "content_at" SET NOT NULL;

DROP INDEX "comment_reports_comment_id_reporter_id_key";

CREATE UNIQUE INDEX "comment_reports_comment_id_reporter_id_content_at_key" ON "comment_reports"("comment_id", "reporter_id", "content_at");
