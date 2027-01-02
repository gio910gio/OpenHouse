-- ჟურნალი და დახურული თვე (გიორგი, 02.01.2027):
-- 1) გაგზავნილ ჩანაწერში სახელები ფიქსირდება; ცნობარში სახელის შეცვლა ძველ ჩანაწერს აღარ ცვლის.
-- 2) დახურულ თვეს მხოლოდ ადმინი ცვლის; დირექტორი გახსნას ითხოვს და ადმინი ეთანხმება.

ALTER TABLE public.report_items ADD COLUMN names jsonb NOT NULL DEFAULT '{}';
ALTER TABLE public.month_closings ADD COLUMN reopen_by text, ADD COLUMN reopen_at timestamptz, ADD COLUMN reopen_reason text;

-- ავსებს მხოლოდ ცარიელს: უკვე დაფიქსირებული სახელი არ იცვლება
CREATE FUNCTION app.fix_names(p_report uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $$
  UPDATE public.report_items i SET names = jsonb_build_object(
    'employee', COALESCE((SELECT e.full_name FROM public.employees e WHERE e.personal_number = r.employee_pn LIMIT 1), r.employee_pn),
    'child', COALESCE((SELECT c.full_name FROM public.children c WHERE c.personal_number = i.child_pn), i.child_pn),
    'program', COALESCE((SELECT x.name FROM public.programs x WHERE x.code = i.program_code), i.program_code),
    'funder', COALESCE((SELECT x.name FROM public.funders x WHERE x.code = i.funder_code), i.funder_code),
    'status', COALESCE((SELECT x.name FROM public.statuses x WHERE x.code = i.status_code), i.status_code),
    'time', COALESCE((SELECT x.name FROM public.visit_times x WHERE x.code = i.visit_time), i.visit_time, ''))
  FROM public.reports r WHERE r.id = i.report_id AND r.id = p_report AND i.names = '{}'
$$;

-- უკვე გაგზავნილი რეპორტები დღევანდელ სახელებს იფიქსირებს
DO $$ BEGIN PERFORM app.fix_names(id) FROM public.reports WHERE state <> 'draft'; END $$;

-- ორგანიზაციის არჩევა სწორედ ამ სახელით იცნობა
CREATE FUNCTION app.keep_client_name() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$ BEGIN RAISE EXCEPTION '„კლიენტს“ სახელი არ ეცვლება: ამ სახელზეა მიბმული ორგანიზაციის არჩევა'; END $$;
CREATE TRIGGER keep_client_name BEFORE UPDATE ON public.funders FOR EACH ROW
  WHEN (btrim(OLD.name) = 'კლიენტი' AND btrim(NEW.name) <> 'კლიენტი') EXECUTE FUNCTION app.keep_client_name();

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
  IF app.month_closed(p_year, p_month) AND p_state = 'draft' THEN RAISE EXCEPTION 'დახურულ თვეში მონახაზი არ ინახება, გააგზავნეთ'; END IF;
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

  IF p_state = 'submitted' THEN
    -- სახელები გაგზავნისას ფიქსირდება. ადმინის ჩასწორებისას უცვლელ სტრიქონს ძველი სახელი რჩება; დაბრუნებული სტრიქონი ახალს იღებს
    IF v_is_admin THEN
      UPDATE public.report_items i SET names = o.names
      FROM jsonb_to_recordset(v_old_items) AS o(child_pn text, program_code text, funder_code text, status_code text, visit_time text, correction_mode boolean, names jsonb)
      WHERE i.report_id = v_id AND NOT o.correction_mode
        AND (o.child_pn, o.program_code, o.funder_code, o.status_code) = (i.child_pn, i.program_code, i.funder_code, i.status_code)
        AND o.visit_time IS NOT DISTINCT FROM i.visit_time;
    END IF;
    PERFORM app.fix_names(v_id);
  END IF;

  v_new_tariffs := app.sync_tariff_requests(v_id, p_year, p_month, p_employee_pn, p_state);

  UPDATE public.reports SET state = CASE WHEN p_state = 'submitted' AND app.month_closed(p_year, p_month) THEN 'finalized' ELSE p_state END WHERE id = v_id;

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
    IF app.month_closed(m.year, m.month) AND app.writer_role() <> 'admin' THEN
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

CREATE OR REPLACE FUNCTION public.reopen_month(p_year int, p_month int) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE c public.month_closings;
BEGIN
  IF COALESCE(app.writer_role(), '') <> 'admin' THEN RAISE EXCEPTION 'თვეს მხოლოდ ადმინი ხსნის. დირექტორი გახსნას ითხოვს'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('deviations'), p_year * 100 + p_month);
  SELECT * INTO c FROM public.month_closings WHERE year = p_year AND month = p_month AND closed FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'თვე დახურული არ არის'; END IF;
  UPDATE public.month_closings SET closed = false, reopen_by = NULL, reopen_at = NULL, reopen_reason = NULL WHERE id = c.id;
  UPDATE public.reports SET state = 'submitted' WHERE year = p_year AND month = p_month AND state = 'finalized';
  -- შენახული ხელფასი უქმდება, ხელახლა დახურვისას თავიდან ჩაიწერება; ჯამი ისტორიაში რჩება
  DELETE FROM public.payroll_entries WHERE year = p_year AND month = p_month;
  INSERT INTO public.audit_log (action, entity, entity_id, details)
  VALUES ('month_reopen', 'month_closings', p_year || '-' || lpad(p_month::text, 2, '0'), jsonb_build_object('year', p_year, 'month', p_month, 'comment', c.reopen_reason, 'requested_by', c.reopen_by));
  IF c.reopen_by IS NOT NULL THEN
    PERFORM app.notify(c.reopen_by, 'თვე გაიხსნა', lpad(p_month::text, 2, '0') || '.' || p_year || ': ადმინი დაეთანხმა');
  END IF;
END $$;

CREATE FUNCTION public.request_reopen(p_year int, p_month int, p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE c public.month_closings; v_reason text := left(btrim(COALESCE(p_reason, '')), 500); v_label text := lpad(p_month::text, 2, '0') || '.' || p_year;
BEGIN
  IF COALESCE(app.writer_role(), '') <> 'director' THEN RAISE EXCEPTION 'თვის გახსნას დირექტორი ითხოვს'; END IF;
  IF v_reason = '' THEN RAISE EXCEPTION 'დაწერეთ, რატომ უნდა გაიხსნას'; END IF;
  SELECT * INTO c FROM public.month_closings WHERE year = p_year AND month = p_month AND closed FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'თვე დახურული არ არის'; END IF;
  IF c.reopen_by IS NOT NULL THEN RAISE EXCEPTION 'მოთხოვნა უკვე გაგზავნილია და ადმინს ელოდება'; END IF;
  UPDATE public.month_closings SET reopen_by = app.pn(), reopen_at = now(), reopen_reason = v_reason WHERE id = c.id;
  PERFORM app.notify(e.personal_number, 'თვის გახსნის მოთხოვნა', v_label || ': ' || v_reason || '. გახსენით „თვის დახურვა“')
  FROM public.employees e WHERE e.role = 'admin' AND app.access_ok(e);
  INSERT INTO public.audit_log (action, entity, entity_id, details)
  VALUES ('month_reopen_request', 'month_closings', p_year || '-' || lpad(p_month::text, 2, '0'), jsonb_build_object('year', p_year, 'month', p_month, 'comment', v_reason));
END $$;

CREATE FUNCTION public.reject_reopen(p_year int, p_month int, p_comment text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE c public.month_closings; v_comment text := left(btrim(COALESCE(p_comment, '')), 500);
BEGIN
  IF COALESCE(app.writer_role(), '') <> 'admin' THEN RAISE EXCEPTION 'მოთხოვნას მხოლოდ ადმინი განიხილავს'; END IF;
  SELECT * INTO c FROM public.month_closings WHERE year = p_year AND month = p_month AND closed AND reopen_by IS NOT NULL FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'გახსნის მოთხოვნა აღარ არის'; END IF;
  UPDATE public.month_closings SET reopen_by = NULL, reopen_at = NULL, reopen_reason = NULL WHERE id = c.id;
  PERFORM app.notify(c.reopen_by, 'თვის გახსნაზე უარი', lpad(p_month::text, 2, '0') || '.' || p_year || COALESCE('. ' || NULLIF(v_comment, ''), ''));
  INSERT INTO public.audit_log (action, entity, entity_id, details)
  VALUES ('month_reopen_reject', 'month_closings', p_year || '-' || lpad(p_month::text, 2, '0'),
          jsonb_build_object('year', p_year, 'month', p_month, 'comment', NULLIF(v_comment, ''), 'reason', c.reopen_reason, 'requested_by', c.reopen_by));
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
    'reopenBy', c.reopen_by, 'reopenAt', c.reopen_at, 'reopenReason', c.reopen_reason,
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

REVOKE ALL ON FUNCTION app.fix_names(uuid), app.keep_client_name() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.request_reopen(int, int, text), public.reject_reopen(int, int, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_reopen(int, int, text), public.reject_reopen(int, int, text) TO authenticated;
