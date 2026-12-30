import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {PDFDocument} from 'pdf-lib';
import {parseResultsCode,privateResultsCode,privateResultsLink,learnerStorage,generatePersonalSecret,tidyPersonalSecret} from '../src/assessment-centre/learnerAccess.js';
import {pack,unpack} from '../src/assessment-centre/response.js';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jd-learner-return-'));
process.env.ASSESSMENT_CENTRE_STORE='local';
process.env.ASSESSMENT_CENTRE_LOCAL_DIR=dir;
const {default:handler}=await import('../api/_lib/assessmentCentre.js');
async function call(action,{method='GET',body,query={},token,raw}={}){
  const req={method,query:{action,...query},headers:token?{authorization:'Bearer '+token}:{},body:raw??body};
  const res={headers:{},setHeader(k,v){this.headers[k]=v},end(raw){this.raw=raw}};
  await handler(req,res);
  let data;try{data=JSON.parse(res.raw)}catch{}
  return {status:res.statusCode,body:data,raw:res.raw,headers:res.headers};
}
const iso=ms=>new Date(Date.now()+ms).toISOString();
const signup=async email=>(await call('signup',{method:'POST',body:{email,name:'Synthetic teacher',password:'demo-pass-only'}})).body.token;
const post=(action,body,token)=>call(action,{method:'POST',body,token});
async function pdf(line){const doc=await PDFDocument.create(),page=doc.addPage();page.drawText(line,{x:45,y:730});return Buffer.from(await doc.save())}
async function upload(name,bytes,token,purpose){const r=await call('upload',{method:'POST',token,query:{name,type:'application/pdf',purpose},raw:bytes});assert.equal(r.status,200);return {name,type:'application/pdf',key:r.body.key}}
const openDoc=async url=>call('blob',{query:Object.fromEntries(new URL(url,'https://example.test').searchParams)});
const resume=(learner,token=learner.token)=>post('resume-learner',{s:learner.submission_id,t:token});
const sit=(learner,token=learner.token)=>call('sit',{token,query:{s:learner.submission_id}});
async function recalculateRelease(id,submission_id,teacher){
  const calculated=await post('recalculate-result',{id,submission_id},teacher);
  assert.equal(calculated.status,200,JSON.stringify(calculated.body));
  const release=await post('release',{id,submission_id,released:true,marks_only:true},teacher);
  assert.equal(release.status,200,JSON.stringify(release.body));
  return release;
}
test('same class QR resumes only the saved token, with accurate marking and release status, and exact own paper/work',async()=>{
  const teacher=await signup('teacher@example.test'),other=await signup('other@example.test');
  const bytes=await pdf('Original physics question and diagram');
  const paper=await upload('original.pdf',bytes,teacher);
  const scheme=await upload('scheme.pdf',await pdf('Secret correct answers'),teacher);
  const create=await post('create',{title:'Original paper test',type:'exam',qualification:'GCSE',results_release:'teacher',start_time:iso(-60_000),end_time:iso(600_000),paper,mark_scheme:scheme,questions:[
    {question_number:'1',question_type:'mcq',marks_available:1,prompt:'Choose A or B.',expected_answer:'B'},
    {question_number:'2',question_type:'extended',marks_available:3,prompt:'Draw and explain.',expected_answer:'voltage; resistor; current'}
  ]},teacher);
  assert.equal(create.status,200,JSON.stringify(create.body));
  const {id,access_code}=create.body.assessment;
  const alice=(await post('join',{code:access_code,name:'Learner Alice',agreed:true})).body;
  const bob=(await post('join',{code:access_code,name:'Learner Bob',agreed:true})).body;
  assert.equal((await call('lookup',{query:{code:access_code}})).body.code,access_code);
  assert.equal((await resume(alice)).body.return_status,'in_progress');
  const qrAuth=(name,t=alice.token,code=access_code)=>post('resume-learner',{s:alice.submission_id,t,name,access_code:code});
  assert.equal((await qrAuth('Learner Bob')).status,401);
  assert.equal((await qrAuth('Learner Alice',bob.token)).status,401);
  assert.equal((await qrAuth('Learner Alice',alice.token,'ZZZZZZ')).status,401);
  assert.equal((await qrAuth('')).status,401);
  assert.equal((await qrAuth('learner  ALICE')).body.return_status,'in_progress');
  assert.equal((await qrAuth('Learner Bob')).body.return_status,undefined);
  assert.equal((await resume(alice,bob.token)).status,401);
  assert.equal((await post('resume-learner',{s:alice.submission_id,name:'Learner Alice',code:access_code})).status,401);
  const privateCode=privateResultsCode(alice.submission_id,alice.token);
  const privateLink=privateResultsLink('https://example.test',alice.submission_id,alice.token);
  assert.equal(new URL(privateLink).search,'');
  assert.deepEqual(parseResultsCode(privateCode),{s:alice.submission_id,t:alice.token});
  assert.deepEqual(parseResultsCode(privateLink),parseResultsCode(privateCode));
  assert.equal(parseResultsCode(access_code),null);
  assert.equal(parseResultsCode('https://example.test/?t='+alice.token),null);
  const before=await sit(alice);
  assert.ok(before.body.questions.every(q=>!q.expected_answer));
  const [q1,q2]=before.body.questions.map(q=>q.id);
  const drawn=pack('A current flows through a resistor.',[{p:1,d:[10,50,150,300],s:true},{p:1,x:30,y:40,t:'R = V ÷ I'}]);
  const submitted=await post('submit',{s:alice.submission_id,t:alice.token,answers:{[q1]:'B',[q2]:drawn}});
  assert.equal(submitted.body.result,null);
  assert.equal((await resume(alice)).body.return_status,'awaiting_marking');
  assert.equal((await call('paper',{token:alice.token,query:{s:alice.submission_id}})).status,403);
  const results=(await call('results',{token:teacher,query:{id}})).body;
  const a2=results.submissions.find(s=>s.id===alice.submission_id).answers.find(a=>a.question_id===q2);
  assert.equal((await post('mark',{answer_id:a2.id,decision:'set',mark:2,note:'Explain the units.'},teacher)).status,200);
  const status=await resume(alice);
  assert.equal(status.body.return_status,'awaiting_release');
  assert.equal(status.body.grade,undefined);
  assert.equal(status.body.answers,undefined);
  await recalculateRelease(id,alice.submission_id,teacher);
  const ready=await resume(alice);
  assert.equal(ready.body.return_status,'awaiting_code');
  assert.equal((await sit(alice)).body.result,null);
  const obtain=(name,personal_secret,examCode=access_code)=>post('recover-learner',{name,personal_secret,access_code:examCode});
  assert.equal((await obtain('Learner Bob',alice.personal_secret)).status,401);
  assert.equal((await obtain('Learner Alice',bob.personal_secret)).status,401);
  assert.equal((await obtain('Learner Alice',alice.personal_secret,'ZZZZZZ')).status,401);
  assert.equal((await obtain('Learner Alice',privateCode)).status,401,'sitting key is not the sign-in secret');
  const grant=await obtain('learner  ALICE',alice.personal_secret);
  assert.equal(grant.status,200);
  assert.equal(grant.body.return_status,'ready');
  assert.equal((await call('sit',{token:grant.body.token,query:{s:bob.submission_id}})).status,401);
  assert.equal((await qrAuth('Learner Bob')).status,401);
  assert.equal((await qrAuth('Learner Alice')).body.return_status,'awaiting_code');
  assert.equal((await post('resume-learner',{s:alice.submission_id,t:alice.token,name:'Learner Alice',legacy_active_only:true})).status,401);
  // No storage shared with a second browser: only the explicitly recovered credential.
  const restored={s:alice.submission_id,t:grant.body.token};
  const review=await call('sit',{token:restored.t,query:{s:restored.s}});
  assert.equal(review.status,200);
  assert.equal(review.body.result.total,3);
  assert.equal(review.body.result.marks[q2].mark,2);
  assert.equal(review.body.result.marks[q2].note,'Explain the units.');
  assert.equal(review.body.answers[q1],'B');
  assert.deepEqual(unpack(review.body.answers[q2]),unpack(drawn));
  assert.equal(review.body.result.provisional,false);
  assert.ok(Object.hasOwn(review.body.result,'grade'));
  assert.ok(review.body.questions.every(q=>q.expected_answer===undefined));
  assert.equal(review.body.assessment.mark_scheme_url,undefined);
  const paperLink=await call('paper',{token:restored.t,query:{s:restored.s,criteria:'1'}});
  assert.equal(paperLink.status,200);
  assert.deepEqual((await openDoc(paperLink.body.url)).raw,bytes,'criteria query cannot expose exam scheme');
  assert.equal((await sit(alice,bob.token)).status,401);
  assert.equal((await call('paper',{token:bob.token,query:{s:alice.submission_id}})).status,401);
  assert.equal((await post('issue-learner-access',{id,submission_id:alice.submission_id},other)).status,404);
  const rotated=await post('issue-learner-access',{id,submission_id:alice.submission_id},teacher);
  assert.equal(rotated.status,200);
  assert.equal((await resume(alice)).status,401,'replaced code is invalid');
  assert.equal((await resume(alice,rotated.body.token)).body.return_status,'awaiting_code');
  assert.equal((await sit(alice,grant.body.token)).status,401,'replacement revokes old result grant');
  assert.equal((await obtain('Learner Alice',alice.personal_secret)).status,401);
  const replacement=await obtain('Learner Alice',privateResultsCode(alice.submission_id,rotated.body.token));
  assert.equal(replacement.status,200);
  assert.equal((await sit(alice,replacement.body.token)).body.result.total,3);
  assert.equal((await post('issue-learner-access',{id,submission_id:bob.submission_id},teacher)).status,409,'active exam cannot be reissued');
  // Withdrawing a teacher release stops future result and document requests.
  await post('release',{id,submission_id:alice.submission_id,released:false},teacher);
  assert.equal((await sit(alice,replacement.body.token)).status,401);
  assert.equal((await resume(alice,rotated.body.token)).body.return_status,'awaiting_release');
  assert.equal((await sit(alice,rotated.body.token)).body.result,null);
  assert.equal((await call('paper',{token:rotated.body.token,query:{s:alice.submission_id}})).status,403);
});

test('teacher-issued scanned results access is individual, private, and release gated',async()=>{
  const teacher=await signup('scans@example.test'),other=await signup('scans-other@example.test');
  const paper=await upload('paper.pdf',await pdf('Question paper'),teacher);
  const mark_scheme=await upload('markscheme.pdf',await pdf('Mark scheme'),teacher);
  const created=await post('create',{title:'Paper learners',type:'exam',qualification:'GCSE',results_release:'teacher',start_time:iso(-600_000),end_time:iso(-60_000),paper,mark_scheme,questions:[{question_number:'1',question_type:'mcq',marks_available:1,expected_answer:'B'}]},teacher);
  assert.equal(created.status,200);
  const {id,access_code}=created.body.assessment;
  const scanBytes=await pdf('My scanned answer: B');
  const scan=await upload('script.pdf',scanBytes,teacher,'scan');
  const added=await post('create-scanned-submission',{id,key:scan.key,student_name:'Synthetic scan',consent:true},teacher);
  assert.equal(added.status,200,JSON.stringify(added.body));
  const sid=added.body.submission_id;
  assert.equal((await post('issue-learner-access',{id,submission_id:sid},other)).status,404);
  const key=await post('issue-learner-access',{id,submission_id:sid},teacher);
  assert.equal(key.status,200);
  const learner={submission_id:sid,token:key.body.token};
  assert.equal((await resume(learner)).body.return_status,'awaiting_marking');
  const hidden=await sit(learner);
  assert.equal(hidden.body.result,null);
  assert.deepEqual(hidden.body.answers,{});
  assert.equal((await call('learner-original-work',{token:learner.token,query:{s:sid}})).status,403);
  const r=(await call('results',{token:teacher,query:{id}})).body.submissions.find(s=>s.id===sid);
  assert.equal((await post('mark',{answer_id:r.answers[0].id,decision:'set',mark:1,note:'Correct tick.'},teacher)).status,200);
  assert.equal((await resume(learner)).body.return_status,'awaiting_release');
  await recalculateRelease(id,sid,teacher);
  const grant=await post('recover-learner',{access_code,name:'Synthetic scan',personal_secret:privateResultsCode(sid,learner.token)});
  assert.equal(grant.status,200);
  assert.equal((await sit(learner)).body.result,null);
  const done=await sit(learner,grant.body.token);
  assert.equal(done.body.result.total,1);
  assert.equal(done.body.result.provisional,false);
  assert.equal(done.body.return_status,'ready');
  assert.equal(done.body.scanned,true);
  const original=await call('learner-original-work',{token:grant.body.token,query:{s:sid}});
  assert.equal(original.status,200);
  assert.deepEqual((await openDoc(original.body.url)).raw,scanBytes);
  assert.equal((await call('learner-original-work',{token:'wrong',query:{s:sid}})).status,401);
});
test('shared-device defaults retain no credential between browser sessions; personal opt-in is gated on fresh name verification',()=>{
  const mock=()=>{const map=new Map();return {get length(){return map.size},getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k),key:i=>[...map.keys()][i]}};
  const local=mock(),first=mock(),second=mock();
  const firstDevice=learnerStorage(local,first),reopened=learnerStorage(local,second);
  firstDevice.remember('a','credentialA','TEST12');
  assert.equal(firstDevice.token('a'),'credentialA');
  assert.equal(reopened.token('a'),null);
  assert.equal(reopened.lastFor('TEST12'),null);
  assert.equal(reopened.savedToken('a'),null);
  firstDevice.remember('a','credentialA','TEST12',true);
  assert.equal(reopened.lastFor('TEST12'),'a');
  assert.equal(reopened.savedToken('a'),'credentialA');
  assert.equal(reopened.token('a'),null,'persistent key never automatically signs in a fresh browser session');
  // Shared/legacy credentials are not automatically selected when the assessment QR is scanned.
  local.setItem('jdAcSit:b','legacyB');local.setItem('jdAcLast:OLD123','b');
  assert.equal(reopened.lastFor('OLD123'),null);
  assert.equal(reopened.token('b'),null);
  assert.equal(reopened.legacyToken('b'),'legacyB');
  local.setItem('jdAcDraft:a','old draft');second.setItem('jdAcDraft:a','new draft');
  reopened.forget('a');
  assert.equal(local.getItem('jdAcDraft:a'),null);assert.equal(second.getItem('jdAcDraft:a'),null);
  assert.equal(reopened.lastFor('TEST12'),null);
  assert.equal(reopened.savedToken('a'),null);
});
test.after(()=>fs.rmSync(dir,{recursive:true,force:true}));

test('same assessment code with private access key; identical names, individual release, withdrawal and grant isolation',async()=>{
  const owner=await signup('separation@example.test'),other=await signup('separation-other@example.test');
  const c=await post('create',{title:'Private results test',type:'homework',results_release:'immediately',results_released:true,start_time:iso(-60_000),end_time:iso(600_000),questions:[{question_number:'1',question_type:'mcq',expected_answer:'B',marks_available:1}]},owner);
  const {id,access_code}=c.body.assessment;
  assert.equal(c.body.assessment.results_release,'teacher');
  assert.equal(c.body.assessment.results_code,undefined);
  assert.equal(c.body.assessment.results_released,false);
  const studentName='Identical Name',secret1='ABCDEFGHJKLM',secret2='23456789ABCDEFGHJKLMNPQR'; // legacy 24-char key
  assert.equal((await post('join',{code:access_code,name:studentName,agreed:true,personal_secret:'1234'})).status,400);
  const a=(await post('join',{code:access_code,name:studentName,agreed:true,personal_secret:secret1})).body;
  const b=(await post('join',{code:access_code,name:studentName,agreed:true,personal_secret:secret2})).body;
  assert.notEqual(a.submission_id,b.submission_id);
  assert.equal((await post('join',{code:access_code,name:studentName.toUpperCase(),agreed:true,personal_secret:secret1})).status,409);
  const recovered=await post('recover-learner',{access_code,name:'identical  name',personal_secret:secret1});
  assert.equal(recovered.status,200);assert.equal(recovered.body.submission_id,a.submission_id);
  assert.equal(recovered.body.return_status,'in_progress');assert.notEqual(recovered.body.token,a.token);
  assert.equal((await sit(a)).status,401,'old sitting key invalidated for recovered attempt');
  a.token=recovered.body.token;
  const q=(await sit(a)).body.questions[0].id;
  for(const [learner,answer] of [[a,'B'],[b,'A']]){
    const sent=await post('submit',{s:learner.submission_id,t:learner.token,answers:{[q]:answer}});
    assert.equal(sent.status,200);assert.equal(sent.body.result,null);
    assert.equal(sent.body.answers[q],answer,'safe acknowledgement retains own responses');
  }
  const updated=await post('update',{id,results_release:'immediately',results_released:true,results_code:'AAAAAAAAAAAAAAAA'},owner);
  assert.equal(updated.body.assessment.results_released,false);
  assert.equal(updated.body.assessment.results_code,undefined);
  assert.equal((await post('release',{id,released:true},other)).status,404);
  const pre=await post('recover-learner',{access_code,name:studentName,personal_secret:secret1});
  assert.equal(pre.body.return_status,'awaiting_release');assert.equal(pre.body.token,undefined);
  await recalculateRelease(id,a.submission_id,owner);
  const secondNotReleased=await post('recover-learner',{access_code,name:studentName,personal_secret:secret2});
  assert.equal(secondNotReleased.body.return_status,'awaiting_release');assert.equal(secondNotReleased.body.token,undefined);
  const lookup=await call('lookup',{query:{code:access_code}});
  assert.equal(lookup.body.assessment.results_code,undefined);
  assert.equal((await sit(a)).body.assessment.results_code,undefined);
  assert.equal((await sit(a)).body.result,null);
  const teacherRows=(await call('results',{token:owner,query:{id}})).body.submissions;
  assert.ok(teacherRows.every(x=>x.candidate_secret_hash===undefined&&x.access_token_hash===undefined&&x.personal_secret===undefined));
  for(const invalid of [{access_code,name:'',personal_secret:secret1},{name:studentName,personal_secret:secret1},{access_code,name:studentName},{access_code,name:studentName,personal_secret:'wrong'},{access_code:'ZZZZZZ',name:studentName,personal_secret:secret1}]){
    assert.equal((await post('recover-learner',invalid)).status,401);
  }
  await recalculateRelease(id,b.submission_id,owner);
  const retrieve=(personal_secret)=>post('recover-learner',{name:studentName,personal_secret,access_code});
  const ga=(await retrieve(secret1)).body.token,gb=(await retrieve(secret2)).body.token;
  assert.equal((await sit(a,ga)).body.result.total,1);
  assert.equal((await sit(b,gb)).body.result.total,0);
  assert.equal((await sit(b,ga)).status,401);
  assert.equal((await call('sit',{query:{s:a.submission_id,t:ga}})).status,401,'result grants never accepted from a URL query');
  assert.equal((await post('save',{s:a.submission_id,t:ga,answers:{[q]:'B'}})).status,401);
  assert.equal((await post('submit',{s:a.submission_id,t:ga,answers:{}})).status,401);
  const end=await post('release',{id,submission_id:a.submission_id,released:false},owner);assert.equal(end.status,200);
  assert.equal((await sit(a,ga)).status,401);
  assert.equal((await sit(b,gb)).body.result.total,0,'withdrawing one candidate leaves the other released');
  assert.equal((await retrieve(secret1)).body.token,undefined);
  await recalculateRelease(id,a.submission_id,owner);
  assert.equal((await sit(a,ga)).status,401,'old grant remains invalid after re-release');
  const fresh=await retrieve(secret1);assert.equal(fresh.body.return_status,'ready');assert.equal((await sit(a,fresh.body.token)).body.result.total,1);
  const row=(await call('results',{token:owner,query:{id}})).body.submissions.find(x=>x.id===a.submission_id);
  assert.equal((await post('mark',{answer_id:row.answers[0].id,decision:'set',mark:0,unlocked:true},owner)).status,200);
  assert.equal((await sit(a,fresh.body.token)).status,401,'teacher mark revision revokes old grant');
  assert.equal((await retrieve(secret1)).body.token,undefined);
});


test('new keys are generated with 60 random bits and result grants are never stored persistently',()=>{
  const keys=new Set(Array.from({length:128},generatePersonalSecret));
  assert.equal(keys.size,128);
  for(const key of keys){assert.match(key,/^[A-HJ-NP-Z2-9]{4}(?:-[A-HJ-NP-Z2-9]{4}){2}$/);assert.equal(tidyPersonalSecret(key).length,12);}
  const storage=()=>{const m=new Map();return {get length(){return m.size},getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k),key:i=>[...m.keys()][i]};};
  const local=storage(),session=storage(),device=learnerStorage(local,session),grant='r1.1234567890123.'+'A'.repeat(43);
  device.remember('learner',grant,'CODE12',true);assert.equal(device.token('learner'),grant);assert.equal(device.savedToken('learner'),null);
});
