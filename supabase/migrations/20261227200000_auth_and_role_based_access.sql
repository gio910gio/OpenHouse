/*
  # ნამდვილი შესვლა და როლებზე დაფუძნებული წვდომა

  1. employees.auth_user_id — თანამშრომლის კავშირი Supabase Auth-ის მომხმარებელთან.
  2. ყველა ძველი policy (anon-ის და "authenticated = ყველაფერი") იშლება;
     მათ ნაცვლად იწერება წესები მოთხოვნების დოკუმენტის უფლებების მატრიცით.
  3. anon-ს აღარცერთ ცხრილზე აღარ აქვს უფლება.
  4. რეპორტი ინახება მხოლოდ save_report() ფუნქციით (ერთ ტრანზაქციაში).
  5. 5 წარუმატებელი შესვლა = 15 წუთით დაბლოკვა.

  მონაცემები არ იშლება და არ იცვლება.
  გაშვების შემდეგ აპის ძველი ვერსია მონაცემებს ვეღარ წაიკითხავს.
*/

-- ---------------------------------------------------------------------------
-- 0. სქემა დამხმარე ფუნქციებისთვის (API-ით არ ჩანს)
-- ---------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS app;
REVOKE ALL ON SCHEMA app FROM PUBLIC;
GRANT USAGE ON SCHEMA app TO authenticated, service_role;

ALTER TABLE public.employees
  ADD COLUMN IF NOT EXISTS auth_user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS app.login_attempts (
  personal_number text PRIMARY KEY,
  failed int NOT NULL DEFAULT 0,
  locked_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON app.login_attempts FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 1. ვინ არის შემოსული და რა უფლება აქვს
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app.today() RETURNS date
LANGUAGE sql STABLE SET search_path = ''
AS $$ SELECT (now() AT TIME ZONE 'Asia/Tbilisi')::date $$;

-- წამოსვლის თვის ჩათვლით 3 თვე ანგარიში ღიაა, მერე იხურება.
CREATE OR REPLACE FUNCTION app.access_ok(e public.employees) RETURNS boolean
LANGUAGE sql STABLE SET search_path = ''
AS $$
  SELECT e.deleted_at IS NULL
     AND e.active
     AND e.status = 'active'
     AND NOT e.manual_disabled
     AND NOT e.auto_disabled
     AND (e.leave_date IS NULL
          OR app.today() < (date_trunc('month', e.leave_date) + interval '3 months')::date)
$$;

-- შემოსული თანამშრომელი. სესია უნდა არსებობდეს auth.sessions-ში: ახალი შესვლა ან
-- გასვლა ძველ სესიას მაშინვე აუქმებს.
CREATE OR REPLACE FUNCTION app.actor() RETURNS public.employees
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT e.* FROM public.employees e
  WHERE e.auth_user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM auth.sessions s
      WHERE s.id = NULLIF(auth.jwt() ->> 'session_id', '')::uuid
        AND s.user_id = e.auth_user_id
    )
  LIMIT 1
$$;

-- როლი მხოლოდ მაშინ ბრუნდება, როცა წვდომა ღიაა და დროებითი პაროლი უკვე შეცვლილია.
CREATE OR REPLACE FUNCTION app.role() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT a.role FROM app.actor() a
  WHERE a.id IS NOT NULL AND app.access_ok(a) AND NOT a.must_change_password
$$;

-- წამოსვლის თვის დასრულების შემდეგ რჩება მხოლოდ ნახვა.
CREATE OR REPLACE FUNCTION app.writer_role() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT a.role FROM app.actor() a
  WHERE a.id IS NOT NULL AND app.access_ok(a) AND NOT a.must_change_password
    AND (a.leave_date IS NULL
         OR app.today() < (date_trunc('month', a.leave_date) + interval '1 month')::date)
$$;

CREATE OR REPLACE FUNCTION app.pn() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT a.personal_number FROM app.actor() a
  WHERE a.id IS NOT NULL AND app.access_ok(a) AND NOT a.must_change_password
$$;

-- რომელ როლზე შეუძლია მოქმედება შემოსულ მომხმარებელს (დოკუმენტის მე-4 თავი).
CREATE OR REPLACE FUNCTION app.can_manage_role(target text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT COALESCE(CASE app.writer_role()
    WHEN 'admin'    THEN true
    WHEN 'director' THEN target IN ('specialist', 'administrator', 'manager')
    WHEN 'manager'  THEN target IN ('specialist', 'administrator')
    ELSE false
  END, false)
$$;

CREATE OR REPLACE FUNCTION app.can_manage_employee(p_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT COALESCE((SELECT app.can_manage_role(e.role) FROM public.employees e WHERE e.id = p_id), false)
$$;

CREATE OR REPLACE FUNCTION app.is_own_employee(p_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT COALESCE((SELECT a.id = p_id FROM app.actor() a
                   WHERE app.access_ok(a) AND NOT a.must_change_password), false)
$$;

CREATE OR REPLACE FUNCTION app.month_closed(p_year int, p_month int) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM public.month_closings c
                 WHERE c.year = p_year AND c.month = p_month AND c.closed)
$$;

-- სპეციალისტის „თავისი ბავშვი“: მენეჯერის გეგმით ან უკვე დამტკიცებული რეპორტით.
-- დრაფტში ჩაწერა ბავშვის სრულ ბარათს არ ხსნის.
CREATE OR REPLACE FUNCTION app.is_own_child(p_child_pn text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.plan_items i JOIN public.monthly_plans p ON p.id = i.plan_id
    WHERE i.child_pn = p_child_pn AND p.employee_pn = app.pn()
  ) OR EXISTS (
    SELECT 1 FROM public.report_items i JOIN public.reports r ON r.id = i.report_id
    WHERE i.child_pn = p_child_pn AND r.employee_pn = app.pn() AND r.state = 'finalized'
  )
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. ძველი უფლებების მოხსნა
-- ---------------------------------------------------------------------------
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT schemaname, tablename, policyname FROM pg_policies WHERE schemaname = 'public'
  LOOP
    EXECUTE format('DROP POLICY %I ON %I.%I', r.policyname, r.schemaname, r.tablename);
  END LOOP;

  FOR r IN
    SELECT c.relname FROM pg_class c
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', r.relname);
  END LOOP;
END $$;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM anon;
-- TRUNCATE-ს RLS არ აკონტროლებს.
REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public FROM authenticated;

-- ---------------------------------------------------------------------------
-- 3. ახალი წესები
-- ---------------------------------------------------------------------------

-- თანამშრომლები
CREATE POLICY employees_select ON public.employees FOR SELECT TO authenticated
  USING ((SELECT app.role()) IN ('manager', 'director', 'admin') OR (SELECT app.is_own_employee(id)));
CREATE POLICY employees_insert ON public.employees FOR INSERT TO authenticated
  WITH CHECK (app.can_manage_role(role));
CREATE POLICY employees_update ON public.employees FOR UPDATE TO authenticated
  USING (app.can_manage_role(role)) WITH CHECK (app.can_manage_role(role));
CREATE POLICY employees_delete ON public.employees FOR DELETE TO authenticated
  USING ((SELECT app.writer_role()) = 'admin');

CREATE POLICY efsv_select ON public.employee_fixed_salary_versions FOR SELECT TO authenticated
  USING ((SELECT app.role()) IN ('director', 'admin') OR app.is_own_employee(employee_id));
CREATE POLICY efsv_insert ON public.employee_fixed_salary_versions FOR INSERT TO authenticated
  WITH CHECK ((SELECT app.writer_role()) IN ('director', 'admin') AND app.can_manage_employee(employee_id));
CREATE POLICY efsv_update ON public.employee_fixed_salary_versions FOR UPDATE TO authenticated
  USING ((SELECT app.writer_role()) IN ('director', 'admin') AND app.can_manage_employee(employee_id))
  WITH CHECK (app.can_manage_employee(employee_id));

CREATE POLICY eep_select ON public.employee_employment_periods FOR SELECT TO authenticated
  USING ((SELECT app.role()) IN ('manager', 'director', 'admin') OR app.is_own_employee(employee_id));
CREATE POLICY eep_insert ON public.employee_employment_periods FOR INSERT TO authenticated
  WITH CHECK (app.can_manage_employee(employee_id));
CREATE POLICY eep_update ON public.employee_employment_periods FOR UPDATE TO authenticated
  USING (app.can_manage_employee(employee_id)) WITH CHECK (app.can_manage_employee(employee_id));

-- ბავშვები
CREATE POLICY children_select ON public.children FOR SELECT TO authenticated
  USING ((SELECT app.role()) IN ('manager', 'director', 'administrator', 'admin')
         OR ((SELECT app.role()) = 'specialist' AND app.is_own_child(personal_number)));
CREATE POLICY children_insert ON public.children FOR INSERT TO authenticated
  WITH CHECK ((SELECT app.writer_role()) IN ('manager', 'director', 'administrator', 'admin'));
CREATE POLICY children_update ON public.children FOR UPDATE TO authenticated
  USING ((SELECT app.writer_role()) IN ('manager', 'director', 'administrator', 'admin'))
  WITH CHECK ((SELECT app.writer_role()) IN ('manager', 'director', 'administrator', 'admin'));
CREATE POLICY children_delete ON public.children FOR DELETE TO authenticated
  USING ((SELECT app.writer_role()) IN ('manager', 'director', 'admin'));

-- ცნობარები: მენეჯერის/ადმინისტრატორის ჩანაწერი დირექტორის დადასტურებამდე pending-ია
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['programs', 'funders', 'statuses', 'visit_times'] LOOP
    EXECUTE format($p$CREATE POLICY %1$s_select ON public.%1$I FOR SELECT TO authenticated
      USING ((SELECT app.role()) IS NOT NULL)$p$, t);
    EXECUTE format($p$CREATE POLICY %1$s_insert ON public.%1$I FOR INSERT TO authenticated
      WITH CHECK ((SELECT app.writer_role()) IN ('director', 'admin')
        OR ((SELECT app.writer_role()) IN ('manager', 'administrator') AND state = 'pending'))$p$, t);
    EXECUTE format($p$CREATE POLICY %1$s_update ON public.%1$I FOR UPDATE TO authenticated
      USING ((SELECT app.writer_role()) IN ('manager', 'director', 'admin'))
      WITH CHECK ((SELECT app.writer_role()) IN ('director', 'admin')
        OR ((SELECT app.writer_role()) = 'manager' AND state IN ('pending', 'inactive')))$p$, t);
    EXECUTE format($p$CREATE POLICY %1$s_delete ON public.%1$I FOR DELETE TO authenticated
      USING ((SELECT app.writer_role()) IN ('manager', 'director', 'admin'))$p$, t);
  END LOOP;
END $$;

-- ტარიფები: დადასტურების ეტაპი ტარიფს ჯერ არ აქვს, ამიტომ ცვლის მხოლოდ დირექტორი და ადმინი
CREATE POLICY tariffs_select ON public.tariffs FOR SELECT TO authenticated
  USING ((SELECT app.role()) IN ('manager', 'director', 'admin') OR personal_number = (SELECT app.pn()));
CREATE POLICY tariffs_insert ON public.tariffs FOR INSERT TO authenticated
  WITH CHECK ((SELECT app.writer_role()) IN ('director', 'admin'));
CREATE POLICY tariffs_update ON public.tariffs FOR UPDATE TO authenticated
  USING ((SELECT app.writer_role()) IN ('director', 'admin'))
  WITH CHECK ((SELECT app.writer_role()) IN ('director', 'admin'));
CREATE POLICY tariffs_delete ON public.tariffs FOR DELETE TO authenticated
  USING ((SELECT app.writer_role()) IN ('director', 'admin'));

-- გეგმა: დახურულ თვეს ცვლის მხოლოდ ადმინი
CREATE POLICY plans_select ON public.monthly_plans FOR SELECT TO authenticated
  USING ((SELECT app.role()) IN ('manager', 'director', 'admin') OR employee_pn = (SELECT app.pn()));
CREATE POLICY plans_write ON public.monthly_plans FOR ALL TO authenticated
  USING ((SELECT app.writer_role()) = 'admin'
         OR ((SELECT app.writer_role()) IN ('manager', 'director') AND NOT app.month_closed(year, month)))
  WITH CHECK ((SELECT app.writer_role()) = 'admin'
         OR ((SELECT app.writer_role()) IN ('manager', 'director') AND NOT app.month_closed(year, month)));

CREATE POLICY plan_items_select ON public.plan_items FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.monthly_plans p WHERE p.id = plan_id));
CREATE POLICY plan_items_write ON public.plan_items FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.monthly_plans p WHERE p.id = plan_id
         AND ((SELECT app.writer_role()) = 'admin'
              OR ((SELECT app.writer_role()) IN ('manager', 'director') AND NOT app.month_closed(p.year, p.month)))))
  WITH CHECK (EXISTS (SELECT 1 FROM public.monthly_plans p WHERE p.id = plan_id
         AND ((SELECT app.writer_role()) = 'admin'
              OR ((SELECT app.writer_role()) IN ('manager', 'director') AND NOT app.month_closed(p.year, p.month)))));

-- რეპორტები: პირდაპირ მხოლოდ წაკითხვა, ჩაწერა — save_report()
CREATE POLICY reports_select ON public.reports FOR SELECT TO authenticated
  USING ((SELECT app.role()) IN ('manager', 'director', 'admin') OR employee_pn = (SELECT app.pn()));
CREATE POLICY report_items_select ON public.report_items FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.reports r WHERE r.id = report_id));

-- აცდენები
CREATE POLICY deviations_select ON public.deviations FOR SELECT TO authenticated
  USING ((SELECT app.role()) IN ('manager', 'director', 'admin') OR employee_pn = (SELECT app.pn()));
CREATE POLICY deviations_write ON public.deviations FOR ALL TO authenticated
  USING ((SELECT app.writer_role()) = 'admin'
         OR ((SELECT app.writer_role()) IN ('manager', 'director') AND NOT app.month_closed(year, month)))
  WITH CHECK ((SELECT app.writer_role()) = 'admin'
         OR ((SELECT app.writer_role()) IN ('manager', 'director') AND NOT app.month_closed(year, month)));

-- ანაზღაურება: თანამშრომელი ხედავს მხოლოდ თავისას და მხოლოდ დახურულ თვეს
CREATE POLICY payroll_select ON public.payroll_entries FOR SELECT TO authenticated
  USING ((SELECT app.role()) IN ('director', 'admin')
         OR (employee_pn = (SELECT app.pn()) AND app.month_closed(year, month)));
CREATE POLICY payroll_write ON public.payroll_entries FOR ALL TO authenticated
  USING ((SELECT app.writer_role()) IN ('director', 'admin'))
  WITH CHECK ((SELECT app.writer_role()) IN ('director', 'admin'));

-- თვის დახურვა: დირექტორი ხურავს, დახურულს ცვლის მხოლოდ ადმინი
CREATE POLICY closings_select ON public.month_closings FOR SELECT TO authenticated
  USING ((SELECT app.role()) IS NOT NULL);
CREATE POLICY closings_insert ON public.month_closings FOR INSERT TO authenticated
  WITH CHECK ((SELECT app.writer_role()) IN ('director', 'admin'));
CREATE POLICY closings_update ON public.month_closings FOR UPDATE TO authenticated
  USING ((SELECT app.writer_role()) = 'admin' OR ((SELECT app.writer_role()) = 'director' AND NOT closed))
  WITH CHECK ((SELECT app.writer_role()) IN ('director', 'admin'));

-- აუდიტი: ჩაწერა ყველას შეუძლია (ავტორს ტრიგერი ადგენს), შეცვლა და წაშლა — არავის
CREATE POLICY audit_select ON public.audit_log FOR SELECT TO authenticated
  USING ((SELECT app.role()) IN ('director', 'admin'));
CREATE POLICY audit_insert ON public.audit_log FOR INSERT TO authenticated
  WITH CHECK ((SELECT app.role()) IS NOT NULL);

-- შეტყობინებები: მხოლოდ თავისი
CREATE POLICY notifications_select ON public.notifications FOR SELECT TO authenticated
  USING (recipient_pn = (SELECT app.pn()));
CREATE POLICY notifications_update ON public.notifications FOR UPDATE TO authenticated
  USING (recipient_pn = (SELECT app.pn())) WITH CHECK (recipient_pn = (SELECT app.pn()));

-- ---------------------------------------------------------------------------
-- 4. ტრიგერები: რასაც RLS მარტო ვერ აკონტროლებს
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app.employees_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v_role text;
BEGIN
  -- წაშლა (ნამდვილი და soft) დაკავშირებული ჩანაწერებით აკრძალულია ყველასთვის
  IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL) THEN
    IF EXISTS (SELECT 1 FROM public.reports WHERE employee_pn = OLD.personal_number)
       OR EXISTS (SELECT 1 FROM public.payroll_entries WHERE employee_pn = OLD.personal_number)
       OR EXISTS (SELECT 1 FROM public.monthly_plans WHERE employee_pn = OLD.personal_number) THEN
      RAISE EXCEPTION 'წაშლა შეუძლებელია — არსებობს დაკავშირებული ჩანაწერები';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;

  -- სერვერის მხარე (მიგრაცია, edge function)
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;

  v_role := app.writer_role();

  IF TG_OP = 'INSERT' THEN
    NEW.auth_user_id := NULL;
    NEW.must_change_password := true;
    IF v_role = 'manager' AND (NEW.has_fixed_salary OR NEW.has_bonus) THEN
      RAISE EXCEPTION 'ფიქსირებულ ხელფასს და ბონუსს ნიშნავს მხოლოდ დირექტორი ან ადმინი';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.auth_user_id IS DISTINCT FROM OLD.auth_user_id
     OR NEW.must_change_password IS DISTINCT FROM OLD.must_change_password THEN
    RAISE EXCEPTION 'შესვლის მონაცემები პირდაპირ არ იცვლება';
  END IF;
  IF (NEW.role IS DISTINCT FROM OLD.role OR NEW.pending_role IS DISTINCT FROM OLD.pending_role) THEN
    IF v_role IS NULL OR v_role NOT IN ('director', 'admin') THEN
      RAISE EXCEPTION 'როლს ცვლის მხოლოდ დირექტორი ან ადმინი';
    END IF;
    IF NEW.pending_role IS NOT NULL AND NOT app.can_manage_role(NEW.pending_role) THEN
      RAISE EXCEPTION 'ამ როლის მინიჭების უფლება არ გაქვთ';
    END IF;
  END IF;
  IF v_role = 'manager' AND (NEW.has_fixed_salary, NEW.has_per_visit, NEW.has_bonus)
       IS DISTINCT FROM (OLD.has_fixed_salary, OLD.has_per_visit, OLD.has_bonus) THEN
    RAISE EXCEPTION 'კომპენსაციის ტიპს ცვლის მხოლოდ დირექტორი ან ადმინი';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER employees_guard BEFORE INSERT OR UPDATE OR DELETE ON public.employees
  FOR EACH ROW EXECUTE FUNCTION app.employees_guard();

-- პირადი ნომრის შეცვლა დაკავშირებულ ცხრილებშიც გადადის
CREATE OR REPLACE FUNCTION app.employees_pn_cascade() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  UPDATE public.tariffs         SET personal_number = NEW.personal_number WHERE personal_number = OLD.personal_number;
  UPDATE public.monthly_plans   SET employee_pn     = NEW.personal_number WHERE employee_pn     = OLD.personal_number;
  UPDATE public.reports         SET employee_pn     = NEW.personal_number WHERE employee_pn     = OLD.personal_number;
  UPDATE public.payroll_entries SET employee_pn     = NEW.personal_number WHERE employee_pn     = OLD.personal_number;
  UPDATE public.deviations      SET employee_pn     = NEW.personal_number WHERE employee_pn     = OLD.personal_number;
  UPDATE public.notifications   SET recipient_pn    = NEW.personal_number WHERE recipient_pn    = OLD.personal_number;
  RETURN NULL;
END $$;

CREATE TRIGGER employees_pn_cascade AFTER UPDATE OF personal_number ON public.employees
  FOR EACH ROW WHEN (OLD.personal_number IS DISTINCT FROM NEW.personal_number)
  EXECUTE FUNCTION app.employees_pn_cascade();

CREATE OR REPLACE FUNCTION app.children_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM public.plan_items WHERE child_pn = OLD.personal_number)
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
    UPDATE public.plan_items   SET child_pn = NEW.personal_number WHERE child_pn = OLD.personal_number;
    UPDATE public.report_items SET child_pn = NEW.personal_number WHERE child_pn = OLD.personal_number;
    UPDATE public.deviations   SET child_pn = NEW.personal_number WHERE child_pn = OLD.personal_number;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER children_guard BEFORE UPDATE OR DELETE ON public.children
  FOR EACH ROW EXECUTE FUNCTION app.children_guard();

-- აუდიტის ავტორს ბაზა ადგენს და არა ბრაუზერი
CREATE OR REPLACE FUNCTION app.audit_stamp() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    NEW.actor_pn := COALESCE(app.pn(), '');
    NEW.actor_role := app.role();
    NEW.created_at := now();
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER audit_stamp BEFORE INSERT ON public.audit_log
  FOR EACH ROW EXECUTE FUNCTION app.audit_stamp();

REVOKE ALL ON FUNCTION app.employees_guard(), app.employees_pn_cascade(), app.children_guard(), app.audit_stamp()
  FROM PUBLIC, anon, authenticated;

-- არსებული დამხმარე ფუნქციები API-დან აღარ იძახება
REVOKE ALL ON FUNCTION
  public.audit_set_actor(text, text),
  public.audit_get_actor(),
  public.audit_log_change(text, text, text, text, jsonb, jsonb),
  public.refresh_child_status(text),
  public.refresh_all_child_statuses(),
  public.trg_refresh_children_on_report_finalize()
  FROM PUBLIC, anon, authenticated;
ALTER FUNCTION public.trg_refresh_children_on_report_finalize() SECURITY DEFINER SET search_path = public;

-- ---------------------------------------------------------------------------
-- 5. ფუნქციები აპისთვის
-- ---------------------------------------------------------------------------

-- ვინ ვარ და მაქვს თუ არა წვდომა
CREATE OR REPLACE FUNCTION public.session_profile() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'id', a.id,
    'personalNumber', a.personal_number,
    'fullName', a.full_name,
    'role', a.role,
    'accessOk', app.access_ok(a),
    'mustChangePassword', a.must_change_password
  )
  FROM app.actor() a WHERE a.id IS NOT NULL
$$;

CREATE OR REPLACE FUNCTION public.can_manage_employee(p_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT app.can_manage_employee(p_id) $$;

-- რეპორტის ფორმისთვის: მხოლოდ პ/ნ და სახელი, საკონტაქტო მონაცემების გარეშე
CREATE OR REPLACE FUNCTION public.children_brief()
RETURNS TABLE (id uuid, personal_number text, full_name text, computed_status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT c.id, c.personal_number, c.full_name, c.computed_status::text
  FROM public.children c
  WHERE (SELECT app.role()) IS NOT NULL
  ORDER BY c.full_name
$$;

-- იმავე ბავშვზე მომუშავე სხვა სპეციალისტები: სახელი და რაოდენობა, ფასის გარეშე
CREATE OR REPLACE FUNCTION public.colleague_visits(p_year int, p_month int)
RETURNS TABLE (employee_name text, child_pn text, program_code text, funder_code text, visits int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  WITH mine AS (
    SELECT i.child_pn FROM public.report_items i JOIN public.reports r ON r.id = i.report_id
    WHERE r.employee_pn = app.pn() AND r.year = p_year AND r.month = p_month
    UNION
    SELECT i.child_pn FROM public.plan_items i JOIN public.monthly_plans p ON p.id = i.plan_id
    WHERE p.employee_pn = app.pn() AND p.year = p_year AND p.month = p_month
  )
  SELECT e.full_name, i.child_pn, i.program_code, i.funder_code, i.visits
  FROM public.report_items i
  JOIN public.reports r ON r.id = i.report_id
  JOIN public.employees e ON e.personal_number = r.employee_pn
  WHERE r.year = p_year AND r.month = p_month
    AND r.employee_pn <> app.pn()
    AND i.child_pn IN (SELECT m.child_pn FROM mine m)
$$;

-- რეპორტის შენახვა ერთ ტრანზაქციაში. ტარიფის ფასს ბაზა ადგენს, არა ბრაუზერი.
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

  INSERT INTO public.reports (year, month, employee_pn, state)
  VALUES (p_year, p_month, p_employee_pn, 'draft')
  ON CONFLICT (year, month, employee_pn) DO NOTHING;

  SELECT id, state INTO v_id, v_old_state FROM public.reports
  WHERE year = p_year AND month = p_month AND employee_pn = p_employee_pn FOR UPDATE;

  IF v_old_state NOT IN ('draft', 'in_correction') AND NOT v_is_admin THEN
    RAISE EXCEPTION 'გაგზავნილი რეპორტი იცვლება მხოლოდ კორექტირების მოთხოვნით';
  END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_to_recordset(COALESCE(p_items, '[]'::jsonb)) AS x(child_pn text, visits int, price numeric)
    WHERE COALESCE(x.visits, 0) < 0 OR COALESCE(x.price, 0) < 0
       OR NOT EXISTS (SELECT 1 FROM public.children c WHERE c.personal_number = x.child_pn)
  ) THEN
    RAISE EXCEPTION 'რეპორტში არასწორი სტრიქონია: ბავშვი ვერ მოიძებნა ან რიცხვი უარყოფითია';
  END IF;

  DELETE FROM public.report_items WHERE report_id = v_id;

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
         COALESCE(x.correction_mode, false)
  FROM jsonb_to_recordset(COALESCE(p_items, '[]'::jsonb)) AS x(
    child_pn text, tariff_id uuid, program_code text, funder_code text, status_code text,
    visit_time text, visits int, price numeric, override_price boolean, correction_mode boolean)
  LEFT JOIN public.tariffs t ON t.id = x.tariff_id AND t.personal_number = p_employee_pn;

  UPDATE public.reports
  SET state = CASE WHEN p_state = 'draft' AND v_old_state = 'in_correction' THEN 'in_correction' ELSE p_state END
  WHERE id = v_id;

  INSERT INTO public.audit_log (action, entity, entity_id, details)
  VALUES ('report_' || p_state, 'reports', v_id::text,
          jsonb_build_object('year', p_year, 'month', p_month, 'employee_pn', p_employee_pn,
                             'rows', jsonb_array_length(COALESCE(p_items, '[]'::jsonb))));
  RETURN v_id;
END $$;

-- მხოლოდ edge function-ებისთვის (service_role)
CREATE OR REPLACE FUNCTION public.login_begin(p_personal_number text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE a app.login_attempts; e public.employees;
BEGIN
  INSERT INTO app.login_attempts AS l (personal_number) VALUES (p_personal_number)
  ON CONFLICT (personal_number) DO UPDATE SET updated_at = now()
  RETURNING * INTO a;

  IF a.locked_until > now() THEN
    RETURN jsonb_build_object('locked', true,
      'minutes', ceil(extract(epoch FROM a.locked_until - now()) / 60)::int);
  END IF;

  -- მცდელობა წინასწარ ითვლება, რომ პარალელურმა მოთხოვნებმა ლიმიტს ვერ აუარონ გვერდი
  UPDATE app.login_attempts SET
    failed = CASE WHEN a.locked_until IS NOT NULL THEN 1 ELSE a.failed + 1 END,
    locked_until = CASE WHEN a.locked_until IS NULL AND a.failed + 1 >= 5
                        THEN now() + interval '15 minutes' END
  WHERE personal_number = p_personal_number;

  SELECT * INTO e FROM public.employees
  WHERE personal_number = p_personal_number AND deleted_at IS NULL AND auth_user_id IS NOT NULL;

  RETURN jsonb_build_object('locked', false, 'employeeId', e.id,
    'email', (SELECT u.email FROM auth.users u WHERE u.id = e.auth_user_id),
    'accessOk', COALESCE(app.access_ok(e), false));
END $$;

CREATE OR REPLACE FUNCTION public.login_success(p_personal_number text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  DELETE FROM app.login_attempts WHERE personal_number = p_personal_number;
  UPDATE public.employees SET last_login_at = now(), failed_login_attempts = 0
  WHERE personal_number = p_personal_number AND deleted_at IS NULL;
END $$;

REVOKE ALL ON FUNCTION
  public.session_profile(), public.can_manage_employee(uuid), public.children_brief(),
  public.colleague_visits(int, int), public.save_report(int, int, text, text, jsonb),
  public.login_begin(text), public.login_success(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.session_profile(), public.can_manage_employee(uuid), public.children_brief(),
  public.colleague_visits(int, int), public.save_report(int, int, text, text, jsonb)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.login_begin(text), public.login_success(text) TO service_role;
