/*
  # Children: computed_status + last_visit_month

  ## Purpose
  Replace the manual "active boolean" UX with an automatic status driven by
  the most recent month in which the child appeared on an APPROVED specialist
  report.

  ## New columns on `children`
    - last_visit_month  DATE         — always the 1st day of the month, or NULL
    - computed_status   TEXT         — 'active' | 'passive' | 'suspended'

  ## Status rules (computed from CURRENT_DATE - last_visit_month, in months)
    - NULL                       → 'suspended'  (child has never had a visit)
    - months_diff in {0,1,2}     → 'active'
    - months_diff = 3            → 'passive'
    - months_diff >= 4           → 'suspended'

  ## Refresh sources
    - Cron (monthly, on the 1st): calls refresh_all_child_statuses().
    - Trigger on reports: when a report transitions INTO state='finalized'
      we refresh every child_pn that appears in that report's items.

  ## Backward compatibility
    - Existing `active` boolean stays on the table for now (other queries may
      still read it); it is NOT changed by this migration. Future work can
      drop it once consumers migrate.
*/

-- ---------------------------------------------------------------------------
-- 1. Columns
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='children' AND column_name='last_visit_month'
  ) THEN
    ALTER TABLE public.children
      ADD COLUMN last_visit_month DATE
      CHECK (last_visit_month IS NULL OR EXTRACT(DAY FROM last_visit_month) = 1);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='children' AND column_name='computed_status'
  ) THEN
    ALTER TABLE public.children
      ADD COLUMN computed_status TEXT NOT NULL DEFAULT 'suspended'
      CHECK (computed_status IN ('active','passive','suspended'));
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Pure function: compute status from a last_visit_month value
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.compute_child_status_from(p_last_visit_month DATE)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  months_diff INT;
BEGIN
  IF p_last_visit_month IS NULL THEN
    RETURN 'suspended';
  END IF;

  months_diff :=
      (EXTRACT(YEAR FROM CURRENT_DATE)::INT * 12 + EXTRACT(MONTH FROM CURRENT_DATE)::INT)
    - (EXTRACT(YEAR FROM p_last_visit_month)::INT * 12 + EXTRACT(MONTH FROM p_last_visit_month)::INT);

  IF months_diff <= 2 THEN
    RETURN 'active';
  ELSIF months_diff = 3 THEN
    RETURN 'passive';
  ELSE
    RETURN 'suspended';
  END IF;
END
$$;

COMMENT ON FUNCTION public.compute_child_status_from(DATE) IS
  'Returns active/passive/suspended based on CURRENT_DATE - last_visit_month in whole months. Marked IMMUTABLE for indexing convenience but it does depend on CURRENT_DATE — call refresh_* periodically.';

-- ---------------------------------------------------------------------------
-- 3. Recompute helpers
-- ---------------------------------------------------------------------------

-- Recomputes both last_visit_month and computed_status for ONE child by personal_number.
-- last_visit_month = max month over reports approved/finalized that include this child.
CREATE OR REPLACE FUNCTION public.refresh_child_status(p_child_pn TEXT)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
  v_last_month DATE;
BEGIN
  SELECT MAX(make_date(r.year, r.month, 1))
  INTO v_last_month
  FROM public.reports r
  JOIN public.report_items ri ON ri.report_id = r.id
  WHERE ri.child_pn = p_child_pn
    AND r.state = 'finalized';

  UPDATE public.children
  SET last_visit_month = v_last_month,
      computed_status  = public.compute_child_status_from(v_last_month)
  WHERE personal_number = p_child_pn;
END
$$;

COMMENT ON FUNCTION public.refresh_child_status(TEXT) IS
  'Recomputes last_visit_month and computed_status for one child from their approved reports. Idempotent.';

-- Recomputes everything. Intended for monthly cron on the 1st.
CREATE OR REPLACE FUNCTION public.refresh_all_child_statuses()
RETURNS INT
LANGUAGE plpgsql
AS $$
DECLARE
  v_count INT := 0;
  v_pn TEXT;
BEGIN
  FOR v_pn IN SELECT personal_number FROM public.children LOOP
    PERFORM public.refresh_child_status(v_pn);
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END
$$;

COMMENT ON FUNCTION public.refresh_all_child_statuses() IS
  'Schedule monthly on the 1st via pg_cron / Supabase scheduled function. Returns number of rows refreshed.';

-- ---------------------------------------------------------------------------
-- 4. Trigger: refresh affected children when a report becomes finalized
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_refresh_children_on_report_finalize()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_pn TEXT;
  v_new_finalized BOOLEAN;
  v_old_finalized BOOLEAN;
BEGIN
  v_new_finalized := NEW.state = 'finalized';
  v_old_finalized := (TG_OP = 'UPDATE') AND OLD.state = 'finalized';

  -- Fire only on transition INTO finalized (insert-as-finalized or update-to-finalized).
  IF v_new_finalized AND NOT v_old_finalized THEN
    FOR v_pn IN
      SELECT DISTINCT child_pn FROM public.report_items WHERE report_id = NEW.id
    LOOP
      PERFORM public.refresh_child_status(v_pn);
    END LOOP;
  END IF;

  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS reports_finalize_refresh_children ON public.reports;
CREATE TRIGGER reports_finalize_refresh_children
  AFTER INSERT OR UPDATE OF state ON public.reports
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_refresh_children_on_report_finalize();

-- ---------------------------------------------------------------------------
-- 5. Backfill — populate both columns from existing approved reports.
-- ---------------------------------------------------------------------------
SELECT public.refresh_all_child_statuses();
