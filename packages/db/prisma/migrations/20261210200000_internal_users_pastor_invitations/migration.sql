-- CreateEnum
CREATE TYPE "user_status" AS ENUM ('ACTIVE', 'DEACTIVATED');

-- CreateEnum
CREATE TYPE "invitation_purpose" AS ENUM ('PASTOR', 'CONTRIBUTOR');

-- CreateEnum
CREATE TYPE "invitation_status" AS ENUM ('SENDING', 'PENDING', 'ACCEPTED', 'EXPIRED', 'REVOKED', 'FAILED');

-- CreateEnum
CREATE TYPE "invitation_failure_reason" AS ENUM ('ACCOUNT_EXISTS', 'CLERK_REJECTED', 'CLERK_UNAVAILABLE', 'NOT_CREATED_AT_CLERK', 'CORRELATION_MISMATCH');

-- CreateEnum
CREATE TYPE "pastor_appointment_status" AS ENUM ('PENDING', 'ACTIVE', 'ENDED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "pastor_office_slot" AS ENUM ('ACTIVE', 'PENDING');

-- CreateEnum
CREATE TYPE "pastor_appointment_end_reason" AS ENUM ('REPLACED', 'ENDED_BY_ADMINISTRATOR', 'IDENTITY_DELETED', 'INVITATION_REVOKED', 'INVITATION_EXPIRED', 'INVITATION_FAILED', 'CONFLICTING_ACTIVE_PASTOR');

-- AlterTable (nullable first; backfilled below, then made NOT NULL)
ALTER TABLE "external_identities" ADD COLUMN     "user_id" UUID;

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "domain" "identity_domain" NOT NULL,
    "first_name" TEXT,
    "last_name" TEXT,
    "display_name" TEXT,
    "status" "user_status" NOT NULL DEFAULT 'ACTIVE',
    "deactivated_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- Backfill: one internal user per existing external identity (no linking).
UPDATE "external_identities" SET "user_id" = uuidv7();
INSERT INTO "users" ("id", "domain", "first_name", "last_name", "status", "deactivated_at", "created_at", "updated_at")
SELECT "user_id", "domain", "first_name", "last_name",
       CASE WHEN "deleted_at" IS NULL THEN 'ACTIVE'::"user_status" ELSE 'DEACTIVATED'::"user_status" END,
       "deleted_at", "created_at", CURRENT_TIMESTAMP
FROM "external_identities";
ALTER TABLE "external_identities" ALTER COLUMN "user_id" SET NOT NULL;

-- CreateTable
CREATE TABLE "invitations" (
    "id" UUID NOT NULL,
    "purpose" "invitation_purpose" NOT NULL,
    "email" TEXT NOT NULL,
    "status" "invitation_status" NOT NULL DEFAULT 'SENDING',
    "outstanding_key" TEXT,
    "clerk_invitation_id" TEXT,
    "expires_at" TIMESTAMPTZ(6),
    "claimed_identity_id" UUID,
    "claimed_at" TIMESTAMPTZ(6),
    "accepted_user_id" UUID,
    "accepted_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "failure_reason" "invitation_failure_reason",
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "invitations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pastor_appointments" (
    "id" UUID NOT NULL,
    "status" "pastor_appointment_status" NOT NULL,
    "office_slot" "pastor_office_slot",
    "user_id" UUID,
    "invitation_id" UUID,
    "replaces_appointment_id" UUID,
    "activated_at" TIMESTAMPTZ(6),
    "ended_at" TIMESTAMPTZ(6),
    "end_reason" "pastor_appointment_end_reason",
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "pastor_appointments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "users_domain_idx" ON "users"("domain");

-- CreateIndex
CREATE UNIQUE INDEX "invitations_outstanding_key_key" ON "invitations"("outstanding_key");

-- CreateIndex
CREATE UNIQUE INDEX "invitations_clerk_invitation_id_key" ON "invitations"("clerk_invitation_id");

-- CreateIndex
CREATE INDEX "invitations_status_idx" ON "invitations"("status");

-- CreateIndex
CREATE UNIQUE INDEX "pastor_appointments_office_slot_key" ON "pastor_appointments"("office_slot");

-- CreateIndex
CREATE UNIQUE INDEX "pastor_appointments_invitation_id_key" ON "pastor_appointments"("invitation_id");

-- CreateIndex
CREATE INDEX "pastor_appointments_user_id_idx" ON "pastor_appointments"("user_id");

-- CreateIndex
CREATE INDEX "pastor_appointments_status_idx" ON "pastor_appointments"("status");

-- CreateIndex
CREATE UNIQUE INDEX "external_identities_user_id_key" ON "external_identities"("user_id");

-- AddForeignKey
ALTER TABLE "external_identities" ADD CONSTRAINT "external_identities_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_claimed_identity_id_fkey" FOREIGN KEY ("claimed_identity_id") REFERENCES "external_identities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_accepted_user_id_fkey" FOREIGN KEY ("accepted_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pastor_appointments" ADD CONSTRAINT "pastor_appointments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pastor_appointments" ADD CONSTRAINT "pastor_appointments_invitation_id_fkey" FOREIGN KEY ("invitation_id") REFERENCES "invitations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pastor_appointments" ADD CONSTRAINT "pastor_appointments_replaces_appointment_id_fkey" FOREIGN KEY ("replaces_appointment_id") REFERENCES "pastor_appointments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Invariants Prisma's schema language cannot express (not managed by Prisma).
-- The office slot is set exactly for ACTIVE/PENDING appointments; with the
-- UNIQUE index on office_slot this allows at most one ACTIVE Pastor and one
-- PENDING appointment, even under concurrent transactions.
ALTER TABLE "pastor_appointments" ADD CONSTRAINT "pastor_appointments_office_slot_check" CHECK (
  ("status" = 'ACTIVE'  AND "office_slot" = 'ACTIVE') OR
  ("status" = 'PENDING' AND "office_slot" = 'PENDING') OR
  ("status" IN ('ENDED', 'CANCELLED') AND "office_slot" IS NULL)
);
-- An active or former Pastor is always a known internal user.
ALTER TABLE "pastor_appointments" ADD CONSTRAINT "pastor_appointments_user_check" CHECK (
  "status" NOT IN ('ACTIVE', 'ENDED') OR ("user_id" IS NOT NULL AND "activated_at" IS NOT NULL)
);
-- Only outstanding invitations hold an outstanding key.
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_outstanding_key_check" CHECK (
  ("status" IN ('SENDING', 'PENDING')) = ("outstanding_key" IS NOT NULL)
);
-- An accepted invitation always names its account.
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_accepted_check" CHECK (
  "status" <> 'ACCEPTED' OR ("accepted_user_id" IS NOT NULL AND "accepted_at" IS NOT NULL)
);
