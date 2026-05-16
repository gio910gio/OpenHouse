/*
  # audit_log: per-column change tracking + admin overrides

  ## Purpose
  Existing `audit_log` records ONE row per business action with a JSONB
  `details` blob. The new requirement is per-column granularity:
    - one row per changed column on UPDATE,
    - one row per INSERT (whole row in new_value),
    - one row per DELETE (whole row in old_value).

  We EXTEND the existing table — no rename, no data loss. Existing rows
  keep their semantics (action/entity/entity_id/details). New columns are
  populated by triggers we will add in step 2.

  ## New columns on audit_log
    actor_role   TEXT       — role at the time of the change
    action_type  TEXT       — 'INSERT' | 'UPDATE' | 'DELETE'
    table_name   TEXT       — alias of `entity` for new code
    record_id    TEXT       — alias of `entity_id` for new code
    column_name  TEXT       — NULL for INSERT/DELETE; one row per column on UPDATE
    old_value    JSONB
    new_value    JSONB

  ## Session-based actor capture
  Triggers can't know which app user did the change. We use Postgres
  session config — the app sets it once per request, the trigger reads it:

    SELECT public.audit_set_actor('44444444444', 'manager');
    -- ... statements that fire triggers ...

  If unset, triggers fall back to current_user (DB role) and 'unknown'.

  ## Helper functions (used by step-2 triggers)
    - audit_set_actor(actor_pn, actor_role)        — session setter
    - audit_get_actor()  RETURNS (pn, role)        — internal getter
    - audit_log_change(table, record_id, action_type, column, old, new)
        — atomic insert into audit_log with actor metadata filled in.
*/

-- ---------------------------------------------------------------------------
-- 1. Extend audit_log with new columns (idempotent)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema='public' AND table_name='audit_log' AND column_name='actor_role') THEN
    ALTER TABLE public.audit_log ADD COLUMN actor_role TEXT;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema='public' AND table_name='audit_log' AND column_name='action_type') THEN
    ALTER TABLE public.audit_log
      ADD COLUMN action_type TEXT
      CHECK (action_type IS NULL OR action_type IN ('INSERT','UPDATE','DELETE'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema='public' AND table_name='audit_log' AND column_name='table_name') THEN
    ALTER TABLE public.audit_log ADD COLUMN table_name TEXT;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema='public' AND table_name='audit_log' AND column_name='record_id') THEN
    ALTER TABLE public.audit_log ADD COLUMN record_id TEXT;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema='public' AND table_name='audit_log' AND column_name='column_name') THEN
    ALTER TABLE public.audit_log ADD COLUMN column_name TEXT;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema='public' AND table_name='audit_log' AND column_name='old_value') THEN
    ALTER TABLE public.audit_log ADD COLUMN old_value JSONB;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema='public' AND table_name='audit_log' AND column_name='new_value') THEN
    ALTER TABLE public.audit_log ADD COLUMN new_value JSONB;
  END IF;
END $$;

-- Indexes for the common "show history for one record" and "filter by user" lookups.
CREATE INDEX IF NOT EXISTS audit_log_table_record_idx
  ON public.audit_log (table_name, record_id, created_at DESC);

CREATE INDEX IF NOT EXISTS audit_log_actor_idx
  ON public.audit_log (actor_pn, created_at DESC);

-- ---------------------------------------------------------------------------
-- 2. Session-based actor setter / getter
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.audit_set_actor(p_actor_pn TEXT, p_actor_role TEXT)
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
  -- `false` = session-scoped (NOT transaction-scoped). Caller may use SET LOCAL
  -- if they want per-transaction scope; this function picks session scope so a
  -- batch of statements in autocommit still sees the value.
  PERFORM set_config('app.audit_actor_pn',  COALESCE(p_actor_pn,  ''), false);
  PERFORM set_config('app.audit_actor_role', COALESCE(p_actor_role, ''), false);
END $$;

COMMENT ON FUNCTION public.audit_set_actor(TEXT, TEXT) IS
  'App must call this once per request before any audited writes. Sets session config used by audit triggers.';

CREATE OR REPLACE FUNCTION public.audit_get_actor()
RETURNS TABLE(actor_pn TEXT, actor_role TEXT)
LANGUAGE plpgsql
STABLE
AS $$
BEGIN
  actor_pn   := NULLIF(current_setting('app.audit_actor_pn',  true), '');
  actor_role := NULLIF(current_setting('app.audit_actor_role', true), '');
  -- Fallback to DB role name if app didn't set one
  IF actor_pn IS NULL THEN
    actor_pn := current_user;
  END IF;
  IF actor_role IS NULL THEN
    actor_role := 'unknown';
  END IF;
  RETURN NEXT;
END $$;

-- ---------------------------------------------------------------------------
-- 3. Convenience writer used by step-2 triggers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.audit_log_change(
  p_table       TEXT,
  p_record_id   TEXT,
  p_action_type TEXT,
  p_column      TEXT,
  p_old         JSONB,
  p_new         JSONB
)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
  v_pn   TEXT;
  v_role TEXT;
BEGIN
  SELECT actor_pn, actor_role INTO v_pn, v_role FROM public.audit_get_actor();

  INSERT INTO public.audit_log (
    actor_pn, actor_role,
    action, action_type,
    entity, entity_id,
    table_name, record_id,
    column_name, old_value, new_value,
    details
  ) VALUES (
    v_pn, v_role,
    -- keep legacy fields populated so existing readers don't break
    lower(p_action_type), p_action_type,
    p_table, p_record_id,
    p_table, p_record_id,
    p_column, p_old, p_new,
    -- legacy details mirrors {old,new,column} so old UIs still show something
    jsonb_strip_nulls(jsonb_build_object('column', p_column, 'old', p_old, 'new', p_new))
  );
END $$;

COMMENT ON FUNCTION public.audit_log_change(TEXT,TEXT,TEXT,TEXT,JSONB,JSONB) IS
  'Inserts one audit_log row. For UPDATE call once per changed column; for INSERT/DELETE call once with column NULL and the full row in new/old.';
