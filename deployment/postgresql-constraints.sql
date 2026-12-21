-- Assmat Chrono: premiere installation PostgreSQL vide uniquement.

-- Appliquer apres le snapshot Directus, avec psql -v ON_ERROR_STOP=1.

-- Aucun compte ni aucune donnee metier ne sont crees.

BEGIN;

CREATE EXTENSION IF NOT EXISTS btree_gist;

DO $assmat$
BEGIN
  IF EXISTS (SELECT 1 FROM public.children)
    OR EXISTS (SELECT 1 FROM public.attendance)
    OR EXISTS (SELECT 1 FROM public.contract_schedule_periods)
    OR EXISTS (SELECT 1 FROM public.contract_week_resets) THEN
    RAISE EXCEPTION 'Kit reserve a une premiere installation sans donnees metier. Sauvegarder et preparer une migration adaptee.';
  END IF;
END
$assmat$;

CREATE UNIQUE INDEX IF NOT EXISTS attendance_child_date_unique ON public.attendance (child, date);

DO $assmat$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.attendance'::regclass AND conname = 'attendance_absence_no_activities') THEN
    ALTER TABLE public."attendance" ADD CONSTRAINT "attendance_absence_no_activities" CHECK ((((status)::text <> 'absent'::text) OR (activities IS NULL) OR ((activities)::jsonb = '[]'::jsonb)));
  END IF;
END
$assmat$;

DO $assmat$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.attendance'::regclass AND conname = 'attendance_absence_no_hours') THEN
    ALTER TABLE public."attendance" ADD CONSTRAINT "attendance_absence_no_hours" CHECK ((((status)::text <> 'absent'::text) OR ((arrival IS NULL) AND (departure IS NULL))));
  END IF;
END
$assmat$;

DO $assmat$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.attendance'::regclass AND conname = 'attendance_absence_reason_valid') THEN
    ALTER TABLE public."attendance" ADD CONSTRAINT "attendance_absence_reason_valid" CHECK (((absence_reason IS NULL) OR (((status)::text = 'absent'::text) AND ((absence_reason)::text = ANY ((ARRAY['not_scheduled'::character varying, 'planned'::character varying, 'caregiver_leave'::character varying, 'caregiver_absence'::character varying, 'public_holiday'::character varying])::text[])))));
  END IF;
END
$assmat$;

DO $assmat$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.attendance'::regclass AND conname = 'attendance_extra_hours_allocation_valid') THEN
    ALTER TABLE public."attendance" ADD CONSTRAINT "attendance_extra_hours_allocation_valid" CHECK (((extra_hours_allocation IS NULL) OR COALESCE(
CASE
    WHEN ((jsonb_typeof((extra_hours_allocation)::jsonb) = 'object'::text) AND (jsonb_typeof(((extra_hours_allocation)::jsonb -> 'basis'::text)) = 'string'::text) AND ((length(((extra_hours_allocation)::jsonb ->> 'basis'::text)) >= 1) AND (length(((extra_hours_allocation)::jsonb ->> 'basis'::text)) <= 2000)) AND (jsonb_typeof(((extra_hours_allocation)::jsonb -> 'complementaryMinutes'::text)) = 'number'::text) AND (jsonb_typeof(((extra_hours_allocation)::jsonb -> 'supplementaryMinutes'::text)) = 'number'::text) AND (jsonb_typeof(((extra_hours_allocation)::jsonb -> 'recoveryMinutes'::text)) = 'number'::text)) THEN ((((((extra_hours_allocation)::jsonb ->> 'complementaryMinutes'::text))::numeric >= (0)::numeric) AND ((((extra_hours_allocation)::jsonb ->> 'complementaryMinutes'::text))::numeric <= (1440)::numeric)) AND (((((extra_hours_allocation)::jsonb ->> 'supplementaryMinutes'::text))::numeric >= (0)::numeric) AND ((((extra_hours_allocation)::jsonb ->> 'supplementaryMinutes'::text))::numeric <= (1440)::numeric)) AND (((((extra_hours_allocation)::jsonb ->> 'recoveryMinutes'::text))::numeric >= (0)::numeric) AND ((((extra_hours_allocation)::jsonb ->> 'recoveryMinutes'::text))::numeric <= (1440)::numeric)) AND (mod((((extra_hours_allocation)::jsonb ->> 'complementaryMinutes'::text))::numeric, (15)::numeric) = (0)::numeric) AND (mod((((extra_hours_allocation)::jsonb ->> 'supplementaryMinutes'::text))::numeric, (15)::numeric) = (0)::numeric) AND (mod((((extra_hours_allocation)::jsonb ->> 'recoveryMinutes'::text))::numeric, (15)::numeric) = (0)::numeric) AND ((((((extra_hours_allocation)::jsonb ->> 'complementaryMinutes'::text))::numeric + (((extra_hours_allocation)::jsonb ->> 'supplementaryMinutes'::text))::numeric) + (((extra_hours_allocation)::jsonb ->> 'recoveryMinutes'::text))::numeric) <= (1440)::numeric))
    ELSE false
END, false)));
  END IF;
END
$assmat$;

DO $assmat$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.attendance'::regclass AND conname = 'attendance_extra_hours_reason_valid') THEN
    ALTER TABLE public."attendance" ADD CONSTRAINT "attendance_extra_hours_reason_valid" CHECK (((extra_hours_allocation IS NULL) OR (NOT ((extra_hours_allocation)::jsonb ? 'overrunReason'::text)) OR COALESCE(((jsonb_typeof(((extra_hours_allocation)::jsonb -> 'overrunReason'::text)) = 'string'::text) AND (length(((extra_hours_allocation)::jsonb ->> 'overrunReason'::text)) <= 500)), false)));
  END IF;
END
$assmat$;

DO $assmat$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.attendance'::regclass AND conname = 'attendance_hours_order') THEN
    ALTER TABLE public."attendance" ADD CONSTRAINT "attendance_hours_order" CHECK (((arrival IS NULL) OR (departure IS NULL) OR (departure > arrival)));
  END IF;
END
$assmat$;

DO $assmat$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.attendance'::regclass AND conname = 'attendance_note_length') THEN
    ALTER TABLE public."attendance" ADD CONSTRAINT "attendance_note_length" CHECK (((note IS NULL) OR (char_length(note) <= 500)));
  END IF;
END
$assmat$;

DO $assmat$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.attendance'::regclass AND conname = 'attendance_status_valid') THEN
    ALTER TABLE public."attendance" ADD CONSTRAINT "attendance_status_valid" CHECK (((status)::text = ANY ((ARRAY['present'::character varying, 'absent'::character varying])::text[])));
  END IF;
END
$assmat$;

DO $assmat$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.children'::regclass AND conname = 'children_contract_dates_valid') THEN
    ALTER TABLE public."children" ADD CONSTRAINT "children_contract_dates_valid" CHECK (((contract_start_date IS NULL) OR (contract_end_date IS NULL) OR (contract_end_date >= contract_start_date)));
  END IF;
END
$assmat$;

DO $assmat$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.children'::regclass AND conname = 'children_contract_mode_valid') THEN
    ALTER TABLE public."children" ADD CONSTRAINT "children_contract_mode_valid" CHECK (((contract_mode)::text = ANY ((ARRAY['weekly'::character varying, 'alternating'::character varying])::text[])));
  END IF;
END
$assmat$;

DO $assmat$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.children'::regclass AND conname = 'children_name_not_empty') THEN
    ALTER TABLE public."children" ADD CONSTRAINT "children_name_not_empty" CHECK ((length(TRIM(BOTH FROM name)) > 0));
  END IF;
END
$assmat$;

DO $assmat$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.contract_schedule_periods'::regclass AND conname = 'contract_schedule_periods_dates_valid') THEN
    ALTER TABLE public."contract_schedule_periods" ADD CONSTRAINT "contract_schedule_periods_dates_valid" CHECK (((effective_to IS NULL) OR (effective_to >= effective_from)));
  END IF;
END
$assmat$;

DO $assmat$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.contract_schedule_periods'::regclass AND conname = 'contract_schedule_periods_mode_valid') THEN
    ALTER TABLE public."contract_schedule_periods" ADD CONSTRAINT "contract_schedule_periods_mode_valid" CHECK (((contract_mode)::text = ANY ((ARRAY['weekly'::character varying, 'alternating'::character varying])::text[])));
  END IF;
END
$assmat$;

DO $assmat$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.contract_schedule_periods'::regclass AND conname = 'contract_schedule_periods_no_overlap') THEN
    ALTER TABLE public."contract_schedule_periods" ADD CONSTRAINT "contract_schedule_periods_no_overlap" EXCLUDE USING gist (child WITH =, daterange(effective_from, effective_to, '[]'::text) WITH &&);
  END IF;
END
$assmat$;

DO $assmat$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.contract_schedule_periods'::regclass AND conname = 'contract_schedule_periods_note_length') THEN
    ALTER TABLE public."contract_schedule_periods" ADD CONSTRAINT "contract_schedule_periods_note_length" CHECK (((note IS NULL) OR (char_length((note)::text) <= 500)));
  END IF;
END
$assmat$;

DO $assmat$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.contract_schedule_periods'::regclass AND conname = 'contract_schedule_periods_reference_week_valid') THEN
    ALTER TABLE public."contract_schedule_periods" ADD CONSTRAINT "contract_schedule_periods_reference_week_valid" CHECK ((((contract_mode)::text <> 'alternating'::text) OR ((contract_reference_week IS NOT NULL) AND (EXTRACT(isodow FROM contract_reference_week) = (1)::numeric))));
  END IF;
END
$assmat$;

DO $assmat$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.contract_week_resets'::regclass AND conname = 'contract_week_resets_child_date_unique') THEN
    ALTER TABLE public."contract_week_resets" ADD CONSTRAINT "contract_week_resets_child_date_unique" UNIQUE (child, date);
  END IF;
END
$assmat$;

DO $assmat$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.contract_week_resets'::regclass AND conname = 'contract_week_resets_monday') THEN
    ALTER TABLE public."contract_week_resets" ADD CONSTRAINT "contract_week_resets_monday" CHECK ((EXTRACT(isodow FROM date) = (1)::numeric));
  END IF;
END
$assmat$;

DO $assmat$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.contract_week_resets'::regclass AND conname = 'contract_week_resets_week_valid') THEN
    ALTER TABLE public."contract_week_resets" ADD CONSTRAINT "contract_week_resets_week_valid" CHECK (((week)::text = ANY ((ARRAY['A'::character varying, 'B'::character varying])::text[])));
  END IF;
END
$assmat$;

COMMIT;

