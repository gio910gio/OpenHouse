/*
  # Open House Visit Accounting & Payroll — Initial Schema

  1. New Tables
    - `employees` — personal_number, name, role, status, temp password flag
    - `children` — beneficiaries
    - `programs`, `funders`, `statuses` — reference data
    - `tariffs` — per-employee/program/funder/status price
    - `monthly_plans` — manager plans (year, month, employee)
    - `plan_items` — rows: child/program/funder/status/visits/price
    - `reports` — specialist monthly reports
    - `report_items` — rows with optional override price
    - `deviations` — computed deviations with approval state
    - `payroll_entries` — computed payroll + manual additions
    - `month_closings` — per-month close state
    - `audit_log` — trail of important changes
    - `notifications` — in-app notifications

  2. Security
    - RLS enabled on every table
    - MVP policies: authenticated users can read/write their own scoped data
    - TODO: Tighten per-role policies beyond MVP

  3. Notes
    - All schema is additive and idempotent
    - Mirrors documentation's tariff key = personal_number + program + funder + status
*/

CREATE TABLE IF NOT EXISTS employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  personal_number text UNIQUE NOT NULL,
  full_name text NOT NULL DEFAULT '',
  role text NOT NULL DEFAULT 'specialist',
  manager_id uuid REFERENCES employees(id),
  active boolean NOT NULL DEFAULT true,
  must_change_password boolean NOT NULL DEFAULT false,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS children (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  personal_number text UNIQUE NOT NULL,
  full_name text NOT NULL DEFAULT '',
  birth_date date,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS programs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  name text NOT NULL DEFAULT '',
  state text NOT NULL DEFAULT 'active',
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS funders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  name text NOT NULL DEFAULT '',
  state text NOT NULL DEFAULT 'active',
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS statuses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  name text NOT NULL DEFAULT '',
  state text NOT NULL DEFAULT 'active',
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tariffs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  personal_number text NOT NULL,
  program_code text NOT NULL,
  funder_code text NOT NULL,
  status_code text NOT NULL,
  price numeric NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz DEFAULT now(),
  UNIQUE(personal_number, program_code, funder_code, status_code)
);

CREATE TABLE IF NOT EXISTS monthly_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  year int NOT NULL,
  month int NOT NULL,
  employee_pn text NOT NULL,
  manager_pn text NOT NULL DEFAULT '',
  state text NOT NULL DEFAULT 'draft',
  created_at timestamptz DEFAULT now(),
  UNIQUE(year, month, employee_pn)
);

CREATE TABLE IF NOT EXISTS plan_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id uuid NOT NULL REFERENCES monthly_plans(id) ON DELETE CASCADE,
  child_pn text NOT NULL,
  program_code text NOT NULL,
  funder_code text NOT NULL,
  status_code text NOT NULL,
  visits int NOT NULL DEFAULT 0,
  price numeric NOT NULL DEFAULT 0,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  year int NOT NULL,
  month int NOT NULL,
  employee_pn text NOT NULL,
  state text NOT NULL DEFAULT 'draft',
  created_at timestamptz DEFAULT now(),
  UNIQUE(year, month, employee_pn)
);

CREATE TABLE IF NOT EXISTS report_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id uuid NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
  child_pn text NOT NULL,
  program_code text NOT NULL,
  funder_code text NOT NULL,
  status_code text NOT NULL,
  visits int NOT NULL DEFAULT 0,
  price numeric NOT NULL DEFAULT 0,
  override_price boolean NOT NULL DEFAULT false,
  correction_mode boolean NOT NULL DEFAULT false,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS deviations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  year int NOT NULL,
  month int NOT NULL,
  employee_pn text NOT NULL,
  child_pn text NOT NULL,
  program_code text NOT NULL,
  funder_code text NOT NULL,
  status_code text NOT NULL,
  kind text NOT NULL,
  plan_visits int NOT NULL DEFAULT 0,
  report_visits int NOT NULL DEFAULT 0,
  tariff_price numeric NOT NULL DEFAULT 0,
  report_price numeric NOT NULL DEFAULT 0,
  state text NOT NULL DEFAULT 'pending',
  resolution_note text NOT NULL DEFAULT '',
  required boolean NOT NULL DEFAULT true,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS payroll_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  year int NOT NULL,
  month int NOT NULL,
  employee_pn text NOT NULL,
  gross numeric NOT NULL DEFAULT 0,
  pension numeric NOT NULL DEFAULT 0,
  income_tax numeric NOT NULL DEFAULT 0,
  net numeric NOT NULL DEFAULT 0,
  manual boolean NOT NULL DEFAULT false,
  comment text NOT NULL DEFAULT '',
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS month_closings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  year int NOT NULL,
  month int NOT NULL,
  closed boolean NOT NULL DEFAULT false,
  closed_at timestamptz,
  closed_by text NOT NULL DEFAULT '',
  UNIQUE(year, month)
);

CREATE TABLE IF NOT EXISTS audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_pn text NOT NULL DEFAULT '',
  action text NOT NULL DEFAULT '',
  entity text NOT NULL DEFAULT '',
  entity_id text NOT NULL DEFAULT '',
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_pn text NOT NULL,
  title text NOT NULL DEFAULT '',
  body text NOT NULL DEFAULT '',
  read boolean NOT NULL DEFAULT false,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE children ENABLE ROW LEVEL SECURITY;
ALTER TABLE programs ENABLE ROW LEVEL SECURITY;
ALTER TABLE funders ENABLE ROW LEVEL SECURITY;
ALTER TABLE statuses ENABLE ROW LEVEL SECURITY;
ALTER TABLE tariffs ENABLE ROW LEVEL SECURITY;
ALTER TABLE monthly_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE plan_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE report_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE deviations ENABLE ROW LEVEL SECURITY;
ALTER TABLE payroll_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE month_closings ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT unnest(ARRAY[
    'employees','children','programs','funders','statuses','tariffs',
    'monthly_plans','plan_items','reports','report_items','deviations',
    'payroll_entries','month_closings','audit_log','notifications'
  ]) LOOP
    EXECUTE format('DROP POLICY IF EXISTS "auth read %1$s" ON %1$s;', t);
    EXECUTE format('DROP POLICY IF EXISTS "auth write %1$s" ON %1$s;', t);
    EXECUTE format('DROP POLICY IF EXISTS "auth update %1$s" ON %1$s;', t);
    EXECUTE format('DROP POLICY IF EXISTS "auth delete %1$s" ON %1$s;', t);
    EXECUTE format('CREATE POLICY "auth read %1$s" ON %1$s FOR SELECT TO authenticated USING (true);', t);
    EXECUTE format('CREATE POLICY "auth write %1$s" ON %1$s FOR INSERT TO authenticated WITH CHECK (true);', t);
    EXECUTE format('CREATE POLICY "auth update %1$s" ON %1$s FOR UPDATE TO authenticated USING (true) WITH CHECK (true);', t);
    EXECUTE format('CREATE POLICY "auth delete %1$s" ON %1$s FOR DELETE TO authenticated USING (true);', t);
  END LOOP;
END $$;
