/*
  # Tariffs history support

  1. Purpose
    - Add versioned tariffs so that changing a price preserves history. Closed months continue to read the old tariff row; open months use the new one starting from valid_from.

  2. Column changes (tariffs)
    - valid_from date NOT NULL DEFAULT current_date — effective start of the tariff row
    - valid_to   date NULL — effective end (NULL = open-ended / still current)
    - updated_at timestamptz DEFAULT now()

  3. Constraints
    - Drop the old plain UNIQUE(personal_number, program_code, funder_code, status_code) — multiple historical rows per key are now allowed.
    - Add a PARTIAL UNIQUE index that only enforces one currently-open row per key: WHERE valid_to IS NULL AND active = true.

  4. Indexes
    - (personal_number, program_code, funder_code, status_code, valid_from desc) — fast lookup of the effective tariff row for a given key and date.

  5. Data backfill
    - Existing rows get valid_from = coalesce(created_at::date, current_date) and valid_to = NULL (still effective).
*/

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='tariffs' AND column_name='valid_from') THEN
    ALTER TABLE public.tariffs ADD COLUMN valid_from date NOT NULL DEFAULT current_date;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='tariffs' AND column_name='valid_to') THEN
    ALTER TABLE public.tariffs ADD COLUMN valid_to date;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='tariffs' AND column_name='updated_at') THEN
    ALTER TABLE public.tariffs ADD COLUMN updated_at timestamptz DEFAULT now();
  END IF;
END $$;

-- Backfill valid_from from created_at for existing rows (first run only)
UPDATE public.tariffs
SET valid_from = COALESCE(created_at::date, current_date)
WHERE valid_from IS NULL;

-- Drop old unique constraint to allow history rows
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.tariffs'::regclass
      AND conname='tariffs_personal_number_program_code_funder_code_status_cod_key'
  ) THEN
    ALTER TABLE public.tariffs DROP CONSTRAINT tariffs_personal_number_program_code_funder_code_status_cod_key;
  END IF;
END $$;

-- Partial unique: only one currently-open tariff per key
CREATE UNIQUE INDEX IF NOT EXISTS tariffs_open_uniq
  ON public.tariffs (personal_number, program_code, funder_code, status_code)
  WHERE valid_to IS NULL AND active = true;

CREATE INDEX IF NOT EXISTS tariffs_lookup_idx
  ON public.tariffs (personal_number, program_code, funder_code, status_code, valid_from DESC);
