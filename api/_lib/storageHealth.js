import { timingSafeEqual } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { storageUsage } from './storagePolicy.js';

function validSecret(value, secret) {
  if (!secret || !value) return false;
  const a=Buffer.from(value), b=Buffer.from('Bearer '+secret);
  return a.length===b.length&&timingSafeEqual(a,b);
}

export async function getStorageHealth(supabase) {
  const {data,error}=await supabase.rpc('jdscience_storage_usage');
  if(error)throw Error('Supabase usage check unavailable');
  return storageUsage(data);
}

async function notify(subject, message, env=process.env) {
  if(!env.RESEND_API_KEY)return false;
  const response=await fetch('https://api.resend.com/emails',{
    method:'POST',
    headers:{Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':'jd-storage-'+new Date().toISOString().slice(0,10)+'-'+subject.replace(/[^a-z]/gi,'').toLowerCase().slice(0,60)},
    body:JSON.stringify({from:env.RESEND_FROM_EMAIL||env.NOTIFY_FROM||'JD Science <onboarding@resend.dev>',to:[env.ALERT_RECIPIENT||env.NOTIFY_EMAIL||'jd943791@gmail.com'],subject,text:message}),
    signal:AbortSignal.timeout(10000)
  });
  return response.ok;
}

export async function handleStorageHealth(req,res) {
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='GET')return res.status(405).json({error:'Method not allowed'});
  if(!validSecret(req.headers.authorization,process.env.CRON_SECRET))return res.status(401).json({error:'Unauthorised'});
  let usage;
  try {
    const url=process.env.NEXT_PUBLIC_SUPABASE_URL, key=process.env.SUPABASE_SERVICE_ROLE_KEY;
    if(!url||!key)throw Error('Not configured');
    usage=await getStorageHealth(createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}}));
  } catch {
    const alerted=await notify('JD Science storage monitoring unavailable','The daily Supabase quota check could not access the usage metrics. Please check the project restriction and dashboard. No files have been deleted.').catch(()=>false);
    console.warn('JD Science storage monitoring unavailable. Alert sent:',alerted);
    return res.status(503).json({ok:false,alerted,error:'Storage usage unavailable'});
  }
  const needsAlert=usage.files.level!=='normal'||usage.database.level!=='normal';
  let alerted=false;
  if(needsAlert){
    const mb=x=>(x.bytes/1_000_000).toFixed(1)+' MB ('+x.percent+'%) — '+x.level;
    alerted=await notify('JD Science storage quota warning','File storage: '+mb(usage.files)+'\nDatabase: '+mb(usage.database)+'\nFiles: '+usage.fileCount+'\nNew supported file uploads use Cloudflare first, with no production Supabase fallback. Review remaining legacy uploads and verify migration copies before deleting anything.').catch(()=>false);
  }
  if(needsAlert&&!alerted)console.warn('JD Science quota alert could not be delivered');
  return res.status(needsAlert&&!alerted?503:200).json({ok:!needsAlert||alerted,usage,alerted});
}
