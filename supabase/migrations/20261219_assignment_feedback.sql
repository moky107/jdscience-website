alter table public.assessments drop constraint if exists assessments_type_check;
alter table public.assessments add constraint assessments_type_check check (type in ('exam','homework','end_of_topic','plenary','afl','worksheet','assignment'));
alter table public.submissions add column if not exists work_key text,
  add column if not exists feedback_draft text,
  add column if not exists released_feedback text;
