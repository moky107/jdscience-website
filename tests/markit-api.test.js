import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {PDFDocument} from 'pdf-lib';
import {randomUUID} from 'node:crypto';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'markit-api-'));
process.env.ASSESSMENT_CENTRE_STORE='local';process.env.ASSESSMENT_CENTRE_LOCAL_DIR=dir;
const {default:handler}=await import('../api/_lib/assessmentCentre.js');
const {getStore}=await import('../api/_lib/assessmentCentreStore.js');
const {reserveMarkitUse,markitEntitlement,settleMarkitUse}=await import('../api/_lib/markitQuota.js');
const pdf=await PDFDocument.create();pdf.addPage([595,842]);const scanBytes=Buffer.from(await pdf.save());
const env={key:process.env.OPENAI_API_KEY,premium:process.env.MARKIT_PREMIUM_TEACHER_IDS,cap:process.env.MARKIT_PREMIUM_MAX_SCRIPTS,fetch:globalThis.fetch};
async function call(action,{method='GET',body,token,query={},raw}={}){
  const req={method,query:{action,...query},headers:token?{authorization:'Bearer '+token}:{},body:raw??body};
  const res={statusCode:0,headers:{},setHeader(k,v){this.headers[k]=v;},end(v){this.raw=v;}};
  await handler(req,res);let data;try{data=JSON.parse(res.raw);}catch{data=res.raw;}
  return {status:res.statusCode,data};
}
async function ok(action,args){const r=await call(action,args);assert.equal(r.status,200,JSON.stringify(r.data));return r.data;}
const post=(action,token,body)=>call(action,{method:'POST',token,body});
const good=(action,token,body)=>ok(action,{method:'POST',token,body});
const teacher=async prefix=>good('signup',null,{email:prefix+'-'+randomUUID()+'@example.test',name:'Synthetic teacher',password:'longpassword'});
const upload=async(t,purpose='scan',name='scan.pdf')=>{
 const r=await ok('upload',{method:'POST',token:t,query:{name,type:'application/pdf',...(purpose?{purpose}:{})},raw:scanBytes});
 return {key:r.key,name,type:'application/pdf'};
};
const q={question_number:'1',prompt:'Explain the character’s choice using evidence from the text.',question_type:'extended',marks_available:2,expected_answer:'Award one mark for a clear claim and one for relevant textual evidence.'};
const base={title:'Private external practice',subject:'English Literature',qualification:'GCSE',exam_board:'AQA',task_context:'Review an anonymised essay response.',source_mode:'teacher',grade_mode:'marks',grade_boundaries:[{grade:'High',min:70},{grade:'Developing',min:0}],criteria_reviewed:true,consent:true,questions:[q]};
const make=async(t,extra={})=>good('markit-create',t,{...base,student_name:'Candidate '+randomUUID().slice(0,8),scan:await upload(t),...extra});
const result=(t,id)=>ok('results',{token:t,query:{id}});
const conf=t=>ok('markit-config',{token:t});
const list=t=>ok('markit-list',{token:t});
const aiResponse=results=>({ok:true,json:async()=>({status:'completed',model:'gpt-4.1',usage:{input_tokens:123,output_tokens:45},output:[{content:[{type:'output_text',text:JSON.stringify(results)}]}]})});
function fakeMark(_url,options){
 const payload=JSON.parse(options.body);
 assert.equal(payload.tools,undefined,'No web tool can receive student evidence.');
 assert.ok(payload.instructions.includes('not science by default'));
 assert.ok(!options.body.includes('Candidate '),'No separate learner reference sent to model.');
 const context=JSON.parse(payload.input[0].content.at(-1).text);
 return aiResponse({results:context.questions.map(q=>({label:q.label,mark:q.maximum,transcription:'Legible response with evidence',scan_page:1,confidence:'high',evidence:'A clear claim supported by relevant evidence.',feedback:'You linked the claim and evidence clearly.',review_reason:'',strength:'You used clear evidence.',improvement:null,next_step:null,topic:'Subject evidence'}))});
}

test('scan-first Markit jobs stay private; prepare is draft-only, high-confidence dual suggestions automatically marked; failed first batch releases quota and deletion never refunds consumed use',async()=>{
 const user=await teacher('markit-basic'),other=await teacher('markit-other'),t=user.token,otherT=other.token;
 process.env.OPENAI_API_KEY='synthetic-test-only';
 try{
  assert.equal((await call('markit-config')).status,401);
  assert.equal((await conf(t)).remaining,5);
  const scan=await upload(t);
  globalThis.fetch=async(_url,options)=>{
   const p=JSON.parse(options.body);assert.equal(p.tools,undefined);assert.ok(p.instructions.includes('never invent a mark allocation'));
   assert.ok(options.body.includes(scanBytes.toString('base64')));
   assert.ok(!options.body.includes('Candidate Secret'));
   return aiResponse({questions:[{label:'1',prompt:q.prompt,type:'extended',maximum:null,criteria:''}],guidance:'Teacher review required.'});
  };
  const prepared=await good('markit-prepare',t,{...base,scan,student_name:'Candidate Secret'});
  assert.equal(prepared.questions[0].marks_available,'');assert.equal(prepared.draft,true);assert.equal((await conf(t)).remaining,5);
  assert.equal((await post('markit-create',t,{...base,scan,student_name:'Candidate Secret',criteria_reviewed:false})).status,400);
  assert.equal((await post('markit-create',otherT,{...base,scan,student_name:'Candidate Secret'})).status,400);
  const job=await good('markit-create',t,{...base,scan,student_name:'Candidate Secret'});
  const id=job.assessment.id,sid=job.submission_id;
  assert.equal(job.assessment.workflow,'markit');assert.equal(job.assessment.access_code,undefined);assert.equal(job.submission_ids.length,1);
  assert.equal((await ok('list',{token:t})).assessments.length,0);
  assert.equal((await list(t)).assessments.length,1);
  assert.equal((await list(otherT)).assessments.length,0);
  assert.equal((await call('results',{token:otherT,query:{id}})).status,404);
  const store=await getStore(),[internal]=await store.db.select('assessments',{id});
  assert.equal((await call('lookup',{query:{code:internal.access_code}})).status,404);
  assert.equal((await post('join',null,{code:internal.access_code,name:'Synthetic requester',agreed:true})).status,404);
  assert.equal((await post('issue-learner-access',t,{id,submission_id:sid})).status,409);
  assert.equal((await post('release',t,{id,released:true})).status,409);
  assert.equal((await post('create-scanned-submission',t,{id,key:scan.key,student_name:'Bypass',consent:true})).status,409);
  let r=await result(t,id);
  assert.equal(r.assessment.access_code,undefined);assert.equal(r.submissions[0].grade,null);assert.equal(r.submissions[0].markit_draft,null);
  assert.equal(r.submissions[0].access_token_hash,undefined);
  globalThis.fetch=async()=>({ok:false,status:502});
  assert.equal((await post('suggest-marks',t,{id,submission_id:sid,consent:true})).status,502);
  assert.equal((await conf(t)).remaining,5,'Failed provider request releases unused reservation.');
  globalThis.fetch=fakeMark;
  await good('suggest-marks',t,{id,submission_id:sid,consent:true});
  r=await result(t,id);const s=r.submissions[0];
  assert.equal(s.markit_usage,'used');assert.equal(s.total_mark,2);assert.equal(s.grade,'High');
  assert.equal(s.markit_draft,null);
  assert.equal(s.answers[0].flag_status,'green');assert.equal(s.answers[0].suggested_mark,2);
  assert.match(s.answers[0].ai_reasoning,/"scan_page_verified":true/);
  assert.equal((await conf(t)).remaining,4);
  await good('suggest-marks',t,{id,submission_id:sid,consent:true});
  assert.equal((await conf(t)).remaining,4,'Same script does not consume again.');
  await good('mark',t,{answer_id:s.answers[0].id,decision:'accept'});
  r=await result(t,id);assert.equal(r.submissions[0].grade,'High');assert.equal(r.submissions[0].percentage,100);assert.equal(r.submissions[0].markit_draft,null);
  await good('delete',t,{id});assert.equal((await conf(t)).remaining,4,'Deleting consumed job does not restore free quota.');
 }finally{globalThis.fetch=env.fetch;}
});
test('five lifetime free reservations cannot be exceeded concurrently; failures release only unused slots and basic cannot spoof bulk access',async()=>{
 const user=await teacher('markit-quota'),t=user.token,store=await getStore();
 const scripts=await Promise.all([upload(t),upload(t)]);
 const rejected=await post('markit-create',t,{...base,plan:'premium',scripts:scripts.map((scan,i)=>({student_name:'P'+i,scan}))});
 assert.equal(rejected.status,403);assert.equal((await list(t)).assessments.length,0);
 const ids=Array.from({length:6},()=>randomUUID());
 const attempts=await Promise.allSettled(ids.map(id=>reserveMarkitUse(store,user.teacher,id)));
 assert.equal(attempts.filter(r=>r.status==='fulfilled').length,5);
 assert.equal(attempts.filter(r=>r.status==='rejected').length,1);
 assert.equal((await markitEntitlement(store,user.teacher)).remaining,0);
 const one=attempts.find(r=>r.status==='fulfilled').value;
 const retry=await reserveMarkitUse(store,user.teacher,one.submission_id);assert.equal(retry.slot,one.slot);
 await settleMarkitUse(store,user.teacher,one.submission_id);
 assert.equal((await conf(t)).remaining,1);
 const used=await reserveMarkitUse(store,user.teacher,randomUUID());
 assert.ok(used);assert.equal((await conf(t)).remaining,0);
 assert.equal((await post('markit-create',t,{...base,student_name:'Another',scan:scripts[0]})).status,403);
});
test('premium is server provisioned; partial batch invalidity rolls back; criterion outcome is manual and never a percentage grade',async()=>{
 const user=await teacher('markit-premium'),t=user.token;process.env.MARKIT_PREMIUM_TEACHER_IDS=user.teacher.id;process.env.MARKIT_PREMIUM_MAX_SCRIPTS='2';
 try{
  assert.equal((await conf(t)).maxScripts,2);
  const scans=await Promise.all([upload(t),upload(t),upload(t)]),scheme=await upload(t,null,'rubric.pdf');
  const batch={...base,subject:'Health and Social Care',qualification:'BTEC Level 3',source_mode:'uploaded',mark_scheme:scheme,grade_mode:'criteria',grade_boundaries:null,
   questions:[{...q,question_number:'P1',prompt:'Explain person-centred practice.',expected_answer:'Reviewed criterion P1'}],scripts:scans.slice(0,2).map((scan,i)=>({student_name:'Ref '+i,scan}))};
  assert.equal((await post('markit-create',t,{...batch,scripts:scans.map((scan,i)=>({student_name:'Ref '+i,scan}))})).status,403);
  assert.equal((await post('markit-create',t,{...batch,scripts:[batch.scripts[0],{student_name:'Invalid',scan:{key:'wrong'}}]})).status,400);
  assert.equal((await list(t)).assessments.length,0);
  const job=await good('markit-create',t,batch),id=job.assessment.id,sid=job.submission_ids[0];assert.equal(job.submission_ids.length,2);
  globalThis.fetch=fakeMark;await good('suggest-marks',t,{id,submission_id:sid,consent:true});
  let r=await result(t,id),s=r.submissions.find(x=>x.id===sid);
  assert.equal(s.markit_draft,null);assert.equal(s.grade,null);assert.equal(s.percentage,null);assert.equal(s.markit_usage,null);
  assert.equal(s.total_mark,2);
  await good('mark',t,{answer_id:s.answers[0].id,decision:'accept'});
  r=await result(t,id);s=r.submissions.find(x=>x.id===sid);assert.equal(s.grade,null);assert.equal(s.percentage,null);
  await good('markit-grade',t,{id,submission_id:sid,grade:'P1 achieved',confirm:true});
  r=await result(t,id);s=r.submissions.find(x=>x.id===sid);assert.equal(s.grade,'P1 achieved');assert.equal(s.percentage,null);assert.equal(r.stats.average_percentage,null);
  await good('mark',t,{answer_id:s.answers[0].id,decision:'reset'});
  assert.equal((await result(t,id)).submissions.find(x=>x.id===sid).grade,null);
  await good('delete',t,{id});
 }finally{globalThis.fetch=env.fetch;delete process.env.MARKIT_PREMIUM_TEACHER_IDS;delete process.env.MARKIT_PREMIUM_MAX_SCRIPTS;}
});

test('online reference research passes only teacher-approved task metadata and binds verification to teacher and original reviewed prompt',async()=>{
 const user=await teacher('markit-online'),t=user.token,other=await teacher('markit-online-other');
 const source='https://www.aqa.org.uk/subjects/history/specification';let web=0,draft=0;
 globalThis.fetch=async(url,options)=>{
  if(!String(url).includes('api.openai.com'))return {ok:false,status:404};
  const p=JSON.parse(options.body);
  if(p.tools){
   web++;assert.ok(!options.body.includes(q.prompt));assert.ok(!options.body.includes('SECRET LEARNER ANSWER'));assert.ok(!options.body.includes(scanBytes.toString('base64')));
   return {ok:true,json:async()=>({status:'completed',output:[{type:'web_search_call',action:{sources:[{url:source}]}},{content:[{type:'output_text',text:'Verified history curriculum.'}]}]})};
  }
  draft++;assert.equal(p.tools,undefined);assert.ok(!options.body.includes('SECRET LEARNER ANSWER'));assert.ok(!options.body.includes(scanBytes.toString('base64')));
  return aiResponse({source_sufficient:true,questions:[{label:'1',maximum:2,supported:true,scoring:'points',criteria:[{min:0,max:2,description:'A relevant historical evidence point and explanation.'}],source_urls:[source]}]});
 };
 try{
  const reviewed={...base,subject:'History',source_mode:'online',questions:[{...q,expected_answer:'SECRET LEARNER ANSWER'}],question_text_confirmed:true};
  assert.equal((await post('markit-research',t,{...reviewed,question_text_confirmed:false})).status,400);
  const response=await good('markit-research',t,{...reviewed,scan:await upload(t),student_name:'SECRET LEARNER NAME'});
  assert.equal(web,1);assert.equal(draft,1);assert.ok(response.reference_token);assert.ok(response.sources.includes(source));assert.ok(response.draft);
  const body={...reviewed,questions:[{...q,expected_answer:'Teacher-reviewed historical criterion'}],criteria_text:response.criteria,reference_token:response.reference_token,student_name:'Candidate',scan:await upload(t)};
  assert.equal((await post('markit-create',t,{...body,questions:[{...q,prompt:'Changed question wording'}]})).status,400);
  assert.equal((await post('markit-create',other.token,{...body,scan:await upload(other.token)})).status,400);
  const created=await good('markit-create',t,body);assert.equal(created.assessment.markit_metadata.sources[0],source);
  await good('delete',t,{id:created.assessment.id});
 }finally{globalThis.fetch=env.fetch;}
});

test('premium page identification reads an owned temporary PDF, returns ordered suggestions, removes temporary upload, and rejects basic/foreign input',async()=>{
 const a=await teacher('group-premium'),b=await teacher('group-other');
 const oldPremium=process.env.MARKIT_PREMIUM_TEACHER_IDS,oldKey=process.env.OPENAI_API_KEY;process.env.MARKIT_PREMIUM_TEACHER_IDS=a.teacher.id;process.env.OPENAI_API_KEY='synthetic-test-only';
 try{
  assert.equal((await post('markit-identify',b.token,{key:'x',consent:true})).status,403);
  const scan=await upload(a.token,'scan-group','batch.pdf');
  assert.match(scan.key,/assessments\/scan-groups\//);
  assert.equal((await post('markit-identify',a.token,{key:scan.key,consent:false})).status,400);
  assert.equal((await post('markit-identify',a.token,{key:'assessments/scan-groups/'+b.teacher.id+'/'+randomUUID()+'.pdf',consent:true})).status,400);
  globalThis.fetch=async(_url,options)=>{
   const payload=JSON.parse(options.body);assert.equal(payload.tools,undefined);assert.equal(payload.store,false);assert.equal(payload.text.format.name,'markit_script_boundaries');
   return aiResponse({pages:[{page:1,candidate_name:'Synthetic Learner',candidate_id:'001',starts_script:true,note:'ignored'}]});
  };
  const out=await good('markit-identify',a.token,{key:scan.key,consent:true});
  assert.deepEqual(out,{pages:[{page:1,candidate_name:'Synthetic Learner',candidate_id:'001',candidate_ref:'Synthetic Learner (001)',starts_script:true,note:''}],draft:true});
  const store=await getStore();assert.ok(!(await store.blobs.size(scan.key)));
  const second=await upload(a.token,'scan-group','bad.pdf');
  globalThis.fetch=async()=>aiResponse({pages:[]});
  assert.equal((await post('markit-identify',a.token,{key:second.key,consent:true})).status,422);
  assert.ok(!(await store.blobs.size(second.key)));
 }finally{if(oldPremium===undefined)delete process.env.MARKIT_PREMIUM_TEACHER_IDS;else process.env.MARKIT_PREMIUM_TEACHER_IDS=oldPremium;if(oldKey===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=oldKey;globalThis.fetch=env.fetch}
});

test('Markit raw official grade requires exact total; high-confidence automatic grade recalculates when a teacher changes a mark',async()=>{
 const user=await teacher('raw-grade'),t=user.token;
 const oldKey=process.env.OPENAI_API_KEY;process.env.OPENAI_API_KEY='synthetic-test-only';
 const grade_policy={mode:'published',confirmed:true,catalog_id:'AQA|GCSE|2018|June|8461|1H|Higher',year:2018,session:'June',specification:'8461',component:'1H',tier:'Higher'};
 const data={...base,subject:'Biology',qualification:'GCSE',exam_board:'AQA',grade_boundaries:[],grade_policy,questions:[{...q,marks_available:100}],student_name:'Candidate X'};
 try{
   const scan=await upload(t);
   assert.equal((await post('markit-create',t,{...data,scan,questions:[{...q,marks_available:82}]})).status,400);
   const job=await good('markit-create',t,{...data,scan});
   globalThis.fetch=async(_url,options)=>{const payload=JSON.parse(options.body);const context=JSON.parse(payload.input[0].content.at(-1).text);return aiResponse({results:context.questions.map(q=>({label:q.label,mark:56,transcription:'Evidence',scan_page:1,confidence:'high',evidence:'Observed',feedback:'You gained 56 marks.',review_reason:'',strength:'You provided evidence.',improvement:'Explain further.',next_step:'Practise the topic.',topic:'Biology'}))});};
   await good('suggest-marks',t,{id:job.assessment.id,submission_id:job.submission_id,consent:true});
   let r=await result(t,job.assessment.id);assert.equal(r.markitGradeBasis.status,'verified');assert.equal(r.submissions[0].markit_draft,null);assert.equal(r.submissions[0].grade,'8');
   const ans=r.submissions[0].answers[0],payload={id:job.assessment.id,submission_id:job.submission_id,confirm:true,answers:[{id:ans.id,mark:ans.suggested_mark,updated_at:ans.updated_at}]};
   assert.equal((await post('markit-approve-agreed',t,{...payload,answers:[{...payload.answers[0],mark:55}]})).status,409);
   assert.equal((await post('markit-approve-agreed',t,payload)).status,409);r=await result(t,job.assessment.id);
   assert.equal(r.submissions[0].total_mark,56);assert.equal(r.submissions[0].grade,'8');
   assert.equal((await post('markit-grade',t,{id:job.assessment.id,submission_id:job.submission_id,grade:'9',confirm:true})).status,409);
   await good('mark',t,{answer_id:ans.id,decision:'set',mark:55,unlocked:true});r=await result(t,job.assessment.id);assert.equal(r.submissions[0].grade,'7');
 }finally{if(oldKey===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=oldKey;globalThis.fetch=env.fetch}
});

test('a single script draft suggests only a visibly identified candidate and rejects conflicting learner starts',async()=>{
 const user=await teacher('candidate-ref'),t=user.token;const oldKey=process.env.OPENAI_API_KEY;process.env.OPENAI_API_KEY='synthetic-test-only';
 try{
   const scan=await upload(t);
   const draft={questions:[{label:'1',prompt:'Question',type:'extended',maximum:2,criteria:'Two marks'}],guidance:'',paper_total:2,paper_identity:null,candidate_name:'Synthetic Learner',candidate_id:'C001',candidate_conflict:false};
   globalThis.fetch=async()=>aiResponse(draft);
   const out=await good('markit-prepare',t,{...base,scan});assert.equal(out.candidate_reference,'Synthetic Learner (C001)');assert.equal(out.candidate_name,'Synthetic Learner');assert.equal(out.candidate_id,'C001');
   globalThis.fetch=async()=>aiResponse({...draft,candidate_conflict:true});
   assert.equal((await post('markit-prepare',t,{...base,scan})).status,422);
 }finally{if(oldKey===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=oldKey;globalThis.fetch=env.fetch}
});


test('paper scan: correct prose MCQ and legible wrong answer are marked, genuine disagreement retains suggestion and only old flagged answers can be rechecked',async()=>{
 const user=await teacher('markit-review'),t=user.token,store=await getStore();
 const oldKey=process.env.OPENAI_API_KEY;process.env.OPENAI_API_KEY='synthetic-test-only';
 const questions=[
 {question_number:'1',prompt:'Identify the process in mitochondria.',question_type:'mcq',marks_available:1,expected_answer:'Correct answer: aerobic respiration.'},
 {question_number:'2',prompt:'State a cause of COPD.',question_type:'short',marks_available:1,expected_answer:'Smoking or pollutants.'},
 {question_number:'3',prompt:'Describe two cellular structures.',question_type:'extended',marks_available:2,expected_answer:'One mark each for two correct structures.'},
 {question_number:'4',prompt:'Identify a structure.',question_type:'short',marks_available:1,expected_answer:'Nucleoid.'}
 ];
 try{
  const job=await make(t,{questions});const id=job.assessment.id,sid=job.submission_id;
  let calls=0,labels=[];
  globalThis.fetch=async(_url,options)=>{
    const p=JSON.parse(options.body),v=p.model.includes('mini'),ctx=JSON.parse(p.input[0].content.at(-1).text);calls++;labels.push(ctx.questions.map(q=>q.label));
    return aiResponse({results:ctx.questions.map(q=>{
      const n=Number(q.label),mark=n===1?1:n===2?0:n===3?(v?2:1):0;
      const transcription=n===1?(v?'aerobic respiration.':'aerobic respiration'):n===2?'Weak blood cells':n===3?'Two structures': '';
      return {label:q.label,mark,transcription,scan_page:1,confidence:'high',evidence:'Observed answer',feedback:n===2?'Smoking is a common cause of COPD.':'You identified evidence.',review_reason:'',strength:null,improvement:n===2?'State smoking or long-term exposure to pollutants.':null,next_step:null,topic:'Biology'};
    })});
  };
  await good('suggest-marks',t,{id,submission_id:sid,consent:true});
  let r=await result(t,id),sub=r.submissions[0],by=Object.fromEntries(r.questions.map(q=>[q.question_number,sub.answers.find(a=>a.question_id===q.id)]));
  assert.equal(by['1'].flag_status,'green');assert.equal(by['1'].suggested_mark,1);
  assert.equal(by['2'].flag_status,'red');assert.equal(by['2'].suggested_mark,0);
  assert.equal(by['3'].flag_status,'amber');assert.equal(by['3'].suggested_mark,1);
  assert.equal(by['4'].flag_status,'amber');assert.equal(by['4'].suggested_mark,0);
  assert.equal(sub.flagged_count,2);assert.equal(sub.total_mark,null);assert.equal(sub.grade,null);
  // Simulate a legacy flagged answer. New flagged output is never automatically retried.
  const old=JSON.parse(by['3'].ai_reasoning.slice('AI_MARK_V1:'.length));delete old.review_version;
  await store.db.update('submission_answers',{id:by['3'].id},{ai_reasoning:'AI_MARK_V1:'+JSON.stringify(old),suggested_mark:null});
  await good('suggest-marks',t,{id,submission_id:sid,consent:true,retry_review:true});
  assert.deepEqual(labels.slice(-2),[['3'],['3']]);assert.equal(calls,4);
  await good('suggest-marks',t,{id,submission_id:sid,consent:true,retry_review:true});assert.equal(calls,4);
  r=await result(t,id);sub=r.submissions[0];by=Object.fromEntries(r.questions.map(q=>[q.question_number,sub.answers.find(a=>a.question_id===q.id)]));
  await good('mark',t,{answer_id:by['3'].id,decision:'accept'});
  await good('mark',t,{answer_id:by['4'].id,decision:'set',mark:1});
  r=await result(t,id);assert.equal(r.submissions[0].total_mark,3);assert.equal(r.submissions[0].flagged_count,0);assert.equal(r.submissions[0].percentage,60);assert.equal(r.submissions[0].grade,'Developing');
  await good('mark',t,{answer_id:by['3'].id,decision:'set',mark:2});
  r=await result(t,id);assert.equal(r.submissions[0].total_mark,4);assert.equal(r.submissions[0].grade,'High');
  assert.equal((await conf(t)).remaining,4);
  let changed=await post('markit-grade-policy',t,{id,grade_policy:{mode:'teacher',confirmed:true,maximum:6,thresholds:[{grade:'9',min:4},{grade:'U',min:0}],source_label:'Teacher mock',scope:'teacher'}});
  assert.equal(changed.status,400);
  await good('markit-grade-policy',t,{id,grade_policy:{mode:'teacher',confirmed:true,maximum:5,thresholds:[{grade:'9',min:4},{grade:'U',min:0}],source_label:'Teacher mock',scope:'teacher'}});
  r=await result(t,id);assert.equal(r.submissions[0].grade,'9');assert.equal(r.submissions[0].total_mark,4);
 }finally{if(oldKey===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=oldKey;globalThis.fetch=env.fetch}
});

test('provisional Markit total includes every evidence-backed suggested mark and teacher can confirm all in one action',async()=>{
 const user=await teacher('provisional-review'),other=await teacher('provisional-other'),t=user.token;
 const oldKey=process.env.OPENAI_API_KEY;process.env.OPENAI_API_KEY='synthetic-test-only';
 const questions=[
  {...q,question_number:'1',marks_available:2},
  {...q,question_number:'2(a)',question_type:'mcq',prompt:'Identify the process in mitochondria.',marks_available:1,expected_answer:'Award one mark for aerobic respiration.'},
  {...q,question_number:'2(b)',marks_available:3},
  {...q,question_number:'2(c)',marks_available:2},
  {...q,question_number:'3',marks_available:21},
  {...q,question_number:'4',marks_available:1},
 ];
 try{
  const job=await make(t,{questions}),id=job.assessment.id,sid=job.submission_id;
  globalThis.fetch=async(_url,options)=>{
   const p=JSON.parse(options.body),validator=p.model.includes('mini'),c=JSON.parse(p.input[0].content.at(-1).text);
   return aiResponse({results:c.questions.map(row=>{
    const label=row.label;
    let mark=2,transcription='Legible response',scan_page=1,confidence='high';
    if(label==='2(a)'){mark=1;transcription=validator?'A. aerobic respiration':'A aerobic respiration (cross in box)';}
    if(label==='2(b)'){mark=validator?1:2;transcription='Partially correct explanation';}
    if(label==='2(c)'){mark=validator?1:null;transcription=validator?'One legible marking point':'[unclear]';scan_page=validator?1:null;}
    if(label==='3'){mark=null;transcription='[missing page]';scan_page=null;}
    if(label==='4'){mark=0;transcription=validator?'Incorrect response, alternative wording':'Incorrect response';confidence='medium';}
    return {label,mark,transcription,scan_page,confidence,evidence:'Visible evidence',feedback:mark===1?'Correct.':'Check criteria.',review_reason:'',strength:null,improvement:null,next_step:null,topic:'Biology'};
   })});
  };
  await good('suggest-marks',t,{id,submission_id:sid,consent:true});
  let r=await result(t,id),s=r.submissions[0],by=Object.fromEntries(r.questions.map(q=>[q.question_number,s.answers.find(a=>a.question_id===q.id)]));
  assert.equal(by['2(a)'].flag_status,'green','Both high-confidence models agreed on the same explicit selected answer and mark.');
  assert.equal(by['2(b)'].suggested_mark,2);assert.equal(by['2(b)'].flag_status,'amber');
  assert.equal(by['2(c)'].suggested_mark,1);assert.equal(by['2(c)'].student_answer,'One legible marking point');
  assert.equal(by['3'].suggested_mark,null);assert.equal(by['4'].suggested_mark,0);
  assert.equal(s.total_mark,null);assert.equal(s.grade,null);assert.equal(s.markit_draft.status,'partial');
  assert.equal(s.markit_draft.total,6);assert.equal(s.markit_draft.percentage,20);assert.equal(s.markit_draft.marked_questions,5);assert.equal(s.markit_draft.grade,null);
  const candidates=['2(b)','2(c)','4'].map(n=>by[n]);
  const payload={id,submission_id:sid,confirm:true,answers:candidates.map(a=>({id:a.id,mark:a.suggested_mark,updated_at:a.updated_at}))};
  assert.equal((await post('approve-suggestions',other.token,payload)).status,404);
  assert.equal((await post('approve-suggestions',t,{...payload,confirm:false})).status,400);
  assert.equal((await post('approve-suggestions',t,{...payload,answers:[...payload.answers,{id:by['3'].id,mark:0,updated_at:by['3'].updated_at}]})).status,409);
  assert.equal((await post('approve-suggestions',t,{...payload,answers:payload.answers.map((a,i)=>i? a:{...a,mark:0})})).status,409);
  const approval=await good('approve-suggestions',t,payload);assert.equal(approval.approved,3);assert.equal(approval.remaining,1);
  r=await result(t,id);s=r.submissions[0];assert.equal(s.markit_draft.total,6);assert.equal(s.total_mark,null);assert.equal(s.grade,null);
  assert.equal((await post('approve-suggestions',t,payload)).status,409);
  await good('mark',t,{answer_id:by['3'].id,decision:'set',mark:15});
  r=await result(t,id);s=r.submissions[0];assert.equal(s.total_mark,21);assert.equal(s.percentage,70);assert.equal(s.grade,'High');assert.equal(s.flagged_count,0);
  await good('mark',t,{answer_id:by['2(b)'].id,decision:'set',mark:1});
  r=await result(t,id);s=r.submissions[0];assert.equal(s.total_mark,20);assert.equal(s.percentage,66.7);assert.equal(s.grade,'Developing');
 }finally{if(oldKey===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=oldKey;globalThis.fetch=env.fetch}
});

test('bulk suggestion confirmation also works in an online assessment without releasing results',async()=>{
 const u=await teacher('online-provisional'),t=u.token,store=await getStore();
 const now=Date.now(),job=await good('create',t,{type:'homework',title:'Synthetic homework',subject:'English',qualification:'GCSE',start_time:new Date(now-1000).toISOString(),end_time:new Date(now+3600000).toISOString(),results_release:'teacher',questions:[{...q,question_number:'1'},{...q,question_number:'2'}]});
 const a=job.assessment,j=await good('join',null,{code:a.access_code,name:'Synthetic Student',agreed:true});
 await good('submit',null,{s:j.submission_id,t:j.token,answers:Object.fromEntries(job.questions.map(q=>[q.id,'Synthetic response']))});
 const answers=await store.db.select('submission_answers',{submission_id:j.submission_id});
 await store.db.update('submission_answers',{id:answers[0].id},{suggested_mark:1,flag_status:'amber'});
 await store.db.update('submission_answers',{id:answers[1].id},{suggested_mark:2,flag_status:'green'});
 const r=await result(t,a.id),s=r.submissions[0],pending=s.answers.find(a=>a.flag_status==='amber');
 const payload={id:a.id,submission_id:s.id,confirm:true,answers:[{id:pending.id,mark:pending.suggested_mark,updated_at:pending.updated_at}]};
 const approved=await good('approve-suggestions',t,payload);
 assert.equal(approved.approved,1);assert.equal(approved.remaining,0);
 const after=await result(t,a.id);
 assert.equal(after.submissions[0].total_mark,3);assert.equal(after.assessment.results_released,false);
 assert.equal(after.submissions[0].answers.filter(a=>a.teacher_reviewed).length,1);
});

test('read actual name and ID from each owned script, correct existing private learner label without changing marks',async()=>{
 const user=await teacher('candidate-identity'),other=await teacher('candidate-identity-other'),t=user.token;
 const oldKey=process.env.OPENAI_API_KEY;process.env.OPENAI_API_KEY='synthetic-test-only';
 try{
  const scan=await upload(t),otherScan=await upload(other.token);
  let calls=0;
  globalThis.fetch=async(_url,options)=>{
    const p=JSON.parse(options.body);calls++;
    assert.equal(p.text.format.name,'markit_candidate_identity');
    assert.equal(p.tools,undefined);assert.equal(p.store,false);
    assert.ok(p.instructions.includes('AND candidate_id'));
    return aiResponse({candidate_name:'Synthetic Complete Name',candidate_id:'0007',candidate_conflict:false});
  };
  assert.equal((await post('markit-read-identity',t,{scan,consent:false})).status,400);
  assert.equal((await post('markit-read-identity',t,{scan:otherScan,consent:true})).status,400);
  assert.equal(calls,0);
  const found=await good('markit-read-identity',t,{scan,consent:true});
  assert.equal(found.candidate_reference,'Synthetic Complete Name (0007)');
  assert.equal(found.candidate_name,'Synthetic Complete Name');assert.equal(found.candidate_id,'0007');
  assert.equal((await conf(t)).remaining,5,'Identity reading does not consume a marking script');
  const job=await good('markit-create',t,{...base,scan,student_name:'0007'}),id=job.assessment.id,sid=job.submission_id;
  globalThis.fetch=fakeMark;await good('suggest-marks',t,{id,submission_id:sid,consent:true});
  const before=await result(t,id);
  globalThis.fetch=async()=>aiResponse({candidate_name:'Synthetic Complete Name',candidate_id:'0007',candidate_conflict:false});
  assert.equal((await post('markit-read-identity',other.token,{id,submission_id:sid,consent:true})).status,404);
  const draft=await good('markit-read-identity',t,{id,submission_id:sid,consent:true});
  assert.equal(draft.candidate_reference,found.candidate_reference);
  assert.equal((await result(t,id)).submissions[0].student_name,'0007','Reading never silently changes the record');
  const payload={id,submission_id:sid,student_name:draft.candidate_reference,expected_name:'0007',confirm:true};
  assert.equal((await post('markit-rename-learner',other.token,payload)).status,404);
  assert.equal((await post('markit-rename-learner',t,{...payload,expected_name:'stale'})).status,409);
  await good('markit-rename-learner',t,payload);
  const after=(await result(t,id)).submissions[0],prev=before.submissions[0];
  assert.equal(after.student_name,draft.candidate_reference);
  assert.equal(after.total_mark,prev.total_mark);assert.equal(after.grade,prev.grade);assert.deepEqual(after.answers,prev.answers);
  globalThis.fetch=async()=>aiResponse({candidate_name:null,candidate_id:null,candidate_conflict:false});
  assert.equal((await good('markit-read-identity',t,{id,submission_id:sid,consent:true})).candidate_reference,null);
  globalThis.fetch=async()=>aiResponse({candidate_name:'Synthetic Other',candidate_id:'0008',candidate_conflict:true});
  assert.equal((await post('markit-read-identity',t,{id,submission_id:sid,consent:true})).status,422);
  assert.equal((await result(t,id)).submissions[0].student_name,draft.candidate_reference);
 }finally{if(oldKey===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=oldKey;globalThis.fetch=env.fetch}
});


test('append additional scripts to a marked job without recreating criteria or touching former marks',async()=>{
 const u=await teacher('append-existing'),other=await teacher('append-other'),t=u.token;
 const oldKey=process.env.OPENAI_API_KEY;process.env.OPENAI_API_KEY='synthetic-test-only';
 try{
   const job=await make(t,{student_name:'Original learner'}),id=job.assessment.id,first=job.submission_id;
   globalThis.fetch=fakeMark;await good('suggest-marks',t,{id,submission_id:first,consent:true});
   const before=await result(t,id),original=before.submissions[0],newScan=await upload(t),third=await upload(t);
   assert.equal(original.total_mark,2);assert.equal(original.grade,'High');assert.equal((await conf(t)).remaining,4);
   const scripts=[{student_name:'New learner',scan:newScan}],payload={id,scripts,consent:true,same_assessment:true};
   assert.equal((await post('markit-append',other.token,payload)).status,404);
   assert.equal((await post('markit-append',t,{...payload,same_assessment:false})).status,400);
   assert.equal((await post('markit-append',t,{...payload,scripts:[...scripts,{student_name:'Third learner',scan:third}]})).status,403);
   assert.equal((await post('markit-append',t,{...payload,scripts:[{student_name:'Original learner',scan:newScan}]})).status,409);
   const append=await good('markit-append',t,payload);
   assert.equal(append.submission_ids.length,1);assert.deepEqual(append.new_submission_ids,append.submission_ids);assert.deepEqual(append.markable_submission_ids,append.submission_ids);
   const second=append.submission_ids[0];
   let after=await result(t,id);
   assert.equal(after.submissions.length,2);assert.deepEqual(after.questions,before.questions);
   assert.deepEqual(after.submissions.find(s=>s.id===first),original);
   assert.equal(after.submissions.find(s=>s.id===second).total_mark,null);
   assert.equal(after.submissions.find(s=>s.id===second).answers.length,before.questions.length);
   const retry=await good('markit-append',t,payload);
   assert.deepEqual(retry.submission_ids,[second]);assert.deepEqual(retry.new_submission_ids,[]);assert.deepEqual(retry.markable_submission_ids,[second]);
   assert.equal((await conf(t)).remaining,4);
   await good('suggest-marks',t,{id,submission_id:second,consent:true});
   after=await result(t,id);
   assert.equal(after.submissions.length,2);assert.deepEqual(after.questions,before.questions);assert.deepEqual(after.submissions.find(s=>s.id===first),original);
   assert.equal(after.submissions.find(s=>s.id===second).total_mark,2);assert.equal(after.submissions.find(s=>s.id===second).grade,'High');
   assert.equal((await conf(t)).remaining,3);
   assert.deepEqual((await good('markit-append',t,payload)).markable_submission_ids,[]);
   assert.equal((await list(t)).assessments.length,1);
 }finally{if(oldKey===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=oldKey;globalThis.fetch=env.fetch}
});

test('premium append validates entire batch atomically, preserves earlier marks, and keeps retries idempotent',async()=>{
 const u=await teacher('append-batch'),t=u.token,old=process.env.MARKIT_PREMIUM_TEACHER_IDS;
 process.env.MARKIT_PREMIUM_TEACHER_IDS=u.teacher.id;
 try{
   const job=await make(t,{student_name:'Existing'}),id=job.assessment.id;
   const first=await upload(t),second=await upload(t);
   const body={id,consent:true,same_assessment:true,scripts:[{student_name:'Additional A',scan:first},{student_name:'Additional B',scan:second}]};
   assert.equal((await post('markit-append',t,{...body,scripts:[body.scripts[0],{student_name:'Existing',scan:second}]})).status,409);
   assert.equal((await result(t,id)).submissions.length,1);
   const [a,b]=await Promise.all([post('markit-append',t,body),post('markit-append',t,body)]);
   assert.equal(a.status,200,JSON.stringify(a.data));assert.equal(b.status,200,JSON.stringify(b.data));
   assert.deepEqual(a.data.submission_ids,b.data.submission_ids);
   assert.equal(a.data.new_submission_ids.length+b.data.new_submission_ids.length,2);
   const out=await result(t,id);assert.equal(out.submissions.length,3);
   assert.ok(out.submissions.every(s=>s.answers.length===out.questions.length));
 }finally{if(old===undefined)delete process.env.MARKIT_PREMIUM_TEACHER_IDS;else process.env.MARKIT_PREMIUM_TEACHER_IDS=old}
});
