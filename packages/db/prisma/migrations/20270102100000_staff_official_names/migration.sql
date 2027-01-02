-- Names of the Pastor and Contributors are set by the church, not by Clerk.
-- Kept apart from first_name/last_name, which webhook sync keeps writing.

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "official_first_name" TEXT,
ADD COLUMN     "official_last_name" TEXT;

-- AlterTable
ALTER TABLE "invitations" ADD COLUMN     "first_name" TEXT,
ADD COLUMN     "last_name" TEXT;

-- ---------------------------------------------------------------------------
-- Hand-written invariants (Prisma does not model CHECK constraints).
-- ---------------------------------------------------------------------------

-- Both names or neither, and only for privileged accounts.
ALTER TABLE "users" ADD CONSTRAINT "users_official_name_check" CHECK (
  ("official_first_name" IS NULL) = ("official_last_name" IS NULL)
  AND ("official_first_name" IS NULL OR "domain" = 'ADMIN')
);

-- Invitations sent before this migration carry no name.
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_name_check" CHECK (
  ("first_name" IS NULL) = ("last_name" IS NULL)
);
