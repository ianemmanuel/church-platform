
-- CreateEnum
CREATE TYPE "contributor_status" AS ENUM ('ACTIVE', 'SUSPENDED', 'REMOVED');

-- AlterEnum
ALTER TYPE "user_status" ADD VALUE 'SUSPENDED';

-- CreateTable
CREATE TABLE "super_admin_grants" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "bootstrap_slot" BOOLEAN,
    "granted_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "super_admin_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contributor_memberships" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" "contributor_status" NOT NULL DEFAULT 'ACTIVE',
    "current_user_id" UUID,
    "invitation_id" UUID,
    "removed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "contributor_memberships_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permission_assignments" (
    "id" UUID NOT NULL,
    "permission" TEXT NOT NULL,
    "pastor_appointment_id" UUID,
    "contributor_membership_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "permission_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "super_admin_grants_user_id_key" ON "super_admin_grants"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "super_admin_grants_bootstrap_slot_key" ON "super_admin_grants"("bootstrap_slot");

-- CreateIndex
CREATE UNIQUE INDEX "contributor_memberships_current_user_id_key" ON "contributor_memberships"("current_user_id");

-- CreateIndex
CREATE UNIQUE INDEX "contributor_memberships_invitation_id_key" ON "contributor_memberships"("invitation_id");

-- CreateIndex
CREATE INDEX "contributor_memberships_user_id_idx" ON "contributor_memberships"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "permission_assignments_pastor_appointment_id_permission_key" ON "permission_assignments"("pastor_appointment_id", "permission");

-- CreateIndex
CREATE UNIQUE INDEX "permission_assignments_contributor_membership_id_permission_key" ON "permission_assignments"("contributor_membership_id", "permission");

-- AddForeignKey
ALTER TABLE "super_admin_grants" ADD CONSTRAINT "super_admin_grants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contributor_memberships" ADD CONSTRAINT "contributor_memberships_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contributor_memberships" ADD CONSTRAINT "contributor_memberships_invitation_id_fkey" FOREIGN KEY ("invitation_id") REFERENCES "invitations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permission_assignments" ADD CONSTRAINT "permission_assignments_pastor_appointment_id_fkey" FOREIGN KEY ("pastor_appointment_id") REFERENCES "pastor_appointments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "permission_assignments" ADD CONSTRAINT "permission_assignments_contributor_membership_id_fkey" FOREIGN KEY ("contributor_membership_id") REFERENCES "contributor_memberships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Hand-written invariants (Prisma does not model CHECK constraints).
-- ---------------------------------------------------------------------------

-- Bootstrap marker is TRUE or NULL; with the UNIQUE index above there is at
-- most one bootstrap SUPER_ADMIN grant, ever.
ALTER TABLE "super_admin_grants" ADD CONSTRAINT "super_admin_grants_bootstrap_slot_check"
  CHECK ("bootstrap_slot" IS NULL OR "bootstrap_slot" = TRUE);

-- One current (ACTIVE or SUSPENDED) membership per user: current_user_id
-- mirrors user_id until the membership is REMOVED (NULL-safe).
ALTER TABLE "contributor_memberships" ADD CONSTRAINT "contributor_memberships_current_check"
  CHECK (
    CASE "status"
      WHEN 'REMOVED'::"contributor_status"
        THEN "current_user_id" IS NULL AND "removed_at" IS NOT NULL
      ELSE "current_user_id" IS NOT DISTINCT FROM "user_id" AND "removed_at" IS NULL
    END
  );

-- Every assignment belongs to exactly one role grant.
ALTER TABLE "permission_assignments" ADD CONSTRAINT "permission_assignments_single_target_check"
  CHECK (num_nonnulls("pastor_appointment_id", "contributor_membership_id") = 1);

-- Permission pools (must match apps/api/src/authorization/permissions.ts; a
-- test fails if they drift). SUPER_ADMIN-pool permissions are never
-- assignable: SUPER_ADMIN holds every permission implicitly.
--   Contributor membership: CONTRIBUTOR pool only.
ALTER TABLE "permission_assignments" ADD CONSTRAINT "permission_assignments_contributor_pool_check"
  CHECK (
    "contributor_membership_id" IS NULL
    OR "permission" IN ('content.submit', 'content.edit_own', 'content.edit_assigned')
  );
--   Pastor appointment: PASTOR and CONTRIBUTOR pools.
ALTER TABLE "permission_assignments" ADD CONSTRAINT "permission_assignments_pastor_pool_check"
  CHECK (
    "pastor_appointment_id" IS NULL
    OR "permission" IN (
      'content.submit', 'content.edit_own', 'content.edit_assigned',
      'content.review', 'content.publish',
      'contributors.view', 'contributors.invite', 'contributors.manage'
    )
  );
