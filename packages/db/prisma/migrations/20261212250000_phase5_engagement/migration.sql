-- CreateEnum
CREATE TYPE "engagement_kind" AS ENUM ('VIEW', 'READ');

-- CreateTable
CREATE TABLE "engagement_daily" (
    "day" DATE NOT NULL,
    "message_id" UUID NOT NULL,
    "kind" "engagement_kind" NOT NULL,
    "count" INTEGER NOT NULL,

    CONSTRAINT "engagement_daily_pkey" PRIMARY KEY ("day","message_id","kind")
);

-- CreateTable
CREATE TABLE "engagement_dedup" (
    "day" DATE NOT NULL,
    "message_id" UUID NOT NULL,
    "kind" "engagement_kind" NOT NULL,
    "visitor_hash" TEXT NOT NULL,

    CONSTRAINT "engagement_dedup_pkey" PRIMARY KEY ("day","message_id","kind","visitor_hash")
);

-- AddForeignKey
ALTER TABLE "engagement_daily" ADD CONSTRAINT "engagement_daily_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "messages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "engagement_dedup" ADD CONSTRAINT "engagement_dedup_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "messages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Hand-written invariant.
ALTER TABLE "engagement_daily" ADD CONSTRAINT "engagement_daily_count_check" CHECK ("count" >= 1);
