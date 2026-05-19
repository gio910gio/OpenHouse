/*
  # Children: automatic status and last visit month

  This migration is being built in reviewed steps.
  Current contents:
    - Step 1: children schema
    - Step 2: status-computation function
    - Step 3: refresh helper functions

  It does not add triggers, cron scheduling, or backfill yet.
*/

/*
  # Step 1: Children schema

  Changes:
    - Create enum type `child_computed_status`: active | passive | suspended.
    - Add/rename `children.last_visit_month` as DATE.
      The value must be NULL or the first day of the month.
    - Add `children.computed_status` as read-only application state.
      New rows default to `suspended`.

  Notes:
    - Existing `children.active` is kept for now to avoid breaking older queries.
      UI/application code will stop using it in later steps.
    - If an older experimental `last_visit_date` column exists, it is renamed to
      `last_visit_month`; existing values are normalized to the first day of month.
    - If `computed_status` already exists as TEXT, it is converted to the enum.
*/
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public'
      AND t.typname = 'child_computed_status'
  ) THEN
    CREATE TYPE public.child_computed_status AS ENUM ('active', 'passive', 'suspended');
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'children'
      AND column_name = 'last_visit_date'
  ) AND NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'children'
      AND column_name = 'last_visit_month'
  ) THEN
    ALTER TABLE public.children
      RENAME COLUMN last_visit_date TO last_visit_month;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'children'
      AND column_name = 'last_visit_month'
  ) THEN
    ALTER TABLE public.children
      ADD COLUMN last_visit_month DATE;
  END IF;
END $$;

UPDATE public.children
SET last_visit_month = date_trunc('month', last_visit_month)::date
WHERE last_visit_month IS NOT NULL
  AND EXTRACT(DAY FROM last_visit_month) <> 1;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.table_constraints
    WHERE table_schema = 'public'
      AND table_name = 'children'
      AND constraint_name = 'children_last_visit_month_first_day_check'
  ) THEN
    ALTER TABLE public.children
      ADD CONSTRAINT children_last_visit_month_first_day_check
      CHECK (last_visit_month IS NULL OR EXTRACT(DAY FROM last_visit_month) = 1);
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'children'
      AND column_name = 'computed_status'
  ) THEN
    ALTER TABLE public.children
      ADD COLUMN computed_status public.child_computed_status NOT NULL DEFAULT 'suspended';
  ELSE
    ALTER TABLE public.children
      ALTER COLUMN computed_status SET DEFAULT 'suspended';

    ALTER TABLE public.children
      ALTER COLUMN computed_status TYPE public.child_computed_status
      USING (
        CASE computed_status::text
          WHEN 'active' THEN 'active'
          WHEN 'passive' THEN 'passive'
          WHEN 'inactive' THEN 'passive'
          WHEN 'suspended' THEN 'suspended'
          WHEN 'closed' THEN 'suspended'
          ELSE 'suspended'
        END
      )::public.child_computed_status;

    ALTER TABLE public.children
      ALTER COLUMN computed_status SET NOT NULL;
  END IF;
END $$;

/*
  # Step 2: Status computation function

  Rules:
    - last_visit_month IS NULL -> suspended
    - months_diff <= 2         -> active
    - months_diff = 3          -> passive
    - months_diff > 3          -> suspended

  `months_diff` is calculated between the first day of the current month and
  `last_visit_month`, so day-of-month does not affect the status.
*/
CREATE OR REPLACE FUNCTION public.compute_child_status_from(
  p_last_visit_month DATE,
  p_today DATE DEFAULT CURRENT_DATE
)
RETURNS public.child_computed_status
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_current_month DATE;
  v_visit_month DATE;
  v_months_diff INT;
BEGIN
  IF p_last_visit_month IS NULL THEN
    RETURN 'suspended';
  END IF;

  v_current_month := date_trunc('month', p_today)::date;
  v_visit_month := date_trunc('month', p_last_visit_month)::date;

  v_months_diff :=
      (EXTRACT(YEAR FROM v_current_month)::INT * 12 + EXTRACT(MONTH FROM v_current_month)::INT)
    - (EXTRACT(YEAR FROM v_visit_month)::INT * 12 + EXTRACT(MONTH FROM v_visit_month)::INT);

  IF v_months_diff <= 2 THEN
    RETURN 'active';
  ELSIF v_months_diff = 3 THEN
    RETURN 'passive';
  END IF;

  RETURN 'suspended';
END;
$$;

COMMENT ON FUNCTION public.compute_child_status_from(DATE, DATE) IS
  'Computes child status from last_visit_month using whole calendar-month difference: <=2 active, 3 passive, >3 or NULL suspended.';

/*
  # Step 3: Refresh helpers

  These functions recompute `children.last_visit_month` and
  `children.computed_status` from finalized reports.

  Existing schema stores report periods on `reports.year` and `reports.month`,
  so `make_date(reports.year, reports.month, 1)` is used as the monthly period.
*/
CREATE OR REPLACE FUNCTION public.refresh_child_status(p_child_pn TEXT)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
  v_last_visit_month DATE;
BEGIN
  SELECT MAX(make_date(r.year, r.month, 1))
  INTO v_last_visit_month
  FROM public.reports r
  JOIN public.report_items ri ON ri.report_id = r.id
  WHERE ri.child_pn = p_child_pn
    AND r.state = 'finalized';

  UPDATE public.children
  SET last_visit_month = v_last_visit_month,
      computed_status = public.compute_child_status_from(v_last_visit_month)
  WHERE personal_number = p_child_pn;
END;
$$;

COMMENT ON FUNCTION public.refresh_child_status(TEXT) IS
  'Refreshes one child from finalized reports: last_visit_month is max report month where that child appears.';

CREATE OR REPLACE FUNCTION public.refresh_all_child_statuses()
RETURNS INTEGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_count INTEGER := 0;
  v_child_pn TEXT;
BEGIN
  FOR v_child_pn IN
    SELECT personal_number FROM public.children
  LOOP
    PERFORM public.refresh_child_status(v_child_pn);
    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

COMMENT ON FUNCTION public.refresh_all_child_statuses() IS
  'Refreshes every child status. Intended for the monthly cron job on the 1st.';

/*
  # Step 4: Refresh affected children when a report becomes finalized

  The trigger runs only when a report enters `state = 'finalized'`.
  It refreshes each distinct child found in that report's `report_items`.
*/
CREATE OR REPLACE FUNCTION public.trg_refresh_children_on_report_finalize()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_child_pn TEXT;
  v_new_finalized BOOLEAN;
  v_old_finalized BOOLEAN;
BEGIN
  v_new_finalized := NEW.state = 'finalized';
  v_old_finalized := (TG_OP = 'UPDATE') AND OLD.state = 'finalized';

  IF v_new_finalized AND NOT v_old_finalized THEN
    FOR v_child_pn IN
      SELECT DISTINCT ri.child_pn
      FROM public.report_items ri
      WHERE ri.report_id = NEW.id
        AND ri.child_pn IS NOT NULL
    LOOP
      PERFORM public.refresh_child_status(v_child_pn);
    END LOOP;
  END IF;

  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.trg_refresh_children_on_report_finalize() IS
  'Trigger function: when a report becomes finalized, refresh statuses for children included in that report.';

DROP TRIGGER IF EXISTS reports_finalize_refresh_children ON public.reports;

CREATE TRIGGER reports_finalize_refresh_children
  AFTER INSERT OR UPDATE OF state ON public.reports
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_refresh_children_on_report_finalize();
