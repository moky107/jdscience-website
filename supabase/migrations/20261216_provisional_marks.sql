begin;
alter table public.jd_attempts
 add column suggestions jsonb,
 add column reviewed_by uuid references auth.users,
 add column review_version integer not null default 0;
alter table public.jd_tests add column boundaries jsonb;
commit;
