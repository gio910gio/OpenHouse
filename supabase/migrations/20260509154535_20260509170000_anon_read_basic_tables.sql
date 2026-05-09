/*
  # Allow anon read on basic/reference tables

  1. Purpose
    - The current app does not use Supabase Auth yet; it uses a mock login layer.
    - Frontend calls the REST API with the anon key, so anon SELECT access is required for the reference tables to be readable.
    - Write access remains restricted to authenticated role (unchanged).

  2. Policies added
    - SELECT for `anon` on: employees, children, programs, funders, statuses, tariffs.

  3. Security notes
    - Only read-only. No insert/update/delete rights are granted to anon.
    - Existing authenticated policies are preserved.
*/

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['employees','children','programs','funders','statuses','tariffs']
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname='public' AND tablename=tbl AND policyname = format('anon read %s', tbl)
    ) THEN
      EXECUTE format('CREATE POLICY "anon read %1$s" ON %1$s FOR SELECT TO anon USING (true);', tbl);
    END IF;
  END LOOP;
END $$;
