/*
  # „წარდგენილი“: თვის სია თითო დამფინანსებელზე და ხანგრძლივობაზე

  1. presentations — ყოველი სია და მისი ყოველი ვერსია. დრაფტი ავტომატურად ინახება.
  2. გაგზავნილი სია იწერება manager_plans-ში; მას ეყრდნობა შედარება. პროგრამა სიაში აღარ არის:
     გასაღებია ბავშვი + დამფინანსებელი + ხანგრძლივობა.
  3. გაგზავნილის ჩასწორება ახალი ვერსიაა. მენეჯერისა ძალაში შედის დირექტორის თანხმობის შემდეგ.
  4. დახურულ თვეში არაფერი იცვლება; თვეს ხსნის დირექტორი ან ადმინი (reopen_month).
  manager_plans მოქმედ ბაზაზე ცარიელია.
*/

CREATE TABLE public.presentations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  year int NOT NULL CHECK (year BETWEEN 2020 AND 2100),
  month int NOT NULL CHECK (month BETWEEN 1 AND 12),
  funder_code text REFERENCES public.funders(code) ON UPDATE CASCADE,
  visit_time text REFERENCES public.visit_times(code) ON UPDATE CASCADE,
  state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'pending', 'submitted', 'replaced', 'cancelled')),
  replaces_id uuid REFERENCES public.presentations(id),
  -- [{childPn, name, visits}]; დრაფტში სტრიქონი შეიძლება დაუმთავრებელი იყოს
  items jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(items) = 'array'),
  children_count int NOT NULL DEFAULT 0,
  visits_sum int NOT NULL DEFAULT 0,
  file_name text,
  version int NOT NULL DEFAULT 1,
  -- ფანჯარა, რომელმაც ბოლოს შეინახა: მისი განმეორებითი მოთხოვნა კონფლიქტი არ არის
  edit_session uuid,
  decision_note text NOT NULL DEFAULT '',
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  submitted_by text,
  submitted_at timestamptz,
  decided_by text,
  decided_at timestamptz,
  CHECK (state IN ('draft', 'cancelled') OR (funder_code IS NOT NULL AND visit_time IS NOT NULL))
);
-- ერთ თვეზე, დამფინანსებელზე და დროზე: ერთი მოქმედი და ერთი დაწყებული
CREATE UNIQUE INDEX presentations_submitted_uniq ON public.presentations (year, month, funder_code, visit_time) WHERE state = 'submitted';
CREATE UNIQUE INDEX presentations_open_uniq ON public.presentations (year, month, funder_code, visit_time) WHERE state IN ('draft', 'pending');
CREATE INDEX presentations_funder_idx ON public.presentations (funder_code);
CREATE INDEX presentations_visit_time_idx ON public.presentations (visit_time);
CREATE INDEX presentations_replaces_idx ON public.presentations (replaces_id);

ALTER TABLE public.presentations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.presentations FROM anon, authenticated;
GRANT SELECT ON public.presentations TO authenticated;
GRANT ALL ON public.presentations TO service_role;
CREATE POLICY presentations_select ON public.presentations FOR SELECT TO authenticated
  USING ((SELECT app.role()) IN ('manager', 'director', 'admin'));

-- manager_plans: პროგრამის გარეშე; წერს მხოლოდ ფუნქცია
DROP FUNCTION public.replace_month_plan(int, int, jsonb, text, text);
DROP POLICY manager_plans_insert ON public.manager_plans;
DROP POLICY manager_plans_update ON public.manager_plans;
DROP POLICY manager_plans_delete ON public.manager_plans;
REVOKE INSERT, UPDATE, DELETE ON public.manager_plans FROM authenticated;
DROP FUNCTION app.can_write_plan(int, int);
DROP TRIGGER manager_plans_audit ON public.manager_plans;
DROP FUNCTION app.manager_plans_audit();
DROP TRIGGER manager_plans_check ON public.manager_plans;
DROP FUNCTION app.manager_plans_check();
ALTER TABLE public.manager_plans DROP CONSTRAINT manager_plans_unique;
ALTER TABLE public.manager_plans DROP COLUMN program_code, DROP COLUMN note;
ALTER TABLE public.manager_plans ADD CONSTRAINT manager_plans_unique UNIQUE (year, month, child_pn, funder_code, visit_time);

CREATE OR REPLACE FUNCTION app.presentation_log(p_action text, p public.presentations, p_extra jsonb DEFAULT '{}'::jsonb) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = ''
AS $$
  INSERT INTO public.audit_log (action, entity, entity_id, details)
  VALUES ('presentation_' || p_action, 'presentations', p.id::text, jsonb_build_object('new', to_jsonb(p)) || p_extra)
$$;

CREATE OR REPLACE FUNCTION app.presentation_open_for_write(p_id uuid, p_version int) RETURNS public.presentations
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE p public.presentations;
BEGIN
  IF COALESCE(app.writer_role(), '') NOT IN ('manager', 'director', 'admin') THEN RAISE EXCEPTION 'წარდგენილის შეცვლის უფლება არ გაქვთ'; END IF;
  SELECT * INTO p FROM public.presentations WHERE id = p_id FOR UPDATE;
  IF p.id IS NULL THEN RAISE EXCEPTION 'სია ვერ მოიძებნა'; END IF;
  IF p_version IS NOT NULL AND p.version <> p_version THEN RAISE EXCEPTION 'სია სხვა ფანჯარაში შეიცვალა. დახურეთ და თავიდან გახსენით'; END IF;
  RETURN p;
END $$;

-- დრაფტის შენახვა (ავტომატურიც). id-ს აპი ანიჭებს; თუ ბაზაში არ არის, იქმნება. აბრუნებს ახალ ვერსიას.
CREATE OR REPLACE FUNCTION public.save_presentation(
  p_id uuid, p_version int, p_session uuid, p_year int, p_month int, p_funder_code text, p_visit_time text, p_items jsonb, p_file_name text
) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE p public.presentations; v_sum int;
BEGIN
  IF COALESCE(app.writer_role(), '') NOT IN ('manager', 'director', 'admin') THEN RAISE EXCEPTION 'წარდგენილის შეცვლის უფლება არ გაქვთ'; END IF;
  IF p_id IS NULL OR p_session IS NULL THEN RAISE EXCEPTION 'სია ვერ შეინახა, თავიდან გახსენით'; END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) > 5000 THEN RAISE EXCEPTION 'სია არასწორია ან 5000 სტრიქონზე მეტია'; END IF;
  IF app.month_closed(p_year, p_month) THEN RAISE EXCEPTION 'თვე დახურულია. ჯერ დირექტორმა უნდა გახსნას'; END IF;
  SELECT COALESCE(sum(CASE WHEN e ->> 'visits' ~ '^[0-9]{1,3}$' THEN (e ->> 'visits')::int END), 0) INTO v_sum FROM jsonb_array_elements(p_items) e;

  INSERT INTO public.presentations (id, year, month, funder_code, visit_time, items, children_count, visits_sum, file_name, edit_session, version, created_by)
  VALUES (p_id, p_year, p_month, NULLIF(p_funder_code, ''), NULLIF(p_visit_time, ''), p_items, jsonb_array_length(p_items), v_sum, p_file_name, p_session, 1, app.pn())
  ON CONFLICT (id) DO NOTHING RETURNING * INTO p;
  IF p.id IS NOT NULL THEN RETURN p.version; END IF;

  SELECT * INTO p FROM public.presentations WHERE id = p_id FOR UPDATE;
  IF p.state <> 'draft' THEN RAISE EXCEPTION 'სია უკვე გაგზავნილი ან გაუქმებულია'; END IF;
  IF p.edit_session IS DISTINCT FROM p_session AND p.version IS DISTINCT FROM p_version THEN
    RAISE EXCEPTION 'სია სხვა ფანჯარაში შეიცვალა. დახურეთ და თავიდან გახსენით';
  END IF;
  IF p.replaces_id IS NOT NULL AND (p.year, p.month, p.funder_code, p.visit_time) IS DISTINCT FROM (p_year, p_month, p_funder_code, p_visit_time) THEN
    RAISE EXCEPTION 'ჩასწორებისას თვე, დამფინანსებელი და დრო არ იცვლება';
  END IF;
  UPDATE public.presentations SET year = p_year, month = p_month, funder_code = NULLIF(p_funder_code, ''), visit_time = NULLIF(p_visit_time, ''),
    items = p_items, children_count = jsonb_array_length(p_items), visits_sum = v_sum, file_name = p_file_name,
    edit_session = p_session, version = version + 1, updated_at = now()
  WHERE id = p_id RETURNING * INTO p;
  RETURN p.version;
EXCEPTION
  WHEN unique_violation THEN RAISE EXCEPTION 'ამ თვეზე, დამფინანსებელზე და დროზე სია უკვე დაწყებულია. გახსენით ის სიიდან';
END $$;

-- სია ხდება მოქმედი: ანაცვლებს ძველს და იწერება შედარების საფუძვლად
CREATE OR REPLACE FUNCTION app.presentation_apply(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE p public.presentations;
BEGIN
  SELECT * INTO p FROM public.presentations WHERE id = p_id;
  UPDATE public.presentations SET state = 'replaced', updated_at = now()
  WHERE year = p.year AND month = p.month AND funder_code = p.funder_code AND visit_time = p.visit_time AND state = 'submitted';
  UPDATE public.presentations SET state = 'submitted', version = version + 1, updated_at = now() WHERE id = p_id;
  DELETE FROM public.manager_plans
  WHERE year = p.year AND month = p.month AND funder_code = p.funder_code AND visit_time = p.visit_time;
  INSERT INTO public.manager_plans (year, month, child_pn, funder_code, visit_time, visits)
  SELECT p.year, p.month, x."childPn", p.funder_code, p.visit_time, x.visits
  FROM jsonb_to_recordset(p.items) AS x("childPn" text, visits int);
  PERFORM app.refresh_deviations(p.year, p.month);
END $$;

-- აბრუნებს: 'submitted' — ძალაშია, 'pending' — დირექტორს ელოდება
CREATE OR REPLACE FUNCTION public.submit_presentation(p_id uuid, p_version int) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  p public.presentations;
  v_bad text;
  v_state text;
BEGIN
  p := app.presentation_open_for_write(p_id, p_version);
  IF p.state <> 'draft' THEN RAISE EXCEPTION 'სია უკვე გაგზავნილია'; END IF;
  IF app.month_closed(p.year, p.month) THEN RAISE EXCEPTION 'თვე დახურულია. ჯერ დირექტორმა უნდა გახსნას'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.funders WHERE code = p.funder_code AND state = 'active') THEN RAISE EXCEPTION 'აირჩიეთ დამფინანსებელი'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.visit_times WHERE code = p.visit_time AND state = 'active') THEN RAISE EXCEPTION 'აირჩიეთ ვიზიტის დრო'; END IF;
  IF jsonb_array_length(p.items) = 0 THEN RAISE EXCEPTION 'სიაში ბავშვი არ არის'; END IF;

  SELECT COALESCE(NULLIF(e ->> 'name', ''), e ->> 'childPn', '—') INTO v_bad FROM jsonb_array_elements(p.items) e
  WHERE NOT EXISTS (SELECT 1 FROM public.children c WHERE c.personal_number = e ->> 'childPn') LIMIT 1;
  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'ბავშვი ბაზაში არ არის: %', v_bad; END IF;
  SELECT COALESCE(NULLIF(e ->> 'name', ''), e ->> 'childPn') INTO v_bad FROM jsonb_array_elements(p.items) e
  WHERE COALESCE(e ->> 'visits', '') !~ '^[1-9][0-9]{0,2}$' LIMIT 1;
  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'ვიზიტების რაოდენობა არასწორია: %', v_bad; END IF;
  SELECT max(COALESCE(NULLIF(e ->> 'name', ''), e ->> 'childPn')) INTO v_bad FROM jsonb_array_elements(p.items) e
  GROUP BY e ->> 'childPn' HAVING count(*) > 1 LIMIT 1;
  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'ბავშვი სიაში ორჯერ წერია: %', v_bad; END IF;

  IF p.replaces_id IS NULL AND EXISTS (SELECT 1 FROM public.presentations x WHERE x.state = 'submitted'
      AND (x.year, x.month, x.funder_code, x.visit_time) = (p.year, p.month, p.funder_code, p.visit_time)) THEN
    RAISE EXCEPTION 'ამ თვეზე, დამფინანსებელზე და დროზე სია უკვე გაგზავნილია. გამოიყენეთ მისი „ჩასწორება“';
  END IF;
  IF p.replaces_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.presentations WHERE id = p.replaces_id AND state = 'submitted') THEN
    RAISE EXCEPTION 'სია, რომელსაც ასწორებთ, აღარ მოქმედებს. გააუქმეთ ეს ჩასწორება და თავიდან დაიწყეთ';
  END IF;

  v_state := CASE WHEN p.replaces_id IS NOT NULL AND app.writer_role() = 'manager' THEN 'pending' ELSE 'submitted' END;
  UPDATE public.presentations SET submitted_by = app.pn(), submitted_at = now(), decision_note = '', decided_by = NULL, decided_at = NULL WHERE id = p_id;
  IF v_state = 'submitted' THEN
    PERFORM app.presentation_apply(p_id);
  ELSE
    UPDATE public.presentations SET state = 'pending', version = version + 1, updated_at = now() WHERE id = p_id;
    PERFORM app.notify(d.personal_number, 'წარდგენილის ჩასწორება თანხმობას ელოდება',
      (SELECT name FROM public.funders WHERE code = p.funder_code) || ', ' || p.visit_time || ', ' || lpad(p.month::text, 2, '0') || '.' || p.year)
    FROM public.employees d WHERE d.role = 'director' AND app.access_ok(d);
  END IF;
  SELECT * INTO p FROM public.presentations WHERE id = p_id;
  PERFORM app.presentation_log(CASE v_state WHEN 'pending' THEN 'pending' ELSE 'submitted' END, p);
  RETURN v_state;
END $$;

-- გაგზავნილის ჩასწორება: იქმნება დრაფტი, ძველი მოქმედებს, სანამ ახალი ძალაში არ შევა
CREATE OR REPLACE FUNCTION public.correct_presentation(p_id uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE p public.presentations; v_id uuid;
BEGIN
  p := app.presentation_open_for_write(p_id, NULL);
  IF p.state <> 'submitted' THEN RAISE EXCEPTION 'ჩასწორება მხოლოდ გაგზავნილ სიას შეიძლება'; END IF;
  IF app.month_closed(p.year, p.month) THEN RAISE EXCEPTION 'თვე დახურულია. ჯერ დირექტორმა უნდა გახსნას'; END IF;
  SELECT id INTO v_id FROM public.presentations WHERE replaces_id = p_id AND state IN ('draft', 'pending');
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;
  INSERT INTO public.presentations (year, month, funder_code, visit_time, items, children_count, visits_sum, replaces_id, created_by)
  VALUES (p.year, p.month, p.funder_code, p.visit_time, p.items, p.children_count, p.visits_sum, p.id, app.pn()) RETURNING id INTO v_id;
  RETURN v_id;
EXCEPTION
  WHEN unique_violation THEN RAISE EXCEPTION 'ამ სიაზე ჩასწორება უკვე დაწყებულია, განაახლეთ გვერდი';
END $$;

CREATE OR REPLACE FUNCTION public.decide_presentation(p_id uuid, p_version int, p_approve boolean, p_note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE p public.presentations; v_what text;
BEGIN
  p := app.presentation_open_for_write(p_id, p_version);
  IF app.writer_role() NOT IN ('director', 'admin') THEN RAISE EXCEPTION 'ჩასწორებას მხოლოდ დირექტორი ეთანხმება'; END IF;
  IF p.state <> 'pending' THEN RAISE EXCEPTION 'სია თანხმობას აღარ ელოდება, განაახლეთ გვერდი'; END IF;
  IF p_approve IS NULL THEN RAISE EXCEPTION 'აირჩიეთ: თანხმობა ან უარი'; END IF;
  IF app.month_closed(p.year, p.month) THEN RAISE EXCEPTION 'თვე დახურულია. ჯერ დირექტორმა უნდა გახსნას'; END IF;
  UPDATE public.presentations SET decided_by = app.pn(), decided_at = now(), decision_note = btrim(COALESCE(p_note, '')) WHERE id = p_id;
  IF p_approve THEN
    PERFORM app.presentation_apply(p_id);
  ELSE
    UPDATE public.presentations SET state = 'draft', version = version + 1, updated_at = now() WHERE id = p_id;
  END IF;
  v_what := (SELECT name FROM public.funders WHERE code = p.funder_code) || ', ' || p.visit_time || ', ' || lpad(p.month::text, 2, '0') || '.' || p.year;
  PERFORM app.notify(p.submitted_by, CASE WHEN p_approve THEN 'წარდგენილის ჩასწორება დამტკიცდა' ELSE 'წარდგენილის ჩასწორებაზე უარია' END,
    v_what || COALESCE('. ' || NULLIF(btrim(p_note), ''), ''));
  SELECT * INTO p FROM public.presentations WHERE id = p_id;
  PERFORM app.presentation_log(CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END, p);
END $$;

-- დრაფტს და მოლოდინში მყოფს აუქმებს ვინც წერს; გაგზავნილს — მხოლოდ დირექტორი ან ადმინი
CREATE OR REPLACE FUNCTION public.cancel_presentation(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE p public.presentations;
BEGIN
  p := app.presentation_open_for_write(p_id, NULL);
  IF p.state NOT IN ('draft', 'pending', 'submitted') THEN RAISE EXCEPTION 'სია უკვე გაუქმებულია'; END IF;
  IF p.state = 'submitted' THEN
    IF app.writer_role() NOT IN ('director', 'admin') THEN RAISE EXCEPTION 'გაგზავნილ სიას მხოლოდ დირექტორი აუქმებს'; END IF;
    IF app.month_closed(p.year, p.month) THEN RAISE EXCEPTION 'თვე დახურულია. ჯერ დირექტორმა უნდა გახსნას'; END IF;
    IF EXISTS (SELECT 1 FROM public.presentations WHERE replaces_id = p_id AND state IN ('draft', 'pending')) THEN
      RAISE EXCEPTION 'ამ სიაზე ჩასწორებაა დაწყებული. ჯერ ის გააუქმეთ';
    END IF;
    DELETE FROM public.manager_plans
    WHERE year = p.year AND month = p.month AND funder_code = p.funder_code AND visit_time = p.visit_time;
  END IF;
  UPDATE public.presentations SET state = 'cancelled', version = version + 1, updated_at = now(), decided_by = app.pn(), decided_at = now() WHERE id = p_id;
  PERFORM app.presentation_log('cancelled', p);
  IF p.state = 'submitted' THEN PERFORM app.refresh_deviations(p.year, p.month); END IF;
END $$;

CREATE OR REPLACE FUNCTION public.reopen_month(p_year int, p_month int) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF COALESCE(app.writer_role(), '') NOT IN ('director', 'admin') THEN RAISE EXCEPTION 'თვეს მხოლოდ დირექტორი ან ადმინი ხსნის'; END IF;
  UPDATE public.month_closings SET closed = false WHERE year = p_year AND month = p_month AND closed;
  IF NOT FOUND THEN RAISE EXCEPTION 'თვე დახურული არ არის'; END IF;
  INSERT INTO public.audit_log (action, entity, entity_id, details)
  VALUES ('month_reopen', 'month_closings', p_year || '-' || lpad(p_month::text, 2, '0'), jsonb_build_object('year', p_year, 'month', p_month));
END $$;

-- შედარება: ბავშვი + დამფინანსებელი + ხანგრძლივობა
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
  ) k
$$;

-- ბავშვის პირადი ნომრის შეცვლა დაწყებულ სიებშიც აისახება
CREATE OR REPLACE FUNCTION app.children_pn_in_presentations() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  UPDATE public.presentations p SET items = (
    SELECT COALESCE(jsonb_agg(CASE WHEN e ->> 'childPn' = OLD.personal_number
      THEN jsonb_set(e, '{childPn}', to_jsonb(NEW.personal_number)) ELSE e END ORDER BY n), '[]'::jsonb)
    FROM jsonb_array_elements(p.items) WITH ORDINALITY AS x(e, n))
  WHERE p.items @> jsonb_build_array(jsonb_build_object('childPn', OLD.personal_number));
  RETURN NULL;
END $$;
CREATE TRIGGER children_pn_in_presentations AFTER UPDATE OF personal_number ON public.children
  FOR EACH ROW WHEN (NEW.personal_number IS DISTINCT FROM OLD.personal_number)
  EXECUTE FUNCTION app.children_pn_in_presentations();

REVOKE ALL ON FUNCTION app.presentation_log(text, public.presentations, jsonb), app.presentation_open_for_write(uuid, int),
  app.presentation_apply(uuid), app.children_pn_in_presentations() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.save_presentation(uuid, int, uuid, int, int, text, text, jsonb, text), public.submit_presentation(uuid, int),
  public.correct_presentation(uuid), public.decide_presentation(uuid, int, boolean, text), public.cancel_presentation(uuid),
  public.reopen_month(int, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_presentation(uuid, int, uuid, int, int, text, text, jsonb, text), public.submit_presentation(uuid, int),
  public.correct_presentation(uuid), public.decide_presentation(uuid, int, boolean, text), public.cancel_presentation(uuid),
  public.reopen_month(int, int) TO authenticated;
