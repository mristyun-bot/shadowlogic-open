create table if not exists public.analysis_reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  entry text not null check (entry in ('self_logic', 'relationship_material')),
  title text not null,
  summary text,
  report_markdown text not null,
  analysis_context jsonb,
  input jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists analysis_reports_user_created_idx
  on public.analysis_reports (user_id, created_at desc);

alter table public.analysis_reports enable row level security;

drop policy if exists "Users can read own analysis reports" on public.analysis_reports;
create policy "Users can read own analysis reports"
  on public.analysis_reports
  for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own analysis reports" on public.analysis_reports;
create policy "Users can insert own analysis reports"
  on public.analysis_reports
  for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own analysis reports" on public.analysis_reports;
create policy "Users can update own analysis reports"
  on public.analysis_reports
  for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own analysis reports" on public.analysis_reports;
create policy "Users can delete own analysis reports"
  on public.analysis_reports
  for delete
  using (auth.uid() = user_id);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_analysis_reports_updated_at on public.analysis_reports;
create trigger set_analysis_reports_updated_at
  before update on public.analysis_reports
  for each row
  execute function public.set_updated_at();
