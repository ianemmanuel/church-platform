-- Phase 5: four PASTOR-pool permissions (plans, announcements, comment
-- moderation, analytics). Only the Pastor-appointment CHECK changes; the
-- Contributor pool is unchanged. Nothing is granted to anyone here.
ALTER TABLE "permission_assignments" DROP CONSTRAINT "permission_assignments_pastor_pool_check";
ALTER TABLE "permission_assignments" ADD CONSTRAINT "permission_assignments_pastor_pool_check"
  CHECK (
    "pastor_appointment_id" IS NULL
    OR "permission" IN (
      'content.submit', 'content.edit_own', 'content.edit_assigned',
      'content.review', 'content.publish',
      'contributors.view', 'contributors.invite', 'contributors.manage',
      'plans.manage', 'announcements.manage', 'comments.moderate',
      'analytics.view'
    )
  );
