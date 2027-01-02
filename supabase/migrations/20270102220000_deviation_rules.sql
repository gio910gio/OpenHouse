-- აცდენების ახალი წესი (გიორგი, 02.01.2027):
-- სანამ წარდგენილი არ არის, აცდენა არ ითვლება; მეტობას ადასტურებს მხოლოდ დირექტორი (ან ადმინი), ბავშვზე ერთიანად;
-- აბრუნებს მენეჯერიც, არჩეულ სპეციალისტთან, მიზეზით ან კომენტარით.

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
      -- სია ამ დამფინანსებელსა და დროზე ჯერ თუ არ არის, შესადარებელიც არაფერია
      AND EXISTS (SELECT 1 FROM public.manager_plans p WHERE p.year = p_year AND p.month = p_month AND p.funder_code = t.funder_code
        AND (t.visit_time IS NULL OR p.visit_time = t.visit_time))
    UNION ALL SELECT 'visits_gt_plan' WHERE t.line_id IS NOT NULL AND t.total > t.planned AND t.own > 0
    UNION ALL SELECT 'price_differs' WHERE t.overridden AND t.price <> t.tariff
      -- ახალ ტარიფს დირექტორი ცალკე განიხილავს
      AND NOT EXISTS (SELECT 1 FROM public.tariff_requests q
        WHERE q.year = p_year AND q.month = p_month AND q.employee_pn = t.employee_pn AND q.state <> 'approved'
          AND (q.program_code, q.funder_code, q.status_code, q.visit_time) = (t.program_code, t.funder_code, t.status_code, t.visit_time))
  ) k
$$;

CREATE OR REPLACE FUNCTION public.resolve_deviation(
  p_id uuid, p_approve boolean, p_reason_code text, p_comment text, p_seen_plan int, p_seen_report int
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_role text := app.writer_role();
  d public.deviations;
  x public.deviations;
  v_comment text := btrim(COALESCE(p_comment, ''));
  v_child text;
  v_reason text;
  v_count int := 0;
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('manager', 'director', 'admin') THEN RAISE EXCEPTION 'გადაწყვეტილების უფლება არ გაქვთ'; END IF;
  IF p_approve IS NULL THEN RAISE EXCEPTION 'აირჩიეთ: დადასტურება ან დაბრუნება'; END IF;
  IF p_approve AND v_role = 'manager' THEN RAISE EXCEPTION 'აცდენას მხოლოდ დირექტორი ადასტურებს'; END IF;
  SELECT * INTO d FROM public.deviations WHERE id = p_id;
  IF d.id IS NULL THEN RAISE EXCEPTION 'აცდენა აღარ არსებობს, განაახლეთ გვერდი'; END IF;
  IF app.month_closed(d.year, d.month) AND v_role <> 'admin' THEN RAISE EXCEPTION 'თვე დახურულია'; END IF;
  IF NOT p_approve THEN
    IF NULLIF(p_reason_code, '') IS NOT NULL THEN
      SELECT name INTO v_reason FROM public.rejection_reasons WHERE code = p_reason_code AND state = 'active';
      IF v_reason IS NULL THEN RAISE EXCEPTION 'მიზეზი ცნობარში ვერ მოიძებნა'; END IF;
    ELSIF v_comment = '' THEN
      RAISE EXCEPTION 'აირჩიეთ მიზეზი ან დაწერეთ კომენტარი';
    END IF;
  END IF;

  -- გადაწყვეტილება მხოლოდ იმ რიცხვებზე, რაც ადამიანმა ნახა
  PERFORM app.refresh_deviations(d.year, d.month);
  SELECT * INTO d FROM public.deviations WHERE id = p_id FOR UPDATE;
  IF d.id IS NULL OR d.plan_visits IS DISTINCT FROM p_seen_plan OR d.report_visits IS DISTINCT FROM p_seen_report THEN
    RAISE EXCEPTION 'რიცხვები შეიცვალა, განაახლეთ გვერდი';
  END IF;
  IF NOT p_approve AND v_role = 'manager' AND d.state = 'approved' THEN RAISE EXCEPTION 'დირექტორის დადასტურებულს მენეჯერი ვერ დააბრუნებს'; END IF;

  SELECT full_name INTO v_child FROM public.children WHERE personal_number = d.child_pn;
  v_child := COALESCE(v_child, d.child_pn) || ', ' || lpad(d.month::text, 2, '0') || '.' || d.year;

  -- დადასტურება ბავშვის მეტობას მთლიანად ეხება, დაბრუნება — მხოლოდ არჩეულ სპეციალისტს
  FOR x IN SELECT * FROM public.deviations q
    WHERE q.state <> CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END
      AND (q.id = d.id OR (p_approve AND d.kind <> 'price_differs' AND q.visit_time IS NOT DISTINCT FROM d.visit_time
        AND (q.year, q.month, q.child_pn, q.funder_code, q.kind) = (d.year, d.month, d.child_pn, d.funder_code, d.kind)))
    ORDER BY q.id FOR UPDATE
  LOOP
    v_count := v_count + 1;
    UPDATE public.deviations SET
      state = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
      reason_code = CASE WHEN p_approve THEN NULL ELSE NULLIF(p_reason_code, '') END,
      resolution_note = v_comment, decided_by = app.pn(), decided_at = now()
    WHERE id = x.id;
    PERFORM app.notify(x.employee_pn,
      CASE WHEN p_approve THEN 'აცდენა დადასტურდა'
           WHEN x.kind = 'price_differs' THEN 'ფასზე უარი: მოქმედებს ტარიფი'
           ELSE 'ჩანაწერი დაბრუნდა გასასწორებლად' END,
      v_child || COALESCE('. მიზეზი: ' || v_reason, '') || COALESCE('. ' || NULLIF(v_comment, ''), ''));
    INSERT INTO public.audit_log (action, entity, entity_id, details)
    VALUES ('deviation_' || CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END, 'deviations', x.id::text,
            jsonb_build_object('old', to_jsonb(x), 'reason', v_reason, 'comment', NULLIF(v_comment, '')));
  END LOOP;
  IF v_count = 0 THEN RAISE EXCEPTION 'ეს გადაწყვეტილება უკვე მიღებულია'; END IF;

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
END $$;
