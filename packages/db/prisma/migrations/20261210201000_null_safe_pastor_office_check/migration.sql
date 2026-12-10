-- The original check evaluated to NULL (and therefore passed) when
-- office_slot was NULL for an ACTIVE or PENDING row, which would have let an
-- ACTIVE appointment bypass the UNIQUE office_slot index. NULL-safe version:
ALTER TABLE "pastor_appointments" DROP CONSTRAINT "pastor_appointments_office_slot_check";
ALTER TABLE "pastor_appointments" ADD CONSTRAINT "pastor_appointments_office_slot_check" CHECK (
  CASE "status"
    WHEN 'ACTIVE'  THEN "office_slot" IS NOT DISTINCT FROM 'ACTIVE'::"pastor_office_slot"
    WHEN 'PENDING' THEN "office_slot" IS NOT DISTINCT FROM 'PENDING'::"pastor_office_slot"
    ELSE "office_slot" IS NULL
  END
);
