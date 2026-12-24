-- CreateEnum
CREATE TYPE "audit_source" AS ENUM ('ADMIN_APP', 'CLI', 'CLERK_WEBHOOK');

-- CreateTable
CREATE TABLE "audit_events" (
    "id" UUID NOT NULL,
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "source" "audit_source" NOT NULL,
    "actor_user_id" UUID,
    "action" TEXT NOT NULL,
    "target_type" TEXT NOT NULL,
    "target_id" UUID,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "request_id" TEXT,

    CONSTRAINT "audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "audit_events_occurred_at_id_idx" ON "audit_events"("occurred_at" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "audit_events_action_occurred_at_idx" ON "audit_events"("action", "occurred_at" DESC);

-- CreateIndex
CREATE INDEX "audit_events_actor_user_id_occurred_at_idx" ON "audit_events"("actor_user_id", "occurred_at" DESC);


-- ---------------------------------------------------------------------------
-- Hand-written invariants (Prisma does not model CHECK constraints or triggers).
-- ---------------------------------------------------------------------------

-- A staff action always names who did it; a terminal command never claims to.
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_actor_check" CHECK (
  ("source" <> 'ADMIN_APP' OR "actor_user_id" IS NOT NULL)
  AND ("source" <> 'CLI' OR "actor_user_id" IS NULL)
);

-- Append-only: recorded history cannot be changed or removed.
CREATE FUNCTION "audit_events_append_only"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is append-only (% refused)', TG_OP;
END;
$$;
CREATE TRIGGER "audit_events_no_change"
  BEFORE UPDATE OR DELETE ON "audit_events"
  FOR EACH ROW EXECUTE FUNCTION "audit_events_append_only"();
CREATE TRIGGER "audit_events_no_truncate"
  BEFORE TRUNCATE ON "audit_events"
  FOR EACH STATEMENT EXECUTE FUNCTION "audit_events_append_only"();

-- ---------------------------------------------------------------------------
-- Retire `content.edit_assigned`: no per-item assignment exists, so it never
-- granted anything. Removing its rows changes nobody's effective access.
-- ---------------------------------------------------------------------------
DELETE FROM "permission_assignments" WHERE "permission" = 'content.edit_assigned';

ALTER TABLE "permission_assignments" DROP CONSTRAINT "permission_assignments_contributor_pool_check";
ALTER TABLE "permission_assignments" ADD CONSTRAINT "permission_assignments_contributor_pool_check"
  CHECK (
    "contributor_membership_id" IS NULL
    OR "permission" IN ('content.submit', 'content.edit_own')
  );
ALTER TABLE "permission_assignments" DROP CONSTRAINT "permission_assignments_pastor_pool_check";
ALTER TABLE "permission_assignments" ADD CONSTRAINT "permission_assignments_pastor_pool_check"
  CHECK (
    "pastor_appointment_id" IS NULL
    OR "permission" IN (
      'content.submit', 'content.edit_own',
      'content.review', 'content.publish',
      'contributors.view', 'contributors.invite', 'contributors.manage',
      'plans.manage', 'announcements.manage', 'comments.moderate',
      'analytics.view'
    )
  );
