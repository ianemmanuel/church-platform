-- CreateTable
CREATE TABLE "directory_listings" (
    "user_id" UUID NOT NULL,
    "public_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "directory_listings_pkey" PRIMARY KEY ("user_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "directory_listings_public_id_key" ON "directory_listings"("public_id");

-- AddForeignKey
ALTER TABLE "directory_listings" ADD CONSTRAINT "directory_listings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

