/*
  # Allow anon write on basic/reference tables + audit_log

  1. Purpose
    - App still uses mock login (no Supabase Auth yet).
    - Grant INSERT/UPDATE/DELETE to anon on the 6 reference tables, plus INSERT/SELECT on audit_log.
    - Grant SELECT to anon on relational tables that delete-guards consult.

  2. Notes
    - Temporary until Supabase Auth is wired up.
*/

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['employees','children','programs','funders','statuses','tariffs']
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=tbl AND policyname=format('anon insert %s', tbl)) THEN
      EXECUTE format('CREATE POLICY "anon insert %1$s" ON %1$s FOR INSERT TO anon WITH CHECK (true);', tbl);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=tbl AND policyname=format('anon update %s', tbl)) THEN
      EXECUTE format('CREATE POLICY "anon update %1$s" ON %1$s FOR UPDATE TO anon USING (true) WITH CHECK (true);', tbl);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=tbl AND policyname=format('anon delete %s', tbl)) THEN
      EXECUTE format('CREATE POLICY "anon delete %1$s" ON %1$s FOR DELETE TO anon USING (true);', tbl);
    END IF;
  END LOOP;

  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='audit_log' AND policyname='anon insert audit_log') THEN
    CREATE POLICY "anon insert audit_log" ON audit_log FOR INSERT TO anon WITH CHECK (true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='audit_log' AND policyname='anon read audit_log') THEN
    CREATE POLICY "anon read audit_log" ON audit_log FOR SELECT TO anon USING (true);
  END IF;

  FOREACH tbl IN ARRAY ARRAY['plan_items','report_items','monthly_plans','reports','payroll_entries','deviations']
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename=tbl AND policyname=format('anon read %s', tbl)) THEN
      EXECUTE format('CREATE POLICY "anon read %1$s" ON %1$s FOR SELECT TO anon USING (true);', tbl);
    END IF;
  END LOOP;
END $$;
