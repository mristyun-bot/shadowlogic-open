alter table public.self_analysis_jobs
  add column if not exists user_id uuid references auth.users(id) on delete set null,
  add column if not exists started_at timestamptz,
  add column if not exists completed_at timestamptz,
  add column if not exists result_report_id uuid references public.analysis_reports(id) on delete set null;

alter table public.relationship_analysis_jobs
  add column if not exists user_id uuid references auth.users(id) on delete set null,
  add column if not exists completed_at timestamptz,
  add column if not exists result_report_id uuid references public.analysis_reports(id) on delete set null;

create table if not exists public.analysis_queue_items (
  id uuid primary key default gen_random_uuid(),
  job_kind text not null check (job_kind in ('self_text', 'self_audio', 'relationship_material')),
  job_id uuid not null,
  run_id uuid not null,
  user_id uuid references auth.users(id) on delete set null,
  status text not null check (status in ('queued', 'running', 'completed', 'failed')),
  queued_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  heartbeat_at timestamptz,
  attempt_count integer not null default 0,
  result_report_id uuid references public.analysis_reports(id) on delete set null,
  error jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (job_kind, job_id)
);

create index if not exists analysis_queue_items_status_queued_idx
  on public.analysis_queue_items (status, queued_at asc);

create index if not exists analysis_queue_items_user_status_idx
  on public.analysis_queue_items (user_id, status, queued_at desc);

create index if not exists self_analysis_jobs_user_updated_idx
  on public.self_analysis_jobs (user_id, updated_at desc);

create index if not exists relationship_analysis_jobs_user_updated_idx
  on public.relationship_analysis_jobs (user_id, updated_at desc);

drop trigger if exists set_analysis_queue_items_updated_at on public.analysis_queue_items;
create trigger set_analysis_queue_items_updated_at
  before update on public.analysis_queue_items
  for each row
  execute function public.set_updated_at();

alter table public.analysis_queue_items enable row level security;

drop policy if exists "Service role can manage analysis queue items" on public.analysis_queue_items;
create policy "Service role can manage analysis queue items"
  on public.analysis_queue_items
  for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

drop policy if exists "Users can read own analysis queue items" on public.analysis_queue_items;
create policy "Users can read own analysis queue items"
  on public.analysis_queue_items
  for select
  using (auth.uid() = user_id);

create table if not exists public.analytics_events (
  id uuid primary key default gen_random_uuid(),
  event_type text not null,
  user_id uuid references auth.users(id) on delete set null,
  session_id text,
  entry text check (entry in ('self_logic', 'relationship_material')),
  report_id uuid references public.analysis_reports(id) on delete set null,
  job_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists analytics_events_type_created_idx
  on public.analytics_events (event_type, created_at desc);

create index if not exists analytics_events_user_created_idx
  on public.analytics_events (user_id, created_at desc);

create index if not exists analytics_events_report_idx
  on public.analytics_events (report_id);

alter table public.analytics_events enable row level security;

drop policy if exists "Service role can manage analytics events" on public.analytics_events;
create policy "Service role can manage analytics events"
  on public.analytics_events
  for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

create table if not exists public.report_feedback (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.analysis_reports(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  comment text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (report_id, user_id)
);

create index if not exists report_feedback_created_idx
  on public.report_feedback (created_at desc);

create index if not exists report_feedback_rating_idx
  on public.report_feedback (rating, created_at desc);

drop trigger if exists set_report_feedback_updated_at on public.report_feedback;
create trigger set_report_feedback_updated_at
  before update on public.report_feedback
  for each row
  execute function public.set_updated_at();

alter table public.report_feedback enable row level security;

drop policy if exists "Service role can manage report feedback" on public.report_feedback;
create policy "Service role can manage report feedback"
  on public.report_feedback
  for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

drop policy if exists "Users can read own report feedback" on public.report_feedback;
create policy "Users can read own report feedback"
  on public.report_feedback
  for select
  using (
    auth.uid() = user_id
    and exists (
      select 1 from public.analysis_reports reports
      where reports.id = report_feedback.report_id
        and reports.user_id = auth.uid()
    )
  );

drop policy if exists "Users can upsert own report feedback" on public.report_feedback;
create policy "Users can upsert own report feedback"
  on public.report_feedback
  for insert
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.analysis_reports reports
      where reports.id = report_feedback.report_id
        and reports.user_id = auth.uid()
    )
  );

drop policy if exists "Users can update own report feedback" on public.report_feedback;
create policy "Users can update own report feedback"
  on public.report_feedback
  for update
  using (
    auth.uid() = user_id
    and exists (
      select 1 from public.analysis_reports reports
      where reports.id = report_feedback.report_id
        and reports.user_id = auth.uid()
    )
  )
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.analysis_reports reports
      where reports.id = report_feedback.report_id
        and reports.user_id = auth.uid()
    )
  );
