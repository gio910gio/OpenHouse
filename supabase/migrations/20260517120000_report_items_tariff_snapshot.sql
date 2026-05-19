alter table public.tariffs
  add column if not exists visit_time text;

alter table public.report_items
  add column if not exists tariff_id uuid references public.tariffs(id),
  add column if not exists visit_time text;

comment on column public.tariffs.visit_time is
  'Visit duration/time label used by specialist reports, for example 1 hour.';

comment on column public.report_items.tariff_id is
  'Selected tariff used when the specialist submitted this report row.';

comment on column public.report_items.visit_time is
  'Snapshot of tariff visit_time at report submission time.';

update public.report_items ri
set
  tariff_id = t.id,
  visit_time = t.visit_time
from public.reports r, public.tariffs t
where ri.report_id = r.id
  and t.personal_number = r.employee_pn
  and t.program_code = ri.program_code
  and t.funder_code = ri.funder_code
  and t.status_code = ri.status_code
  and t.price = ri.price
  and t.active = true
  and ri.tariff_id is null;
