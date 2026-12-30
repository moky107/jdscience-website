-- Optional Supabase backend only; R2 stores the new metadata without migration.
alter table public.assessments add column if not exists grade_policy jsonb;
