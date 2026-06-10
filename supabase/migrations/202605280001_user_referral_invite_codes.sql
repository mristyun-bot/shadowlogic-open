alter table public.invite_codes
  add column if not exists code_plaintext text,
  add column if not exists issued_to_user_id uuid,
  add column if not exists issued_to_email text,
  add column if not exists issued_reason text not null default 'manual',
  add column if not exists issued_batch_id uuid;

create index if not exists invite_codes_issued_to_user_idx
  on public.invite_codes (issued_to_user_id, created_at);

create index if not exists invite_codes_issued_to_email_idx
  on public.invite_codes (issued_to_email, created_at);
