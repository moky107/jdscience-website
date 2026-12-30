import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {reviewQueue,moderatedTotals} from '../src/assessment-centre/moderation.js';
process.env.ASSESSMENT_CENTRE_STORE='local';
process.env.ASSESSMENT_CENTRE_LOCAL_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'ac-moderation-'));
const {default:handler}=await import('../api/_lib/assessmentCentre.js');

test('missing, invalid, uncertain and as-yet unmarked AI answers never count towards final grades',()=>{
  const qs=[{id:'a',marks_available:2},{id:'b',marks_available:3},{id:'c',marks_available:1}];
  const answers=[{question_id:'a',suggested_mark:2,flag_status:'green'},{question_id:'b',suggested_mark:3,flag_status:'amber'}];
  const bounds=[{grade:'A',min:80},{grade:'U',min:0}];
  let out=moderatedTotals({}, {},qs,answers,bounds);
  assert.equal(out.total,2);assert.equal(out.flagged,2);assert.equal(out.grade,null);assert.equal(out.percentage,null);
  assert.deepEqual(reviewQueue({}, {},qs,answers).map(q=>q.id),['b','c']);
  out=moderatedTotals({auto_ai_marking:true},{},qs,answers,bounds);
  assert.equal(out.total,0);assert.equal(out.flagged,3);
  answers[0].teacher_reviewed=true;answers[0].final_mark=2;
  answers[1].teacher_reviewed=true;answers[1].final_mark=2;answers.push({question_id:'c',teacher_reviewed:true,final_mark:1});
  out=moderatedTotals({auto_ai_marking:true},{},qs,answers,bounds);
  assert.equal(out.flagged,0);assert.equal(out.total,5);assert.equal(out.grade,'A');
  answers[0].final_mark=3;out=moderatedTotals({},{},qs,answers,bounds);assert.equal(out.flagged,1);assert.equal(out.total,3);
});
async function call(action,{method='GET',body,query={},token}={}){
  const req={method,query:{action,...query},headers:token?{authorization:'Bearer '+token}:{},body};
  const res={setHeader(){},end(raw){this.raw=raw}};
  await handler(req,res);let data;try{data=JSON.parse(res.raw)}catch{}
  return {status:res.statusCode,body:data};
}
const post=(action,body,token)=>call(action,{method:'POST',body,token});
const iso=n=>new Date(Date.now()+n).toISOString();
const ok=r=>{assert.equal(r.status,200,JSON.stringify(r.body));return r.body;};
test('individual review, authoritative recalculation, isolated release and withdrawal',async()=>{
  const teacher=ok(await post('signup',{email:'moderator@example.invalid',password:'synthetic-password',name:'Examiner'})).token;
  const other=ok(await post('signup',{email:'other-moderator@example.invalid',password:'synthetic-password',name:'Other examiner'})).token;
  const created=ok(await post('create',{title:'Synthetic exam',type:'exam',subject:'Biology',qualification:'GCSE',results_release:'teacher',start_time:iso(-60000),end_time:iso(600000),questions:[
    {question_number:'1',question_type:'mcq',marks_available:1,expected_answer:'B'},
    {question_number:'2',question_type:'extended',marks_available:3,expected_answer:''}
  ]},teacher));
  const a=created.assessment;
  const join=async name=>ok(await post('join',{code:a.access_code,name,agreed:true}));
  const alice=await join('Alice'),bob=await join('Bob'),charlie=await join('Charlie');
  const list=async()=>ok(await call('results',{query:{id:a.id},token:teacher})).submissions;
  const as=(subs,x)=>subs.find(s=>s.id===x.submission_id);
  const q=ok(await call('sit',{query:{s:alice.submission_id},token:alice.token})).questions;
  for(const x of [alice,bob])ok(await post('submit',{s:x.submission_id,t:x.token,answers:{[q[0].id]:'B',[q[1].id]:'A written response'}}));
  let subs=await list(),s=as(subs,alice),pending=s.answers.find(x=>x.question_id===q[1].id);
  assert.equal(s.flagged_count,1);assert.equal(s.total_mark,1);assert.equal(s.grade,null);assert.equal(s.percentage,null);
  const release=(x,released=true,marks_only=true,token=teacher)=>post('release',{id:a.id,submission_id:x.submission_id,released,marks_only},token);
  const calculate=(x,token=teacher)=>post('recalculate-result',{id:a.id,submission_id:x.submission_id},token);
  assert.equal((await calculate(alice)).status,409);assert.equal((await release(alice)).status,409);
  assert.notEqual((await calculate(alice,other)).status,200);
  assert.notEqual((await release(alice,true,true,other)).status,200);
  assert.notEqual((await post('mark',{answer_id:pending.id,decision:'set',mark:''},teacher)).status,200);
  ok(await post('mark',{answer_id:pending.id,decision:'set',mark:2,note:'One more point needed.'},teacher));
  assert.equal((await release(alice)).status,409);
  let calc=ok(await calculate(alice));assert.equal(calc.summary.total,3);assert.equal(calc.summary.flagged,0);
  if(calc.summary.grade==null)assert.equal((await release(alice,true,false)).status,409);
  ok(await release(alice));
  subs=await list();assert.equal(as(subs,alice).results_released,true);assert.equal(as(subs,bob).results_released,false);assert.equal(as(subs,charlie).results_released,false);
  const nonce=as(subs,alice).results_release_nonce;
  assert.equal(as(subs,alice).moderation_calculated,true);
  ok(await post('mark',{answer_id:pending.id,note:'A new teaching comment.'},teacher));
  subs=await list();assert.equal(as(subs,alice).results_released,false);assert.notEqual(as(subs,alice).results_release_nonce,nonce);
  assert.equal(as(subs,alice).moderation_calculated,false);assert.equal((await release(alice)).status,409);
  ok(await calculate(alice));
  const classResult=ok(await post('release',{id:a.id,released:true,marks_only:true},teacher));
  assert.equal(classResult.released_count,1);assert.equal(classResult.skipped,2);
  ok(await release(alice,false));
  subs=await list();assert.equal(as(subs,alice).results_released,false);
});
