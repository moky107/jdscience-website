begin;
alter table public.jd_tests drop constraint if exists jd_tests_kind_check;
alter table public.jd_tests add constraint jd_tests_kind_check
 check (kind in ('Exam','Homework','Worksheet','End of topic test','Plenary assessment','AfL'));
commit;
