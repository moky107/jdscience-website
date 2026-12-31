import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {generateTopicAssessment} from '../api/_lib/worksheetGenerator.js';
import {choiceOptions} from '../src/assessment-centre/questionParts.js';
import {markAnswer,questionGuidance,conciseQuestionFeedback} from '../src/assessment-centre/marking.js';
const provider={key:'test-only',gateway:false};
const base={assessment_type:'homework',question_style:'mixed',difficulty:'standard',subject:'Chemistry',topic:'Atomic structure, bonding',qualification:'GCSE',exam_board:'AQA',count:4};
const mk=(question,question_type,answer,extra={})=>({question,question_type,answer,marks:1,options:[],correct_option:null,numeric_answer:null,tolerance:null,...extra});
const fixtures=[
 mk('A student studies an electron. What is its charge?','mcq','Negative.',{options:['Positive','Negative','Neutral','Variable'],correct_option:'B'}),
 mk('Calculate the mass number of an atom with 6 protons and 7 neutrons. Give a whole number.','numerical','13',{numeric_answer:13,tolerance:0}),
 mk('Name the particle in the nucleus with no charge.','short','Neutron'),
 mk('Explain why an atom is neutral.','extended','Equal numbers of protons and electrons (1); opposite charges cancel (1).',{marks:2}),
];
function stub(rows=fixtures,sources=['https://www.aqa.org.uk/specifications/chemistry']){
 const calls=[];
 const request=async(url,opt)=>{
   if(!opt.body)return new Response('Unavailable',{status:404});
   const b=JSON.parse(opt.body);calls.push(b);
   if(b.tools)return {ok:true,json:async()=>({status:'completed',output:[{type:'web_search_call',action:{sources:sources.map(url=>({url}))}},{content:[{type:'output_text',text:'Official scope includes atoms and bonding.'}]}]})};
   return {ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({title:'Atomic structure assessment',source_summary:'Official scope',source_sufficient:true,questions:rows})}]}]})};
 };
 return {request,calls};
}
test('all four no-upload assessment types share curriculum research and typed drafts suitable for marking',async()=>{
 for(const assessment_type of ['homework','end_of_topic','afl','plenary']){
   const {request,calls}=stub(),d=await generateTopicAssessment({...base,assessment_type},provider,request);
   assert.equal(d.questions.length,4);assert.equal(d.total_marks,5);assert.equal(d.sources.length,1);
   assert.equal(calls[1].text.format.name,'topic_assessment');
   assert.match(calls[1].input[0].content[0].text,new RegExp('"assessment_type":"'+assessment_type+'"'));
   assert.equal(d.questions[0].expected_answer,'B');assert.equal(choiceOptions(d.questions[0].prompt).length,4);
   assert.match(d.questions[0].prompt,/^A student/);
   assert.equal(markAnswer(d.questions[0],'B').suggested_mark,1);
   assert.match(conciseQuestionFeedback(questionGuidance(d.questions[0],{...markAnswer(d.questions[0],'A'),student_answer:'A'})).text,/B\. Negative/);
   assert.equal(markAnswer(d.questions[1],'13').suggested_mark,1);assert.equal(d.questions[1].tolerance,0);
   assert.equal(d.questions[3].marks_available,2);
 }
});
test('individual question styles including a single-question plenary, validated count, options and official source',async()=>{
 for(const q of fixtures){
   const {request}=stub([q]);const d=await generateTopicAssessment({...base,count:1,question_style:q.question_type,assessment_type:'plenary',difficulty:'higher'},provider,request);
   assert.equal(d.questions[0].question_type,q.question_type);
 }
 await assert.rejects(generateTopicAssessment({...base,assessment_type:'exam'},provider,stub().request),/Choose homework/);
 await assert.rejects(generateTopicAssessment({...base,count:0},provider,stub().request),/between 1 and 20/);
 await assert.rejects(generateTopicAssessment({...base,count:1,question_style:'mcq'},provider,stub([fixtures[1]]).request),/selected type/);
 await assert.rejects(generateTopicAssessment({...base,count:1,question_style:'mcq'},provider,stub([{...fixtures[0],options:['One','One','Three','Four']}]).request),/incomplete/);
 await assert.rejects(generateTopicAssessment(base,provider,stub(fixtures,['https://example.com/fake']).request),/No applicable official specification/);
});
test('authenticated teacher generates, edits and publishes a no-paper assessment with learner-only question text',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'topic-api-')),old={key:process.env.OPENAI_API_KEY,store:process.env.ASSESSMENT_CENTRE_STORE,dir:process.env.ASSESSMENT_CENTRE_LOCAL_DIR,fetch:globalThis.fetch};
 process.env.OPENAI_API_KEY='synthetic';process.env.ASSESSMENT_CENTRE_STORE='local';process.env.ASSESSMENT_CENTRE_LOCAL_DIR=dir;
 try{
 const {default:handler}=await import('../api/_lib/assessmentCentre.js');
 async function call(action,body,token,query={},method='POST'){
   const req={method,query:{action,...query},body,headers:token?{authorization:'Bearer '+token}:{}};
   const res={statusCode:0,setHeader(){},end(raw){this.raw=raw;}};
   await handler(req,res);return {status:res.statusCode,data:JSON.parse(res.raw)};
 }
 globalThis.fetch=stub().request;
 assert.equal((await call('generate-assessment',base)).status,401);
 const signed=await call('signup',{email:'topic-fixture@example.invalid',name:'Synthetic Teacher',password:'longpassword-123'});
 assert.equal(signed.status,200);const t=signed.data.token;
 const generated=await call('generate-assessment',base,t);assert.equal(generated.status,200,JSON.stringify(generated.data));
 const rows=generated.data.questions;rows[2].prompt='Name the uncharged subatomic particle.';
 const created=await call('create',{type:'homework',title:generated.data.title,subject:base.subject,qualification:base.qualification,exam_board:base.exam_board,start_time:new Date(Date.now()-1000).toISOString(),end_time:new Date(Date.now()+3600000).toISOString(),results_release:'teacher',questions:rows},t);
 assert.equal(created.status,200,JSON.stringify(created.data));assert.ok(!created.data.assessment.paper_url);assert.equal(created.data.questions[2].prompt,rows[2].prompt);
 const joined=await call('join',{code:created.data.assessment.access_code,name:'Synthetic Learner',agreed:true});
 assert.equal(joined.status,200,JSON.stringify(joined.data));
 const state=await call('sit',null,joined.data.token,{s:joined.data.submission_id},'GET');
 assert.equal(state.status,200,JSON.stringify(state.data));const qs=state.data.questions;assert.equal(qs.length,4);assert.ok(qs.every(q=>!('expected_answer' in q)));assert.equal(choiceOptions(qs[0].prompt).length,4);
 const answers=Object.fromEntries(qs.map((q,i)=>[q.id,['B','13','Neutron','Equal protons and electrons'][i]]));
 const sub=await call('submit',{s:joined.data.submission_id,t:joined.data.token,answers});
 assert.equal(sub.status,200,JSON.stringify(sub.data));const res=await call('results',null,t,{id:created.data.assessment.id},'GET');
 assert.equal(res.status,200);assert.equal(res.data.submissions[0].answers.find(a=>a.question_id===qs[0].id).suggested_mark,1);
 }finally{globalThis.fetch=old.fetch;for(const [k,v] of [['OPENAI_API_KEY',old.key],['ASSESSMENT_CENTRE_STORE',old.store],['ASSESSMENT_CENTRE_LOCAL_DIR',old.dir]]){if(v===undefined)delete process.env[k];else process.env[k]=v;}fs.rmSync(dir,{recursive:true,force:true});}
});

test('twenty higher Biology MCQs: smaller batches recover missing, duplicate and invalid items without discarding valid questions',async()=>{
 const calls=[];const response=result=>({ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(result)}]}]})});
 const request=async(url,opt)=>{
   if(!opt.body)return new Response('Unavailable',{status:404});
   const b=JSON.parse(opt.body);
   if(b.tools)return {ok:true,json:async()=>({status:'completed',output:[{type:'web_search_call',action:{sources:[{url:'https://www.aqa.org.uk/specifications/biology'}]}},{content:[{type:'output_text',text:'Official scope: homeostasis and cell biology.'}]}]})};
   const x=JSON.parse(b.input[0].content[0].text);calls.push(x);
   assert.equal(x.total_requested,20);assert.equal(x.difficulty,'higher');assert.equal(x.question_style,'mcq');assert.ok(x.count<=6);
   const n=x.existing_questions.length,rows=Array.from({length:x.count},(_,i)=>mk('Scenario '+x.batch_index+'-'+n+'-'+i+' about '+x.batch_focus+'?', 'mcq','Negative',{options:['Positive','Negative','Neutral','Variable'],correct_option:'B'}));
   if(!n&&x.batch_index===1)rows.pop();
   if(!n&&x.batch_index===2)rows[0]={...rows[0],answer:''};
   if(!n&&x.batch_index===3)rows[0]={...rows[0],question:'Scenario 1-0-0 about Homeostasis?'};
   if(!n&&x.batch_index===4)rows[0]={...rows[0],correct_option:'F'};
   return response({title:'Biology homework',source_summary:'Official scope',source_sufficient:true,questions:rows});
 };
 const input={...base,subject:'Biology',topic:'Homeostasis, Cell biology',count:20,question_style:'mcq',difficulty:'higher'};
 const d=await generateTopicAssessment(input,provider,request);
 assert.equal(d.questions.length,20);assert.equal(d.total_marks,20);assert.equal(new Set(d.questions.map(q=>q.prompt)).size,20);
 assert.ok(d.questions.every(q=>q.expected_answer==='B'&&choiceOptions(q.prompt).length===4));
 assert.equal(d.questions.filter(q=>q.prompt.includes('Homeostasis')).length,10);
 assert.equal(d.questions.filter(q=>q.prompt.includes('Cell biology')).length,10);
 assert.equal(calls.length,8);assert.ok(calls.slice(4).every(c=>c.count===1&&c.existing_questions.length===16));
});
test('long draft never publishes a partial or invalid question collection after bounded repair',async()=>{
 const {request}=stub([]);
 await assert.rejects(generateTopicAssessment({...base,count:20,question_style:'mcq'},provider,request),/Could not generate all 20 questions/);
});
