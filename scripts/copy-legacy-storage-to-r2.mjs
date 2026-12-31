// Copy-only migration. Run in an authorised server environment with existing
// SUPABASE_SERVICE_ROLE_KEY and R2 credentials. Never put credentials in Git or a URL.
import { createClient } from '@supabase/supabase-js';
import { createHash } from 'node:crypto';
import { r2AssetUrl } from '../api/_lib/hybridStorage.js';

const buckets=['resources','shop-products','teacher-resources','tutor-applications','media','featured-thumbnails','featured-videos'];
const copy=process.argv.includes('--copy');
const requested=process.argv.find(a=>a.startsWith('--bucket='))?.slice(9);
if(requested&&!buckets.includes(requested))throw Error('Unknown bucket');
const url=process.env.NEXT_PUBLIC_SUPABASE_URL||process.env.SUPABASE_URL;
const secret=process.env.SUPABASE_SERVICE_ROLE_KEY;
if(!url||!secret)throw Error('Configure authorised server-side Supabase credentials.');
// Never mix preview test data and production migration files.
const env={...process.env,VERCEL_ENV:'production'};
const supabase=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
async function* list(bucket,folder='') {
  for(let offset=0;;offset+=100){
    const {data,error}=await supabase.storage.from(bucket).list(folder,{limit:100,offset,sortBy:{column:'name',order:'asc'}});
    if(error)throw Error('Cannot enumerate source bucket: '+bucket+' ('+error.message+')');
    for(const item of data||[]){
      const path=folder?folder+'/'+item.name:item.name;
      if(!item.id)yield* list(bucket,path);
      else yield {path,metadata:item.metadata||{}};
    }
    if(!data||data.length<100)break;
  }
}
let total=0, bytes=0, verified=0, failed=0;
for(const bucket of requested?[requested]:buckets){
  let count=0, bucketBytes=0;
  for await (const item of list(bucket)) {
    count++;total++;
    const size=Number(item.metadata.size)||0;
    bytes+=size;bucketBytes+=size;
    if(!copy)continue;
    try {
      const {data,error}=await supabase.storage.from(bucket).download(item.path);
      if(error||!data)throw Error('Source download failed');
      const source=Buffer.from(await data.arrayBuffer());
      if(size&&source.length!==size)throw Error('Source size mismatch');
      const targetUrl=method=>r2AssetUrl(bucket,item.path,method,600,env);
      const head=await fetch(targetUrl('HEAD'),{method:'HEAD',redirect:'error'});
      if(head.status===404){
        const uploaded=await fetch(targetUrl('PUT'),{method:'PUT',body:source,headers:{'Content-Type':item.metadata.mimetype||data.type||'application/octet-stream','If-None-Match':'*'},redirect:'error'});
        if(!uploaded.ok&&uploaded.status!==412)throw Error('Destination upload failed '+uploaded.status);
      } else if(!head.ok) throw Error('Destination check failed '+head.status);
      const response=await fetch(targetUrl('GET'),{redirect:'error'});
      if(!response.ok)throw Error('Destination download failed');
      const dest=Buffer.from(await response.arrayBuffer());
      if(source.length!==dest.length||hash(source)!==hash(dest))throw Error('Destination content mismatch; original retained');
      verified++;
    }catch(error){
      // Never print private object names or signed URLs.
      failed++;console.warn('Copy failed in',bucket,'at item',count,':',String(error.message).slice(0,150));
      // Fail closed: do not silently skip a failed copy or continue if the source is restricted.
      if(failed>=3)throw Error('Stopped after three copy failures; all source objects retained.');
    }
  }
  console.log(JSON.stringify({bucket,objects:count,bytes:bucketBytes,copy,verified,failed}));
}
console.log(JSON.stringify({total,bytes,verified,failed,copy,sourceDeleted:false}));
if(failed)process.exitCode=1;
