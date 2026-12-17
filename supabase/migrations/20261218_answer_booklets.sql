alter table public.assessments add column if not exists exam_mode boolean not null default false;
alter table public.assessment_questions add column if not exists prompt text;
alter table public.submissions add column if not exists tab_exits integer not null default 0 check (tab_exits >= 0);
alter table public.assessment_questions add column if not exists area jsonb;
