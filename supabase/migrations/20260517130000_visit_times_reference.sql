create table if not exists public.visit_times (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  name text not null default '',
  state text not null default 'active',
  created_at timestamptz default now()
);

alter table public.visit_times enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='visit_times' and policyname='auth read visit_times') then
    create policy "auth read visit_times" on public.visit_times for select to authenticated using (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='visit_times' and policyname='auth write visit_times') then
    create policy "auth write visit_times" on public.visit_times for insert to authenticated with check (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='visit_times' and policyname='auth update visit_times') then
    create policy "auth update visit_times" on public.visit_times for update to authenticated using (true) with check (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='visit_times' and policyname='auth delete visit_times') then
    create policy "auth delete visit_times" on public.visit_times for delete to authenticated using (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='visit_times' and policyname='anon read visit_times') then
    create policy "anon read visit_times" on public.visit_times for select to anon using (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='visit_times' and policyname='anon insert visit_times') then
    create policy "anon insert visit_times" on public.visit_times for insert to anon with check (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='visit_times' and policyname='anon update visit_times') then
    create policy "anon update visit_times" on public.visit_times for update to anon using (true) with check (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='visit_times' and policyname='anon delete visit_times') then
    create policy "anon delete visit_times" on public.visit_times for delete to anon using (true);
  end if;
end $$;

insert into public.visit_times (code, name, state)
values
  ('1 სთ', '1 სთ', 'active'),
  ('45 წთ', '45 წთ', 'active'),
  ('40 წთ', '40 წთ', 'active'),
  ('30 წთ', '30 წთ', 'active')
on conflict (code) do update
set name = excluded.name,
    state = excluded.state;
