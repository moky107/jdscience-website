import test from 'node:test';
import assert from 'node:assert/strict';
import {markitEntitlement,parseMarkitBoundaries,reviewedMarkitQuestions,reviewedMarkitScripts,markitResearchPayload} from '../src/assessment-centre/markitUi.js';
const basic={plan:'basic',maxScripts:1,total:5,remaining:4};
const script=(ref,name,size=100,time=1)=>({student_name:ref,file:{name,size,lastModified:time}});
test('UI respects server-supplied quota without inventing premium allowance',()=>{
  assert.deepEqual(markitEntitlement(basic),{plan:'basic',remaining:4,maxScripts:1,total:5,batchEnabled:false});
  assert.equal(markitEntitlement({...basic,maxScripts:30}).maxScripts,1);
  assert.equal(markitEntitlement({...basic,remaining:0}).maxScripts,0);
  assert.equal(markitEntitlement({plan:'premium',maxScripts:40,remaining:null}).maxScripts,30);
  assert.equal(markitEntitlement({plan:'premium',maxScripts:10}).batchEnabled,true);
  assert.equal(markitEntitlement({plan:'unknown',maxScripts:30}),null);
  assert.equal(markitEntitlement(null),null);
});
test('basic single script and premium separate learner references; detect duplicate files and invalid formats',()=>{
  assert.equal(reviewedMarkitScripts([script('A','a.pdf')],markitEntitlement(basic))[0].student_name,'A');
  assert.throws(()=>reviewedMarkitScripts([script('A','a.pdf'),script('B','b.jpg')],markitEntitlement(basic)),/allowance/);
  const premium=markitEntitlement({plan:'premium',maxScripts:30});
  assert.equal(reviewedMarkitScripts([script('A','a.pdf'),script('B','b.jpg')],premium).length,2);
  assert.throws(()=>reviewedMarkitScripts([script('A','a.pdf'),script('a','b.jpg')],premium),/unique learner/);
  assert.throws(()=>reviewedMarkitScripts([script('A','a.pdf'),script('B','a.pdf')],premium),/same file/);
  assert.throws(()=>reviewedMarkitScripts([script('A','a.exe')],premium),/PDF or photo/);
  assert.throws(()=>reviewedMarkitScripts([script('A','a.pdf')],markitEntitlement({...basic,remaining:0})),/allowance/);
});
test('no default grade thresholds; teacher boundaries must include a 0% outcome and unique labels',()=>{
  assert.deepEqual(parseMarkitBoundaries(''),[]);
  assert.deepEqual(parseMarkitBoundaries('Pass: 40, Unclassified: 0, Merit: 55'),[{grade:'Merit',min:55},{grade:'Pass',min:40},{grade:'Unclassified',min:0}]);
  assert.throws(()=>parseMarkitBoundaries('Pass: 40'),/0%/);
  assert.throws(()=>parseMarkitBoundaries('Pass: 101, U: 0'),/between 0 and 100/);
  assert.throws(()=>parseMarkitBoundaries('Pass: 40, pass: 50, U: 0'),/unique/);
});
test('review question labels, maxima, and criteria before marking; web search payload excludes all learner files and answers',()=>{
  const question={question_number:'1',prompt:'Explain photosynthesis.',marks_available:'4',question_type:'extended',expected_answer:'Private transcribed response'};
  assert.equal(reviewedMarkitQuestions([question])[0].marks_available,4);
  assert.throws(()=>reviewedMarkitQuestions([question,{...question}]),/unique/);
  assert.throws(()=>reviewedMarkitQuestions([{...question,marks_available:2.5}],{online:true}),/available marks/);
  assert.throws(()=>reviewedMarkitQuestions([{...question,expected_answer:''}]),/criteria/);
  assert.equal(reviewedMarkitQuestions([{...question,expected_answer:''}],{criteriaRequired:false})[0].expected_answer,'');
  const payload=markitResearchPayload({subject:'Biology',qualification:'GCSE',exam_board:'AQA',task_context:'Practice task',student_name:'Private Learner',scan:{key:'secret-scan'},title:'Sensitive title'},[question]);
  assert.equal(payload.questions[0].expected_answer,'');
  assert.equal(payload.question_text_confirmed,true);
  assert.equal(payload.subject,'Biology');
  assert.ok(!JSON.stringify(payload).includes('Private'));
  assert.ok(!JSON.stringify(payload).includes('secret-scan'));
  assert.ok(!JSON.stringify(payload).includes('Sensitive'));
});
