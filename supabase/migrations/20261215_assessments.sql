begin;
insert into storage.buckets(id,name,public,file_size_limit)
values ('jd-assessments','jd-assessments',false,25000000);

create table public.jd_tests(
 code text primary key,
 owner_id uuid not null references auth.users,
 title text not null,
 kind text not null check(kind in ('Exam','Homework','Worksheet')),
 opens timestamptz not null, closes timestamptz not null check(closes>opens),
 questions jsonb not null, paper text, scheme text,
 created_at timestamptz default now()
);
create table public.jd_attempts(
 code text references public.jd_tests,
 learner uuid references auth.users,
 candidate text not null,
 accepted_at timestamptz not null default clock_timestamp(),
 terms text not null,
 answers jsonb not null default '[]',
 revision int not null default 0,
 submitted timestamptz,
 marks jsonb,
 graded_at timestamptz,
 primary key (code,learner)
);
alter table public.jd_tests enable row level security;
alter table public.jd_attempts enable row level security;
revoke all on public.jd_tests,public.jd_attempts from anon,authenticated,public;
grant select,insert on public.jd_tests to service_role;
grant select,insert,update on public.jd_attempts to service_role;
create index jd_owner on public.jd_tests(owner_id,created_at desc);
create index jd_learner on public.jd_attempts(learner);
create function public.jd_attempt_guard() returns trigger language plpgsql set search_path='' as $$
declare t public.jd_tests;
begin
 select * into strict t from public.jd_tests where code=new.code;
 if tg_op='INSERT' or new.answers is distinct from old.answers or new.revision is distinct from old.revision or new.submitted is distinct from old.submitted then
   if clock_timestamp()<t.opens or clock_timestamp()>=t.closes or (tg_op='UPDATE' and old.submitted is not null) then
    raise exception 'Attempt closed';
   end if;
   if new.submitted is not null then new.submitted=clock_timestamp(); end if;
 end if;
 if new.marks is not null and new.submitted is null and clock_timestamp()<t.closes then raise exception 'Still working'; end if;
 return new;
end $$;
create trigger jd_attempt_guard before insert or update on public.jd_attempts for each row execute function public.jd_attempt_guard();

-- Restrict even if an older bucket has overly broad permissive policies.
create policy jd_private_files on storage.objects as restrictive for all to anon,authenticated
using (bucket_id <> 'jd-assessments') with check (bucket_id <> 'jd-assessments');
commit;
