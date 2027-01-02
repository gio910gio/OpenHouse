-- ახალი ტარიფი რეპორტიდან: სპეციალისტი წერს ფასს, დირექტორი ადასტურებს, ცვლის ან უარყოფს.
-- ტარიფი ახლა ვიზიტის დროზეც არის დამოკიდებული: ერთ პროგრამაზე 1 სთ-ს და 45 წთ-ს თავისი ფასი აქვს.

DROP INDEX public.tariffs_open_uniq;
CREATE UNIQUE INDEX tariffs_open_uniq ON public.tariffs
  (personal_number, program_code, funder_code, status_code, COALESCE(visit_time, '')) WHERE valid_to IS NULL AND active = true;

CREATE TABLE public.tariff_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  year int NOT NULL,
  month int NOT NULL CHECK (month BETWEEN 1 AND 12),
  employee_pn text NOT NULL,
  program_code text NOT NULL REFERENCES public.programs(code) ON UPDATE CASCADE,
  funder_code text NOT NULL REFERENCES public.funders(code) ON UPDATE CASCADE,
  status_code text NOT NULL REFERENCES public.statuses(code) ON UPDATE CASCADE,
  visit_time text NOT NULL REFERENCES public.visit_times(code) ON UPDATE CASCADE,
  price numeric(10,2) NOT NULL CHECK (price > 0),
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'approved', 'rejected')),
  decided_price numeric(10,2),
  note text NOT NULL DEFAULT '',
  tariff_id uuid REFERENCES public.tariffs(id) ON DELETE SET NULL,
  decided_by text,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX tariff_requests_open_uniq ON public.tariff_requests
  (year, month, employee_pn, program_code, funder_code, status_code, visit_time) WHERE state <> 'approved';
CREATE INDEX tariff_requests_state_idx ON public.tariff_requests (state);
ALTER TABLE public.tariff_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tariff_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.tariff_requests TO authenticated;
CREATE POLICY tariff_requests_select ON public.tariff_requests FOR SELECT TO authenticated
  USING ((SELECT app.role()) IN ('manager', 'director', 'admin') OR employee_pn = (SELECT app.pn()));

-- თვეში მოქმედი ტარიფი. თუ ტარიფში დრო არ წერია, ნებისმიერ დროს ერგება.
CREATE OR REPLACE FUNCTION app.month_tariff(
  p_year int, p_month int, p_pn text, p_program text, p_funder text, p_status text, p_time text
) RETURNS public.tariffs
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT t.* FROM public.tariffs t
  WHERE t.active AND t.personal_number = p_pn AND t.program_code = p_program AND t.funder_code = p_funder AND t.status_code = p_status
    AND t.valid_from < (make_date(p_year, p_month, 1) + interval '1 month')::date
    AND (t.valid_to IS NULL OR t.valid_to > t.valid_from)
    AND (t.visit_time IS NULL OR p_time IS NULL OR t.visit_time = p_time)
  ORDER BY (t.visit_time IS NOT DISTINCT FROM p_time) DESC, t.valid_from DESC, t.created_at DESC LIMIT 1
$$;

-- რეპორტის უტარიფო პროგრამებიდან დირექტორისთვის მოთხოვნები იქმნება. აბრუნებს ახალი მოთხოვნების რაოდენობას.
CREATE OR REPLACE FUNCTION app.sync_tariff_requests(p_report uuid, p_year int, p_month int, p_pn text, p_state text) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE c record; v_count int := 0; v_old public.tariff_requests;
BEGIN
  IF p_state = 'draft' THEN
    DELETE FROM public.tariff_requests WHERE year = p_year AND month = p_month AND employee_pn = p_pn AND state <> 'approved';
    RETURN 0;
  END IF;

  DELETE FROM public.tariff_requests q
  WHERE q.year = p_year AND q.month = p_month AND q.employee_pn = p_pn AND q.state <> 'approved' AND NOT EXISTS (
    SELECT 1 FROM public.report_items i WHERE i.report_id = p_report AND i.tariff_id IS NULL
      AND (i.program_code, i.funder_code, i.status_code, i.visit_time) = (q.program_code, q.funder_code, q.status_code, q.visit_time));

  FOR c IN
    SELECT i.program_code, i.funder_code, i.status_code, i.visit_time, min(round(i.price, 2)) AS price, max(round(i.price, 2)) AS top
    FROM public.report_items i
    WHERE i.report_id = p_report AND i.tariff_id IS NULL
      AND (app.month_tariff(p_year, p_month, p_pn, i.program_code, i.funder_code, i.status_code, i.visit_time)).id IS NULL
    GROUP BY 1, 2, 3, 4
  LOOP
    IF NOT EXISTS (SELECT 1 FROM public.programs WHERE code = c.program_code)
       OR NOT EXISTS (SELECT 1 FROM public.funders WHERE code = c.funder_code)
       OR NOT EXISTS (SELECT 1 FROM public.statuses WHERE code = c.status_code) THEN
      RAISE EXCEPTION 'პროგრამა, დამფინანსებელი ან სტატუსი ცნობარში ვერ მოიძებნა';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.visit_times WHERE code = c.visit_time) THEN RAISE EXCEPTION 'ახალ ტარიფს ვიზიტის დრო უნდა ეწეროს'; END IF;
    IF c.price <= 0 THEN RAISE EXCEPTION 'ახალ ტარიფს ფასი უნდა ეწეროს'; END IF;
    IF c.price <> c.top THEN RAISE EXCEPTION 'ერთ ახალ ტარიფზე ორი სხვადასხვა ფასი წერია'; END IF;

    SELECT * INTO v_old FROM public.tariff_requests q
    WHERE q.year = p_year AND q.month = p_month AND q.employee_pn = p_pn AND q.state <> 'approved'
      AND (q.program_code, q.funder_code, q.status_code, q.visit_time) = (c.program_code, c.funder_code, c.status_code, c.visit_time);
    IF v_old.id IS NULL THEN
      INSERT INTO public.tariff_requests (year, month, employee_pn, program_code, funder_code, status_code, visit_time, price)
      VALUES (p_year, p_month, p_pn, c.program_code, c.funder_code, c.status_code, c.visit_time, c.price);
      v_count := v_count + 1;
    ELSIF v_old.state = 'rejected' AND v_old.price = c.price THEN
      RAISE EXCEPTION 'ეს ტარიფი არ დამტკიცდა. აირჩიეთ სხვა ტარიფი ან შეცვალეთ ფასი';
    ELSIF v_old.price <> c.price THEN
      UPDATE public.tariff_requests SET price = c.price, state = 'pending', note = '', decided_by = NULL, decided_at = NULL, created_at = now()
      WHERE id = v_old.id;
      v_count := v_count + 1;
    END IF;
  END LOOP;
  RETURN v_count;
END $$;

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
               AND (t.visit_time IS NULL OR it.visit_time IS NULL OR t.visit_time = it.visit_time)
             ORDER BY (t.visit_time IS NOT DISTINCT FROM it.visit_time) DESC, t.valid_from DESC, t.created_at DESC LIMIT 1), 0) AS tariff
    FROM items it
    LEFT JOIN LATERAL (
      -- ხანგრძლივობა თუ არ წერია, გამოდგება მხოლოდ ერთადერთი შესაბამისი სტრიქონი
      SELECT p.id, p.visits, count(*) OVER () AS n FROM public.manager_plans p
      WHERE p.year = p_year AND p.month = p_month AND p.child_pn = it.child_pn AND p.funder_code = it.funder_code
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
      -- ახალ ტარიფს დირექტორი ცალკე განიხილავს
      AND NOT EXISTS (SELECT 1 FROM public.tariff_requests q
        WHERE q.year = p_year AND q.month = p_month AND q.employee_pn = t.employee_pn AND q.state <> 'approved'
          AND (q.program_code, q.funder_code, q.status_code, q.visit_time) = (t.program_code, t.funder_code, t.status_code, t.visit_time))
  ) k
$$;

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
      AND d.visit_time IS NOT DISTINCT FROM i.visit_time)
    AND NOT EXISTS (
      SELECT 1 FROM public.tariff_requests q
      WHERE q.year = p_year AND q.month = p_month AND q.state = 'rejected' AND q.employee_pn = r.employee_pn
        AND (q.program_code, q.funder_code, q.status_code, q.visit_time) = (i.program_code, i.funder_code, i.status_code, i.visit_time));
  UPDATE public.reports r SET state = 'submitted'
  WHERE r.year = p_year AND r.month = p_month AND r.state = 'in_correction'
    AND NOT EXISTS (SELECT 1 FROM public.report_items i WHERE i.report_id = r.id AND i.correction_mode);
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
  v_new_tariffs int;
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

  v_new_tariffs := app.sync_tariff_requests(v_id, p_year, p_month, p_employee_pn, p_state);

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

  IF v_new_tariffs > 0 THEN
    SELECT full_name INTO v_name FROM public.employees WHERE personal_number = p_employee_pn;
    PERFORM app.notify(e.personal_number, 'ახალი ტარიფი დასამტკიცებელია',
      v_name || ', ' || lpad(p_month::text, 2, '0') || '.' || p_year || ': ' || v_new_tariffs || '. გახსენით „ტარიფები“')
    FROM public.employees e WHERE e.role = 'director' AND app.access_ok(e);
  END IF;

  INSERT INTO public.audit_log (action, entity, entity_id, details)
  VALUES ('report_' || p_state, 'reports', v_id::text,
          jsonb_build_object('year', p_year, 'month', p_month, 'employee_pn', p_employee_pn,
                             'rows', (SELECT count(*) FROM public.report_items WHERE report_id = v_id))
          || CASE WHEN v_old_state <> 'draft' THEN jsonb_build_object('old', v_old_items) ELSE '{}'::jsonb END);
  RETURN v_id;
END $$;

-- დირექტორის გადაწყვეტილება. დადასტურებისას ტარიფი ჩნდება ცნობარში (დირექტორის ფასით), უარისას რეპორტი სპეციალისტს უბრუნდება.
CREATE OR REPLACE FUNCTION public.decide_tariff_request(p_id uuid, p_approve boolean, p_price numeric, p_note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  q public.tariff_requests;
  v_tariff public.tariffs;
  v_note text := btrim(COALESCE(p_note, ''));
  v_price numeric := round(p_price, 2);
  v_report uuid;
  v_label text;
BEGIN
  IF COALESCE(app.writer_role(), '') NOT IN ('director', 'admin') THEN RAISE EXCEPTION 'ტარიფს მხოლოდ დირექტორი ან ადმინი ამტკიცებს'; END IF;
  IF p_approve IS NULL THEN RAISE EXCEPTION 'აირჩიეთ: დადასტურება ან უარი'; END IF;
  SELECT * INTO q FROM public.tariff_requests WHERE id = p_id;
  IF q.id IS NULL THEN RAISE EXCEPTION 'მოთხოვნა აღარ არსებობს, განაახლეთ გვერდი'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('deviations'), q.year * 100 + q.month);
  SELECT * INTO q FROM public.tariff_requests WHERE id = p_id FOR UPDATE;
  IF q.id IS NULL THEN RAISE EXCEPTION 'მოთხოვნა აღარ არსებობს, განაახლეთ გვერდი'; END IF;
  IF app.month_closed(q.year, q.month) AND app.writer_role() <> 'admin' THEN RAISE EXCEPTION 'თვე დახურულია'; END IF;
  IF q.state = 'approved' OR (q.state = 'rejected' AND NOT p_approve) THEN RAISE EXCEPTION 'ეს გადაწყვეტილება უკვე მიღებულია'; END IF;
  SELECT id INTO v_report FROM public.reports WHERE year = q.year AND month = q.month AND employee_pn = q.employee_pn;

  IF p_approve THEN
    IF COALESCE(v_price, 0) <= 0 OR v_price > 99999 THEN RAISE EXCEPTION 'ფასი უნდა იყოს 0-ზე მეტი'; END IF;
    v_tariff := app.month_tariff(q.year, q.month, q.employee_pn, q.program_code, q.funder_code, q.status_code, q.visit_time);
    IF v_tariff.id IS NOT NULL AND v_tariff.price <> v_price THEN
      RAISE EXCEPTION 'ამაზე ტარიფი უკვე დამატებულია: % ₾. დაადასტურეთ ამ ფასით', v_tariff.price;
    END IF;
    IF v_tariff.id IS NULL THEN
      INSERT INTO public.tariffs (personal_number, program_code, funder_code, status_code, visit_time, price, active, valid_from, valid_to)
      VALUES (q.employee_pn, q.program_code, q.funder_code, q.status_code, q.visit_time, v_price, true, make_date(q.year, q.month, 1),
        -- მომავალი თვიდან თუ უკვე სხვა ფასი წერია, ის ძალაში რჩება
        (SELECT min(t.valid_from) FROM public.tariffs t
         WHERE t.active AND (t.personal_number, t.program_code, t.funder_code, t.status_code) = (q.employee_pn, q.program_code, q.funder_code, q.status_code)
           AND COALESCE(t.visit_time, q.visit_time) = q.visit_time AND (t.valid_to IS NULL OR t.valid_to > t.valid_from)))
      RETURNING * INTO v_tariff;
    END IF;
    UPDATE public.report_items SET tariff_id = v_tariff.id, price = v_tariff.price, override_price = false
    WHERE report_id = v_report AND tariff_id IS NULL
      AND (program_code, funder_code, status_code, visit_time) = (q.program_code, q.funder_code, q.status_code, q.visit_time);
    UPDATE public.tariff_requests SET state = 'approved', decided_price = v_price, tariff_id = v_tariff.id, note = v_note, decided_by = app.pn(), decided_at = now()
    WHERE id = p_id;
  ELSE
    IF v_note = '' THEN RAISE EXCEPTION 'ჩაწერეთ უარის მიზეზი'; END IF;
    UPDATE public.tariff_requests SET state = 'rejected', note = v_note, decided_by = app.pn(), decided_at = now() WHERE id = p_id;
    UPDATE public.report_items SET correction_mode = true
    WHERE report_id = v_report AND tariff_id IS NULL
      AND (program_code, funder_code, status_code, visit_time) = (q.program_code, q.funder_code, q.status_code, q.visit_time);
    UPDATE public.reports SET state = 'in_correction' WHERE id = v_report;
  END IF;
  PERFORM app.refresh_deviations(q.year, q.month);

  SELECT p.name || ', ' || q.visit_time || ', ' || lpad(q.month::text, 2, '0') || '.' || q.year INTO v_label FROM public.programs p WHERE p.code = q.program_code;
  PERFORM app.notify(q.employee_pn,
    CASE WHEN NOT p_approve THEN 'ახალი ტარიფი არ დამტკიცდა' WHEN v_price <> q.price THEN 'ტარიფი დამტკიცდა სხვა ფასით' ELSE 'ახალი ტარიფი დამტკიცდა' END,
    v_label || CASE WHEN NOT p_approve THEN '. რეპორტი დაბრუნდა ჩასასწორებლად'
                    WHEN v_price <> q.price THEN ': იყო ' || q.price || ' ₾, გახდა ' || v_price || ' ₾' ELSE ': ' || v_price || ' ₾' END
            || COALESCE('. ' || NULLIF(v_note, ''), ''));
  INSERT INTO public.audit_log (action, entity, entity_id, details)
  VALUES (CASE WHEN p_approve THEN 'tariff_request_approved' ELSE 'tariff_request_rejected' END, 'tariff_requests', p_id::text,
          jsonb_build_object('old', to_jsonb(q), 'price', v_price, 'tariff_id', v_tariff.id, 'comment', NULLIF(v_note, '')));
END $$;

-- თვის დახურვას დაუმტკიცებელი ტარიფიც აჩერებს
DROP FUNCTION app.month_blockers(int, int);
CREATE FUNCTION app.month_blockers(p_year int, p_month int, OUT pending int, OUT in_correction int, OUT tariffs_pending int, OUT tariffs_rejected int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT (SELECT count(*) FROM public.deviations WHERE year = p_year AND month = p_month AND state = 'pending')::int,
         (SELECT count(*) FROM public.deviations WHERE year = p_year AND month = p_month AND state = 'rejected' AND kind <> 'price_differs')::int,
         (SELECT count(*) FROM public.tariff_requests WHERE year = p_year AND month = p_month AND state = 'pending')::int,
         (SELECT count(*) FROM public.tariff_requests WHERE year = p_year AND month = p_month AND state = 'rejected')::int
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
  IF b.tariffs_pending + b.tariffs_rejected > 0 THEN
    RAISE EXCEPTION 'თვე ვერ დაიხურება: დასამტკიცებელია % ახალი ტარიფი, სპეციალისტს შესაცვლელი აქვს % ტარიფი', b.tariffs_pending, b.tariffs_rejected;
  END IF;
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
    'tariffsPending', b.tariffs_pending, 'tariffsRejected', b.tariffs_rejected,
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
  IF b.pending + b.in_correction + b.tariffs_pending + b.tariffs_rejected > 0 THEN
    IF EXTRACT(DAY FROM app.today()) = 21 THEN
      PERFORM app.notify(e.personal_number, 'თვე ავტომატურად ვერ დაიხურა',
        lpad(v_month::text, 2, '0') || '.' || v_year || ': გადასაწყვეტია ' || b.pending || ' აცდენა, გასასწორებელია ' || b.in_correction || ' ჩანაწერი, ახალი ტარიფი: ' || (b.tariffs_pending + b.tariffs_rejected))
      FROM public.employees e WHERE e.role IN ('manager', 'director') AND app.access_ok(e);
    END IF;
    RETURN 'აცდენები გადასაწყვეტია';
  END IF;
  PERFORM app.close_month(v_year, v_month, 'auto', '');
  RETURN 'დაიხურა';
END $$;

REVOKE ALL ON FUNCTION app.month_tariff(int, int, text, text, text, text, text), app.sync_tariff_requests(uuid, int, int, text, text),
  app.month_blockers(int, int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.decide_tariff_request(uuid, boolean, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.decide_tariff_request(uuid, boolean, numeric, text) TO authenticated;
