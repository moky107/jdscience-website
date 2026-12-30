-- Optional Supabase backend only. Existing R2 document storage needs no migration.
alter table public.assessments add column if not exists workflow text not null default 'online';
alter table public.assessments add column if not exists markit_metadata jsonb;
do $$ begin
  alter table public.assessments add constraint assessments_workflow_check check (workflow in ('online','markit'));
exception when duplicate_object then null; end $$;

-- Independent durable basic-plan usage slots intentionally do not cascade
-- when a marking job or its script is deleted. No names or learner data.
create table if not exists public.markit_usage (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null,
  submission_id uuid not null,
  slot integer not null check(slot between 1 and 5),
  status text not null check(status in ('reserved','consumed')),
  created_at timestamptz not null default now(),
  consumed_at timestamptz,
  unique(teacher_id,slot),
  unique(teacher_id,submission_id)
);
alter table public.markit_usage enable row level security;
revoke all on public.markit_usage from anon, authenticated;

-- A private uploaded script can belong to only one submission; normal online rows have null work_key.
create unique index if not exists submissions_private_work_key_unique on public.submissions(work_key) where work_key is not null;
