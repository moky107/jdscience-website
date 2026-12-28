-- Opt-in automatic assisted marking, limited per assessment and per submission.
alter table public.assessments add column if not exists auto_ai_marking boolean not null default false;
alter table public.assessments add column if not exists auto_ai_limit integer not null default 40;
alter table public.assessments add column if not exists auto_ai_used integer not null default 0;
alter table public.submissions add column if not exists auto_ai_state text;
alter table public.submissions add column if not exists auto_ai_started_at timestamptz;
alter table public.submission_answers add column if not exists auto_ai_suggestion jsonb;
