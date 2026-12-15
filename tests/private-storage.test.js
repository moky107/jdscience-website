import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {privateStore,recordAction} from '../api/_lib/assessmentStore.js';
import {validKey} from '../api/_lib/r2Resources.js';
import {demoScheme} from '../src/assessment/engine.js';
const env={R2_ACCOUNT_ID:'a'.repeat(32),R2_ACCESS_KEY_ID:'test',R2_SECRET_ACCESS_KEY:'example',ASSESSMENT_ENCRYPTION_KEY:'1'.repeat(64)};
test('private assessment encryption, isolation and corruption detection',async t=>{
  assert.throws(()=>privateStore({}));
  const store=privateStore(env),owner=randomUUID(),id=randomUUID(),version=randomUUID();
  let data;
  t.mock.method(globalThis,'fetch',async req=>{
    const path=new URL(req.url).pathname.split('/').slice(2).join('/');
    assert.equal(validKey(path),false);
    assert.ok(req.headers.has('authorization'));
    if(req.method==='PUT') data=Buffer.from(await req.arrayBuffer());
    return new Response(data);
  });
  const payload={candidate:'candidate-test'};
  await store('PUT',owner,id,version,payload);
  assert(!data.includes('candidate-test'));
  assert.deepEqual(await store('GET',owner,id,version),payload);
  await assert.rejects(store('GET',randomUUID(),id,version));
  await assert.rejects(store('GET',owner,'../',version));
  data[31]^=1;
  await assert.rejects(store('GET',owner,id,version));
});
test('teacher save, reopen, stale edit, update and delete',async t=>{
  Object.assign(process.env,env);
  const objects=new Map(), owner=randomUUID();
  let row;
  t.mock.method(globalThis,'fetch',async (input,options)=>{
    const r=input instanceof Request?input:new Request(input,options);
    const u=new URL(r.url);
    if(u.hostname.endsWith('cloudflarestorage.com')){
      if(r.method==='PUT') objects.set(u.pathname,await r.arrayBuffer());
      if(r.method==='DELETE') objects.delete(u.pathname);
      return new Response(objects.get(u.pathname));
    }
    assert.equal(r.headers.get('authorization'),'Bearer teacher');
    if(r.method!=='POST') assert.equal(u.searchParams.get('owner_id'),'eq.'+owner);
    if(['POST','PATCH'].includes(r.method)) row=await r.json();
    return Response.json(row);
  });
  const act=b=>recordAction(b,owner,'https://example.test','test','Bearer teacher');
  const payload={scheme:demoScheme(),candidate:'private',answers:{},decisions:{}};
  const first=await act({action:'record-save',payload});
  assert.equal(row.payload.storage,'r2');
  assert(!JSON.stringify(row).includes('private'));
  assert.deepEqual((await act({action:'record-open',id:first.id})).payload,payload);
  await assert.rejects(act({action:'record-save',payload,id:first.id,updatedAt:'old'}));
  const next=await act({action:'record-save',payload,...first});
  assert.equal(objects.size,1);
  await act({action:'record-delete',...next});
  assert.equal(objects.size,0);
});
