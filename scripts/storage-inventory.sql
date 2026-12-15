-- Read only. Count each object once, including objects outside the catalogue.
select bucket_id, count(*) as files,
       sum((metadata->>'size')::bigint) as bytes
from storage.objects
group by bucket_id order by bytes desc nulls last;

-- Review these published teaching resources before selecting a pilot.
select r.id, r.title, (o.metadata->>'size')::bigint as bytes,
       count(*) over (partition by o.id) as published_links
from storage.objects o
join public.resources r on r.storage_path = o.name
where o.bucket_id = 'resources' and r.published is true
order by bytes desc nulls last limit 50;
