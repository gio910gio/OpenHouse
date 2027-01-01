/*
  # აცდენების შენახვა, გადაწყვეტილება და უარყოფილი ჩანაწერის გასწორება

  1. აცდენებს ითვლის ბაზა (refresh_deviations): რეპორტის გაგზავნისას და გვერდის გახსნისას.
     გადაწყვეტილება რჩება, სანამ რიცხვები არ გაუარესდება.
  2. ადასტურებს ან უარყოფს მენეჯერი, დირექტორი ან ადმინი (resolve_deviation), სათითაოდ.
     უარს მიზეზი ცნობარიდან სჭირდება (rejection_reasons).
  3. ვიზიტზე უარი: სპეციალისტს მხოლოდ ეს სტრიქონი ეხსნება. ფასზე უარი: მოქმედებს ტარიფი, გასწორება არ სჭირდება.
  4. შეტყობინება აპში: მენეჯერს/დირექტორს ახალ აცდენაზე, სპეციალისტს გადაწყვეტილებაზე.
*/

CREATE TABLE public.rejection_reasons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  name text NOT NULL,
  state text NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'pending', 'inactive')),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.rejection_reasons ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rejection_reasons FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.rejection_reasons TO authenticated;
GRANT ALL ON public.rejection_reasons TO service_role;
CREATE POLICY rejection_reasons_select ON public.rejection_reasons FOR SELECT TO authenticated
  USING ((SELECT app.role()) IS NOT NULL);
CREATE POLICY rejection_reasons_insert ON public.rejection_reasons FOR INSERT TO authenticated
  WITH CHECK ((SELECT app.writer_role()) IN ('director', 'admin')
    OR ((SELECT app.writer_role()) IN ('manager', 'administrator') AND state = 'pending'));
CREATE POLICY rejection_reasons_update ON public.rejection_reasons FOR UPDATE TO authenticated
  USING ((SELECT app.writer_role()) IN ('manager', 'director', 'admin'))
  WITH CHECK ((SELECT app.writer_role()) IN ('director', 'admin')
    OR ((SELECT app.writer_role()) = 'manager' AND state IN ('pending', 'inactive')));
CREATE POLICY rejection_reasons_delete ON public.rejection_reasons FOR DELETE TO authenticated
  USING ((SELECT app.writer_role()) IN ('manager', 'director', 'admin'));

INSERT INTO public.rejection_reasons (code, name) VALUES
  ('RR_001', 'ვიზიტების რაოდენობა არასწორია'),
  ('RR_002', 'ბავშვი ან პროგრამა შეცდომითაა ჩაწერილი'),
  ('RR_003', 'ფასი შეთანხმებული არ არის'),
  ('RR_004', 'სხვა');

ALTER TABLE public.deviations
  ADD COLUMN visit_time text,
  ADD COLUMN own_visits int NOT NULL DEFAULT 0,
  ADD COLUMN reason_code text REFERENCES public.rejection_reasons(code) ON UPDATE CASCADE,
  ADD COLUMN decided_by text,
  ADD COLUMN decided_at timestamptz;
CREATE INDEX deviations_month_idx ON public.deviations (year, month);
CREATE INDEX deviations_reason_idx ON public.deviations (reason_code);

-- ცვლის მხოლოდ ფუნქცია
DROP POLICY deviations_write ON public.deviations;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.deviations FROM authenticated;

CREATE OR REPLACE FUNCTION app.notify(p_recipient text, p_title text, p_body text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $$ INSERT INTO public.notifications (recipient_pn, title, body) VALUES (p_recipient, p_title, p_body) $$;

-- ერთი თვის აცდენები რეპორტებისა და გეგმის მიხედვით. დრაფტი არ მონაწილეობს.
CREATE OR REPLACE FUNCTION app.month_deviations(p_year int, p_month int)
RETURNS TABLE (employee_pn text, child_pn text, program_code text, funder_code text, status_code text, visit_time text,
               kind text, plan_visits int, report_visits int, own_visits int, tariff_price numeric, report_price numeric)
LANGUAGE sql STABLE SET search_path = ''
AS $$
  WITH items AS (
    SELECT r.employee_pn, i.child_pn, i.program_code, i.funder_code, i.status_code, i.visit_time,
           sum(i.visits)::int AS own, max(i.price) AS price, bool_or(i.override_price) AS overridden
    FROM public.report_items i JOIN public.reports r ON r.id = i.report_id
    WHERE r.year = p_year AND r.month = p_month AND r.state <> 'draft'
    GROUP BY 1, 2, 3, 4, 5, 6
  ), matched AS (
    SELECT it.*, l.id AS line_id, l.visits AS planned,
           COALESCE((
             SELECT t.price FROM public.tariffs t
             WHERE t.active AND t.personal_number = it.employee_pn AND t.program_code = it.program_code
               AND t.funder_code = it.funder_code AND t.status_code = it.status_code
               AND t.valid_from < (make_date(p_year, p_month, 1) + interval '1 month')::date
               AND (t.valid_to IS NULL OR t.valid_to > t.valid_from)
             ORDER BY t.valid_from DESC, t.created_at DESC LIMIT 1), 0) AS tariff
    FROM items it
    LEFT JOIN LATERAL (
      -- ხანგრძლივობა თუ არ წერია, გამოდგება მხოლოდ ერთადერთი შესაბამისი სტრიქონი
      SELECT p.id, p.visits, count(*) OVER () AS n FROM public.manager_plans p
      WHERE p.year = p_year AND p.month = p_month AND p.child_pn = it.child_pn
        AND p.program_code = it.program_code AND p.funder_code = it.funder_code
        AND (it.visit_time IS NULL OR p.visit_time = it.visit_time)
    ) l ON l.n = 1
  ), totals AS (
    SELECT m.*, sum(m.own) OVER (PARTITION BY m.line_id)::int AS total FROM matched m
  )
  SELECT t.employee_pn, t.child_pn, t.program_code, t.funder_code, t.status_code, t.visit_time,
         k.kind, COALESCE(t.planned, 0), CASE WHEN k.kind = 'visits_gt_plan' THEN t.total ELSE t.own END, t.own, t.tariff, t.price
  FROM totals t CROSS JOIN LATERAL (
    SELECT 'child_outside_plan' AS kind WHERE t.line_id IS NULL AND t.own > 0
    UNION ALL SELECT 'visits_gt_plan' WHERE t.line_id IS NOT NULL AND t.total > t.planned AND t.own > 0
    UNION ALL SELECT 'price_differs' WHERE t.overridden AND t.price <> t.tariff
  ) k
$$;

CREATE OR REPLACE FUNCTION app.refresh_deviations(p_year int, p_month int) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('deviations'), p_year * 100 + p_month);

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

-- გვერდის გახსნისას. დახურულ თვეში მხოლოდ ადმინისთვის ახლდება.
CREATE OR REPLACE FUNCTION public.refresh_deviations(p_year int, p_month int) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF COALESCE(app.writer_role(), '') NOT IN ('manager', 'director', 'admin') THEN
    RAISE EXCEPTION 'აცდენების ნახვის უფლება არ გაქვთ';
  END IF;
  IF p_month NOT BETWEEN 1 AND 12 OR p_year NOT BETWEEN 2020 AND 2100 THEN RAISE EXCEPTION 'თვე არასწორია'; END IF;
  IF app.month_closed(p_year, p_month) AND app.writer_role() <> 'admin' THEN RETURN; END IF;
  PERFORM app.refresh_deviations(p_year, p_month);
END $$;

CREATE OR REPLACE FUNCTION public.resolve_deviation(
  p_id uuid, p_approve boolean, p_reason_code text, p_comment text, p_seen_plan int, p_seen_report int
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_role text := app.writer_role();
  d public.deviations;
  v_state text := CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END;
  v_child text;
  v_reason text;
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('manager', 'director', 'admin') THEN RAISE EXCEPTION 'გადაწყვეტილების უფლება არ გაქვთ'; END IF;
  IF p_approve IS NULL THEN RAISE EXCEPTION 'აირჩიეთ: დადასტურება ან უარი'; END IF;
  SELECT * INTO d FROM public.deviations WHERE id = p_id;
  IF d.id IS NULL THEN RAISE EXCEPTION 'აცდენა აღარ არსებობს, განაახლეთ გვერდი'; END IF;
  IF app.month_closed(d.year, d.month) AND v_role <> 'admin' THEN RAISE EXCEPTION 'თვე დახურულია'; END IF;
  IF NOT p_approve THEN
    SELECT name INTO v_reason FROM public.rejection_reasons WHERE code = p_reason_code AND state = 'active';
    IF v_reason IS NULL THEN RAISE EXCEPTION 'აირჩიეთ უარის მიზეზი'; END IF;
  END IF;

  -- გადაწყვეტილება მხოლოდ იმ რიცხვებზე, რაც ადამიანმა ნახა
  PERFORM app.refresh_deviations(d.year, d.month);
  SELECT * INTO d FROM public.deviations WHERE id = p_id FOR UPDATE;
  IF d.id IS NULL OR d.plan_visits IS DISTINCT FROM p_seen_plan OR d.report_visits IS DISTINCT FROM p_seen_report THEN
    RAISE EXCEPTION 'რიცხვები შეიცვალა, განაახლეთ გვერდი';
  END IF;
  IF d.state = v_state THEN RAISE EXCEPTION 'ეს გადაწყვეტილება უკვე მიღებულია'; END IF;

  UPDATE public.deviations SET
    state = v_state, reason_code = CASE WHEN p_approve THEN NULL ELSE p_reason_code END,
    resolution_note = btrim(COALESCE(p_comment, '')), decided_by = app.pn(), decided_at = now()
  WHERE id = p_id;

  IF NOT p_approve AND d.kind <> 'price_differs' THEN
    UPDATE public.report_items i SET correction_mode = true
    FROM public.reports r
    WHERE r.id = i.report_id AND r.year = d.year AND r.month = d.month
      AND (r.employee_pn, i.child_pn, i.program_code, i.funder_code, i.status_code)
        = (d.employee_pn, d.child_pn, d.program_code, d.funder_code, d.status_code)
      AND i.visit_time IS NOT DISTINCT FROM d.visit_time;
    UPDATE public.reports SET state = 'in_correction'
    WHERE year = d.year AND month = d.month AND employee_pn = d.employee_pn;
  ELSE
    PERFORM app.refresh_deviations(d.year, d.month);
  END IF;

  SELECT full_name INTO v_child FROM public.children WHERE personal_number = d.child_pn;
  v_child := COALESCE(v_child, d.child_pn) || ', ' || lpad(d.month::text, 2, '0') || '.' || d.year;
  PERFORM app.notify(d.employee_pn,
    CASE WHEN p_approve THEN 'აცდენა დადასტურდა'
         WHEN d.kind = 'price_differs' THEN 'ფასზე უარი: მოქმედებს ტარიფი'
         ELSE 'ჩანაწერი დაბრუნდა გასასწორებლად' END,
    v_child || COALESCE('. მიზეზი: ' || v_reason, '') || COALESCE('. ' || NULLIF(btrim(p_comment), ''), ''));

  INSERT INTO public.audit_log (action, entity, entity_id, details)
  VALUES ('deviation_' || v_state, 'deviations', p_id::text,
          jsonb_build_object('old', to_jsonb(d), 'reason', v_reason, 'comment', NULLIF(btrim(COALESCE(p_comment, '')), '')));
END $$;

CREATE OR REPLACE FUNCTION public.save_report(
  p_year int, p_month int, p_employee_pn text, p_state text, p_items jsonb
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_role text := app.writer_role();
  v_is_admin boolean := COALESCE(app.writer_role() = 'admin', false);
  v_id uuid;
  v_old_state text;
  v_old_items jsonb;
  v_items jsonb := COALESCE(p_items, '[]'::jsonb);
  v_correction boolean;
  v_pending int;
  v_name text;
BEGIN
  IF v_role IS NULL THEN RAISE EXCEPTION 'ჩაწერის უფლება არ გაქვთ'; END IF;
  IF NOT v_is_admin AND p_employee_pn IS DISTINCT FROM app.pn() THEN
    RAISE EXCEPTION 'სხვისი რეპორტის შეცვლა არ შეიძლება';
  END IF;
  IF p_state IS NULL OR p_state NOT IN ('draft', 'submitted') THEN
    RAISE EXCEPTION 'რეპორტის სტატუსი არასწორია';
  END IF;
  IF p_month NOT BETWEEN 1 AND 12 OR p_year NOT BETWEEN 2020 AND 2100 THEN
    RAISE EXCEPTION 'თვე არასწორია';
  END IF;
  IF app.month_closed(p_year, p_month) AND NOT v_is_admin THEN
    RAISE EXCEPTION 'თვე დახურულია';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.employees WHERE personal_number = p_employee_pn AND deleted_at IS NULL) THEN
    RAISE EXCEPTION 'თანამშრომელი ვერ მოიძებნა';
  END IF;

  -- იგივე ჩამკეტი, რაც აცდენებს აქვს: გადაწყვეტილება და გაგზავნა ერთმანეთს ელოდება
  PERFORM pg_advisory_xact_lock(hashtext('deviations'), p_year * 100 + p_month);

  INSERT INTO public.reports (year, month, employee_pn, state)
  VALUES (p_year, p_month, p_employee_pn, 'draft')
  ON CONFLICT (year, month, employee_pn) DO NOTHING;

  SELECT id, state INTO v_id, v_old_state FROM public.reports
  WHERE year = p_year AND month = p_month AND employee_pn = p_employee_pn FOR UPDATE;

  IF v_old_state NOT IN ('draft', 'in_correction') AND NOT v_is_admin THEN
    RAISE EXCEPTION 'გაგზავნილი რეპორტი იცვლება მხოლოდ კორექტირების მოთხოვნით';
  END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_to_recordset(v_items) AS x(child_pn text, visits int, price numeric)
    WHERE COALESCE(x.visits, 0) < 0 OR COALESCE(x.price, 0) < 0
       OR NOT EXISTS (SELECT 1 FROM public.children c WHERE c.personal_number = x.child_pn)
  ) THEN
    RAISE EXCEPTION 'რეპორტში არასწორი სტრიქონია: ბავშვი ვერ მოიძებნა ან რიცხვი უარყოფითია';
  END IF;

  SELECT COALESCE(jsonb_agg(to_jsonb(i) - 'id' - 'report_id' - 'created_at'), '[]'::jsonb) INTO v_old_items
  FROM public.report_items i WHERE i.report_id = v_id;

  -- სპეციალისტი ასწორებს მხოლოდ დაბრუნებულ სტრიქონებს; დანარჩენი ბაზაში უცვლელი რჩება
  v_correction := v_old_state = 'in_correction' AND NOT v_is_admin;
  IF v_correction THEN
    IF p_state <> 'submitted' THEN RAISE EXCEPTION 'გასწორებული რეპორტი პირდაპირ იგზავნება'; END IF;
    SELECT COALESCE(jsonb_agg(e), '[]'::jsonb) INTO v_items
    FROM jsonb_array_elements(v_items) e WHERE COALESCE((e ->> 'correction_mode')::boolean, false);
    IF jsonb_array_length(v_items) > (SELECT count(*) FROM public.report_items WHERE report_id = v_id AND correction_mode) THEN
      RAISE EXCEPTION 'გასწორებისას ახალი სტრიქონი არ ემატება';
    END IF;
    DELETE FROM public.report_items WHERE report_id = v_id AND correction_mode;
  ELSE
    DELETE FROM public.report_items WHERE report_id = v_id;
  END IF;

  INSERT INTO public.report_items (
    report_id, child_pn, tariff_id, program_code, funder_code, status_code,
    visit_time, visits, price, override_price, correction_mode
  )
  SELECT v_id, x.child_pn, t.id,
         COALESCE(t.program_code, x.program_code),
         COALESCE(t.funder_code, x.funder_code),
         COALESCE(t.status_code, x.status_code),
         COALESCE(t.visit_time, x.visit_time),
         COALESCE(x.visits, 0),
         CASE WHEN t.id IS NOT NULL AND NOT COALESCE(x.override_price, false) THEN t.price ELSE COALESCE(x.price, 0) END,
         CASE WHEN t.id IS NULL THEN true
              ELSE COALESCE(x.override_price, false) AND COALESCE(x.price, 0) <> t.price END,
         false
  FROM jsonb_to_recordset(v_items) AS x(
    child_pn text, tariff_id uuid, program_code text, funder_code text, status_code text,
    visit_time text, visits int, price numeric, override_price boolean)
  LEFT JOIN public.tariffs t ON t.id = x.tariff_id AND t.personal_number = p_employee_pn;

  IF v_correction AND EXISTS (
    SELECT 1 FROM public.report_items WHERE report_id = v_id
    GROUP BY child_pn, program_code, funder_code, status_code, visit_time HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'ერთ პროგრამაში ბავშვი ორჯერ წერია';
  END IF;

  UPDATE public.reports SET state = p_state WHERE id = v_id;

  IF v_old_state <> 'draft' OR p_state <> 'draft' THEN
    -- ხელახლა გაგზავნილზე ძველი უარი აღარ მოქმედებს, თავიდან განიხილება
    DELETE FROM public.deviations
    WHERE year = p_year AND month = p_month AND employee_pn = p_employee_pn AND state = 'rejected' AND kind <> 'price_differs';
    PERFORM app.refresh_deviations(p_year, p_month);
  END IF;

  IF p_state = 'submitted' THEN
    SELECT count(*) INTO v_pending FROM public.deviations
    WHERE year = p_year AND month = p_month AND employee_pn = p_employee_pn AND state = 'pending';
    IF v_pending > 0 THEN
      SELECT full_name INTO v_name FROM public.employees WHERE personal_number = p_employee_pn;
      PERFORM app.notify(e.personal_number, 'ახალი აცდენა',
        v_name || ', ' || lpad(p_month::text, 2, '0') || '.' || p_year || ': გადასაწყვეტია ' || v_pending)
      FROM public.employees e WHERE e.role IN ('manager', 'director') AND app.access_ok(e);
    END IF;
  END IF;

  INSERT INTO public.audit_log (action, entity, entity_id, details)
  VALUES ('report_' || p_state, 'reports', v_id::text,
          jsonb_build_object('year', p_year, 'month', p_month, 'employee_pn', p_employee_pn,
                             'rows', (SELECT count(*) FROM public.report_items WHERE report_id = v_id))
          || CASE WHEN v_old_state <> 'draft' THEN jsonb_build_object('old', v_old_items) ELSE '{}'::jsonb END);
  RETURN v_id;
END $$;

REVOKE ALL ON FUNCTION app.notify(text, text, text), app.month_deviations(int, int), app.refresh_deviations(int, int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.refresh_deviations(int, int), public.resolve_deviation(uuid, boolean, text, text, int, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.refresh_deviations(int, int), public.resolve_deviation(uuid, boolean, text, text, int, int) TO authenticated;
