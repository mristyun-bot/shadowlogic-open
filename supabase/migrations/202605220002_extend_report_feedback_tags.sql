alter table public.report_feedback
  add column if not exists tags text[] not null default '{}';

create index if not exists report_feedback_tags_gin_idx
  on public.report_feedback using gin (tags);
