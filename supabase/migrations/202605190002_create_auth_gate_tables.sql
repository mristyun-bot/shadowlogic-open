create extension if not exists pgcrypto;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table if not exists public.signup_verification_codes (
  email text primary key,
  code_hash text not null,
  attempts integer not null default 0,
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists signup_verification_codes_expires_idx
  on public.signup_verification_codes (expires_at);

alter table public.signup_verification_codes enable row level security;

create table if not exists public.invite_codes (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique,
  label text,
  max_uses integer not null default 1 check (max_uses > 0),
  used_count integer not null default 0 check (used_count >= 0),
  expires_at timestamptz,
  disabled_at timestamptz,
  last_used_by_email text,
  last_used_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (used_count <= max_uses)
);

create index if not exists invite_codes_active_idx
  on public.invite_codes (code_hash, disabled_at, expires_at);

alter table public.invite_codes enable row level security;

drop trigger if exists set_signup_verification_codes_updated_at on public.signup_verification_codes;
create trigger set_signup_verification_codes_updated_at
  before update on public.signup_verification_codes
  for each row
  execute function public.set_updated_at();

drop trigger if exists set_invite_codes_updated_at on public.invite_codes;
create trigger set_invite_codes_updated_at
  before update on public.invite_codes
  for each row
  execute function public.set_updated_at();

create or replace function public.validate_invite_code(code_hash_input text)
returns boolean
language sql
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.invite_codes
    where code_hash = code_hash_input
      and disabled_at is null
      and used_count < max_uses
      and (expires_at is null or expires_at > now())
  );
$$;

create or replace function public.consume_invite_code(code_hash_input text, used_by_email_input text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  updated_count integer;
begin
  update public.invite_codes
     set used_count = used_count + 1,
         last_used_by_email = lower(trim(used_by_email_input)),
         last_used_at = now()
   where code_hash = code_hash_input
     and disabled_at is null
     and used_count < max_uses
     and (expires_at is null or expires_at > now());

  get diagnostics updated_count = row_count;
  return updated_count = 1;
end;
$$;

revoke all on function public.validate_invite_code(text) from public;
revoke all on function public.consume_invite_code(text, text) from public;
grant execute on function public.validate_invite_code(text) to service_role;
grant execute on function public.consume_invite_code(text, text) to service_role;
