/*
  # თვის ბონუსების სია (გიორგი, 01.01.2027)

  კომპენსაციის ტიპი აღარ ინიშნება: ფიქსირებულს აჩვენებს ხელფასის ჩანაწერი, გამომუშავებას — რეპორტი.
  ბონუსი ერთჯერადია: მენეჯერი, დირექტორი ან ადმინი წერს კონკრეტულ თვეზე, თანხით და მიზეზით.

  - ჩანაწერი არ იცვლება და არ იშლება; შეცდომისას უქმდება და ახალი ემატება.
  - მენეჯერი წერს მხოლოდ იმაზე, ვისაც მართავს; დახურულ თვეს ცვლის მხოლოდ ადმინი.
  - თანამშრომელი თავის ბონუსს თვის დახურვის შემდეგ ხედავს.
  მონაცემებს არ ცვლის. employees.has_* სვეტები რჩება, აპი აღარ იყენებს.
*/
CREATE TABLE public.employee_bonuses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  year int NOT NULL CHECK (year BETWEEN 2020 AND 2100),
  month int NOT NULL CHECK (month BETWEEN 1 AND 12),
  employee_id uuid NOT NULL REFERENCES public.employees(id),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  comment text NOT NULL CHECK (btrim(comment) <> ''),
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  cancelled_by text,
  cancelled_at timestamptz
);
CREATE INDEX employee_bonuses_month_idx ON public.employee_bonuses (year, month);
CREATE INDEX employee_bonuses_employee_idx ON public.employee_bonuses (employee_id);

ALTER TABLE public.employee_bonuses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.employee_bonuses FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.employee_bonuses TO authenticated;
GRANT ALL ON public.employee_bonuses TO service_role;

CREATE OR REPLACE FUNCTION app.can_write_bonus(p_year int, p_month int, p_employee_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT app.can_manage_employee(p_employee_id)
     AND (app.writer_role() = 'admin' OR NOT app.month_closed(p_year, p_month))
$$;
REVOKE ALL ON FUNCTION app.can_write_bonus(int, int, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.can_write_bonus(int, int, uuid) TO authenticated, service_role;

CREATE POLICY employee_bonuses_select ON public.employee_bonuses FOR SELECT TO authenticated
  USING ((SELECT app.role()) IN ('director', 'admin')
         OR app.can_manage_employee(employee_id)
         OR (app.is_own_employee(employee_id) AND cancelled_at IS NULL AND app.month_closed(year, month)));
CREATE POLICY employee_bonuses_insert ON public.employee_bonuses FOR INSERT TO authenticated
  WITH CHECK (app.can_write_bonus(year, month, employee_id));
CREATE POLICY employee_bonuses_update ON public.employee_bonuses FOR UPDATE TO authenticated
  USING (app.can_write_bonus(year, month, employee_id)) WITH CHECK (app.can_write_bonus(year, month, employee_id));

CREATE OR REPLACE FUNCTION app.employee_bonuses_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := app.pn();
    NEW.created_at := now();
    NEW.cancelled_by := NULL;
    NEW.cancelled_at := NULL;
    RETURN NEW;
  END IF;
  IF OLD.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'ბონუსი უკვე გაუქმებულია'; END IF;
  IF NEW.cancelled_at IS NULL
     OR (NEW.year, NEW.month, NEW.employee_id, NEW.amount, NEW.comment) IS DISTINCT FROM (OLD.year, OLD.month, OLD.employee_id, OLD.amount, OLD.comment) THEN
    RAISE EXCEPTION 'ბონუსი არ იცვლება: გააუქმეთ და დაამატეთ ახალი';
  END IF;
  NEW.created_by := OLD.created_by;
  NEW.created_at := OLD.created_at;
  NEW.cancelled_by := app.pn();
  NEW.cancelled_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER employee_bonuses_guard BEFORE INSERT OR UPDATE ON public.employee_bonuses
  FOR EACH ROW EXECUTE FUNCTION app.employee_bonuses_guard();

CREATE OR REPLACE FUNCTION app.employee_bonuses_audit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.audit_log (action, entity, entity_id, details)
  VALUES (CASE WHEN TG_OP = 'INSERT' THEN 'bonus_add' ELSE 'bonus_cancel' END, 'employee_bonuses', NEW.id::text,
          jsonb_build_object('new', to_jsonb(NEW)));
  RETURN NULL;
END $$;
CREATE TRIGGER employee_bonuses_audit AFTER INSERT OR UPDATE ON public.employee_bonuses
  FOR EACH ROW EXECUTE FUNCTION app.employee_bonuses_audit();

REVOKE ALL ON FUNCTION app.employee_bonuses_guard(), app.employee_bonuses_audit() FROM PUBLIC, anon, authenticated;
