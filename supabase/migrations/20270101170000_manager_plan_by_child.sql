/*
  # მენეჯერის გეგმა ბავშვზე

  დოკუმენტით გეგმა ამბობს, რამდენი ვიზიტია დაშვებული ბავშვზე კონკრეტულ პროგრამაზე,
  დამფინანსებელზე და ხანგრძლივობაზე. სპეციალისტი და სტატუსი გეგმაში არ წერია.

  - manager_plans: ერთი სტრიქონი = ბავშვი + პროგრამა + დამფინანსებელი + ხანგრძლივობა თვეში.
  - replace_month_plan(): Excel-ის ატვირთვა მთელ თვეს ერთ ტრანზაქციაში ანაცვლებს.
  - ყველა ცვლილება აუდიტში იწერება, ჩანაცვლებისას ძველი გეგმა სრულად.

  ძველი monthly_plans / plan_items (სატესტო მონაცემები, ხანგრძლივობის გარეშე) რჩება
  მხოლოდ წასაკითხად; ახალში არ გადადის.
*/

CREATE TABLE public.manager_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  year int NOT NULL CHECK (year BETWEEN 2020 AND 2100),
  month int NOT NULL CHECK (month BETWEEN 1 AND 12),
  child_pn text NOT NULL REFERENCES public.children(personal_number) ON UPDATE CASCADE,
  program_code text NOT NULL REFERENCES public.programs(code) ON UPDATE CASCADE,
  funder_code text NOT NULL REFERENCES public.funders(code) ON UPDATE CASCADE,
  visit_time text NOT NULL REFERENCES public.visit_times(code) ON UPDATE CASCADE,
  visits int NOT NULL CHECK (visits BETWEEN 1 AND 999),
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT manager_plans_unique UNIQUE (year, month, child_pn, program_code, funder_code, visit_time)
);
CREATE INDEX manager_plans_child_idx ON public.manager_plans (child_pn);
CREATE INDEX manager_plans_program_idx ON public.manager_plans (program_code);
CREATE INDEX manager_plans_funder_idx ON public.manager_plans (funder_code);
CREATE INDEX manager_plans_visit_time_idx ON public.manager_plans (visit_time);

ALTER TABLE public.manager_plans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.manager_plans FROM anon;
REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.manager_plans FROM authenticated;

-- სპეციალისტს გეგმის ნახვა სჭირდება, რომ რეპორტში ლიმიტი დაინახოს
CREATE POLICY manager_plans_select ON public.manager_plans FOR SELECT TO authenticated
  USING ((SELECT app.role()) IN ('specialist', 'manager', 'director', 'admin'));

-- დახურულ თვეს ცვლის მხოლოდ ადმინი
CREATE OR REPLACE FUNCTION app.can_write_plan(p_year int, p_month int) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT COALESCE(CASE app.writer_role()
    WHEN 'admin' THEN true
    WHEN 'director' THEN NOT app.month_closed(p_year, p_month)
    WHEN 'manager' THEN NOT app.month_closed(p_year, p_month)
    ELSE false END, false)
$$;
REVOKE ALL ON FUNCTION app.can_write_plan(int, int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.can_write_plan(int, int) TO authenticated, service_role;

CREATE POLICY manager_plans_insert ON public.manager_plans FOR INSERT TO authenticated
  WITH CHECK (app.can_write_plan(year, month));
CREATE POLICY manager_plans_update ON public.manager_plans FOR UPDATE TO authenticated
  USING (app.can_write_plan(year, month)) WITH CHECK (app.can_write_plan(year, month));
CREATE POLICY manager_plans_delete ON public.manager_plans FOR DELETE TO authenticated
  USING (app.can_write_plan(year, month));

-- ძველი ცხრილები: მხოლოდ წაკითხვა
DROP POLICY plans_write ON public.monthly_plans;
DROP POLICY plan_items_write ON public.plan_items;

-- ---------------------------------------------------------------------------
-- შემოწმება და აუდიტი
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app.manager_plans_check() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.year, NEW.month) IS DISTINCT FROM (OLD.year, OLD.month) THEN
      RAISE EXCEPTION 'გეგმის სტრიქონი სხვა თვეში არ გადადის';
    END IF;
    NEW.updated_at := now();
  END IF;
  -- გამორთული ცნობარი მხოლოდ ახალ არჩევანზე იკრძალება; ძველი სტრიქონი რჩება
  IF (TG_OP = 'INSERT' OR NEW.program_code IS DISTINCT FROM OLD.program_code)
     AND NOT EXISTS (SELECT 1 FROM public.programs WHERE code = NEW.program_code AND state = 'active') THEN
    RAISE EXCEPTION 'პროგრამა აქტიური არ არის: %', NEW.program_code;
  END IF;
  IF (TG_OP = 'INSERT' OR NEW.funder_code IS DISTINCT FROM OLD.funder_code)
     AND NOT EXISTS (SELECT 1 FROM public.funders WHERE code = NEW.funder_code AND state = 'active') THEN
    RAISE EXCEPTION 'დამფინანსებელი აქტიური არ არის: %', NEW.funder_code;
  END IF;
  IF (TG_OP = 'INSERT' OR NEW.visit_time IS DISTINCT FROM OLD.visit_time)
     AND NOT EXISTS (SELECT 1 FROM public.visit_times WHERE code = NEW.visit_time AND state = 'active') THEN
    RAISE EXCEPTION 'ხანგრძლივობა აქტიური არ არის: %', NEW.visit_time;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER manager_plans_check BEFORE INSERT OR UPDATE ON public.manager_plans
  FOR EACH ROW EXECUTE FUNCTION app.manager_plans_check();

CREATE OR REPLACE FUNCTION app.manager_plans_audit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  -- ატვირთვა ერთ ჩანაწერად იწერება replace_month_plan()-ში
  IF COALESCE(current_setting('app.plan_bulk', true), '') = '1' THEN RETURN NULL; END IF;
  INSERT INTO public.audit_log (action, entity, entity_id, details) VALUES (
    'plan_' || lower(TG_OP), 'manager_plans',
    CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END::text,
    jsonb_strip_nulls(jsonb_build_object(
      'old', CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END,
      'new', CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END)));
  RETURN NULL;
END $$;

CREATE TRIGGER manager_plans_audit AFTER INSERT OR UPDATE OR DELETE ON public.manager_plans
  FOR EACH ROW EXECUTE FUNCTION app.manager_plans_audit();

REVOKE ALL ON FUNCTION app.manager_plans_check(), app.manager_plans_audit() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- მთელი თვის ჩანაცვლება (Excel)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.replace_month_plan(
  p_year int, p_month int, p_items jsonb, p_file_name text, p_file_sha256 text
) RETURNS int
LANGUAGE plpgsql SECURITY INVOKER SET search_path = ''
AS $$
DECLARE
  v_old jsonb;
  v_count int;
BEGIN
  IF COALESCE(app.writer_role(), '') NOT IN ('manager', 'director', 'admin') THEN
    RAISE EXCEPTION 'გეგმის შეცვლის უფლება არ გაქვთ';
  END IF;
  IF NOT app.can_write_plan(p_year, p_month) THEN RAISE EXCEPTION 'თვე დახურულია'; END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'ფაილში სტრიქონები არ არის';
  END IF;
  IF jsonb_array_length(p_items) > 5000 THEN RAISE EXCEPTION 'ფაილში 5000-ზე მეტი სტრიქონია'; END IF;

  -- ერთი თვის ორი ერთდროული ატვირთვა ერთმანეთს ელოდება
  PERFORM pg_advisory_xact_lock(hashtext('manager_plans'), p_year * 100 + p_month);
  PERFORM set_config('app.plan_bulk', '1', true);

  SELECT COALESCE(jsonb_agg(to_jsonb(p) - 'id' - 'year' - 'month' - 'created_at' - 'updated_at'), '[]'::jsonb)
  INTO v_old FROM public.manager_plans p WHERE p.year = p_year AND p.month = p_month;

  DELETE FROM public.manager_plans WHERE year = p_year AND month = p_month;

  INSERT INTO public.manager_plans (year, month, child_pn, program_code, funder_code, visit_time, visits, note)
  SELECT p_year, p_month, x.child_pn, x.program_code, x.funder_code, x.visit_time, x.visits, COALESCE(x.note, '')
  FROM jsonb_to_recordset(p_items)
    AS x(child_pn text, program_code text, funder_code text, visit_time text, visits int, note text);
  GET DIAGNOSTICS v_count = ROW_COUNT;

  PERFORM set_config('app.plan_bulk', '', true);
  INSERT INTO public.audit_log (action, entity, entity_id, details) VALUES (
    'plan_upload', 'manager_plans', p_year || '-' || lpad(p_month::text, 2, '0'),
    jsonb_build_object('file', p_file_name, 'sha256', p_file_sha256, 'rows', v_count, 'old', v_old));
  RETURN v_count;
END $$;
REVOKE ALL ON FUNCTION public.replace_month_plan(int, int, jsonb, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.replace_month_plan(int, int, jsonb, text, text) TO authenticated;

-- ---------------------------------------------------------------------------
-- ფუნქციები, რომლებიც ძველ (სპეციალისტზე მიბმულ) გეგმას იყენებდა
-- ---------------------------------------------------------------------------
-- სრული ბარათი ეხსნება მხოლოდ დამტკიცებული რეპორტის ბავშვებზე
CREATE OR REPLACE FUNCTION app.is_own_child(p_child_pn text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.report_items i JOIN public.reports r ON r.id = i.report_id
    WHERE i.child_pn = p_child_pn AND r.employee_pn = app.pn() AND r.state = 'finalized'
  )
$$;

CREATE OR REPLACE FUNCTION public.colleague_visits(p_year int, p_month int)
RETURNS TABLE (employee_name text, child_pn text, program_code text, funder_code text, visits int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT e.full_name, i.child_pn, i.program_code, i.funder_code, i.visits
  FROM public.report_items i
  JOIN public.reports r ON r.id = i.report_id
  JOIN public.employees e ON e.personal_number = r.employee_pn
  WHERE r.year = p_year AND r.month = p_month
    AND r.employee_pn <> app.pn()
    AND i.child_pn IN (
      SELECT mi.child_pn FROM public.report_items mi JOIN public.reports mr ON mr.id = mi.report_id
      WHERE mr.employee_pn = app.pn() AND mr.year = p_year AND mr.month = p_month)
$$;

CREATE OR REPLACE FUNCTION app.children_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM public.manager_plans WHERE child_pn = OLD.personal_number)
       OR EXISTS (SELECT 1 FROM public.plan_items WHERE child_pn = OLD.personal_number)
       OR EXISTS (SELECT 1 FROM public.report_items WHERE child_pn = OLD.personal_number)
       OR EXISTS (SELECT 1 FROM public.deviations WHERE child_pn = OLD.personal_number) THEN
      RAISE EXCEPTION 'წაშლა შეუძლებელია — არსებობს დაკავშირებული ჩანაწერები';
    END IF;
    RETURN OLD;
  END IF;
  IF NEW.personal_number IS DISTINCT FROM OLD.personal_number THEN
    IF auth.uid() IS NOT NULL AND COALESCE(app.writer_role(), '') NOT IN ('manager', 'director', 'admin') THEN
      RAISE EXCEPTION 'პირად ნომერს ცვლის მხოლოდ მენეჯერი, დირექტორი ან ადმინი';
    END IF;
    -- manager_plans თვითონ იცვლება (ON UPDATE CASCADE)
    UPDATE public.plan_items   SET child_pn = NEW.personal_number WHERE child_pn = OLD.personal_number;
    UPDATE public.report_items SET child_pn = NEW.personal_number WHERE child_pn = OLD.personal_number;
    UPDATE public.deviations   SET child_pn = NEW.personal_number WHERE child_pn = OLD.personal_number;
  END IF;
  RETURN NEW;
END $$;
