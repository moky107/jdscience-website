-- Run as project owner. Enrol teachers explicitly using their auth.users UUID.
create table if not exists public.assessment_teachers (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.assessment_teachers enable row level security;
revoke all on public.assessment_teachers from anon, authenticated;
grant select on public.assessment_teachers to authenticated;
drop policy if exists assessment_teacher_self on public.assessment_teachers;
create policy assessment_teacher_self on public.assessment_teachers for select to authenticated using (user_id = (select auth.uid()));

create table if not exists public.assessment_records (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 500),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) < 2000000),
  updated_at timestamptz not null default now()
);
alter table public.assessment_records enable row level security;
revoke all on public.assessment_records from anon, authenticated;
grant select, insert, update, delete on public.assessment_records to authenticated;
drop policy if exists assessment_owner on public.assessment_records;
create policy assessment_owner on public.assessment_records for all to authenticated
using (owner_id = (select auth.uid()) and exists (select 1 from public.assessment_teachers t where t.user_id = (select auth.uid())))
with check (owner_id = (select auth.uid()) and exists (select 1 from public.assessment_teachers t where t.user_id = (select auth.uid())));
create index if not exists assessment_records_owner_updated on public.assessment_records(owner_id, updated_at desc);

create table if not exists public.assessment_ai_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  calls integer not null default 0,
  primary key (user_id, day)
);
alter table public.assessment_ai_usage enable row level security;
revoke all on public.assessment_ai_usage from anon, authenticated;
create or replace function public.consume_assessment_ai_quota() returns boolean
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); n integer;
begin
  if uid is null or not exists (select 1 from public.assessment_teachers where user_id=uid) then return false; end if;
  insert into public.assessment_ai_usage(user_id,day,calls) values(uid, (now() at time zone 'utc')::date, 1)
  on conflict(user_id,day) do update set calls=public.assessment_ai_usage.calls+1
  where public.assessment_ai_usage.calls < 30 returning calls into n;
  return n is not null;
end;
$$;
revoke all on function public.consume_assessment_ai_quota() from public, anon;
grant execute on function public.consume_assessment_ai_quota() to authenticated;
-- Example enrolment after creating the teacher's Supabase Auth account:
-- insert into public.assessment_teachers(user_id) values ('REPLACE_WITH_AUTH_USER_UUID');
