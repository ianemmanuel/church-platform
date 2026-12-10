-- CreateEnum
CREATE TYPE "identity_domain" AS ENUM ('PUBLIC', 'ADMIN');

-- CreateEnum
CREATE TYPE "external_identity_status" AS ENUM ('ACTIVE', 'BANNED', 'DELETED');

-- CreateEnum
CREATE TYPE "webhook_event_outcome" AS ENUM ('APPLIED', 'IGNORED_STALE', 'IGNORED_DELETED');

-- CreateTable
CREATE TABLE "external_identities" (
    "id" UUID NOT NULL,
    "domain" "identity_domain" NOT NULL,
    "issuer" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "primary_email" TEXT,
    "first_name" TEXT,
    "last_name" TEXT,
    "status" "external_identity_status" NOT NULL DEFAULT 'ACTIVE',
    "banned" BOOLEAN NOT NULL DEFAULT false,
    "deleted_at" TIMESTAMPTZ(6),
    "provider_created_at" TIMESTAMPTZ(6),
    "provider_updated_at" TIMESTAMPTZ(6),
    "last_event_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "external_identities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "clerk_webhook_events" (
    "id" UUID NOT NULL,
    "domain" "identity_domain" NOT NULL,
    "svix_id" TEXT NOT NULL,
    "event_type" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "outcome" "webhook_event_outcome" NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL,
    "processed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "clerk_webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "external_identities_domain_idx" ON "external_identities"("domain");

-- CreateIndex
CREATE UNIQUE INDEX "external_identities_issuer_subject_key" ON "external_identities"("issuer", "subject");

-- CreateIndex
CREATE UNIQUE INDEX "clerk_webhook_events_domain_svix_id_key" ON "clerk_webhook_events"("domain", "svix_id");
