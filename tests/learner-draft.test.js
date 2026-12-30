import test from 'node:test';
import assert from 'node:assert/strict';
import {pendingAnswers,mergePending,applyAcknowledgement,answerBatches,learnerDraftStorage,recoveryFile} from '../src/assessment-centre/learnerDraft.js';

const mockStorage=()=>{const data=new Map();return {getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value),removeItem:key=>data.delete(key)};};
test('acknowledging an in-flight save never discards a newer edit or erased answer',()=>{
  const acknowledged={a:'old',b:'B'};
  const sent={a:'new',b:''};
  const latest={a:'even newer',b:''};
  assert.deepEqual(pendingAnswers(latest,applyAcknowledgement(acknowledged,sent)),{a:'even newer'});
  assert.deepEqual(pendingAnswers({a:'old'},acknowledged,{a:'new'}),{a:'old'},'a reversion during an uncertain network write must remain pending');
  assert.deepEqual(pendingAnswers({a:''},acknowledged),{a:''},'an erased answer is saved explicitly');
});
test('reload merges only valid pending answers, leaving server-confirmed responses intact',()=>{
  assert.deepEqual(mergePending({a:'saved',b:'B'},{a:'new',b:35,other:'unknown'},new Set(['a','b'])),{a:'new',b:'B'});
  assert.deepEqual(pendingAnswers({a:'local lost after timeout',b:'same'},{a:'server saved earlier',b:'same'}),{a:'local lost after timeout'});
});
test('long and drawing responses save in bounded JSON byte batches',()=>{
  const answers=Object.fromEntries(Array.from({length:45},(_,i)=>['q'+i,'δ'.repeat(19900)]));
  const batches=answerBatches(answers);
  assert.ok(batches.length>1);
  assert.deepEqual(Object.assign({},...batches),answers);
  for(const batch of batches)assert.ok(new TextEncoder().encode(JSON.stringify(batch)).length<=240_000);
});
test('local unsent drafts are session-only unless the learner explicitly remembers this personal device',()=>{
  const local=mockStorage(),session=mockStorage(),key='jdAcDraft:private';
  local.setItem(key,JSON.stringify({legacy:'legacy'}));
  const shared=learnerDraftStorage(local,session,key,false);
  assert.deepEqual(shared.read(),{legacy:'legacy'});
  assert.equal(shared.write({q:'Δ and drawing data'}),true);
  assert.equal(local.getItem(key),null);
  assert.deepEqual(shared.read(),{q:'Δ and drawing data'});
  const privateDevice=learnerDraftStorage(local,session,key,true);
  assert.equal(privateDevice.write({q:'saved for later'}),true);
  assert.equal(session.getItem(key),null);
  assert.deepEqual(privateDevice.read(),{q:'saved for later'});
  privateDevice.write({});
  assert.equal(local.getItem(key),null);
  const blocked={...session,setItem(){throw Error('storage unavailable');}};
  assert.equal(learnerDraftStorage(local,blocked,key,false).write({q:'unsent'}),false);
});
test('unsent-work recovery preserves exact response and drawing data without access credentials',()=>{
  const packed='@jd-structured-response:{"text":"answer","items":[{"p":2,"d":[10,20,30,40],"s":true}]}';
  const file=JSON.parse(recoveryFile({title:'Physics'},'Candidate',[{id:'q1',question_number:'1(a)'}],{q1:packed}));
  assert.equal(file.answers[0].question,'1(a)');
  assert.equal(file.answers[0].response,packed);
  assert.match(file.status,/not an official submission/);
  assert.equal(file.token,undefined);
});
