-- შევსებისას მინიშნება: ბავშვზე სხვების გაგზავნილი ვიზიტები და წარდგენილზე მეტის მიზეზი (სურვილისამებრ).

ALTER TABLE public.report_items ADD COLUMN excess_reason text NOT NULL DEFAULT '' CHECK (char_length(excess_reason) <= 500);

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
    visit_time, visits, price, override_price, correction_mode, payer, excess_reason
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
             AND o.visit_time IS NOT DISTINCT FROM COALESCE(t.visit_time, x.visit_time) LIMIT 1), 'open_house') ELSE 'open_house' END,
         left(btrim(COALESCE(x.excess_reason, '')), 500)
  FROM jsonb_to_recordset(v_items) AS x(
    child_pn text, tariff_id uuid, program_code text, funder_code text, status_code text,
    visit_time text, visits int, price numeric, override_price boolean, excess_reason text)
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

-- მხოლოდ ჯამი, სახელისა და ფასის გარეშე: სპეციალისტს რიცხვი ბავშვის არჩევისთანავე სჭირდება, სანამ რეპორტი შეინახება.
-- სპეციალისტი ყოველთვის თავის თავს აკლებს; სხვისი მითითება მხოლოდ მათ შეუძლიათ, ვინც ისედაც ყველა რეპორტს ხედავს.
CREATE FUNCTION public.sent_visits(p_year int, p_month int, p_employee_pn text)
RETURNS TABLE (child_pn text, funder_code text, visit_time text, visits int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT i.child_pn, i.funder_code, i.visit_time, sum(i.visits)::int
  FROM public.report_items i JOIN public.reports r ON r.id = i.report_id
  WHERE app.role() IN ('specialist', 'manager', 'director', 'admin')
    AND r.year = p_year AND r.month = p_month AND r.state <> 'draft'
    AND r.employee_pn <> CASE WHEN app.role() = 'specialist' THEN app.pn() ELSE COALESCE(p_employee_pn, '') END
  GROUP BY 1, 2, 3
$$;

-- სხვის მონახაზი აღარ ჩანს: რიცხვები „სხვების გაგზავნილს“ ემთხვევა
CREATE OR REPLACE FUNCTION public.colleague_visits(p_year int, p_month int)
RETURNS TABLE (employee_name text, child_pn text, program_code text, funder_code text, visits int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT e.full_name, i.child_pn, i.program_code, i.funder_code, i.visits
  FROM public.report_items i
  JOIN public.reports r ON r.id = i.report_id
  JOIN public.employees e ON e.personal_number = r.employee_pn
  WHERE r.year = p_year AND r.month = p_month AND r.state <> 'draft'
    AND r.employee_pn <> app.pn()
    AND i.child_pn IN (
      SELECT mi.child_pn FROM public.report_items mi JOIN public.reports mr ON mr.id = mi.report_id
      WHERE mr.employee_pn = app.pn() AND mr.year = p_year AND mr.month = p_month)
$$;

REVOKE ALL ON FUNCTION public.sent_visits(int, int, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sent_visits(int, int, text) TO authenticated;
