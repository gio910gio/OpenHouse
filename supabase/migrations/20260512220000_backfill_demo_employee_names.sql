/*
  # Backfill demo employee names

  1. Purpose
    - The original seed (20260509154307) used `ON CONFLICT (personal_number) DO NOTHING`,
      so any rows that already existed for demo personal numbers were never updated.
    - Subsequent migration (20260512155353) added first_name / last_name columns and
      split full_name into them, but if full_name itself was empty for those rows,
      both first_name and last_name stayed empty.
    - As a result, the Employees screen shows "—" for demo accounts.

  2. What this migration does
    - For the 6 known demo personal numbers, fills full_name / first_name / last_name
      from a hard-coded mapping IF and ONLY IF the corresponding column is currently empty.
    - Real (non-demo) employees are NEVER touched — the WHERE clause restricts updates
      to the 6 demo personal_numbers.
    - Per-column guards (`COALESCE(col,'') = ''`) ensure existing non-empty values are preserved.

  3. Idempotency
    - Running this multiple times has no further effect once names are populated.
*/

WITH demo(pn, full_name, first_name, last_name) AS (
  VALUES
    ('11111111111', 'ნინო ადმინაძე',         'ნინო',   'ადმინაძე'),
    ('22222222222', 'გიორგი ადმინისტრატორი', 'გიორგი', 'ადმინისტრატორი'),
    ('33333333333', 'ლევან დირექტორაძე',     'ლევან',  'დირექტორაძე'),
    ('44444444444', 'მარიამ მენეჯერაძე',     'მარიამ', 'მენეჯერაძე'),
    ('55555555555', 'ანა სპეციალისტი',       'ანა',    'სპეციალისტი'),
    ('66666666666', 'დავით ოქროპირიძე',      'დავით',  'ოქროპირიძე')
)
UPDATE public.employees e
SET
  full_name  = CASE WHEN COALESCE(e.full_name,  '') = '' THEN d.full_name  ELSE e.full_name  END,
  first_name = CASE WHEN COALESCE(e.first_name, '') = '' THEN d.first_name ELSE e.first_name END,
  last_name  = CASE WHEN COALESCE(e.last_name,  '') = '' THEN d.last_name  ELSE e.last_name  END
FROM demo d
WHERE e.personal_number = d.pn
  AND (
    COALESCE(e.full_name,  '') = '' OR
    COALESCE(e.first_name, '') = '' OR
    COALESCE(e.last_name,  '') = ''
  );
