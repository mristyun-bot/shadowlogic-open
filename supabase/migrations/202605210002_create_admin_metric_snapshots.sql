create table if not exists public.admin_metric_snapshots (
  id uuid primary key default gen_random_uuid(),
  slot_at timestamptz not null,
  days integer not null default 14,
  metrics jsonb not null,
  generated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (slot_at, days)
);

create index if not exists admin_metric_snapshots_slot_idx
  on public.admin_metric_snapshots (slot_at desc, days);

drop trigger if exists set_admin_metric_snapshots_updated_at on public.admin_metric_snapshots;
create trigger set_admin_metric_snapshots_updated_at
  before update on public.admin_metric_snapshots
  for each row
  execute function public.set_updated_at();

alter table public.admin_metric_snapshots enable row level security;

drop policy if exists "Service role can manage admin metric snapshots" on public.admin_metric_snapshots;
create policy "Service role can manage admin metric snapshots"
  on public.admin_metric_snapshots
  for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');
