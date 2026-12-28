-- Private suggestions for teacher-imported scripts (requires 20261219_assignment_feedback.sql).
alter table public.submissions add column if not exists script_suggestions jsonb;
