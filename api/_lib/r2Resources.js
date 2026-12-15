import {createHmac,createHash,randomUUID} from 'node:crypto';

const bucket='jdscience-resources';
const slug=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,50)||'other';
export function objectKey(f){
 const level=slug(f.level),subject=slug(f.subject);
 const folder=level.includes('btec')?'btec-applied-science':level.startsWith('t-level')?'t-level-science':
 level==='gcse'?'gcse-'+(subject==='maths'?'mathematics':subject):level+'-'+subject;
 const ext=f.file_name.split('.').pop().toLowerCase();
 if(!/^(pdf|docx?|pptx?|xlsx?|png|jpg|jpeg|webp|txt|md|odt)$/.test(ext))throw Error('Unsupported extension for R2');
 return [folder,slug(f.exam_board),slug(f.resource_category),randomUUID()+'.'+ext].join('/');
}
export function validKey(key){
 return typeof key==='string'&&/^[a-z0-9-]+\/[a-z0-9-]+\/[a-z0-9-]+\/[0-9a-f-]{36}\.[a-z0-9]{2,5}$/.test(key);
}
const hmac=(k,s)=>createHmac('sha256',k).update(s).digest();
export function sign(method,key,now=new Date(),env=process.env){
 if(!validKey(key)||!['PUT','GET','HEAD'].includes(method))throw Error('Invalid R2 request');
 const clean=value=>String(value||'').trim().replace(/^["']|["']$/g,'').trim();
 const id=clean(env.R2_ACCOUNT_ID),access=clean(env.R2_ACCESS_KEY_ID),secret=clean(env.R2_SECRET_ACCESS_KEY);
 if(!/^[0-9a-f]{32}$/.test(id||'')||!access||!secret)throw Error('R2 settings missing');
 const host=id+'.r2.cloudflarestorage.com',path='/'+bucket+'/'+key;
 const stamp=now.toISOString().replace(/[:-]|\.\d{3}/g,''),day=stamp.slice(0,8);
 const scope=day+'/auto/s3/aws4_request',algorithm='AWS4-HMAC-SHA256';
 const params=new URLSearchParams({'X-Amz-Algorithm':algorithm,'X-Amz-Credential':access+'/'+scope,'X-Amz-Date':stamp,'X-Amz-Expires':method==='PUT'?'600':'300','X-Amz-SignedHeaders':'host'});
 const req=[method,path,params.toString(),'host:'+host+'\n','host','UNSIGNED-PAYLOAD'].join('\n');
 const input=[algorithm,stamp,scope,createHash('sha256').update(req).digest('hex')].join('\n');
 const signingKey=[day,'auto','s3','aws4_request'].reduce(hmac,'AWS4'+secret);
 return 'https://'+host+path+'?'+params+'&X-Amz-Signature='+hmac(signingKey,input).toString('hex');
}
export async function uploaded(key,bytes){
 const r=await fetch(sign('HEAD',key),{method:'HEAD',redirect:'error'});
 return r.ok&&bytes>0&&Number(r.headers.get('content-length'))===bytes;
}
export async function download(db,key,res){
 res.setHeader('Cache-Control','private, no-store');
 if(!validKey(key))return res.status(404).end();
 const {data,error}=await db.from('resources').select('id').eq('storage_path','r2:'+key).eq('published',true).limit(1);
 if(error||!data?.length)return res.status(404).end();
 res.setHeader('Location',sign('GET',key));
 return res.status(302).end();
}
