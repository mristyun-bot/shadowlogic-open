create table if not exists public.self_analysis_jobs (
  job_id uuid primary key,
  run_id uuid not null,
  status text not null check (status in ('queued', 'running', 'completed', 'failed')),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  attempt_count integer not null default 0,
  trace jsonb not null default '[]'::jsonb,
  payload jsonb,
  result jsonb,
  error jsonb
);

create table if not exists public.relationship_analysis_jobs (
  job_id uuid primary key,
  run_id uuid not null,
  status text not null check (status in ('queued', 'running', 'completed', 'failed')),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  started_at timestamptz,
  attempt_count integer not null default 0,
  trace jsonb not null default '[]'::jsonb,
  payload jsonb,
  result jsonb,
  error jsonb
);

create index if not exists self_analysis_jobs_updated_idx
  on public.self_analysis_jobs (updated_at desc);

create index if not exists relationship_analysis_jobs_updated_idx
  on public.relationship_analysis_jobs (updated_at desc);

alter table public.self_analysis_jobs enable row level security;
alter table public.relationship_analysis_jobs enable row level security;

drop policy if exists "Service role can manage self analysis jobs" on public.self_analysis_jobs;
create policy "Service role can manage self analysis jobs"
  on public.self_analysis_jobs
  for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

drop policy if exists "Service role can manage relationship analysis jobs" on public.relationship_analysis_jobs;
create policy "Service role can manage relationship analysis jobs"
  on public.relationship_analysis_jobs
  for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');
