-- JD Science Assessment Centre (multi-institution): assessments, questions, submissions and answers.
-- Run in the Supabase SQL editor as the project owner once the project is available.
--
-- Access model
-- * Teachers sign in with Supabase Auth. Each teacher owns their assessments (teacher_id = auth.uid()).
-- * Students never sign in. They join with a six-character access code through /api/assessment-centre,
--   which uses the service role key server-side and checks a per-submission token. There are no anon grants.
-- * paper_url / mark_scheme_url hold private Cloudflare R2 object keys ("r2:assessments/files/..."),
--   never public links. Files are served through short-lived signed URLs from the API.

create table if not exists public.assessments (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  type text not null check (type in ('exam','homework','end_of_topic','plenary','afl','worksheet')),
  subject text check (subject is null or char_length(subject) <= 120),
  qualification text check (qualification is null or char_length(qualification) <= 120),
  exam_board text check (exam_board is null or char_length(exam_board) <= 120),
  access_code text not null unique check (access_code ~ '^[A-Z0-9]{6}$'),
  start_time timestamptz not null,
  end_time timestamptz not null,
  duration_minutes integer check (duration_minutes is null or duration_minutes between 1 and 10080),
  results_release text not null default 'teacher' check (results_release in ('immediately','after_deadline','teacher')),
  results_released boolean not null default false,
  paper_url text,
  paper_name text,
  paper_mime text,
  mark_scheme_url text,
  mark_scheme_name text,
  mark_scheme_mime text,
  question_count integer not null default 0 check (question_count between 0 and 300),
  total_marks numeric not null default 0 check (total_marks >= 0),
  grade_boundaries jsonb check (grade_boundaries is null or jsonb_typeof(grade_boundaries) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  status text not null default 'active' check (status in ('active','archived')),
  constraint assessments_window check (end_time > start_time)
);
create index if not exists assessments_teacher_created on public.assessments(teacher_id, created_at desc);

create table if not exists public.assessment_questions (
  id uuid primary key default gen_random_uuid(),
  assessment_id uuid not null references public.assessments(id) on delete cascade,
  position integer not null check (position >= 0),
  question_number text not null check (char_length(question_number) between 1 and 20),
  question_type text not null default 'short' check (question_type in ('mcq','numerical','short','extended')),
  expected_answer text check (expected_answer is null or char_length(expected_answer) <= 5000),
  marks_available numeric not null default 1 check (marks_available >= 0 and marks_available <= 100),
  tolerance numeric not null default 0 check (tolerance >= 0),
  unique (assessment_id, position)
);
create index if not exists assessment_questions_assessment on public.assessment_questions(assessment_id, position);

create table if not exists public.submissions (
  id uuid primary key default gen_random_uuid(),
  assessment_id uuid not null references public.assessments(id) on delete cascade,
  student_name text not null check (char_length(student_name) between 1 and 120),
  agreed_terms boolean not null check (agreed_terms),
  agreed_at timestamptz not null,
  started_at timestamptz not null default now(),
  submitted_at timestamptz,
  last_saved_at timestamptz,
  total_mark numeric,
  percentage numeric,
  grade text,
  flagged_count integer not null default 0,
  status text not null default 'in_progress' check (status in ('in_progress','submitted','auto_submitted')),
  access_token_hash text not null check (char_length(access_token_hash) = 64)
);
create index if not exists submissions_assessment on public.submissions(assessment_id, started_at);

create table if not exists public.submission_answers (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions(id) on delete cascade,
  question_id uuid not null references public.assessment_questions(id) on delete cascade,
  student_answer text not null default '' check (char_length(student_answer) <= 20000),
  suggested_mark numeric,
  final_mark numeric,
  flag_status text check (flag_status is null or flag_status in ('green','amber','red')),
  teacher_reviewed boolean not null default false,
  teacher_note text check (teacher_note is null or char_length(teacher_note) <= 2000),
  ai_reasoning text,
  updated_at timestamptz not null default now(),
  unique (submission_id, question_id)
);
create index if not exists submission_answers_submission on public.submission_answers(submission_id);

-- Row level security: teachers can only see and change their own data. Students use the server API.
alter table public.assessments enable row level security;
alter table public.assessment_questions enable row level security;
alter table public.submissions enable row level security;
alter table public.submission_answers enable row level security;

revoke all on public.assessments, public.assessment_questions, public.submissions, public.submission_answers from anon, authenticated;
grant select, insert, update, delete on public.assessments, public.assessment_questions to authenticated;
grant select, update, delete on public.submissions, public.submission_answers to authenticated;

drop policy if exists assessments_owner on public.assessments;
create policy assessments_owner on public.assessments for all to authenticated
  using (teacher_id = (select auth.uid()))
  with check (teacher_id = (select auth.uid()));

drop policy if exists assessment_questions_owner on public.assessment_questions;
create policy assessment_questions_owner on public.assessment_questions for all to authenticated
  using (exists (select 1 from public.assessments a where a.id = assessment_id and a.teacher_id = (select auth.uid())))
  with check (exists (select 1 from public.assessments a where a.id = assessment_id and a.teacher_id = (select auth.uid())));

drop policy if exists submissions_owner on public.submissions;
create policy submissions_owner on public.submissions for all to authenticated
  using (exists (select 1 from public.assessments a where a.id = assessment_id and a.teacher_id = (select auth.uid())))
  with check (exists (select 1 from public.assessments a where a.id = assessment_id and a.teacher_id = (select auth.uid())));

drop policy if exists submission_answers_owner on public.submission_answers;
create policy submission_answers_owner on public.submission_answers for all to authenticated
  using (exists (
    select 1 from public.submissions s join public.assessments a on a.id = s.assessment_id
    where s.id = submission_id and a.teacher_id = (select auth.uid())))
  with check (exists (
    select 1 from public.submissions s join public.assessments a on a.id = s.assessment_id
    where s.id = submission_id and a.teacher_id = (select auth.uid())));
