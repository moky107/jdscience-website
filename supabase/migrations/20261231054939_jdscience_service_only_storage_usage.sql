create or replace function public.jdscience_storage_usage()
returns jsonb language sql stable security invoker set search_path = '' as $$
 select jsonb_build_object(
   'database_bytes', pg_database_size(current_database()),
   'file_bytes', (select coalesce(sum(case when metadata->>'size' ~ '^[0-9]+$' then (metadata->>'size')::bigint else 0 end),0) from storage.objects),
   'file_count', (select count(*) from storage.objects)
 );
$$;
revoke all on function public.jdscience_storage_usage() from public, anon, authenticated;
grant execute on function public.jdscience_storage_usage() to service_role;
