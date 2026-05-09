/*
  # Seed demo data

  1. Purpose
    - Populates the schema with realistic Georgian demo data for development and UI testing.
    - All inserts are idempotent: they use ON CONFLICT on unique keys or NOT EXISTS guards, so running the migration again will not duplicate rows.

  2. Tables seeded
    - employees: admin, director, manager, administrator, and two specialists
    - statuses: ასისტენტი, უფროსი, მთავარი, ჯგუფი, ქეისმენეჯერი
    - programs: three sample programs
    - funders: two funders with identification codes
    - children: five sample children
    - tariffs: full key (personal_number + program + funder + status) for both specialists
    - monthly_plans + plan_items: one open plan per specialist with items
    - reports + report_items: specialist report with items for the same month
    - deviations: one of each kind (visits_gt, price, outside, visits_lt)
    - payroll_entries: one entry per specialist
    - notifications: pending deviation, correction request, month closing
    - audit_log: create / update / delete / approve samples

  3. Notes
    - No schema changes. Existing RLS and constraints are preserved.
    - Uses DO blocks and ON CONFLICT DO NOTHING for idempotency.
*/

-- Employees
INSERT INTO public.employees (personal_number, full_name, role, active) VALUES
  ('11111111111', 'ნინო ადმინაძე', 'admin', true),
  ('22222222222', 'გიორგი ადმინისტრატორი', 'administrator', true),
  ('33333333333', 'ლევან დირექტორაძე', 'director', true),
  ('44444444444', 'მარიამ მენეჯერაძე', 'manager', true),
  ('55555555555', 'ანა სპეციალისტი', 'specialist', true),
  ('66666666666', 'დავით ოქროპირიძე', 'specialist', true)
ON CONFLICT (personal_number) DO NOTHING;

-- Link specialists to manager
UPDATE public.employees
SET manager_id = (SELECT id FROM public.employees WHERE personal_number = '44444444444')
WHERE personal_number IN ('55555555555', '66666666666') AND manager_id IS NULL;

-- Statuses
INSERT INTO public.statuses (code, name, state) VALUES
  ('ST_ASST', 'ასისტენტი', 'active'),
  ('ST_SNR',  'უფროსი', 'active'),
  ('ST_MAIN', 'მთავარი', 'active'),
  ('ST_GRP',  'ჯგუფი', 'active'),
  ('ST_CASE', 'ქეისმენეჯერი', 'active')
ON CONFLICT (code) DO NOTHING;

-- Programs
INSERT INTO public.programs (code, name, state) VALUES
  ('PR_ABA',  'ABA თერაპია', 'active'),
  ('PR_SPEECH','მეტყველების თერაპია', 'active'),
  ('PR_OCC',  'ოკუპაციური თერაპია', 'active')
ON CONFLICT (code) DO NOTHING;

-- Funders (codes serve as identification codes)
INSERT INTO public.funders (code, name, state) VALUES
  ('FND_MOH_204567890', 'ჯანდაცვის სამინისტრო', 'active'),
  ('FND_CITY_405123789','თბილისის მერია', 'active')
ON CONFLICT (code) DO NOTHING;

-- Children
INSERT INTO public.children (personal_number, full_name, birth_date, active) VALUES
  ('01001000001', 'ლუკა კვარაცხელია', '2018-03-12', true),
  ('01001000002', 'ელენე ბერიძე', '2017-07-24', true),
  ('01001000003', 'ნიკა ჯანელიძე', '2019-11-05', true),
  ('01001000004', 'სალომე ღვინიაშვილი', '2016-01-30', true),
  ('01001000005', 'გიორგი ლომიძე', '2018-09-18', true)
ON CONFLICT (personal_number) DO NOTHING;

-- Tariffs for specialists (idempotent by composite key)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.tariffs WHERE personal_number='55555555555' AND program_code='PR_ABA' AND funder_code='FND_MOH_204567890' AND status_code='ST_ASST') THEN
    INSERT INTO public.tariffs (personal_number, program_code, funder_code, status_code, price, active) VALUES
      ('55555555555','PR_ABA','FND_MOH_204567890','ST_ASST', 40, true),
      ('55555555555','PR_ABA','FND_MOH_204567890','ST_SNR',  55, true),
      ('55555555555','PR_SPEECH','FND_CITY_405123789','ST_MAIN', 60, true),
      ('55555555555','PR_OCC','FND_CITY_405123789','ST_GRP', 35, true);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.tariffs WHERE personal_number='66666666666' AND program_code='PR_ABA' AND funder_code='FND_MOH_204567890' AND status_code='ST_ASST') THEN
    INSERT INTO public.tariffs (personal_number, program_code, funder_code, status_code, price, active) VALUES
      ('66666666666','PR_ABA','FND_MOH_204567890','ST_ASST', 42, true),
      ('66666666666','PR_SPEECH','FND_CITY_405123789','ST_CASE', 70, true),
      ('66666666666','PR_OCC','FND_MOH_204567890','ST_MAIN', 58, true);
  END IF;
END $$;

-- Monthly plans (one per specialist for 2026-05)
DO $$
DECLARE
  plan_a uuid;
  plan_b uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.monthly_plans WHERE year=2026 AND month=5 AND employee_pn='55555555555') THEN
    INSERT INTO public.monthly_plans (year, month, employee_pn, manager_pn, state)
      VALUES (2026, 5, '55555555555', '44444444444', 'approved')
      RETURNING id INTO plan_a;
    INSERT INTO public.plan_items (plan_id, child_pn, program_code, funder_code, status_code, visits, price) VALUES
      (plan_a, '01001000001', 'PR_ABA',   'FND_MOH_204567890', 'ST_ASST', 8, 40),
      (plan_a, '01001000002', 'PR_SPEECH','FND_CITY_405123789','ST_MAIN', 6, 60),
      (plan_a, '01001000003', 'PR_OCC',   'FND_CITY_405123789','ST_GRP',  4, 35);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.monthly_plans WHERE year=2026 AND month=5 AND employee_pn='66666666666') THEN
    INSERT INTO public.monthly_plans (year, month, employee_pn, manager_pn, state)
      VALUES (2026, 5, '66666666666', '44444444444', 'approved')
      RETURNING id INTO plan_b;
    INSERT INTO public.plan_items (plan_id, child_pn, program_code, funder_code, status_code, visits, price) VALUES
      (plan_b, '01001000004', 'PR_SPEECH','FND_CITY_405123789','ST_CASE', 10, 70),
      (plan_b, '01001000005', 'PR_OCC',   'FND_MOH_204567890', 'ST_MAIN', 5, 58);
  END IF;
END $$;

-- Reports and report items for specialist A (2026-05)
DO $$
DECLARE
  rep_a uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.reports WHERE year=2026 AND month=5 AND employee_pn='55555555555') THEN
    INSERT INTO public.reports (year, month, employee_pn, state)
      VALUES (2026, 5, '55555555555', 'submitted')
      RETURNING id INTO rep_a;
    INSERT INTO public.report_items (report_id, child_pn, program_code, funder_code, status_code, visits, price, override_price, correction_mode) VALUES
      (rep_a, '01001000001', 'PR_ABA',   'FND_MOH_204567890', 'ST_ASST', 10, 40, false, false), -- visits greater than plan (8)
      (rep_a, '01001000002', 'PR_SPEECH','FND_CITY_405123789','ST_MAIN',  6, 65, true,  false), -- price differs from tariff (60)
      (rep_a, '01001000003', 'PR_OCC',   'FND_CITY_405123789','ST_GRP',   3, 35, false, false), -- visits less than plan (4)
      (rep_a, '01001000005', 'PR_OCC',   'FND_MOH_204567890', 'ST_MAIN',  2, 58, false, false); -- child outside plan A
  END IF;
END $$;

-- Deviations (one of each kind)
INSERT INTO public.deviations (year, month, employee_pn, child_pn, program_code, funder_code, status_code, kind, plan_visits, report_visits, tariff_price, report_price, state, resolution_note, required)
SELECT 2026, 5, '55555555555', '01001000001', 'PR_ABA', 'FND_MOH_204567890', 'ST_ASST', 'visits_gt', 8, 10, 40, 40, 'pending', '', true
WHERE NOT EXISTS (SELECT 1 FROM public.deviations WHERE year=2026 AND month=5 AND employee_pn='55555555555' AND child_pn='01001000001' AND kind='visits_gt');

INSERT INTO public.deviations (year, month, employee_pn, child_pn, program_code, funder_code, status_code, kind, plan_visits, report_visits, tariff_price, report_price, state, resolution_note, required)
SELECT 2026, 5, '55555555555', '01001000002', 'PR_SPEECH', 'FND_CITY_405123789', 'ST_MAIN', 'price', 6, 6, 60, 65, 'pending', '', true
WHERE NOT EXISTS (SELECT 1 FROM public.deviations WHERE year=2026 AND month=5 AND employee_pn='55555555555' AND child_pn='01001000002' AND kind='price');

INSERT INTO public.deviations (year, month, employee_pn, child_pn, program_code, funder_code, status_code, kind, plan_visits, report_visits, tariff_price, report_price, state, resolution_note, required)
SELECT 2026, 5, '55555555555', '01001000005', 'PR_OCC', 'FND_MOH_204567890', 'ST_MAIN', 'outside', 0, 2, 58, 58, 'pending', '', true
WHERE NOT EXISTS (SELECT 1 FROM public.deviations WHERE year=2026 AND month=5 AND employee_pn='55555555555' AND child_pn='01001000005' AND kind='outside');

INSERT INTO public.deviations (year, month, employee_pn, child_pn, program_code, funder_code, status_code, kind, plan_visits, report_visits, tariff_price, report_price, state, resolution_note, required)
SELECT 2026, 5, '55555555555', '01001000003', 'PR_OCC', 'FND_CITY_405123789', 'ST_GRP', 'visits_lt', 4, 3, 35, 35, 'pending', '', false
WHERE NOT EXISTS (SELECT 1 FROM public.deviations WHERE year=2026 AND month=5 AND employee_pn='55555555555' AND child_pn='01001000003' AND kind='visits_lt');

-- Payroll entries for specialists
INSERT INTO public.payroll_entries (year, month, employee_pn, gross, pension, income_tax, net, manual, comment)
SELECT 2026, 5, '55555555555', 790, 15.8, 158, 616.2, false, ''
WHERE NOT EXISTS (SELECT 1 FROM public.payroll_entries WHERE year=2026 AND month=5 AND employee_pn='55555555555');

INSERT INTO public.payroll_entries (year, month, employee_pn, gross, pension, income_tax, net, manual, comment)
SELECT 2026, 5, '66666666666', 990, 19.8, 198, 772.2, false, ''
WHERE NOT EXISTS (SELECT 1 FROM public.payroll_entries WHERE year=2026 AND month=5 AND employee_pn='66666666666');

-- Notifications
INSERT INTO public.notifications (recipient_pn, title, body, read)
SELECT '44444444444', 'ახალი გადახრა მოლოდინში', 'სპეციალისტ ანა სპეციალისტი-ს რეპორტში გამოვლინდა გადახრა (ვიზიტები გეგმაზე მეტი).', false
WHERE NOT EXISTS (SELECT 1 FROM public.notifications WHERE recipient_pn='44444444444' AND title='ახალი გადახრა მოლოდინში');

INSERT INTO public.notifications (recipient_pn, title, body, read)
SELECT '55555555555', 'ჩასწორების მოთხოვნა', 'თქვენი რეპორტი 2026-05 საჭიროებს ჩასწორებას.', false
WHERE NOT EXISTS (SELECT 1 FROM public.notifications WHERE recipient_pn='55555555555' AND title='ჩასწორების მოთხოვნა');

INSERT INTO public.notifications (recipient_pn, title, body, read)
SELECT '33333333333', 'თვის დახურვა', '2026-04 თვე დახურულია.', true
WHERE NOT EXISTS (SELECT 1 FROM public.notifications WHERE recipient_pn='33333333333' AND title='თვის დახურვა');

-- Audit log
INSERT INTO public.audit_log (actor_pn, action, entity, entity_id, details)
SELECT '11111111111', 'create', 'employee', '55555555555', '{"full_name":"ანა სპეციალისტი"}'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM public.audit_log WHERE actor_pn='11111111111' AND action='create' AND entity='employee' AND entity_id='55555555555');

INSERT INTO public.audit_log (actor_pn, action, entity, entity_id, details)
SELECT '44444444444', 'update', 'monthly_plan', '2026-05-55555555555', '{"state":"approved"}'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM public.audit_log WHERE actor_pn='44444444444' AND action='update' AND entity='monthly_plan' AND entity_id='2026-05-55555555555');

INSERT INTO public.audit_log (actor_pn, action, entity, entity_id, details)
SELECT '33333333333', 'approve', 'deviation', '2026-05-01001000001-visits_gt', '{"note":"დადასტურებული"}'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM public.audit_log WHERE actor_pn='33333333333' AND action='approve' AND entity='deviation' AND entity_id='2026-05-01001000001-visits_gt');

INSERT INTO public.audit_log (actor_pn, action, entity, entity_id, details)
SELECT '11111111111', 'delete', 'tariff', 'legacy-tariff', '{"reason":"მოძველებული"}'::jsonb
WHERE NOT EXISTS (SELECT 1 FROM public.audit_log WHERE actor_pn='11111111111' AND action='delete' AND entity='tariff' AND entity_id='legacy-tariff');

-- Month closing sample (April 2026 closed)
INSERT INTO public.month_closings (year, month, closed, closed_at, closed_by)
SELECT 2026, 4, true, now(), '33333333333'
WHERE NOT EXISTS (SELECT 1 FROM public.month_closings WHERE year=2026 AND month=4);
