import test from 'node:test';
import assert from 'node:assert/strict';
import {copyResource} from '../scripts/migrate-resource.mjs';
Object.assign(process.env,{R2_ACCOUNT_ID:'a'.repeat(32),R2_ACCESS_KEY_ID:'example',R2_SECRET_ACCESS_KEY:'example'});
const row={id:'1',published:true,storage_path:'science/test.pdf',file_url:'https://xugsznxfvpbifpzpuoek.supabase.co/storage/v1/object/public/resources/science/test.pdf'};
function mock({existing=false,corrupt=false,exposed=false}={}) {
  return async (url,opts)=>{
    assert.equal(opts.redirect,'error');
    if(url===row.file_url) return new Response('test');
    if(opts.method==='PUT'){
      assert.equal(opts.headers['If-None-Match'],'*');
      return new Response(null,{status:existing?412:200});
    }
    if(!url.includes('?')) return new Response(null,{status:exposed?200:403});
    return new Response(corrupt?'tEst':'test');
  };
}
test('verified copy reuses the same key without overwriting',async()=>{
  const result=await copyResource(row,mock());
  assert.equal(result.bytes,4);
  assert.deepEqual(await copyResource(row,mock({existing:true})),result);
});
test('reject corruption and anonymous access',async()=>{
  await assert.rejects(copyResource(row,mock({corrupt:true})),/checksum/);
  await assert.rejects(copyResource(row,mock({exposed:true})),/private/);
});
test('exclude unpublished and external files',async()=>{
  await assert.rejects(copyResource({...row,published:false},mock()),/Ineligible/);
  await assert.rejects(copyResource({...row,file_url:'https://example.org'},mock()),/mismatch/);
});
