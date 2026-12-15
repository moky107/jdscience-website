import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { AwsClient } from 'aws4fetch';
import { createClient } from '@supabase/supabase-js';
import { validateScheme, totals } from '../../src/assessment/engine.js';

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const clean = value => String(value || '').trim().replace(/^["']|["']$/g,'').trim();

export function privateStore(env = process.env) {
  const account = clean(env.R2_ACCOUNT_ID);
  const accessKeyId = clean(env.R2_ACCESS_KEY_ID);
  const secretAccessKey = clean(env.R2_SECRET_ACCESS_KEY);
  const secret = clean(env.ASSESSMENT_ENCRYPTION_KEY);
  if (!/^[0-9a-f]{32}$/.test(account) || !accessKeyId || !secretAccessKey || !/^[a-f0-9]{64}$/i.test(secret))
    throw Error('Private assessment storage is not configured.');
  const key = Buffer.from(secret,'hex');
  const client = new AwsClient({accessKeyId,secretAccessKey,service:'s3',region:'auto',retries:1});
  return async (method,owner,id,version,payload) => {
    if (![owner,id,version].every(x=>typeof x==='string' && uuid.test(x)) || !['GET','PUT','DELETE'].includes(method))
      throw Error('Invalid assessment reference');
    // This path never matches the four-part public resource key format.
    const path = 'private/assessments/'+owner+'/'+id+'/'+version+'.bin';
    const url = 'https://'+account+'.r2.cloudflarestorage.com/jdscience-resources/'+path;
    const options = {method,redirect:'error',signal:AbortSignal.timeout(12000)};
    if (method==='PUT') {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm',key,iv);
      cipher.setAAD(Buffer.from(path));
      const data = Buffer.concat([cipher.update(JSON.stringify(payload),'utf8'),cipher.final()]);
      options.body = Buffer.concat([iv,cipher.getAuthTag(),data]);
      options.headers = {'Content-Type':'application/octet-stream','If-None-Match':'*'};
    }
    const result = await client.fetch(url,options);
    if (!result.ok && !(method==='DELETE' && result.status===404)) throw Error('Storage request failed');
    if (method==='GET') {
      const bytes = Buffer.from(await result.arrayBuffer());
      const decipher = createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
      decipher.setAAD(Buffer.from(path));
      decipher.setAuthTag(bytes.subarray(12,28));
      return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]).toString());
    }
  };
}

export async function recordAction(body,owner,url,key,authorization) {
  const store = privateStore();
  const db = createClient(url,key,{global:{headers:{Authorization:authorization}},
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
  const table = () => db.from('assessment_records');
  const id = body.id ?? randomUUID();
  if (typeof id!=='string' || !uuid.test(id) || !uuid.test(owner)) throw Error('Invalid ID');
  const owned = query => query.eq('owner_id',owner).eq('id',id);
  let old;
  if (body.id != null) {
    const result = await owned(table().select('payload,updated_at')).single();
    if (result.error || !result.data) throw Error('Missing record');
    old = result.data;
  }
  const previous = old?.payload?.version;
  if (body.action==='record-open') {
    if (!previous) throw Error('Missing version');
    return {payload:await store('GET',owner,id,previous)};
  }
  if (old && old.updated_at!==body.updatedAt) throw Error('Stale record');
  const unchanged = query => owned(query).eq('updated_at',old.updated_at);
  let updatedAt;
  if (body.action==='record-delete') {
    if (!old) throw Error('Missing record');
    const result = await unchanged(table().delete()).select('id').single();
    if (result.error || !result.data) throw Error('Delete failed');
  } else if (body.action==='record-save') {
    const p = body.payload;
    validateScheme(p.scheme);
    const score = totals(p.scheme,p.answers,p.decisions);
    if (p.approved && score.reviewed!==score.available) throw Error('Incomplete review');
    const version = randomUUID();
    const row = {id,owner_id:owner,title:p.scheme.title,updated_at:new Date().toISOString(),
      payload:{storage:'r2',version,classCode:String(p.classCode||'').trim().slice(0,32),approved:!!p.approved,percent:score.percent}};
    await store('PUT',owner,id,version,p);
    // Never remove a new object after an ambiguous database timeout.
    const query = old ? unchanged(table().update(row)) : table().insert(row);
    const result = await query.select('updated_at').single();
    if (result.error || !result.data) {
      if (result.error?.code==='PGRST116') await store('DELETE',owner,id,version);
      throw Error('Index write failed');
    }
    updatedAt = result.data.updated_at;
  } else throw Error('Unknown action');
  if (previous) {
    try { await store('DELETE',owner,id,previous); }
    catch {
      console.warn('Assessment cleanup pending',owner,id,previous);
      return {id,updatedAt,cleanupPending:true};
    }
  }
  return {id,updatedAt};
}
