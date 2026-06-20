/*
  Add optional email field for child/parent contact details.
*/

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'children' AND column_name = 'email'
  ) THEN
    ALTER TABLE public.children ADD COLUMN email text;
  END IF;
END $$;
