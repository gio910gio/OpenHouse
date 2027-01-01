/*
  წასული თანამშრომლის წვდომა (გიორგი, 01.01.2027)

  წასვლის თვის ბოლომდე — სრული უფლება; მომდევნო თვის ბოლომდე — მხოლოდ ნახვა; მერე წვდომა წყდება.
  მაგ. წასვლა 20.01.2027 → ბოლო დღე 28.02.2027. ადრე წასვლის თვის ჩათვლით 3 თვე იყო.
  მონაცემებს არ ცვლის.
*/
CREATE OR REPLACE FUNCTION app.access_ok(e public.employees) RETURNS boolean
LANGUAGE sql STABLE SET search_path = ''
AS $$
  SELECT e.deleted_at IS NULL
     AND e.active
     AND e.status = 'active'
     AND NOT e.manual_disabled
     AND NOT e.auto_disabled
     AND (e.leave_date IS NULL
          OR app.today() < (date_trunc('month', e.leave_date) + interval '2 months')::date)
$$;
