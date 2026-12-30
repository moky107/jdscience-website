-- Teacher-imported physical scripts are not learner agreement to an online form.
-- Online learner submissions still require agreed_terms=true. For a teacher
-- import the private scan key identifies the submission type, while agreed_at
-- records when the teacher authorised the import.
alter table public.submissions drop constraint if exists submissions_agreed_terms_check;
alter table public.submissions add constraint submissions_agreed_terms_check
check (agreed_terms or (work_key is not null and work_key like 'assessments/scans/%'));
