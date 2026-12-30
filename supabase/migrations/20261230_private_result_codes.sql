-- Required only for the optional Supabase-backed centre. Production R2 uses
-- its document store and does not need a schema migration.
alter table public.assessments add column if not exists results_code text
  check (results_code is null or results_code ~ '^[A-F0-9]{16}$');
create unique index if not exists assessment_results_code_unique on public.assessments(results_code) where results_code is not null;
alter table public.submissions add column if not exists candidate_secret_hash text
  check (candidate_secret_hash is null or candidate_secret_hash ~ '^[a-f0-9]{64}$');
create unique index if not exists submission_candidate_secret_unique on public.submissions(assessment_id,candidate_secret_hash) where candidate_secret_hash is not null;
alter table public.submissions add column if not exists feedback_release_nonce uuid;
