-- ხელფასი ითვლება ბაზაში და თვის დახურვისას ინახება. დახურული თვის თანხა აღარ იცვლება.
-- დარიცხული = ფიქსირებული + გამომუშავება + ბონუსი + ხელით დამატება; საპენსიო 2% (ჩართულს), საშემოსავლო 20% საპენსიოს გამოკლების შემდეგ.

ALTER TABLE public.payroll_entries
  ADD COLUMN pension_enrolled boolean NOT NULL DEFAULT false,
  ADD COLUMN visits int NOT NULL DEFAULT 0,
  ADD COLUMN fixed numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN earned numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN bonus numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN addition numeric(12,2) NOT NULL DEFAULT 0;
DROP POLICY payroll_write ON public.payroll_entries;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.payroll_entries FROM authenticated;

CREATE TABLE public.payroll_additions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  year int NOT NULL CHECK (year BETWEEN 2020 AND 2100),
  month int NOT NULL CHECK (month BETWEEN 1 AND 12),
  employee_id uuid NOT NULL REFERENCES public.employees(id),
  amount numeric(12,2) NOT NULL CHECK (amount <> 0),
  comment text NOT NULL CHECK (btrim(comment) <> ''),
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  cancelled_by text,
  cancelled_at timestamptz
);
CREATE INDEX payroll_additions_month_idx ON public.payroll_additions (year, month);
CREATE INDEX payroll_additions_employee_idx ON public.payroll_additions (employee_id);
ALTER TABLE public.payroll_additions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.payroll_additions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.payroll_additions TO authenticated;
CREATE POLICY payroll_additions_select ON public.payroll_additions FOR SELECT TO authenticated
  USING ((SELECT app.role()) IN ('director', 'admin')
         OR (app.is_own_employee(employee_id) AND cancelled_at IS NULL AND app.month_closed(year, month)));

-- თვის ხელფასი ახლანდელი მონაცემებით. დაუდასტურებელი ვიზიტი და დაუმტკიცებელი ტარიფი არ ითვლება.
CREATE OR REPLACE FUNCTION app.month_payroll(p_year int, p_month int)
RETURNS TABLE (employee_pn text, pension_enrolled boolean, visits int, fixed numeric, earned numeric, bonus numeric, addition numeric,
               gross numeric, pension numeric, income_tax numeric, net numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  WITH period AS (
    SELECT make_date(p_year, p_month, 1) AS first_day, (make_date(p_year, p_month, 1) + interval '1 month - 1 day')::date AS last_day
  ), items AS (
    SELECT r.employee_pn, i.visits, CASE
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
    SELECT e.personal_number AS pn, COALESCE(e.pension_enrolled, false) AS enrolled,
      COALESCE((SELECT sum(i.visits) FROM items i WHERE i.employee_pn = e.personal_number AND i.price IS NOT NULL), 0)::int AS visits,
      -- თვის ბოლო დღეს მოქმედი ფიქსირებული, მთლიანი თანხა; თვის დაწყებამდე წასულს არ ერიცხება
      CASE WHEN e.leave_date < p.first_day THEN 0 ELSE COALESCE((
        SELECT v.amount FROM public.employee_fixed_salary_versions v
        WHERE v.employee_id = e.id AND v.valid_from <= p.last_day AND (v.valid_to IS NULL OR v.valid_to >= p.last_day)
        ORDER BY v.valid_from DESC, v.id DESC LIMIT 1), 0) END AS fixed,
      round(COALESCE((SELECT sum(i.visits * i.price) FROM items i WHERE i.employee_pn = e.personal_number), 0), 2) AS earned,
      COALESCE((SELECT sum(CASE WHEN o.tax_mode = 'gross' THEN b.amount
          ELSE round(b.amount / ((CASE WHEN e.pension_enrolled THEN 0.98 ELSE 1 END) * 0.8), 2) END)
        FROM public.employee_bonuses b JOIN public.bonus_orders o ON o.id = b.order_id
        WHERE b.employee_id = e.id AND o.year = p_year AND o.month = p_month AND o.cancelled_at IS NULL), 0) AS bonus,
      COALESCE((SELECT sum(a.amount) FROM public.payroll_additions a
        WHERE a.employee_id = e.id AND a.year = p_year AND a.month = p_month AND a.cancelled_at IS NULL), 0) AS addition
    FROM public.employees e CROSS JOIN period p WHERE e.deleted_at IS NULL
  ), sums AS (
    SELECT *, round(fixed + earned + bonus + addition, 2) AS total FROM parts
  ), taxed AS (
    SELECT *, CASE WHEN enrolled THEN round(total * 0.02, 2) ELSE 0 END AS pens FROM sums
  )
  SELECT pn, enrolled, visits, fixed, earned, bonus, addition, total, pens, round((total - pens) * 0.2, 2), total - pens - round((total - pens) * 0.2, 2)
  FROM taxed WHERE fixed <> 0 OR earned <> 0 OR bonus <> 0 OR addition <> 0
$$;

-- ხელფასის გვერდი: ღია თვეში წინასწარი გათვლა, დახურულში — შენახული. changed: დახურვის მერე მონაცემი ადმინმა შეცვალა.
CREATE OR REPLACE FUNCTION public.payroll_month(p_year int, p_month int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v_closed boolean; v_saved jsonb; v_live jsonb; b record;
BEGIN
  IF COALESCE(app.role(), '') NOT IN ('director', 'admin') THEN RAISE EXCEPTION 'ხელფასის ნახვის უფლება არ გაქვთ'; END IF;
  IF p_month NOT BETWEEN 1 AND 12 OR p_year NOT BETWEEN 2020 AND 2100 THEN RAISE EXCEPTION 'თვე არასწორია'; END IF;
  v_closed := app.month_closed(p_year, p_month);
  IF NOT v_closed THEN PERFORM app.refresh_deviations(p_year, p_month); END IF;
  SELECT COALESCE(jsonb_agg(to_jsonb(p) ORDER BY p.employee_pn), '[]'::jsonb) INTO v_live FROM app.month_payroll(p_year, p_month) p;
  SELECT COALESCE(jsonb_agg(to_jsonb(s) ORDER BY s.employee_pn), '[]'::jsonb) INTO v_saved FROM (
    SELECT employee_pn, pension_enrolled, visits, fixed, earned, bonus, addition, gross, pension, income_tax, net
    FROM public.payroll_entries WHERE year = p_year AND month = p_month) s;
  SELECT * INTO b FROM app.month_blockers(p_year, p_month);
  RETURN jsonb_build_object('closed', v_closed, 'rows', CASE WHEN v_closed THEN v_saved ELSE v_live END,
    'changed', v_closed AND v_saved IS DISTINCT FROM v_live, 'openVisits', b.pending + b.in_correction, 'openTariffs', b.tariffs_pending + b.tariffs_rejected);
END $$;

CREATE OR REPLACE FUNCTION public.add_payroll_addition(p_year int, p_month int, p_employee_id uuid, p_amount numeric, p_comment text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v_id uuid;
BEGIN
  IF COALESCE(app.writer_role(), '') NOT IN ('director', 'admin') THEN RAISE EXCEPTION 'ხელფასს მხოლოდ დირექტორი ან ადმინი ცვლის'; END IF;
  IF p_month IS NULL OR p_year IS NULL OR p_month NOT BETWEEN 1 AND 12 OR p_year NOT BETWEEN 2020 AND 2100 THEN RAISE EXCEPTION 'თვე არასწორია'; END IF;
  IF COALESCE(round(p_amount, 2), 0) = 0 OR abs(p_amount) > 999999 THEN RAISE EXCEPTION 'ჩაწერეთ თანხა'; END IF;
  IF btrim(COALESCE(p_comment, '')) = '' THEN RAISE EXCEPTION 'ჩაწერეთ კომენტარი'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.employees WHERE id = p_employee_id AND deleted_at IS NULL) THEN RAISE EXCEPTION 'თანამშრომელი ვერ მოიძებნა'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('deviations'), p_year * 100 + p_month);
  IF app.month_closed(p_year, p_month) THEN RAISE EXCEPTION 'თვე დახურულია. ხელფასი შეიცვლება თვის გახსნის შემდეგ'; END IF;
  INSERT INTO public.payroll_additions (year, month, employee_id, amount, comment, created_by)
  VALUES (p_year, p_month, p_employee_id, round(p_amount, 2), btrim(p_comment), app.pn()) RETURNING id INTO v_id;
  INSERT INTO public.audit_log (action, entity, entity_id, details)
  SELECT 'payroll_addition_add', 'payroll_additions', v_id::text, jsonb_build_object('new', to_jsonb(a)) FROM public.payroll_additions a WHERE a.id = v_id;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.cancel_payroll_addition(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE a public.payroll_additions;
BEGIN
  IF COALESCE(app.writer_role(), '') NOT IN ('director', 'admin') THEN RAISE EXCEPTION 'ხელფასს მხოლოდ დირექტორი ან ადმინი ცვლის'; END IF;
  SELECT * INTO a FROM public.payroll_additions WHERE id = p_id;
  IF a.id IS NULL THEN RAISE EXCEPTION 'ჩანაწერი ვერ მოიძებნა'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('deviations'), a.year * 100 + a.month);
  IF app.month_closed(a.year, a.month) THEN RAISE EXCEPTION 'თვე დახურულია. ხელფასი შეიცვლება თვის გახსნის შემდეგ'; END IF;
  UPDATE public.payroll_additions SET cancelled_at = now(), cancelled_by = app.pn() WHERE id = p_id AND cancelled_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'ჩანაწერი უკვე გაუქმებულია'; END IF;
  INSERT INTO public.audit_log (action, entity, entity_id, details)
  VALUES ('payroll_addition_cancel', 'payroll_additions', p_id::text, jsonb_build_object('old', to_jsonb(a)));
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
  INSERT INTO public.payroll_entries (year, month, employee_pn, pension_enrolled, visits, fixed, earned, bonus, addition, gross, pension, income_tax, net)
  SELECT p_year, p_month, p.* FROM app.month_payroll(p_year, p_month) p;
  SELECT jsonb_build_object('employees', count(*), 'gross', COALESCE(sum(gross), 0), 'net', COALESCE(sum(net), 0)) INTO v_total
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

CREATE OR REPLACE FUNCTION public.reopen_month(p_year int, p_month int) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF COALESCE(app.writer_role(), '') NOT IN ('director', 'admin') THEN RAISE EXCEPTION 'თვეს მხოლოდ დირექტორი ან ადმინი ხსნის'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('deviations'), p_year * 100 + p_month);
  UPDATE public.month_closings SET closed = false WHERE year = p_year AND month = p_month AND closed;
  IF NOT FOUND THEN RAISE EXCEPTION 'თვე დახურული არ არის'; END IF;
  UPDATE public.reports SET state = 'submitted' WHERE year = p_year AND month = p_month AND state = 'finalized';
  -- შენახული ხელფასი უქმდება, ხელახლა დახურვისას თავიდან ჩაიწერება; ჯამი ისტორიაში რჩება
  DELETE FROM public.payroll_entries WHERE year = p_year AND month = p_month;
  INSERT INTO public.audit_log (action, entity, entity_id, details)
  VALUES ('month_reopen', 'month_closings', p_year || '-' || lpad(p_month::text, 2, '0'), jsonb_build_object('year', p_year, 'month', p_month));
END $$;

-- პირადი ნომრის შეცვლა ახალი ტარიფის მოთხოვნებშიც გადადის
CREATE OR REPLACE FUNCTION app.employees_pn_cascade() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  UPDATE public.tariffs         SET personal_number = NEW.personal_number WHERE personal_number = OLD.personal_number;
  UPDATE public.monthly_plans   SET employee_pn     = NEW.personal_number WHERE employee_pn     = OLD.personal_number;
  UPDATE public.reports         SET employee_pn     = NEW.personal_number WHERE employee_pn     = OLD.personal_number;
  UPDATE public.payroll_entries SET employee_pn     = NEW.personal_number WHERE employee_pn     = OLD.personal_number;
  UPDATE public.deviations      SET employee_pn     = NEW.personal_number WHERE employee_pn     = OLD.personal_number;
  UPDATE public.tariff_requests SET employee_pn     = NEW.personal_number WHERE employee_pn     = OLD.personal_number;
  UPDATE public.notifications   SET recipient_pn    = NEW.personal_number WHERE recipient_pn    = OLD.personal_number;
  RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION app.month_payroll(int, int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.payroll_month(int, int), public.add_payroll_addition(int, int, uuid, numeric, text), public.cancel_payroll_addition(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.payroll_month(int, int), public.add_payroll_addition(int, int, uuid, numeric, text), public.cancel_payroll_addition(uuid) TO authenticated;
