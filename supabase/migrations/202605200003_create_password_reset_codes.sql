create table if not exists public.password_reset_codes (
  email text primary key,
  code_hash text not null,
  attempts integer not null default 0,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists password_reset_codes_expires_idx
  on public.password_reset_codes (expires_at);

alter table public.password_reset_codes enable row level security;

drop trigger if exists set_password_reset_codes_updated_at on public.password_reset_codes;
create trigger set_password_reset_codes_updated_at
  before update on public.password_reset_codes
  for each row
  execute function public.set_updated_at();
