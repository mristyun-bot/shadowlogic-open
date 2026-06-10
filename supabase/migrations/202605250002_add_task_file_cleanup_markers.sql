alter table public.self_analysis_jobs
  add column if not exists task_files_deleted_at timestamptz,
  add column if not exists task_files_cleanup_error text;

alter table public.relationship_analysis_jobs
  add column if not exists task_files_deleted_at timestamptz,
  add column if not exists task_files_cleanup_error text;

create index if not exists self_analysis_jobs_task_files_cleanup_idx
  on public.self_analysis_jobs (status, completed_at, updated_at)
  where task_files_deleted_at is null;

create index if not exists relationship_analysis_jobs_task_files_cleanup_idx
  on public.relationship_analysis_jobs (status, completed_at, updated_at)
  where task_files_deleted_at is null;
