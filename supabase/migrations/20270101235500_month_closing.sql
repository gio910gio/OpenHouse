/*
  # თვის დახურვა

  1. ხურავს დირექტორი ან ადმინი (close_month), მხოლოდ მაშინ, როცა არ არის გადაუწყვეტელი აცდენა და გასასწორებელი ჩანაწერი.
  2. ავტომატურად: მომდევნო თვის 21 რიცხვიდან, ყოველ ღამე 00:05-ზე (თბილისი), თუ დაბრკოლება არ არის.
     ხელით გახსნილ თვეს ავტომატი თავიდან აღარ ხურავს.
  3. დახურვისას გაგზავნილი რეპორტები სრულდება (finalized), გახსნისას ისევ გაგზავნილია (submitted).
  month_closings-ს აპი პირდაპირ ვეღარ ცვლის.
*/

ALTER TABLE public.month_closings
  ADD COLUMN kind text NOT NULL DEFAULT 'manual' CHECK (kind IN ('manual', 'auto')),
  ADD COLUMN comment text NOT NULL DEFAULT '';
DROP POLICY closings_insert ON public.month_closings;
DROP POLICY closings_update ON public.month_closings;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.month_closings FROM authenticated;

CREATE OR REPLACE FUNCTION app.refresh_deviations(p_year int, p_month int) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('deviations'), p_year * 100 + p_month);
  -- თვე შეიძლება სწორედ მაშინ დაიხურა, როცა ეს მოთხოვნა რიგში იდგა
  IF app.month_closed(p_year, p_month) AND COALESCE(app.writer_role(), '') <> 'admin' THEN RAISE EXCEPTION 'თვე დახურულია'; END IF;

  DELETE FROM public.deviations d
  WHERE d.year = p_year AND d.month = p_month AND NOT EXISTS (
    SELECT 1 FROM app.month_deviations(p_year, p_month) f
    WHERE (f.employee_pn, f.child_pn, f.program_code, f.funder_code, f.status_code, f.kind)
        = (d.employee_pn, d.child_pn, d.program_code, d.funder_code, d.status_code, d.kind)
      AND f.visit_time IS NOT DISTINCT FROM d.visit_time);

  -- თანხმობა რჩება, თუ გადაცილება არ გაიზარდა; უარი რჩება, სანამ სპეციალისტი არ გაასწორებს
  UPDATE public.deviations d SET
    state = n.state,
    reason_code = CASE WHEN n.state = 'pending' THEN NULL ELSE d.reason_code END,
    resolution_note = CASE WHEN n.state = 'pending' THEN '' ELSE d.resolution_note END,
    decided_by = CASE WHEN n.state = 'pending' THEN NULL ELSE d.decided_by END,
    decided_at = CASE WHEN n.state = 'pending' THEN NULL ELSE d.decided_at END,
    plan_visits = n.plan_visits, report_visits = n.report_visits, own_visits = n.own_visits,
    tariff_price = n.tariff_price, report_price = n.report_price, required = true
  FROM (
    SELECT x.id, f.*, CASE
      WHEN x.own_visits <> f.own_visits OR x.report_price <> f.report_price THEN 'pending'
      WHEN x.kind = 'price_differs' AND x.tariff_price <> f.tariff_price THEN 'pending'
      WHEN x.state = 'approved' AND x.kind = 'visits_gt_plan'
           AND (f.report_visits > x.report_visits OR f.plan_visits < x.plan_visits) THEN 'pending'
      ELSE x.state END AS state
    FROM public.deviations x JOIN app.month_deviations(p_year, p_month) f
      ON (f.employee_pn, f.child_pn, f.program_code, f.funder_code, f.status_code, f.kind)
       = (x.employee_pn, x.child_pn, x.program_code, x.funder_code, x.status_code, x.kind)
     AND f.visit_time IS NOT DISTINCT FROM x.visit_time
    WHERE x.year = p_year AND x.month = p_month
  ) n WHERE n.id = d.id;

  INSERT INTO public.deviations (year, month, employee_pn, child_pn, program_code, funder_code, status_code, visit_time,
                                 kind, plan_visits, report_visits, own_visits, tariff_price, report_price)
  SELECT p_year, p_month, f.employee_pn, f.child_pn, f.program_code, f.funder_code, f.status_code, f.visit_time,
         f.kind, f.plan_visits, f.report_visits, f.own_visits, f.tariff_price, f.report_price
  FROM app.month_deviations(p_year, p_month) f
  WHERE NOT EXISTS (
    SELECT 1 FROM public.deviations d WHERE d.year = p_year AND d.month = p_month
      AND (f.employee_pn, f.child_pn, f.program_code, f.funder_code, f.status_code, f.kind)
        = (d.employee_pn, d.child_pn, d.program_code, d.funder_code, d.status_code, d.kind)
      AND f.visit_time IS NOT DISTINCT FROM d.visit_time);

  -- გასასწორებელი აღარ არის: სტრიქონი იკეტება, რეპორტი ისევ გაგზავნილია
  UPDATE public.report_items i SET correction_mode = false
  FROM public.reports r
  WHERE r.id = i.report_id AND r.year = p_year AND r.month = p_month AND i.correction_mode AND NOT EXISTS (
    SELECT 1 FROM public.deviations d
    WHERE d.year = p_year AND d.month = p_month AND d.state = 'rejected' AND d.kind <> 'price_differs'
      AND (d.employee_pn, d.child_pn, d.program_code, d.funder_code, d.status_code)
        = (r.employee_pn, i.child_pn, i.program_code, i.funder_code, i.status_code)
      AND d.visit_time IS NOT DISTINCT FROM i.visit_time);
  UPDATE public.reports r SET state = 'submitted'
  WHERE r.year = p_year AND r.month = p_month AND r.state = 'in_correction'
    AND NOT EXISTS (SELECT 1 FROM public.report_items i WHERE i.report_id = r.id AND i.correction_mode);
END $$;

-- რა უშლის დახურვას: მოლოდინში მყოფი აცდენა და სპეციალისტთან დაბრუნებული ჩანაწერი
CREATE OR REPLACE FUNCTION app.month_blockers(p_year int, p_month int, OUT pending int, OUT in_correction int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT (SELECT count(*) FROM public.deviations WHERE year = p_year AND month = p_month AND state = 'pending')::int,
         (SELECT count(*) FROM public.deviations WHERE year = p_year AND month = p_month AND state = 'rejected' AND kind <> 'price_differs')::int
$$;

CREATE OR REPLACE FUNCTION app.close_month(p_year int, p_month int, p_kind text, p_comment text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE b record; v_by text := COALESCE(app.pn(), ''); v_label text := lpad(p_month::text, 2, '0') || '.' || p_year;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('deviations'), p_year * 100 + p_month);
  IF app.month_closed(p_year, p_month) THEN RAISE EXCEPTION 'თვე უკვე დახურულია'; END IF;
  PERFORM app.refresh_deviations(p_year, p_month);
  SELECT * INTO b FROM app.month_blockers(p_year, p_month);
  IF b.pending + b.in_correction > 0 THEN
    RAISE EXCEPTION 'თვე ვერ დაიხურება: გადასაწყვეტია % აცდენა, გასასწორებელია % ჩანაწერი', b.pending, b.in_correction;
  END IF;
  UPDATE public.reports SET state = 'finalized' WHERE year = p_year AND month = p_month AND state = 'submitted';
  INSERT INTO public.month_closings (year, month, closed, closed_at, closed_by, kind, comment)
  VALUES (p_year, p_month, true, now(), v_by, p_kind, btrim(COALESCE(p_comment, '')))
  ON CONFLICT (year, month) DO UPDATE SET closed = true, closed_at = now(), closed_by = EXCLUDED.closed_by,
    kind = EXCLUDED.kind, comment = EXCLUDED.comment;
  INSERT INTO public.audit_log (action, entity, entity_id, details)
  VALUES ('month_close', 'month_closings', p_year || '-' || lpad(p_month::text, 2, '0'),
          jsonb_build_object('year', p_year, 'month', p_month, 'kind', p_kind, 'comment', NULLIF(btrim(COALESCE(p_comment, '')), '')));
  PERFORM app.notify(e.personal_number, 'თვე დაიხურა', v_label || CASE WHEN p_kind = 'auto' THEN ' (ავტომატურად)' ELSE '' END)
  FROM public.employees e WHERE app.access_ok(e);
END $$;

CREATE OR REPLACE FUNCTION public.close_month(p_year int, p_month int, p_comment text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF COALESCE(app.writer_role(), '') NOT IN ('director', 'admin') THEN RAISE EXCEPTION 'თვეს მხოლოდ დირექტორი ან ადმინი ხურავს'; END IF;
  IF p_month NOT BETWEEN 1 AND 12 OR p_year NOT BETWEEN 2020 AND 2100 THEN RAISE EXCEPTION 'თვე არასწორია'; END IF;
  IF make_date(p_year, p_month, 1) > app.today() THEN RAISE EXCEPTION 'მომავალი თვე ვერ დაიხურება'; END IF;
  PERFORM app.close_month(p_year, p_month, 'manual', p_comment);
END $$;

CREATE OR REPLACE FUNCTION public.reopen_month(p_year int, p_month int) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF COALESCE(app.writer_role(), '') NOT IN ('director', 'admin') THEN RAISE EXCEPTION 'თვეს მხოლოდ დირექტორი ან ადმინი ხსნის'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('deviations'), p_year * 100 + p_month);
  UPDATE public.month_closings SET closed = false WHERE year = p_year AND month = p_month AND closed;
  IF NOT FOUND THEN RAISE EXCEPTION 'თვე დახურული არ არის'; END IF;
  UPDATE public.reports SET state = 'submitted' WHERE year = p_year AND month = p_month AND state = 'finalized';
  INSERT INTO public.audit_log (action, entity, entity_id, details)
  VALUES ('month_reopen', 'month_closings', p_year || '-' || lpad(p_month::text, 2, '0'), jsonb_build_object('year', p_year, 'month', p_month));
END $$;

-- დახურვის გვერდისთვის: დაბრკოლებები და გაფრთხილებები
CREATE OR REPLACE FUNCTION public.month_status(p_year int, p_month int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE b record; c public.month_closings; v_first date;
BEGIN
  IF COALESCE(app.role(), '') NOT IN ('director', 'admin') THEN RAISE EXCEPTION 'ამ გვერდის ნახვის უფლება არ გაქვთ'; END IF;
  IF p_month NOT BETWEEN 1 AND 12 OR p_year NOT BETWEEN 2020 AND 2100 THEN RAISE EXCEPTION 'თვე არასწორია'; END IF;
  v_first := make_date(p_year, p_month, 1);
  SELECT * INTO c FROM public.month_closings WHERE year = p_year AND month = p_month;
  IF NOT COALESCE(c.closed, false) THEN PERFORM app.refresh_deviations(p_year, p_month); END IF;
  SELECT * INTO b FROM app.month_blockers(p_year, p_month);
  RETURN jsonb_build_object(
    'closed', COALESCE(c.closed, false), 'closedAt', c.closed_at, 'closedBy', c.closed_by, 'kind', c.kind, 'comment', c.comment,
    'pending', b.pending, 'inCorrection', b.in_correction,
    'reports', (SELECT count(*) FROM public.reports WHERE year = p_year AND month = p_month AND state <> 'draft'),
    'missing', (SELECT COALESCE(jsonb_agg(e.full_name ORDER BY e.full_name), '[]'::jsonb) FROM public.employees e
      WHERE e.role = 'specialist' AND e.deleted_at IS NULL AND e.status = 'active'
        AND (e.leave_date IS NULL OR e.leave_date >= v_first)
        AND (e.hire_date IS NULL OR e.hire_date < (v_first + interval '1 month')::date)
        AND NOT EXISTS (SELECT 1 FROM public.reports r WHERE r.employee_pn = e.personal_number
                        AND r.year = p_year AND r.month = p_month AND r.state <> 'draft')),
    'presentations', (SELECT count(*) FROM public.presentations WHERE year = p_year AND month = p_month AND state = 'submitted'),
    'openPresentations', (SELECT count(*) FROM public.presentations WHERE year = p_year AND month = p_month AND state IN ('draft', 'pending')));
END $$;

-- ყოველ ღამე: 21-დან ხურავს წინა თვეს. ცარიელს და ერთხელ უკვე დახურულს ან გახსნილს არ ეხება.
CREATE OR REPLACE FUNCTION app.auto_close_previous_month() RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_prev date := (date_trunc('month', app.today()) - interval '1 month')::date;
  v_year int := EXTRACT(YEAR FROM v_prev)::int;
  v_month int := EXTRACT(MONTH FROM v_prev)::int;
  b record;
BEGIN
  IF EXTRACT(DAY FROM app.today()) < 21 THEN RETURN 'ჯერ ადრეა'; END IF;
  IF EXISTS (SELECT 1 FROM public.month_closings WHERE year = v_year AND month = v_month) THEN RETURN 'უკვე დახურული ან ხელით გახსნილია'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.reports WHERE year = v_year AND month = v_month AND state <> 'draft') THEN RETURN 'რეპორტები არ არის'; END IF;
  PERFORM app.refresh_deviations(v_year, v_month);
  SELECT * INTO b FROM app.month_blockers(v_year, v_month);
  IF b.pending + b.in_correction > 0 THEN
    IF EXTRACT(DAY FROM app.today()) = 21 THEN
      PERFORM app.notify(e.personal_number, 'თვე ავტომატურად ვერ დაიხურა',
        lpad(v_month::text, 2, '0') || '.' || v_year || ': გადასაწყვეტია ' || b.pending || ' აცდენა, გასასწორებელია ' || b.in_correction || ' ჩანაწერი')
      FROM public.employees e WHERE e.role IN ('manager', 'director') AND app.access_ok(e);
    END IF;
    RETURN 'აცდენები გადასაწყვეტია';
  END IF;
  PERFORM app.close_month(v_year, v_month, 'auto', '');
  RETURN 'დაიხურა';
END $$;

REVOKE ALL ON FUNCTION app.month_blockers(int, int), app.close_month(int, int, text, text), app.auto_close_previous_month() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.close_month(int, int, text), public.month_status(int, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.close_month(int, int, text), public.month_status(int, int) TO authenticated;

-- 20:05 UTC = 00:05 თბილისში. ლოკალურ ბაზაზე pg_cron არ არის და ეს ნაწილი გამოტოვდება.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
    CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
    PERFORM cron.schedule('auto_close_previous_month', '5 20 * * *', 'SELECT app.auto_close_previous_month()');
  END IF;
END $$;
