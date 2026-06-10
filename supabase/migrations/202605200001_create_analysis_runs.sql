create table if not exists public.analysis_runs (
  run_id uuid primary key,
  route text not null check (route in ('self_text', 'self_audio', 'relationship_material')),
  status text not null check (status in ('running', 'completed', 'failed')),
  started_at timestamptz not null,
  completed_at timestamptz,
  duration_ms integer,
  model text,
  input_summary jsonb,
  output_summary jsonb,
  model_usage jsonb,
  cost_estimate jsonb,
  error jsonb,
  trace jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

create index if not exists analysis_runs_started_idx
  on public.analysis_runs (started_at desc);

alter table public.analysis_runs enable row level security;

drop policy if exists "Service role can manage analysis runs" on public.analysis_runs;
create policy "Service role can manage analysis runs"
  on public.analysis_runs
  for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_analysis_runs_updated_at on public.analysis_runs;
create trigger set_analysis_runs_updated_at
  before update on public.analysis_runs
  for each row
  execute function public.set_updated_at();
