-- ორგანიზაცია: ვინ უხდის სპეციალისტს ვიზიტს — ღია სახლი (ავტომატურად) თუ ნინო კილაძე.
-- იცვლება მხოლოდ იქ, სადაც დამფინანსებელი „კლიენტია“; ცვლის მენეჯერი, დირექტორი ან ადმინი, ღია თვეში.
-- ხელფასი ორ უწყისად იყოფა; ფიქსირებული, ბონუსი და ხელით დამატება ღია სახლშია.

ALTER TABLE public.report_items ADD COLUMN payer text NOT NULL DEFAULT 'open_house' CHECK (payer IN ('open_house', 'kiladze'));
ALTER TABLE public.payroll_entries ADD COLUMN payer text NOT NULL DEFAULT 'open_house' CHECK (payer IN ('open_house', 'kiladze'));

CREATE OR REPLACE FUNCTION app.is_client_funder(p_code text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT EXISTS (SELECT 1 FROM public.funders WHERE code = p_code AND btrim(name) = 'კლიენტი') $$;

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
    visit_time, visits, price, override_price, correction_mode, payer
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
         false,
         -- სპეციალისტი ორგანიზაციას არ უთითებს: რაც მანამდე ეწერა, ხელახლა გაგზავნისას რჩება
         CASE WHEN app.is_client_funder(COALESCE(t.funder_code, x.funder_code)) THEN COALESCE((
           SELECT o.payer FROM jsonb_to_recordset(v_old_items) AS o(child_pn text, program_code text, funder_code text, status_code text, visit_time text, payer text)
           WHERE (o.child_pn, o.program_code, o.funder_code, o.status_code) = (x.child_pn, COALESCE(t.program_code, x.program_code), COALESCE(t.funder_code, x.funder_code), COALESCE(t.status_code, x.status_code))
             AND o.visit_time IS NOT DISTINCT FROM COALESCE(t.visit_time, x.visit_time) LIMIT 1), 'open_house') ELSE 'open_house' END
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

CREATE OR REPLACE FUNCTION public.set_report_payer(p_ids uuid[], p_payer text) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE m record; v_ids uuid[]; v_old jsonb; v_count int;
BEGIN
  IF COALESCE(app.writer_role(), '') NOT IN ('manager', 'director', 'admin') THEN RAISE EXCEPTION 'ორგანიზაციას მენეჯერი, დირექტორი ან ადმინი ცვლის'; END IF;
  IF p_payer IS NULL OR p_payer NOT IN ('open_house', 'kiladze') THEN RAISE EXCEPTION 'ორგანიზაცია არასწორია'; END IF;
  SELECT array_agg(DISTINCT x) INTO v_ids FROM unnest(p_ids) x WHERE x IS NOT NULL;
  IF COALESCE(cardinality(v_ids), 0) = 0 THEN RAISE EXCEPTION 'მონიშნეთ ჩანაწერი'; END IF;

  FOR m IN SELECT DISTINCT r.year, r.month FROM public.report_items i JOIN public.reports r ON r.id = i.report_id
           WHERE i.id = ANY (v_ids) ORDER BY r.year, r.month LOOP
    PERFORM pg_advisory_xact_lock(hashtext('deviations'), m.year * 100 + m.month);
    IF app.month_closed(m.year, m.month) THEN
      RAISE EXCEPTION 'თვე დახურულია: %.%. ორგანიზაცია შეიცვლება თვის გახსნის შემდეგ', lpad(m.month::text, 2, '0'), m.year;
    END IF;
  END LOOP;
  -- ხელახლა გაგზავნილ რეპორტში სტრიქონები ახალია
  IF (SELECT count(*) FROM public.report_items WHERE id = ANY (v_ids)) <> cardinality(v_ids) THEN RAISE EXCEPTION 'რეპორტი ამასობაში შეიცვალა, განაახლეთ გვერდი'; END IF;
  IF EXISTS (SELECT 1 FROM public.report_items i JOIN public.reports r ON r.id = i.report_id WHERE i.id = ANY (v_ids) AND r.state = 'draft') THEN
    RAISE EXCEPTION 'რეპორტი ჯერ არ არის გაგზავნილი';
  END IF;
  IF EXISTS (SELECT 1 FROM public.report_items i WHERE i.id = ANY (v_ids) AND NOT app.is_client_funder(i.funder_code)) THEN
    RAISE EXCEPTION 'ორგანიზაცია იცვლება მხოლოდ იქ, სადაც დამფინანსებელი „კლიენტია“';
  END IF;

  SELECT jsonb_agg(jsonb_build_object('report_id', i.report_id, 'child_pn', i.child_pn, 'program_code', i.program_code, 'visits', i.visits, 'payer', i.payer))
  INTO v_old FROM public.report_items i WHERE i.id = ANY (v_ids) AND i.payer <> p_payer;
  UPDATE public.report_items SET payer = p_payer WHERE id = ANY (v_ids) AND payer <> p_payer;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count > 0 THEN
    INSERT INTO public.audit_log (action, entity, entity_id, details)
    VALUES ('report_payer', 'reports', COALESCE(v_old -> 0 ->> 'report_id', ''), jsonb_build_object('old', v_old, 'new', p_payer));
  END IF;
  RETURN v_count;
END $$;

DROP FUNCTION app.month_payroll(int, int);
CREATE FUNCTION app.month_payroll(p_year int, p_month int)
RETURNS TABLE (employee_pn text, payer text, pension_enrolled boolean, visits int, fixed numeric, earned numeric, bonus numeric, addition numeric,
               gross numeric, pension numeric, income_tax numeric, net numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  WITH period AS (
    SELECT make_date(p_year, p_month, 1) AS first_day, (make_date(p_year, p_month, 1) + interval '1 month - 1 day')::date AS last_day
  ), items AS (
    SELECT r.employee_pn, i.payer, i.visits, CASE
        WHEN NOT i.override_price THEN i.price
        WHEN EXISTS (SELECT 1 FROM public.deviations d WHERE d.year = p_year AND d.month = p_month AND d.kind = 'price_differs' AND d.state = 'approved'
          AND (d.employee_pn, d.child_pn, d.program_code, d.funder_code, d.status_code) = (r.employee_pn, i.child_pn, i.program_code, i.funder_code, i.status_code)
          AND d.visit_time IS NOT DISTINCT FROM i.visit_time) THEN i.price
        ELSE (app.month_tariff(p_year, p_month, r.employee_pn, i.program_code, i.funder_code, i.status_code, i.visit_time)).price END AS price
    FROM public.report_items i JOIN public.reports r ON r.id = i.report_id
    WHERE r.year = p_year AND r.month = p_month AND r.state <> 'draft'
      AND NOT EXISTS (SELECT 1 FROM public.deviations d WHERE d.year = p_year AND d.month = p_month AND d.kind <> 'price_differs' AND d.state <> 'approved'
        AND (d.employee_pn, d.child_pn, d.program_code, d.funder_code, d.status_code) = (r.employee_pn, i.child_pn, i.program_code, i.funder_code, i.status_code)
        AND d.visit_time IS NOT DISTINCT FROM i.visit_time)
  ), parts AS (
    SELECT e.personal_number AS pn, w.payer, COALESCE(e.pension_enrolled, false) AS enrolled,
      COALESCE((SELECT sum(i.visits) FROM items i WHERE i.employee_pn = e.personal_number AND i.payer = w.payer AND i.price IS NOT NULL), 0)::int AS visits,
      -- თვის ბოლო დღეს მოქმედი ფიქსირებული, მთლიანი თანხა; თვის დაწყებამდე წასულს არ ერიცხება
      CASE WHEN w.payer <> 'open_house' OR e.leave_date < p.first_day THEN 0 ELSE COALESCE((
        SELECT v.amount FROM public.employee_fixed_salary_versions v
        WHERE v.employee_id = e.id AND v.valid_from <= p.last_day AND (v.valid_to IS NULL OR v.valid_to >= p.last_day)
        ORDER BY v.valid_from DESC, v.id DESC LIMIT 1), 0) END AS fixed,
      round(COALESCE((SELECT sum(i.visits * i.price) FROM items i WHERE i.employee_pn = e.personal_number AND i.payer = w.payer), 0), 2) AS earned,
      COALESCE((SELECT sum(CASE WHEN o.tax_mode = 'gross' THEN b.amount
          ELSE round(b.amount / ((CASE WHEN e.pension_enrolled THEN 0.98 ELSE 1 END) * 0.8), 2) END)
        FROM public.employee_bonuses b JOIN public.bonus_orders o ON o.id = b.order_id
        WHERE w.payer = 'open_house' AND b.employee_id = e.id AND o.year = p_year AND o.month = p_month AND o.cancelled_at IS NULL), 0) AS bonus,
      COALESCE((SELECT sum(a.amount) FROM public.payroll_additions a
        WHERE w.payer = 'open_house' AND a.employee_id = e.id AND a.year = p_year AND a.month = p_month AND a.cancelled_at IS NULL), 0) AS addition
    FROM public.employees e CROSS JOIN period p CROSS JOIN (VALUES ('open_house'), ('kiladze')) w(payer) WHERE e.deleted_at IS NULL
  ), sums AS (
    SELECT *, round(fixed + earned + bonus + addition, 2) AS total FROM parts
  ), taxed AS (
    SELECT *, CASE WHEN enrolled THEN round(total * 0.02, 2) ELSE 0 END AS pens FROM sums
  )
  SELECT pn, payer, enrolled, visits, fixed, earned, bonus, addition, total, pens, round((total - pens) * 0.2, 2), total - pens - round((total - pens) * 0.2, 2)
  FROM taxed WHERE fixed <> 0 OR earned <> 0 OR bonus <> 0 OR addition <> 0
$$;

CREATE OR REPLACE FUNCTION public.payroll_month(p_year int, p_month int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v_closed boolean; v_saved jsonb; v_live jsonb; b record;
BEGIN
  IF COALESCE(app.role(), '') NOT IN ('director', 'admin') THEN RAISE EXCEPTION 'ხელფასის ნახვის უფლება არ გაქვთ'; END IF;
  IF p_month NOT BETWEEN 1 AND 12 OR p_year NOT BETWEEN 2020 AND 2100 THEN RAISE EXCEPTION 'თვე არასწორია'; END IF;
  v_closed := app.month_closed(p_year, p_month);
  IF NOT v_closed THEN PERFORM app.refresh_deviations(p_year, p_month); END IF;
  SELECT COALESCE(jsonb_agg(to_jsonb(p) ORDER BY p.employee_pn, p.payer), '[]'::jsonb) INTO v_live FROM app.month_payroll(p_year, p_month) p;
  SELECT COALESCE(jsonb_agg(to_jsonb(s) ORDER BY s.employee_pn, s.payer), '[]'::jsonb) INTO v_saved FROM (
    SELECT employee_pn, payer, pension_enrolled, visits, fixed, earned, bonus, addition, gross, pension, income_tax, net
    FROM public.payroll_entries WHERE year = p_year AND month = p_month) s;
  SELECT * INTO b FROM app.month_blockers(p_year, p_month);
  RETURN jsonb_build_object('closed', v_closed, 'rows', CASE WHEN v_closed THEN v_saved ELSE v_live END,
    'changed', v_closed AND v_saved IS DISTINCT FROM v_live, 'openVisits', b.pending + b.in_correction, 'openTariffs', b.tariffs_pending + b.tariffs_rejected);
END $$;

CREATE OR REPLACE FUNCTION app.close_month(p_year int, p_month int, p_kind text, p_comment text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE b record; v_name text; v_total jsonb; v_by text := COALESCE(app.pn(), ''); v_label text := lpad(p_month::text, 2, '0') || '.' || p_year;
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
  SELECT e.full_name INTO v_name FROM app.month_payroll(p_year, p_month) p JOIN public.employees e ON e.personal_number = p.employee_pn WHERE p.gross < 0 LIMIT 1;
  IF v_name IS NOT NULL THEN RAISE EXCEPTION 'თვე ვერ დაიხურება: ხელფასი მინუსშია — %', v_name; END IF;
  DELETE FROM public.payroll_entries WHERE year = p_year AND month = p_month;
  INSERT INTO public.payroll_entries (year, month, employee_pn, payer, pension_enrolled, visits, fixed, earned, bonus, addition, gross, pension, income_tax, net)
  SELECT p_year, p_month, p.* FROM app.month_payroll(p_year, p_month) p;
  SELECT jsonb_build_object('employees', count(DISTINCT employee_pn), 'gross', COALESCE(sum(gross), 0), 'net', COALESCE(sum(net), 0)) INTO v_total
  FROM public.payroll_entries WHERE year = p_year AND month = p_month;

  UPDATE public.reports SET state = 'finalized' WHERE year = p_year AND month = p_month AND state = 'submitted';
  INSERT INTO public.month_closings (year, month, closed, closed_at, closed_by, kind, comment)
  VALUES (p_year, p_month, true, now(), v_by, p_kind, btrim(COALESCE(p_comment, '')))
  ON CONFLICT (year, month) DO UPDATE SET closed = true, closed_at = now(), closed_by = EXCLUDED.closed_by,
    kind = EXCLUDED.kind, comment = EXCLUDED.comment;
  INSERT INTO public.audit_log (action, entity, entity_id, details)
  VALUES ('month_close', 'month_closings', p_year || '-' || lpad(p_month::text, 2, '0'),
          jsonb_build_object('year', p_year, 'month', p_month, 'kind', p_kind, 'comment', NULLIF(btrim(COALESCE(p_comment, '')), ''), 'payroll', v_total));
  PERFORM app.notify(e.personal_number, 'თვე დაიხურა', v_label || CASE WHEN p_kind = 'auto' THEN ' (ავტომატურად)' ELSE '' END)
  FROM public.employees e WHERE app.access_ok(e);
END $$;

REVOKE ALL ON FUNCTION app.is_client_funder(text), app.month_payroll(int, int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_report_payer(uuid[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_report_payer(uuid[], text) TO authenticated;
