create table if not exists public.contact_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  category text not null check (category in ('contact', 'business')),
  email text,
  message text not null,
  source_path text,
  user_agent text,
  status text not null default 'new' check (status in ('new', 'read', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists contact_feedback_created_idx
  on public.contact_feedback (created_at desc);

create index if not exists contact_feedback_status_created_idx
  on public.contact_feedback (status, created_at desc);

drop trigger if exists set_contact_feedback_updated_at on public.contact_feedback;
create trigger set_contact_feedback_updated_at
  before update on public.contact_feedback
  for each row
  execute function public.set_updated_at();

alter table public.contact_feedback enable row level security;

drop policy if exists "Service role can manage contact feedback" on public.contact_feedback;
create policy "Service role can manage contact feedback"
  on public.contact_feedback
  for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');
