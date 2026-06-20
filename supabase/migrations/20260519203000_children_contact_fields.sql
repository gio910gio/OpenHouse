/*
  Persist child contact/profile fields used by the UI and Excel import.

  These fields existed in the frontend model and spreadsheet template, but the
  database schema only stored the basic identity fields.
*/

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'children' AND column_name = 'parent_name'
  ) THEN
    ALTER TABLE public.children ADD COLUMN parent_name text;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'children' AND column_name = 'phone'
  ) THEN
    ALTER TABLE public.children ADD COLUMN phone text;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'children' AND column_name = 'address'
  ) THEN
    ALTER TABLE public.children ADD COLUMN address text;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'children' AND column_name = 'note'
  ) THEN
    ALTER TABLE public.children ADD COLUMN note text;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'children' AND column_name = 'is_foreigner'
  ) THEN
    ALTER TABLE public.children ADD COLUMN is_foreigner boolean NOT NULL DEFAULT false;
  END IF;
END $$;
