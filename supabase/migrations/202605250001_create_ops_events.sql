create table if not exists public.ops_events (
  id uuid primary key default gen_random_uuid(),
  event_type text not null,
  severity text not null check (severity in ('info', 'warning', 'error', 'critical')),
  source text not null default 'server',
  route text,
  request_id text,
  user_id uuid references auth.users(id) on delete set null,
  job_id text,
  run_id text,
  message text not null,
  detail text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists ops_events_created_idx
  on public.ops_events (created_at desc);

create index if not exists ops_events_severity_created_idx
  on public.ops_events (severity, created_at desc);

create index if not exists ops_events_type_created_idx
  on public.ops_events (event_type, created_at desc);

create index if not exists ops_events_request_idx
  on public.ops_events (request_id);

create index if not exists ops_events_job_idx
  on public.ops_events (job_id);

create index if not exists ops_events_run_idx
  on public.ops_events (run_id);

alter table public.ops_events enable row level security;

drop policy if exists "Service role can manage ops events" on public.ops_events;
create policy "Service role can manage ops events"
  on public.ops_events
  for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');
