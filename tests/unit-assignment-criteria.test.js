import test from 'node:test';
import assert from 'node:assert/strict';
import {develop} from '../api/_lib/schemeGrader.js';
import {assignmentAnnotationRows} from '../src/assessment-centre/annotatedWork.js';

const file={name:'synthetic.pdf',bytes:Buffer.from('%PDF-synthetic')};
const row=(code,requirement,status,location)=>({
  code,requirement,status,location,reason:'You supplied the evidence described here.',annotation:code+': review the recorded evidence.',nextStep:'Review the published criterion independently.'
});
const report=(criteria,extra={})=>({readable:true,criteria,summary:'You have demonstrated a strength, with further work subject to assessor review.',grade:'No overall grade specified',gradeBasis:'Not supplied',...extra});
const generate=(data,options={})=>develop({
  brief:file,criteria:file,work:file,instructions:'Synthetic assignment; no real learner records',key:'test',...options,
  request:async(_url,opts)=>{
    const body=JSON.parse(opts.body);
    assert.equal(body.text.format.name,'unit_assignment_feedback');
    assert.match(body.input[0].content[0].text,new RegExp(options.subject||'Subject:'));
    assert.match(body.instructions,options.stage==='formative'?/formative practice/:/formal assessment or resubmission/);
    assert.equal(body.store,false);
    return {ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(data)}]}]})};
  }
});

for(const [subject,qualification,code,requirement] of [
  ['Applied Science','BTEC Level 3','B.P3','Describe lymphatic organs'],
  ['English','Level 2','AC 1.1','Explain the use of persuasive language'],
  ['Health and Social Care','BTEC Level 3','M2','Analyse approaches to person-centred care'],
  ['Business','OCN Level 2','2.4','Compare business structures'],
  ['Digital','T Level','PO 2','Evaluate a technical solution']
]){
  test(subject+' retains the supplied criterion identifier and evidence',async()=>{
    const result=await generate(report([row(code,requirement,'Achieved','Page 1: synthetic evidence')]),{subject,qualification});
    assert.ok(result.includes(code+' — '+requirement));
    assert.ok(result.includes(code+': Achieved'));
    assert.match(result,/Teacher review required/);
    assert.doesNotMatch(result,/100%/);
  });
}
test('Review-required criteria appear before confirmed suggestions; no unsupported overall grade',async()=>{
  const result=await generate(report([row('P1','Describe','Achieved','Page 1'),row('M2','Explain','Review required','Location needs review')],{grade:'Distinction',gradeBasis:'Synthetic rubric page 1: all listed criteria must be met.'}));
  assert.ok(result.indexOf('M2 — Explain')<result.indexOf('P1 — Describe'));
  assert.match(result,/Overall qualification outcome \(assessor review\): Teacher review required/);
});
test('Formative mode is explicit; incomplete and contradictory feedback is rejected',async()=>{
  await assert.rejects(()=>generate(report([row('P1','Describe','Achieved','Not evidenced')])),/supporting evidence/);
  await assert.rejects(()=>generate(report([row('1.1','Describe','Achieved','Page 1'),row('1.1','Describe','Achieved','Page 2')])),/duplicated/);
  await assert.rejects(()=>generate(report([],{readable:false})),/insufficient evidence/);
  const result=await generate(report([row('AC 1.2','Compare','Partially achieved','Section: Methods')]),{stage:'formative'});
  assert.match(result,/Partially achieved/);
});
test('Annotation anchors retain criteria and never place unrecognised/out-of-range locations on a page',async()=>{
  const output=await generate(report([row('AC 1.1','Describe','Achieved','Page 2: evidence'),row('AC 1.2','Compare','Partially achieved','Section: Methods'),row('AC 1.3','Evaluate','Review required','Page 99')]));
  const rows=assignmentAnnotationRows(output,3);
  assert.equal(rows.length,3);
  assert.equal(rows.find(r=>r.criterion.startsWith('AC 1.1')).page,2);
  assert.equal(rows.find(r=>r.criterion.startsWith('AC 1.2')).page,null);
  assert.equal(rows.find(r=>r.criterion.startsWith('AC 1.3')).page,null);
});
