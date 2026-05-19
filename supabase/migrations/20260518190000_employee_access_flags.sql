/*
  # Employee user-access flags

  The app uses employees as the user-management record. Login is allowed only
  when manual_disabled=false and auto_disabled=false.
*/

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='employees' AND column_name='manual_disabled') THEN
    ALTER TABLE public.employees ADD COLUMN manual_disabled boolean NOT NULL DEFAULT false;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='employees' AND column_name='manual_disabled_at') THEN
    ALTER TABLE public.employees ADD COLUMN manual_disabled_at timestamptz;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='employees' AND column_name='manual_disabled_by') THEN
    ALTER TABLE public.employees ADD COLUMN manual_disabled_by text;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='employees' AND column_name='auto_disabled') THEN
    ALTER TABLE public.employees ADD COLUMN auto_disabled boolean NOT NULL DEFAULT false;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='employees' AND column_name='auto_disabled_at') THEN
    ALTER TABLE public.employees ADD COLUMN auto_disabled_at timestamptz;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='employees' AND column_name='auto_disabled_reason') THEN
    ALTER TABLE public.employees ADD COLUMN auto_disabled_reason text;
  END IF;
END $$;

UPDATE public.employees
SET
  manual_disabled = CASE WHEN status = 'blocked' THEN true ELSE manual_disabled END,
  manual_disabled_at = CASE WHEN status = 'blocked' AND manual_disabled_at IS NULL THEN now() ELSE manual_disabled_at END,
  manual_disabled_by = CASE WHEN status = 'blocked' AND manual_disabled_by IS NULL THEN 'migration' ELSE manual_disabled_by END;

UPDATE public.employees
SET
  auto_disabled = true,
  auto_disabled_at = COALESCE(auto_disabled_at, now()),
  auto_disabled_reason = COALESCE(auto_disabled_reason, 'წასვლიდან 3 თვე გავიდა')
WHERE leave_date IS NOT NULL
  AND current_date >= (date_trunc('month', leave_date)::date + interval '3 months')::date;
