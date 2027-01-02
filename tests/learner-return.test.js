import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {PDFDocument} from 'pdf-lib';
import {parseResultsCode,privateResultsCode,privateResultsLink,learnerStorage,learnerPasswordError,learnerStartError} from '../src/assessment-centre/learnerAccess.js';
import {pack,unpack} from '../src/assessment-centre/response.js';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'jd-learner-return-'));
process.env.ASSESSMENT_CENTRE_STORE='local';
process.env.ASSESSMENT_CENTRE_LOCAL_DIR=dir;
const {default:handler}=await import('../api/_lib/assessmentCentre.js');
async function call(action,{method='GET',body,query={},token,raw,headers={},remoteAddress='127.0.0.1'}={}){
  const req={method,query:{action,...query},headers:{...(token?{authorization:'Bearer '+token}:{}),...headers},socket:{remoteAddress},body:raw??body};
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
  const released=(await post('release',{id,released:true},teacher)).body.assessment;
  assert.match(released.results_code,/^[A-F0-9]{16}$/);
  const ready=await resume(alice);
  assert.equal(ready.body.return_status,'awaiting_code');
  assert.equal((await sit(alice)).body.result,null);
  const obtain=(name,personal_secret,results_code=released.results_code)=>post('retrieve-results',{name,personal_secret,results_code});
  assert.equal((await obtain('Learner Bob',alice.personal_secret)).status,401);
  assert.equal((await obtain('Learner Alice',bob.personal_secret)).status,401);
  assert.equal((await obtain('Learner Alice',alice.personal_secret,'FFFFFFFFFFFFFFFF')).status,401);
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
  assert.ok(review.body.result.grade);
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
  await post('release',{id,released:false},teacher);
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
  const {id}=created.body.assessment;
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
  const released=(await post('release',{id,released:true},teacher)).body.assessment;
  const grant=await post('retrieve-results',{results_code:released.results_code,name:'Synthetic scan',personal_secret:privateResultsCode(sid,learner.token)});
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

test('legacy release code and private secret remain valid; duplicate names remain distinct and grants cannot modify exams',async()=>{
  const owner=await signup('separation@example.test'),other=await signup('separation-other@example.test');
  const c=await post('create',{title:'Private results test',type:'homework',results_release:'immediately',results_released:true,start_time:iso(-60_000),end_time:iso(600_000),questions:[{question_number:'1',question_type:'mcq',expected_answer:'B',marks_available:1}]},owner);
  const {id,access_code}=c.body.assessment;
  assert.equal(c.body.assessment.results_release,'teacher');
  assert.equal(c.body.assessment.results_code,undefined);
  assert.equal(c.body.assessment.results_released,false);
  const studentName='Identical Name',secret1='ABCDEFGHJKLMNPQRSTUVWXYZ',secret2='23456789ABCDEFGHJKLMNPQR';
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
  const release=await post('release',{id,released:true},owner);
  const code=release.body.assessment.results_code;
  const lookup=await call('lookup',{query:{code:access_code}});
  assert.equal(lookup.body.assessment.results_code,undefined);
  assert.equal((await sit(a)).body.assessment.results_code,undefined);
  assert.equal((await sit(a)).body.result,null);
  const teacherRows=(await call('results',{token:owner,query:{id}})).body.submissions;
  assert.ok(teacherRows.every(x=>x.candidate_secret_hash===undefined&&x.access_token_hash===undefined&&x.personal_secret===undefined));
  for(const invalid of [{name:'',personal_secret:secret1,results_code:code},{name:studentName,personal_secret:secret1},{name:studentName,results_code:code},{name:studentName,results_code:code,personal_secret:'wrong'}]){
    assert.equal((await post('retrieve-results',invalid)).status,401);
  }
  const retrieve=(personal_secret,results_code=code)=>post('retrieve-results',{name:studentName,personal_secret,results_code});
  const ga=(await retrieve(secret1)).body.token,gb=(await retrieve(secret2)).body.token;
  assert.equal((await sit(a,ga)).body.result.total,1);
  assert.equal((await sit(b,gb)).body.result.total,0);
  assert.equal((await sit(b,ga)).status,401);
  assert.equal((await call('sit',{query:{s:a.submission_id,t:ga}})).status,401,'result grants never accepted from a URL query');
  assert.equal((await post('save',{s:a.submission_id,t:ga,answers:{[q]:'B'}})).status,401);
  assert.equal((await post('submit',{s:a.submission_id,t:ga,answers:{}})).status,401);
  const end=await post('release',{id,released:false},owner);assert.equal(end.body.assessment.results_code,null);
  assert.equal((await sit(a,ga)).status,401);
  assert.equal((await retrieve(secret1)).status,401);
  const again=await post('release',{id,released:true},owner);
  assert.notEqual(again.body.assessment.results_code,code);
  assert.equal((await retrieve(secret1)).status,401);
  assert.equal((await retrieve(secret1,again.body.assessment.results_code)).status,200);
});

test('one class code, surname and chosen password recover the learner only after release',async()=>{
  const owner=await signup('one-code-owner@example.test'),other=await signup('one-code-other@example.test');
  const template={type:'homework',results_release:'teacher',start_time:iso(-60000),end_time:iso(600000),questions:[{question_number:'1',question_type:'mcq',marks_available:1,expected_answer:'B'}]};
  const created=await post('create',{...template,title:'Surname login'},owner);
  const {id,access_code}=created.body.assessment;
  const foreign=(await post('create',{...template,title:'Different assessment'},owner)).body.assessment.access_code;
  const surname='Patel',p1='cloudmint',p2='River Tulip Meadow';
  for(const weak of ['cloud','12345678','password','Patel123','abcabcabcabc']){
    assert.ok(learnerPasswordError(weak,surname));
    assert.equal((await post('join',{code:access_code,surname,password:weak,agreed:true})).status,400);
  }
  assert.equal(learnerPasswordError(p1,surname),'');
  const modern=(given_name,password)=>post('join',{code:access_code,surname,given_name,password,agreed:true});
  let ra=await modern('Amira',p1),rb=await modern('Sam',p2);
  assert.equal(ra.status,200);assert.equal(rb.status,200);
  const a=ra.body,b=rb.body;
  assert.notEqual(a.submission_id,b.submission_id);
  assert.equal(a.password,undefined);assert.equal(a.personal_secret,undefined);
  assert.equal((await modern('Different learner',p1)).status,409);
  const third=await modern('', 'Orchid Bridge Lantern');
  assert.equal(third.status,200);
  assert.equal((await sit(third.body)).body.submission.student_name,'Patel');
  const check=(name,password,code=access_code)=>post('recover-learner',{access_code:code,name,personal_secret:password});
  const invalid=await check('Other',p1),wrongPassword=await check(surname,'Cloud mint bicycle'),wrongAssessment=await check(surname,p1,foreign);
  for(const result of [invalid,wrongPassword,wrongAssessment]){assert.equal(result.status,401);assert.deepEqual(result.body,invalid.body);assert.equal(result.body.token,undefined);}
  const resumed=await check(' patel ',p1);
  assert.equal(resumed.status,200);assert.equal(resumed.body.return_status,'in_progress');assert.equal(resumed.body.submission_id,a.submission_id);
  assert.equal((await sit(a)).status,401);
  a.token=resumed.body.token;
  const q=(await sit(a)).body.questions[0].id;
  assert.equal((await sit(a)).body.submission.student_name,'Amira Patel');
  assert.equal((await sit(b)).body.submission.student_name,'Sam Patel');
  assert.equal((await post('resume-learner',{s:a.submission_id,t:a.token,name:surname})).body.return_status,'in_progress');
  assert.equal((await post('save',{s:a.submission_id,t:a.token,answers:{[q]:'B'}})).status,200);
  for(const [learner,answer] of [[a,'B'],[b,'A']]){
    const done=await post('submit',{s:learner.submission_id,t:learner.token,answers:{[q]:answer}});
    assert.equal(done.status,200);assert.equal(done.body.result,null);
  }
  const waiting=await check(surname,p1);
  assert.equal(waiting.body.return_status,'awaiting_release');assert.equal(waiting.body.token,undefined);
  assert.equal(waiting.body.result,undefined);
  const ownerRows=(await call('results',{token:owner,query:{id}})).body.submissions;
  assert.ok(ownerRows.every(row=>row.candidate_secret_hash===undefined&&row.access_token_hash===undefined&&row.password===undefined));
  const saved=fs.readFileSync(path.join(dir,'db.json'),'utf8');
  assert.ok(!saved.includes(p1)&&!saved.includes(p2),'plaintext passwords never written');
  assert.equal((await post('release',{id,released:true},other)).status,404);
  assert.equal((await post('release',{id,released:true},owner)).status,200);
  assert.equal((await sit(a)).body.result,null,'active sitting key cannot view released marks');
  const ga=await check(surname,p1),gb=await check(surname,p2);
  assert.equal(ga.body.return_status,'ready');assert.equal(gb.body.return_status,'ready');
  assert.equal((await sit(a,ga.body.token)).body.result.total,1);
  assert.equal((await sit(b,gb.body.token)).body.result.total,0);
  assert.equal((await sit(b,ga.body.token)).status,401);
  assert.equal((await post('save',{s:a.submission_id,t:ga.body.token,answers:{[q]:'A'}})).status,401);
  assert.equal((await call('sit',{query:{s:a.submission_id,t:ga.body.token}})).status,401);
  assert.equal((await post('release',{id,released:false},owner)).status,200);
  assert.equal((await sit(a,ga.body.token)).status,401);
  const withdrawn=await check(surname,p1);
  assert.equal(withdrawn.body.return_status,'awaiting_release');assert.equal(withdrawn.body.token,undefined);
  assert.equal((await post('release',{id,released:true},owner)).status,200);
  const republished=await check(surname,p1);
  assert.equal(republished.body.return_status,'ready');
  assert.notEqual(republished.body.token,ga.body.token);
  assert.equal((await sit(a,ga.body.token)).status,401);
  const replacement=await post('issue-learner-access',{id,submission_id:a.submission_id},owner);
  assert.equal(replacement.status,200);
  assert.equal((await sit(a,republished.body.token)).status,401);
  assert.equal((await check(surname,p1)).status,401);
  const replaced=await check(surname,privateResultsCode(a.submission_id,replacement.body.token));
  assert.equal(replaced.body.return_status,'ready');
  assert.equal((await sit(a,replaced.body.token)).body.result.total,1);
  // Older full-name + random-secret learners can use the original QR now too.
  const old=(await post('join',{code:access_code,name:'Legacy person',agreed:true})).body;
  assert.equal((await post('submit',{s:old.submission_id,t:old.token,answers:{[q]:'B'}})).status,200);
  const oldReturn=await check('Legacy person',old.personal_secret);
  assert.equal(oldReturn.status,200);assert.equal(oldReturn.body.return_status,'ready');
  assert.equal((await sit(old,oldReturn.body.token)).body.result.total,1);
});

test('failed guesses are durably rate limited across routes; no raw names, IP or passwords in limiter store',async()=>{
  const owner=await signup('limit-owner@example.test');
  const {body:{assessment}}=await post('create',{title:'Limit private guesses',type:'homework',results_release:'teacher',start_time:iso(-60000),end_time:iso(600000),questions:[{question_number:'1',expected_answer:'B',question_type:'mcq',marks_available:1}]},owner);
  const password='Pencil yellow garden',name='Rate Test';
  await post('join',{code:assessment.access_code,surname:name,password,agreed:true});
  for(let i=0;i<12;i++){
    const bad=await call(i%2?'retrieve-results':'recover-learner',{method:'POST',body:{access_code:assessment.access_code,name,personal_secret:'wrong'},headers:{'x-forwarded-for':'203.0.113.'+(i+1)},remoteAddress:'192.0.2.1'});
    assert.equal(bad.status,401);
  }
  const {resetStoreCache}=await import('../api/_lib/assessmentCentreStore.js');resetStoreCache();
  const blocked=await call('recover-learner',{method:'POST',body:{access_code:assessment.access_code,name,personal_secret:password},headers:{'x-forwarded-for':'198.51.100.1'},remoteAddress:'192.0.2.2'});
  assert.equal(blocked.status,429);
  assert.equal(blocked.body.token,undefined);
  const files=fs.readdirSync(path.join(dir,'learner-attempts'));
  const state=files.map(f=>fs.readFileSync(path.join(dir,'learner-attempts',f),'utf8')).join('');
  for(const value of [name.toLowerCase(),name,password,'192.0.2.1',assessment.access_code])assert.ok(!state.includes(value));
});

test('private rate limiter counts concurrent reservations atomically, honours IP budget and expires',async()=>{
  const {learnerAttemptLimiter}=await import('../api/_lib/assessmentCentreStore.js');
  const shards=new Map();let now=0;
  const back=shard=>({
    async read(){const cur=shards.get(shard);return cur?{doc:structuredClone(cur.doc),etag:cur.etag}:{doc:{},etag:null};},
    async write(doc,etag){const old=shards.get(shard);if((old?.etag??null)!==etag)return false;shards.set(shard,{doc:structuredClone(doc),etag:(old?.etag||0)+1});return true;}
  });
  const reserve=learnerAttemptLimiter(back,'synthetic-secret',()=>now);
  // A never-authenticated identity should hit its budget even if each attempt
  // uses a different IP and concurrent callers race.
  const all=await Promise.allSettled(Array.from({length:14},(_,i)=>reserve({assessment:'TEST12',identity:'same',ip:'ip-'+i})));
  assert.equal(all.filter(x=>x.status==='fulfilled').length,12);
  assert.ok(all.filter(x=>x.status==='rejected').every(x=>x.reason.status===429));
  now=15*60*1000;
  const success=await reserve({assessment:'TEST12',identity:'same',ip:'ip-0'});await success();
  for(let i=0;i<120;i++)await reserve({assessment:'TEST12',identity:'different-'+i,ip:'shared'});
  await assert.rejects(()=>reserve({assessment:'OTHER1',identity:'another',ip:'shared'}),x=>x.status===429);
  now+=15*60*1000;
  assert.equal(typeof await reserve({assessment:'TEST12',identity:'same',ip:'shared'}),'function');
});

test('strict exam requires red-warning consent, retains work, locks browser changes and permits only examiner-authorised resume',async()=>{
  const teacher=await signup('strict-owner@example.test'),other=await signup('strict-other@example.test');
  const template={title:'Strict synthetic mock',type:'exam',exam_mode:true,strict_exam_mode:true,results_release:'teacher',start_time:iso(-60000),end_time:iso(600000),questions:[{question_number:'1',question_type:'short',expected_answer:'a',marks_available:1},{question_number:'2',question_type:'short',expected_answer:'b',marks_available:1}]};
  const created=await post('create',template,teacher);assert.equal(created.status,200,JSON.stringify(created.body));
  const {id,access_code}=created.body.assessment;assert.equal(created.body.assessment.strict_exam_mode,true);
  const modern={code:access_code,surname:'Sample',password:'Forest Meadow Lantern',agreed:true};
  assert.equal((await post('join',modern)).status,400);
  const joined=await post('join',{...modern,strict_ack:true});assert.equal(joined.status,200,JSON.stringify(joined.body));
  const alice=joined.body;const [q1,q2]=(await sit(alice)).body.questions.map(q=>q.id);
  assert.equal((await post('update',{id,strict_exam_mode:false},teacher)).status,409);
  assert.equal((await post('save',{s:alice.submission_id,t:alice.token,paste_attempts:1,answers:{[q1]:'a'}})).status,200);
  const locked=await post('lock-exam',{s:alice.submission_id,t:alice.token,reason:'tab-hidden',tab_exits:1,paste_attempts:2,answers:{[q2]:'b'}});
  assert.equal(locked.status,200);assert.equal(locked.body.applied,true);assert.ok(locked.body.integrity_locked_at);
  const repeatedLock=await post('lock-exam',{s:alice.submission_id,t:alice.token,reason:'tab-hidden',tab_exits:2,answers:{[q2]:'unauthorised change'}});assert.equal(repeatedLock.body.applied,false);assert.equal(repeatedLock.body.integrity_incidents,1);
  const blocked=await sit(alice);assert.equal(blocked.body.return_status,'integrity_locked');assert.deepEqual(blocked.body.questions,[]);assert.deepEqual(blocked.body.answers,{});
  assert.equal((await post('save',{s:alice.submission_id,t:alice.token,answers:{[q1]:'tampered'}})).body.status,'locked');
  assert.equal((await post('submit',{s:alice.submission_id,t:alice.token,answers:{[q1]:'tampered'}})).body.return_status,'integrity_locked');
  assert.equal((await call('paper',{token:alice.token,query:{s:alice.submission_id}})).status,403);
  const reenter=()=>post('recover-learner',{access_code,surname:modern.surname,password:modern.password});
  const denied=await reenter();assert.equal(denied.body.return_status,'integrity_locked');assert.equal(denied.body.token,undefined);
  const result=(await call('results',{token:teacher,query:{id}})).body.submissions.find(s=>s.id===alice.submission_id);
  assert.equal(result.integrity_incidents,1);assert.equal(result.tab_exits,1);assert.equal(result.paste_attempts,2);
  assert.deepEqual(Object.fromEntries(result.answers.map(a=>[a.question_id,a.student_answer])),{[q1]:'a',[q2]:'b'});
  const unlock={id,submission_id:alice.submission_id,expected_lock:result.integrity_locked_at};
  assert.notEqual((await post('unlock-exam',unlock,other)).status,200);
  assert.equal((await post('unlock-exam',unlock,teacher)).status,200);
  const resumed=await reenter();assert.equal(resumed.body.return_status,'in_progress');assert.ok(resumed.body.token);
  assert.equal((await sit(alice)).status,401);const active={...alice,token:resumed.body.token};
  assert.deepEqual((await sit(active)).body.answers,{[q1]:'a',[q2]:'b'});
  const repeated=await reenter();assert.equal(repeated.body.return_status,'integrity_locked');assert.equal(repeated.body.token,undefined);
  const second=(await call('results',{token:teacher,query:{id}})).body.submissions.find(s=>s.id===alice.submission_id);
  assert.equal(second.integrity_incidents,2);assert.equal(second.integrity_reason,'browser-session-change');
  assert.equal((await post('unlock-exam',{...unlock,expected_lock:second.integrity_locked_at},teacher)).status,200);
  const closed=await post('submit',{s:active.submission_id,t:active.token,answers:{[q2]:'b'}});
  assert.notEqual(closed.body.submission.status,'in_progress');assert.equal(closed.body.result,null);
  await post('release',{id,released:true},teacher);
  const own=await reenter();assert.equal(own.body.return_status,'ready');assert.ok(own.body.token);
  assert.equal((await sit(active,own.body.token)).body.result.total,2);
  const report=(await call('results',{token:teacher,query:{id}})).body.submissions.find(s=>s.id===alice.submission_id);
  assert.equal(report.integrity_incidents,2);assert.equal(report.total_mark,2);assert.equal(report.paste_attempts,2);
  assert.equal((await post('create',{...template,type:'homework'},teacher)).status,400);
});

test('strict locked exam automatically submits the preserved work when the examiner deadline passes',async()=>{
  const teacher=await signup('strict-time-owner@example.test');
  const create=await post('create',{title:'Strict timeout',type:'exam',exam_mode:true,strict_exam_mode:true,results_release:'teacher',start_time:iso(-300000),end_time:iso(600000),questions:[{question_number:'1',question_type:'short',marks_available:1,expected_answer:'a'}]},teacher);
  assert.equal(create.status,200);
  const {id,access_code}=create.body.assessment;
  const joined=await post('join',{code:access_code,surname:'Time Learner',password:'Grape Mountain Pencil',agreed:true,strict_ack:true});
  assert.equal(joined.status,200);const learner=joined.body,q=(await sit(learner)).body.questions[0].id;
  const lock=await post('lock-exam',{s:learner.submission_id,t:learner.token,reason:'window-unfocused',answers:{[q]:'a'}});assert.equal(lock.body.applied,true);
  const shortened=await post('update',{id,end_time:iso(-120000)},teacher);assert.equal(shortened.status,200);
  const done=(await call('results',{token:teacher,query:{id}})).body.submissions[0];
  assert.equal(done.status,'auto_submitted');assert.equal(done.total_mark,1);assert.equal(done.integrity_incidents,1);
  assert.equal((await post('unlock-exam',{id,submission_id:learner.submission_id,expected_lock:lock.body.integrity_locked_at},teacher)).status,409);
});

test('supervised exam records blocked paste attempts without modifying typed answers; normal homework does not collect attempts',async()=>{
  const teacher=await signup('paste-example-owner@example.test');
  const template={title:'Paste count',results_release:'teacher',start_time:iso(-60000),end_time:iso(600000),questions:[{question_number:'1',question_type:'short',marks_available:1,expected_answer:'a'}]};
  for(const strict of [true,false]){
    const c=await post('create',{...template,type:strict?'exam':'homework',exam_mode:strict},teacher);
    const {id,access_code}=c.body.assessment;
    const learner=(await post('join',{code:access_code,name:strict?'Example exam':'Example homework',agreed:true})).body;
    const q=(await sit(learner)).body.questions[0].id;
    await post('save',{s:learner.submission_id,t:learner.token,paste_attempts:3,answers:{[q]:'a'}});
    await post('save',{s:learner.submission_id,t:learner.token,paste_attempts:1,answers:{}});
    const result=(await sit(learner)).body;
    assert.equal(result.answers[q],'a');assert.equal(result.submission.paste_attempts,strict?3:0);
    const r=(await call('results',{token:teacher,query:{id}})).body.submissions[0];
    assert.equal(r.paste_attempts||0,strict?3:0);
  }
});


test('candidate start validation explains each blocker and allows a memorable eight-character word',()=>{
  const valid={surname:'Taylor',password:'bluepond',passwordConfirmation:'bluepond',agreed:true};
  assert.equal(learnerPasswordError(valid.password,valid.surname),'');
  assert.match(learnerStartError({...valid,surname:''}),/surname/i);
  assert.match(learnerStartError({...valid,audienceMode:'names'}),/first name/i);
  assert.match(learnerStartError({...valid,audienceMode:'identifiers'}),/student ID/i);
  assert.match(learnerStartError({...valid,password:'pond',passwordConfirmation:'pond'}),/at least 8/i);
  assert.match(learnerStartError({...valid,password:'password',passwordConfirmation:'password'}),/harder to guess/i);
  assert.match(learnerStartError({...valid,passwordConfirmation:'different'}),/do not match/i);
  assert.match(learnerStartError({...valid,strictExam:true}),/strict exam warning/i);
  assert.match(learnerStartError({...valid,agreed:false}),/accept the assessment terms/i);
  assert.equal(learnerStartError(valid),'');
  assert.equal(learnerStartError({...valid,strictExam:true,strictAck:true,audienceMode:'identifiers',identifier:'A1'}),'');
});
