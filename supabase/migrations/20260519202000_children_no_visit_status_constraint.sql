/*
  Enforce child status invariant for children without finalized visits.

  Policy:
    last_visit_month IS NULL -> computed_status = 'suspended' AND active = false

  computed_status is cast to text because live environments may have either a
  text column or the child_computed_status enum, depending on migration history.
*/

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'children_no_visit_must_be_suspended'
      AND conrelid = 'public.children'::regclass
  ) THEN
    ALTER TABLE public.children
    ADD CONSTRAINT children_no_visit_must_be_suspended
    CHECK (
      last_visit_month IS NOT NULL
      OR (computed_status::text = 'suspended' AND active = false)
    );
  END IF;
END $$;
