/*
  Backfill missing employment period rows from employees.hire_date.

  employees.hire_date / leave_date are a denormalized cache for the latest
  period. The source of truth for the employee card is
  employee_employment_periods, so any employee with a cached hire_date but no
  matching period needs a history row.
*/

INSERT INTO public.employee_employment_periods (
  employee_id,
  hire_date,
  leave_date,
  comment
)
SELECT
  e.id,
  e.hire_date,
  e.leave_date,
  'backfilled from employees row'
FROM public.employees e
WHERE e.hire_date IS NOT NULL
  AND NOT EXISTS (
    SELECT 1
    FROM public.employee_employment_periods p
    WHERE p.employee_id = e.id
      AND p.hire_date = e.hire_date
      AND COALESCE(p.leave_date, DATE '9999-12-31') = COALESCE(e.leave_date, DATE '9999-12-31')
  );
