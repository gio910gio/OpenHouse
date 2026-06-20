/*
  Add canonical employee soft-delete metadata columns.

  Existing `delete_reason` is intentionally kept for now. We backfill its data
  into `deletion_reason` and will remove the legacy column in a later verified
  migration.
*/

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'employees'
      AND column_name = 'deleted_by'
  ) THEN
    ALTER TABLE public.employees
      ADD COLUMN deleted_by uuid REFERENCES public.employees(id);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'employees'
      AND column_name = 'deletion_reason'
  ) THEN
    ALTER TABLE public.employees
      ADD COLUMN deletion_reason text;
  END IF;
END $$;

UPDATE public.employees
SET deletion_reason = delete_reason
WHERE delete_reason IS NOT NULL
  AND deletion_reason IS NULL;
