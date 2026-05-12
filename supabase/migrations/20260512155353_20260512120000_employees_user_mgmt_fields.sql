/*
  # Employees: user-management fields

  1. Purpose
    - Extend `employees` to support the Users Management screen (#12).
    - Adds first/last name, email, phone, language, status, last_login, failed_login_attempts, soft-delete.

  2. New columns
    - first_name text NOT NULL DEFAULT ''
    - last_name  text NOT NULL DEFAULT ''
    - email      text (unique when present)
    - phone      text
    - language   text NOT NULL DEFAULT 'ka'
    - status     text NOT NULL DEFAULT 'active'   -- 'active' | 'inactive' | 'blocked'
    - last_login_at timestamptz
    - failed_login_attempts int NOT NULL DEFAULT 0
    - deleted_at timestamptz   -- soft delete
    - delete_reason text

  3. Backfill
    - Split existing full_name into first_name/last_name (best-effort: first token -> first_name, rest -> last_name).
    - status = CASE WHEN active THEN 'active' ELSE 'inactive' END.

  4. Constraints
    - Partial unique index on lower(email) WHERE email IS NOT NULL AND deleted_at IS NULL.
*/

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='employees' AND column_name='first_name') THEN
    ALTER TABLE public.employees ADD COLUMN first_name text NOT NULL DEFAULT '';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='employees' AND column_name='last_name') THEN
    ALTER TABLE public.employees ADD COLUMN last_name text NOT NULL DEFAULT '';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='employees' AND column_name='email') THEN
    ALTER TABLE public.employees ADD COLUMN email text;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='employees' AND column_name='phone') THEN
    ALTER TABLE public.employees ADD COLUMN phone text;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='employees' AND column_name='language') THEN
    ALTER TABLE public.employees ADD COLUMN language text NOT NULL DEFAULT 'ka';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='employees' AND column_name='status') THEN
    ALTER TABLE public.employees ADD COLUMN status text NOT NULL DEFAULT 'active';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='employees' AND column_name='last_login_at') THEN
    ALTER TABLE public.employees ADD COLUMN last_login_at timestamptz;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='employees' AND column_name='failed_login_attempts') THEN
    ALTER TABLE public.employees ADD COLUMN failed_login_attempts int NOT NULL DEFAULT 0;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='employees' AND column_name='deleted_at') THEN
    ALTER TABLE public.employees ADD COLUMN deleted_at timestamptz;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='employees' AND column_name='delete_reason') THEN
    ALTER TABLE public.employees ADD COLUMN delete_reason text;
  END IF;
END $$;

UPDATE public.employees
SET
  first_name = CASE WHEN first_name = '' THEN COALESCE(split_part(full_name, ' ', 1), '') ELSE first_name END,
  last_name  = CASE WHEN last_name  = '' THEN COALESCE(NULLIF(regexp_replace(full_name, '^\S+\s*', ''), ''), '') ELSE last_name  END,
  status     = CASE WHEN status IS NULL OR status = '' THEN (CASE WHEN active THEN 'active' ELSE 'inactive' END) ELSE status END
WHERE true;

CREATE UNIQUE INDEX IF NOT EXISTS employees_email_uniq
  ON public.employees (lower(email))
  WHERE email IS NOT NULL AND deleted_at IS NULL;
