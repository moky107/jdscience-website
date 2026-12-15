import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { objectKey, sign } from '../api/_lib/r2Resources.js';
import { looksLikeOfficialPaper } from '../api/_lib/resourceNormalize.js';

const digest = data => createHash('sha256').update(data).digest('hex');
const project = 'https://xugsznxfvpbifpzpuoek.supabase.co';

export async function copyResource(row, request = fetch) {
  const path = row.storage_path;
  if (!row.published || !path || path.startsWith('r2:') || looksLikeOfficialPaper(row))
    throw Error('Ineligible resource');
  const parts = path.split('/');
  if (parts.some(p => !p || p === '.' || p === '..' || /[\\%]/.test(p)))
    throw Error('Invalid storage path');
  const source = project + '/storage/v1/object/public/resources/' + parts.map(encodeURIComponent).join('/');
  if (decodeURI(row.file_url) !== decodeURI(source)) throw Error('Source URL mismatch');
  const read = (url, options={}) => request(url, {redirect:'error',signal:AbortSignal.timeout(60000),...options});
  const response = await read(source);
  if (response.status !== 200) throw Error('Source unavailable: '+response.status);
  const type = response.headers.get('content-type') || 'application/octet-stream';
  if (/text\/html|application\/json/i.test(type)) throw Error('Unexpected source type');
  const data = Buffer.from(await response.arrayBuffer());
  if (!data.length) throw Error('Empty source');
  const sha256 = digest(data);
  const name = digest(JSON.stringify([row.id,path,sha256])).slice(0,36);
  const key = objectKey({...row,file_name:path}).replace(/[0-9a-f-]{36}\./,name+'.');
  const put = await read(sign('PUT',key),{method:'PUT',body:data,headers:{'If-None-Match':'*','Content-Type':type}});
  if (!put.ok && put.status !== 412) throw Error('R2 write failed: '+put.status);
  const check = await read(sign('GET',key));
  if (check.status !== 200 || digest(Buffer.from(await check.arrayBuffer())) !== sha256)
    throw Error('R2 checksum mismatch');
  const anonymous = await read(sign('GET',key).split('?')[0]);
  if (![401,403,404].includes(anonymous.status)) throw Error('Cannot confirm private access');
  return {key,sha256,bytes:data.length};
}

async function main() {
  const [id,mode,...extra] = process.argv.slice(2);
  if (!id || !['--copy','--switch'].includes(mode) || extra.length) throw Error('Expected resource ID and --copy or --switch');
  const db = createClient(project,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
  const {data:row,error} = await db.from('resources').select('*').eq('id',id).single();
  if (error || !row) throw Error('Cannot read resource');
  const result = await copyResource(row);
  console.log(JSON.stringify({id,originalPath:row.storage_path,originalUrl:row.file_url,...result}));
  if (mode === '--switch') {
    const next = {storage_path:'r2:'+result.key,file_url:'https://www.jdscience.co.uk/api/admin-education-posts?jdResource='+encodeURIComponent(result.key)};
    const update = await db.from('resources').update(next).eq('id',id).eq('published',true)
      .eq('storage_path',row.storage_path).eq('file_url',row.file_url).select('id').single();
    if (update.error || !update.data) throw Error('Catalogue update unconfirmed. Check row before retry.');
    console.log('Catalogue link updated. Original retained.');
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch(e=>{console.error(e.message);process.exitCode=1;});
