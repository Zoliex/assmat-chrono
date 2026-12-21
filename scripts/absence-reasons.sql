BEGIN;

ALTER TABLE public.attendance
  DROP CONSTRAINT IF EXISTS attendance_absence_reason_valid,
  ADD CONSTRAINT attendance_absence_reason_valid
    CHECK (absence_reason IS NULL OR (status = 'absent' AND absence_reason IN (
      'not_scheduled', 'planned', 'caregiver_leave', 'caregiver_absence', 'public_holiday'
    )));

COMMIT;
