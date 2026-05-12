/*
  # Employees: HR / business-record fields

  1. Purpose
    Add HR fields to `employees` so the new /employees screen can manage business records
    (hire date, leave date, bank/IBAN, pension enrollment, compensation flags, pending role
    changes) distinct from Users Management (login credentials).

  2. New columns on `employees`
    - hire_date                  date
    - leave_date                 date           -- NULL while active
    - account_status             text NOT NULL DEFAULT 'active'   -- 'active' | 'notice_period' | 'inactive'
    - pension_enrolled           boolean NOT NULL DEFAULT false
    - iban                       text
    - pending_role               text           -- role to take effect later
    - status_change_effective    date           -- first day of month the pending role becomes effective
    - has_fixed_salary           boolean NOT NULL DEFAULT false
    - has_per_visit              boolean NOT NULL DEFAULT true
    - has_bonus                  boolean NOT NULL DEFAULT false

  3. New table `employee_fixed_salary_versions`
    - id uuid PK
    - employee_id uuid FK employees(id)
    - amount numeric(12,2) NOT NULL
    - valid_from date NOT NULL
    - valid_to   date           -- NULL = current
    - comment    text NOT NULL DEFAULT ''
    - created_by uuid            -- employees(id) of actor
    - created_at timestamptz NOT NULL DEFAULT now()

  4. Security
    - RLS enabled on new table, anon allowed read/write to match existing demo policy pattern.
*/

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='employees' AND column_name='hire_date') THEN
    ALTER TABLE public.employees ADD COLUMN hire_date date;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='employees' AND column_name='leave_date') THEN
    ALTER TABLE public.employees ADD COLUMN leave_date date;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='employees' AND column_name='account_status') THEN
    ALTER TABLE public.employees ADD COLUMN account_status text NOT NULL DEFAULT 'active';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='employees' AND column_name='pension_enrolled') THEN
    ALTER TABLE public.employees ADD COLUMN pension_enrolled boolean NOT NULL DEFAULT false;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='employees' AND column_name='iban') THEN
    ALTER TABLE public.employees ADD COLUMN iban text;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='employees' AND column_name='pending_role') THEN
    ALTER TABLE public.employees ADD COLUMN pending_role text;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='employees' AND column_name='status_change_effective') THEN
    ALTER TABLE public.employees ADD COLUMN status_change_effective date;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='employees' AND column_name='has_fixed_salary') THEN
    ALTER TABLE public.employees ADD COLUMN has_fixed_salary boolean NOT NULL DEFAULT false;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='employees' AND column_name='has_per_visit') THEN
    ALTER TABLE public.employees ADD COLUMN has_per_visit boolean NOT NULL DEFAULT true;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='employees' AND column_name='has_bonus') THEN
    ALTER TABLE public.employees ADD COLUMN has_bonus boolean NOT NULL DEFAULT false;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.employee_fixed_salary_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  amount numeric(12,2) NOT NULL,
  valid_from date NOT NULL,
  valid_to date,
  comment text NOT NULL DEFAULT '',
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_efsv_employee ON public.employee_fixed_salary_versions(employee_id, valid_from DESC);

ALTER TABLE public.employee_fixed_salary_versions ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='employee_fixed_salary_versions' AND policyname='efsv_anon_select') THEN
    CREATE POLICY "efsv_anon_select" ON public.employee_fixed_salary_versions FOR SELECT TO anon USING (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='employee_fixed_salary_versions' AND policyname='efsv_anon_insert') THEN
    CREATE POLICY "efsv_anon_insert" ON public.employee_fixed_salary_versions FOR INSERT TO anon WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE tablename='employee_fixed_salary_versions' AND policyname='efsv_anon_update') THEN
    CREATE POLICY "efsv_anon_update" ON public.employee_fixed_salary_versions FOR UPDATE TO anon USING (true) WITH CHECK (true);
  END IF;
END $$;
