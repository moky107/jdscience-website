import { createHash, createHmac, randomUUID } from 'node:crypto';
import { cloudFirst } from './storagePolicy.js';

// Only these site-owned namespaces can be addressed. Never permit the assessment
// database or learner submissions to be signed through the shop/video asset APIs.
const allowed = new Set(['resources','shop-products','teacher-resources','tutor-applications','media','featured-videos','featured-thumbnails']);
const clean = v => String(v || '').trim().replace(/^["']|["']$/g,'').trim();
const enc = v => encodeURIComponent(v).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
const safePath = p => typeof p==='string' && p.length>0 && p.length<=600 && p.split('/').every(s=>s.length>0 && s!=='.' && s!=='..' && !/[\\\u0000-\u001f\u007f]/.test(s));
export function objectKey(bucket, path, env=process.env) {
  if (!allowed.has(bucket) || !safePath(path)) throw Error('Invalid storage path');
  const prefix = env.VERCEL_ENV === 'preview' ? 'preview-site-storage' : 'site-storage';
  return prefix+'/'+bucket+'/'+path;
}
export const isR2Path = p => typeof p==='string' && p.startsWith('r2:');
export function r2AssetUrl(bucket, filePath, method='GET', expires=300, env=process.env, now=new Date()) {
  if (!['GET','PUT','HEAD','DELETE'].includes(method)) throw Error('Unsupported storage operation');
  const key=objectKey(bucket, isR2Path(filePath)?filePath.slice(3):filePath, env);
  const account=clean(env.R2_ACCOUNT_ID), access=clean(env.R2_ACCESS_KEY_ID), secret=clean(env.R2_SECRET_ACCESS_KEY);
  const r2Bucket=clean(env.R2_BUCKET_NAME)||'jdscience-resources';
  if (!/^[a-f0-9]{32}$/i.test(account)||!access||!secret||!/^[a-z0-9-]+$/.test(r2Bucket)) throw Error('Cloudflare storage is unavailable; no Supabase upload fallback was used.');
  const host=account+'.r2.cloudflarestorage.com';
  const uri='/'+enc(r2Bucket)+'/'+key.split('/').map(enc).join('/');
  const stamp=now.toISOString().replace(/[:-]|\.\d{3}/g,''), day=stamp.slice(0,8);
  const scope=day+'/auto/s3/aws4_request', algorithm='AWS4-HMAC-SHA256';
  const params={'X-Amz-Algorithm':algorithm,'X-Amz-Credential':access+'/'+scope,'X-Amz-Date':stamp,'X-Amz-Expires':String(Math.max(1,Math.min(3600,Math.floor(expires)||300))),'X-Amz-SignedHeaders':'host'};
  const query=Object.keys(params).sort().map(k=>enc(k)+'='+enc(params[k])).join('&');
  const canonical=[method,uri,query,'host:'+host+'\n','host','UNSIGNED-PAYLOAD'].join('\n');
  const hash=createHash('sha256').update(canonical).digest('hex');
  const hmac=(k,s)=>createHmac('sha256',k).update(s).digest();
  const signKey=[day,'auto','s3','aws4_request'].reduce(hmac,'AWS4'+secret);
  const sig=hmac(signKey,[algorithm,stamp,scope,hash].join('\n')).toString('hex');
  return 'https://'+host+uri+'?'+query+'&X-Amz-Signature='+sig;
}
export function uniqueUploadPath(folder, filename) {
  const safe=String(filename||'file').replace(/[^a-zA-Z0-9._-]/g,'-').slice(0,100)||'file';
  return folder+'/'+randomUUID()+'-'+safe;
}
export async function writeSiteAsset(supabase,bucket,path,body,type,env=process.env) {
  if (!cloudFirst(env)) {
    const {error}=await supabase.storage.from(bucket).upload(path,body,{contentType:type||'application/octet-stream',upsert:false});
    if(error)throw Error(error.message||'Upload failed');
    return path;
  }
  const response=await fetch(r2AssetUrl(bucket,path,'PUT',600,env),{method:'PUT',body,headers:{'Content-Type':type||'application/octet-stream'},redirect:'error',signal:AbortSignal.timeout(40000)});
  if(!response.ok)throw Error('Cloudflare upload failed ('+response.status+'); no Supabase fallback was used.');
  const checked=await fetch(r2AssetUrl(bucket,path,'HEAD',300,env),{method:'HEAD',redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!checked.ok||Number(checked.headers.get('content-length'))!==body.length)throw Error('Cloudflare upload size could not be verified.');
  return 'r2:'+path;
}
export async function removeR2Asset(bucket,path) {
  if(!isR2Path(path))throw Error('Not an R2 path');
  const response=await fetch(r2AssetUrl(bucket,path,'DELETE'),{method:'DELETE',redirect:'error',signal:AbortSignal.timeout(10000)});
  if(!response.ok && response.status!==404)throw Error('Cloudflare deletion failed.');
}
export async function verifyR2Asset(bucket,path,maxBytes) {
  if(!isR2Path(path))return true;
  const response=await fetch(r2AssetUrl(bucket,path,'HEAD'),{method:'HEAD',redirect:'error',signal:AbortSignal.timeout(10000)});
  const bytes=Number(response.headers.get('content-length'));
  return response.ok&&Number.isFinite(bytes)&&bytes>0&&bytes<=maxBytes;
}
