/*
  Backfill child status for children with no finalized visit month.

  Policy:
    last_visit_month IS NULL -> computed_status = 'suspended', active = false

  This fixes legacy/imported rows where computed_status is already suspended
  but the older boolean active flag still says true.
*/

DO $$
DECLARE
  v_before int;
  v_updated int;
  v_after int;
BEGIN
  SELECT COUNT(*)
  INTO v_before
  FROM public.children
  WHERE last_visit_month IS NULL
    AND (
      computed_status::text IS DISTINCT FROM 'suspended'
      OR active IS DISTINCT FROM false
    );

  RAISE NOTICE 'children no-visit status backfill: rows before update = %', v_before;

  UPDATE public.children
  SET computed_status = 'suspended',
      active = false
  WHERE last_visit_month IS NULL
    AND (
      computed_status::text IS DISTINCT FROM 'suspended'
      OR active IS DISTINCT FROM false
    );

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RAISE NOTICE 'children no-visit status backfill: rows updated = %', v_updated;

  SELECT COUNT(*)
  INTO v_after
  FROM public.children
  WHERE last_visit_month IS NULL
    AND (
      computed_status::text IS DISTINCT FROM 'suspended'
      OR active IS DISTINCT FROM false
    );

  RAISE NOTICE 'children no-visit status backfill: rows after update = %', v_after;
END $$;
