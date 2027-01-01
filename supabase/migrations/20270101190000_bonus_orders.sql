/*
  # ბონუსის ბრძანება (გიორგი, 01.01.2027)

  კომპენსაციის ტიპი აღარ ინიშნება: ფიქსირებულს აჩვენებს ხელფასის ჩანაწერი, გამომუშავებას — რეპორტი.
  ბონუსს ბრძანებით გასცემს მენეჯერი, დირექტორი ან ადმინი: თვე, თარიღი, მიზეზი და ერთი ან რამდენიმე თანამშრომელი.

  - tax_mode 'net': ჩაწერილი თანხა ხელზე ასაღებია, გადასახადები ზემოდან ემატება;
    'gross': ჩაწერილ თანხას გადასახადები აკლდება.
  - ბრძანება არ იცვლება და არ იშლება; შეცდომისას მთლიანად უქმდება.
  - მენეჯერი და დირექტორი წერენ მხოლოდ მათზე, ვისაც მართავენ; დახურულ თვეს ცვლის მხოლოდ ადმინი.
  - თანამშრომელი თავის ბონუსს თვის დახურვის შემდეგ ხედავს.
  არსებულ მონაცემებს არ ცვლის. employees.has_* სვეტები რჩება, აპი აღარ იყენებს.
*/
CREATE TABLE public.bonus_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number int NOT NULL,
  year int NOT NULL CHECK (year BETWEEN 2020 AND 2100),
  month int NOT NULL CHECK (month BETWEEN 1 AND 12),
  order_date date NOT NULL,
  order_year int GENERATED ALWAYS AS (EXTRACT(YEAR FROM order_date)::int) STORED,
  reason text NOT NULL CHECK (btrim(reason) <> ''),
  tax_mode text NOT NULL CHECK (tax_mode IN ('net', 'gross')),
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  cancelled_by text,
  cancelled_at timestamptz,
  CONSTRAINT bonus_orders_number_unique UNIQUE (order_year, number)
);
CREATE INDEX bonus_orders_month_idx ON public.bonus_orders (year, month);

CREATE TABLE public.employee_bonuses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.bonus_orders(id),
  employee_id uuid NOT NULL REFERENCES public.employees(id),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  CONSTRAINT employee_bonuses_once UNIQUE (order_id, employee_id)
);
CREATE INDEX employee_bonuses_employee_idx ON public.employee_bonuses (employee_id);

-- ჩაწერა მხოლოდ ქვემოთა ფუნქციებით
ALTER TABLE public.bonus_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_bonuses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bonus_orders, public.employee_bonuses FROM anon, authenticated;
GRANT SELECT ON public.bonus_orders, public.employee_bonuses TO authenticated;
GRANT ALL ON public.bonus_orders, public.employee_bonuses TO service_role;

CREATE OR REPLACE FUNCTION app.bonus_released(p_order_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM public.bonus_orders o
                 WHERE o.id = p_order_id AND o.cancelled_at IS NULL AND app.month_closed(o.year, o.month))
$$;
REVOKE ALL ON FUNCTION app.bonus_released(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.bonus_released(uuid) TO authenticated, service_role;

CREATE POLICY employee_bonuses_select ON public.employee_bonuses FOR SELECT TO authenticated
  USING ((SELECT app.role()) IN ('director', 'admin')
         OR app.can_manage_employee(employee_id)
         OR (app.is_own_employee(employee_id) AND app.bonus_released(order_id)));
-- ბრძანება ჩანს, თუ მისი ერთი სტრიქონი მაინც ჩანს
CREATE POLICY bonus_orders_select ON public.bonus_orders FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.employee_bonuses b WHERE b.order_id = bonus_orders.id));

CREATE OR REPLACE FUNCTION public.create_bonus_order(
  p_year int, p_month int, p_order_date date, p_reason text, p_tax_mode text, p_items jsonb
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_role text := app.writer_role();
  v_id uuid;
  v_number int;
  v_name text;
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('manager', 'director', 'admin') THEN RAISE EXCEPTION 'ბონუსის დაწერის უფლება არ გაქვთ'; END IF;
  IF p_order_date IS NULL OR btrim(COALESCE(p_reason, '')) = '' THEN RAISE EXCEPTION 'შეავსეთ თარიღი და მიზეზი'; END IF;
  IF app.month_closed(p_year, p_month) AND v_role <> 'admin' THEN RAISE EXCEPTION 'თვე დახურულია'; END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' OR jsonb_array_length(p_items) = 0 THEN RAISE EXCEPTION 'დაამატეთ თანამშრომელი'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_to_recordset(p_items) AS x(employee_id uuid, amount numeric)
             LEFT JOIN public.employees e ON e.id = x.employee_id AND e.deleted_at IS NULL
             WHERE e.id IS NULL OR x.amount IS NULL OR round(x.amount, 2) <= 0) THEN
    RAISE EXCEPTION 'ყველა სტრიქონში აირჩიეთ თანამშრომელი და ჩაწერეთ თანხა';
  END IF;
  IF (SELECT count(*) <> count(DISTINCT x.employee_id) FROM jsonb_to_recordset(p_items) AS x(employee_id uuid)) THEN
    RAISE EXCEPTION 'ერთი თანამშრომელი ბრძანებაში ორჯერ წერია';
  END IF;
  SELECT e.full_name INTO v_name FROM jsonb_to_recordset(p_items) AS x(employee_id uuid)
  JOIN public.employees e ON e.id = x.employee_id WHERE NOT app.can_manage_employee(e.id) LIMIT 1;
  IF v_name IS NOT NULL THEN RAISE EXCEPTION 'ამ თანამშრომელზე ბონუსს ვერ დაწერთ: %', v_name; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('bonus_orders'));
  SELECT COALESCE(max(number), 0) + 1 INTO v_number FROM public.bonus_orders WHERE order_year = EXTRACT(YEAR FROM p_order_date)::int;
  INSERT INTO public.bonus_orders (number, year, month, order_date, reason, tax_mode, created_by)
  VALUES (v_number, p_year, p_month, p_order_date, btrim(p_reason), p_tax_mode, app.pn()) RETURNING id INTO v_id;
  INSERT INTO public.employee_bonuses (order_id, employee_id, amount)
  SELECT v_id, x.employee_id, round(x.amount, 2) FROM jsonb_to_recordset(p_items) AS x(employee_id uuid, amount numeric);

  INSERT INTO public.audit_log (action, entity, entity_id, details)
  SELECT 'bonus_add', 'bonus_orders', v_id::text, jsonb_build_object('new', to_jsonb(o), 'items', p_items)
  FROM public.bonus_orders o WHERE o.id = v_id;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.cancel_bonus_order(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_role text := app.writer_role();
  v_order public.bonus_orders;
BEGIN
  IF v_role IS NULL OR v_role NOT IN ('manager', 'director', 'admin') THEN RAISE EXCEPTION 'გაუქმების უფლება არ გაქვთ'; END IF;
  SELECT * INTO v_order FROM public.bonus_orders WHERE id = p_id FOR UPDATE;
  IF v_order.id IS NULL THEN RAISE EXCEPTION 'ბრძანება ვერ მოიძებნა'; END IF;
  IF v_order.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'ბრძანება უკვე გაუქმებულია'; END IF;
  IF app.month_closed(v_order.year, v_order.month) AND v_role <> 'admin' THEN RAISE EXCEPTION 'თვე დახურულია'; END IF;
  IF EXISTS (SELECT 1 FROM public.employee_bonuses b WHERE b.order_id = p_id AND NOT app.can_manage_employee(b.employee_id)) THEN
    RAISE EXCEPTION 'ბრძანებაშია თანამშრომელი, რომელსაც თქვენ არ მართავთ';
  END IF;
  UPDATE public.bonus_orders SET cancelled_at = now(), cancelled_by = app.pn() WHERE id = p_id;
  INSERT INTO public.audit_log (action, entity, entity_id, details)
  VALUES ('bonus_cancel', 'bonus_orders', p_id::text, jsonb_build_object('old', to_jsonb(v_order)));
END $$;

REVOKE ALL ON FUNCTION public.create_bonus_order(int, int, date, text, text, jsonb), public.cancel_bonus_order(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_bonus_order(int, int, date, text, text, jsonb), public.cancel_bonus_order(uuid) TO authenticated;
