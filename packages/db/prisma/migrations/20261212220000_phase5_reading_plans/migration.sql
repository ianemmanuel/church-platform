-- CreateEnum
CREATE TYPE "reading_plan_status" AS ENUM ('DRAFT', 'PUBLISHED', 'UNPUBLISHED', 'ARCHIVED');

-- CreateTable
CREATE TABLE "reading_plans" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "status" "reading_plan_status" NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by_id" UUID NOT NULL,
    "first_published_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "reading_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reading_plan_days" (
    "id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "title" TEXT,
    "reflection" TEXT,
    "message_id" UUID,

    CONSTRAINT "reading_plan_days_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reading_plan_day_references" (
    "id" UUID NOT NULL,
    "day_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "book" TEXT NOT NULL,
    "chapter" INTEGER NOT NULL,
    "verse_start" INTEGER,
    "verse_end" INTEGER,

    CONSTRAINT "reading_plan_day_references_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reading_plan_enrollments" (
    "id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "started_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(6),

    CONSTRAINT "reading_plan_enrollments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reading_plan_day_completions" (
    "enrollment_id" UUID NOT NULL,
    "day_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "completed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reading_plan_day_completions_pkey" PRIMARY KEY ("enrollment_id","day_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "reading_plans_slug_key" ON "reading_plans"("slug");

-- CreateIndex
CREATE INDEX "reading_plans_status_first_published_at_idx" ON "reading_plans"("status", "first_published_at" DESC);

-- CreateIndex
CREATE INDEX "reading_plan_days_message_id_idx" ON "reading_plan_days"("message_id");

-- CreateIndex
CREATE UNIQUE INDEX "reading_plan_days_plan_id_number_key" ON "reading_plan_days"("plan_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "reading_plan_days_id_plan_id_key" ON "reading_plan_days"("id", "plan_id");

-- CreateIndex
CREATE UNIQUE INDEX "reading_plan_day_references_day_id_position_key" ON "reading_plan_day_references"("day_id", "position");

-- CreateIndex
CREATE INDEX "reading_plan_enrollments_user_id_idx" ON "reading_plan_enrollments"("user_id");

-- CreateIndex
CREATE INDEX "reading_plan_enrollments_started_at_idx" ON "reading_plan_enrollments"("started_at");

-- CreateIndex
CREATE INDEX "reading_plan_enrollments_completed_at_idx" ON "reading_plan_enrollments"("completed_at");

-- CreateIndex
CREATE UNIQUE INDEX "reading_plan_enrollments_plan_id_user_id_key" ON "reading_plan_enrollments"("plan_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "reading_plan_enrollments_id_plan_id_key" ON "reading_plan_enrollments"("id", "plan_id");

-- CreateIndex
CREATE INDEX "reading_plan_day_completions_day_id_idx" ON "reading_plan_day_completions"("day_id");

-- AddForeignKey
ALTER TABLE "reading_plans" ADD CONSTRAINT "reading_plans_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reading_plan_days" ADD CONSTRAINT "reading_plan_days_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "reading_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reading_plan_days" ADD CONSTRAINT "reading_plan_days_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "messages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reading_plan_day_references" ADD CONSTRAINT "reading_plan_day_references_day_id_fkey" FOREIGN KEY ("day_id") REFERENCES "reading_plan_days"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reading_plan_enrollments" ADD CONSTRAINT "reading_plan_enrollments_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "reading_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reading_plan_enrollments" ADD CONSTRAINT "reading_plan_enrollments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reading_plan_day_completions" ADD CONSTRAINT "reading_plan_day_completions_enrollment_id_plan_id_fkey" FOREIGN KEY ("enrollment_id", "plan_id") REFERENCES "reading_plan_enrollments"("id", "plan_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reading_plan_day_completions" ADD CONSTRAINT "reading_plan_day_completions_day_id_plan_id_fkey" FOREIGN KEY ("day_id", "plan_id") REFERENCES "reading_plan_days"("id", "plan_id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Hand-written invariants.
-- ---------------------------------------------------------------------------

ALTER TABLE "reading_plans" ADD CONSTRAINT "reading_plans_slug_check"
  CHECK ("slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length("slug") <= 100);
ALTER TABLE "reading_plans" ADD CONSTRAINT "reading_plans_text_check"
  CHECK (char_length(btrim("title")) BETWEEN 1 AND 120 AND char_length("description") <= 2000);
-- Anything that has been public records when it first was.
ALTER TABLE "reading_plans" ADD CONSTRAINT "reading_plans_published_check"
  CHECK ("status" NOT IN ('PUBLISHED', 'UNPUBLISHED') OR "first_published_at" IS NOT NULL);

ALTER TABLE "reading_plan_days" ADD CONSTRAINT "reading_plan_days_check"
  CHECK ("number" BETWEEN 1 AND 366
    AND ("title" IS NULL OR char_length("title") <= 120)
    AND ("reflection" IS NULL OR char_length("reflection") <= 1000));

ALTER TABLE "reading_plan_day_references" ADD CONSTRAINT "reading_plan_day_references_check" CHECK (
  "position" >= 0
  AND "chapter" BETWEEN 1 AND 150
  AND ("verse_start" IS NULL OR "verse_start" BETWEEN 1 AND 176)
  AND ("verse_end" IS NULL OR ("verse_start" IS NOT NULL AND "verse_end" > "verse_start" AND "verse_end" <= 176))
  AND "book" ~ '^[1-3A-Z][A-Z0-9]{2}$'
);

-- The day structure is frozen once a plan has been published: no day can be
-- added, removed, renumbered or moved. (Text and references stay editable.)
CREATE FUNCTION "reading_plan_days_frozen"() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
DECLARE target uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."number" = OLD."number" AND NEW."plan_id" = OLD."plan_id" AND NEW."id" = OLD."id" THEN
      RETURN NEW;
    END IF;
    target := OLD."plan_id";
  ELSIF TG_OP = 'DELETE' THEN
    target := OLD."plan_id";
  ELSE
    target := NEW."plan_id";
  END IF;
  IF EXISTS (SELECT 1 FROM "reading_plans" WHERE "id" = target AND "first_published_at" IS NOT NULL) THEN
    RAISE EXCEPTION 'the days of a published reading plan are frozen (% refused)', TG_OP;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "reading_plan_days_frozen_structure"
  BEFORE INSERT OR UPDATE OR DELETE ON "reading_plan_days"
  FOR EACH ROW EXECUTE FUNCTION "reading_plan_days_frozen"();
