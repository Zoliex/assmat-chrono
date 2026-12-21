DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.attendance'::regclass
      AND conname = 'attendance_extra_hours_allocation_valid'
  ) THEN
    ALTER TABLE public.attendance
      ADD CONSTRAINT attendance_extra_hours_allocation_valid CHECK (
        extra_hours_allocation IS NULL OR COALESCE(
          CASE WHEN
            jsonb_typeof(extra_hours_allocation::jsonb) = 'object'
            AND jsonb_typeof(extra_hours_allocation::jsonb -> 'basis') = 'string'
            AND length(extra_hours_allocation::jsonb ->> 'basis') BETWEEN 1 AND 2000
            AND jsonb_typeof(extra_hours_allocation::jsonb -> 'complementaryMinutes') = 'number'
            AND jsonb_typeof(extra_hours_allocation::jsonb -> 'supplementaryMinutes') = 'number'
            AND jsonb_typeof(extra_hours_allocation::jsonb -> 'recoveryMinutes') = 'number'
          THEN
            (extra_hours_allocation::jsonb ->> 'complementaryMinutes')::numeric BETWEEN 0 AND 1440
            AND (extra_hours_allocation::jsonb ->> 'supplementaryMinutes')::numeric BETWEEN 0 AND 1440
            AND (extra_hours_allocation::jsonb ->> 'recoveryMinutes')::numeric BETWEEN 0 AND 1440
            AND mod((extra_hours_allocation::jsonb ->> 'complementaryMinutes')::numeric, 15) = 0
            AND mod((extra_hours_allocation::jsonb ->> 'supplementaryMinutes')::numeric, 15) = 0
            AND mod((extra_hours_allocation::jsonb ->> 'recoveryMinutes')::numeric, 15) = 0
            AND (
              (extra_hours_allocation::jsonb ->> 'complementaryMinutes')::numeric
              + (extra_hours_allocation::jsonb ->> 'supplementaryMinutes')::numeric
              + (extra_hours_allocation::jsonb ->> 'recoveryMinutes')::numeric
            ) <= 1440
          ELSE false END, false
        )
      );
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.attendance'::regclass
      AND conname = 'attendance_extra_hours_reason_valid'
  ) THEN
    ALTER TABLE public.attendance
      ADD CONSTRAINT attendance_extra_hours_reason_valid CHECK (
        extra_hours_allocation IS NULL
        OR NOT (extra_hours_allocation::jsonb ? 'overrunReason')
        OR COALESCE(
          jsonb_typeof(extra_hours_allocation::jsonb -> 'overrunReason') = 'string'
          AND length(extra_hours_allocation::jsonb ->> 'overrunReason') <= 500,
          false
        )
      );
  END IF;
END $$;
