/*
  # Employee employment periods

  1. Purpose
    Version employee employment history so re-hiring keeps the same employee id
    while preserving each worked period.

  2. New table
    - employee_employment_periods

  3. Compatibility
    employees.hire_date and employees.leave_date remain as denormalized cache
    for the current/latest period.
*/

CREATE TABLE IF NOT EXISTS public.employee_employment_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  hire_date date NOT NULL,
  leave_date date,
  leave_reason text NOT NULL DEFAULT '',
  comment text NOT NULL DEFAULT '',
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_eep_employee
  ON public.employee_employment_periods(employee_id, hire_date DESC);

ALTER TABLE public.employee_employment_periods ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'employee_employment_periods'
      AND policyname = 'eep_anon_select'
  ) THEN
    CREATE POLICY "eep_anon_select"
      ON public.employee_employment_periods
      FOR SELECT TO anon
      USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'employee_employment_periods'
      AND policyname = 'eep_anon_insert'
  ) THEN
    CREATE POLICY "eep_anon_insert"
      ON public.employee_employment_periods
      FOR INSERT TO anon
      WITH CHECK (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'employee_employment_periods'
      AND policyname = 'eep_anon_update'
  ) THEN
    CREATE POLICY "eep_anon_update"
      ON public.employee_employment_periods
      FOR UPDATE TO anon
      USING (true)
      WITH CHECK (true);
  END IF;
END $$;

INSERT INTO public.employee_employment_periods (
  employee_id,
  hire_date,
  leave_date,
  comment
)
SELECT
  e.id,
  e.hire_date,
  e.leave_date,
  'migrated from employees row'
FROM public.employees e
WHERE e.hire_date IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM public.employee_employment_periods p
    WHERE p.employee_id = e.id
      AND p.hire_date = e.hire_date
      AND COALESCE(p.leave_date, DATE '9999-12-31') = COALESCE(e.leave_date, DATE '9999-12-31')
      AND p.comment = 'migrated from employees row'
  );
