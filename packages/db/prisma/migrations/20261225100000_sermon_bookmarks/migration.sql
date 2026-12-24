-- CreateTable
CREATE TABLE "sermon_bookmarks" (
    "user_id" UUID NOT NULL,
    "message_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sermon_bookmarks_pkey" PRIMARY KEY ("user_id","message_id")
);

-- CreateIndex
CREATE INDEX "sermon_bookmarks_user_id_created_at_message_id_idx" ON "sermon_bookmarks"("user_id", "created_at" DESC, "message_id" DESC);

-- AddForeignKey
ALTER TABLE "sermon_bookmarks" ADD CONSTRAINT "sermon_bookmarks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sermon_bookmarks" ADD CONSTRAINT "sermon_bookmarks_message_id_fkey" FOREIGN KEY ("message_id") REFERENCES "messages"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

