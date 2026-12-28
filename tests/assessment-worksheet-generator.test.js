import test from 'node:test';
import assert from 'node:assert/strict';
import {generateWorksheet,validateWorksheet} from '../api/_lib/worksheetGenerator.js';
import {draftDocuments,draftQuestions} from '../src/assessment-centre/worksheetDraft.js';
const question={prompt:'Which gas is released?\nA. Oxygen\nB. Nitrogen\nC. Hydrogen\nD. Helium',question_type:'mcq',marks_available:1,expected_answer:'A',tolerance:0,model_answer:'Oxygen is released.',criteria:[{point:'Select A',marks:1}]};
const original={title:'Synthetic biology',instructions:'Choose one answer.',questions:[question]};
test('generated worksheet validates exact count, question types and allocated marks',()=>{
 const draft=validateWorksheet(original,1,['mcq']);
 assert.equal(draft.questions[0].question_number,'1');
 assert.throws(()=>validateWorksheet(original,2,['mcq']));
 assert.throws(()=>validateWorksheet(original,1,['short']));
 assert.throws(()=>validateWorksheet({...original,questions:[{...question,criteria:[{point:'Invalid',marks:2}]}]},1,['mcq']));
 assert.throws(()=>validateWorksheet({...original,questions:[{...question,expected_answer:'Z'}]},1,['mcq']));
});
test('student copy excludes answer fields and teacher PDF includes criterion and model answer',()=>{
 const draft=validateWorksheet(original,1,['mcq']);
 const {student,teacher}=draftDocuments(draft);
 assert.doesNotMatch(JSON.stringify(student),/Oxygen is released|Select A|Expected response/);
 assert.match(JSON.stringify(teacher),/Oxygen is released|Select A/);
 assert.match(JSON.stringify(teacher.header),/TEACHER MARK SCHEME/);
 const converted=draftQuestions(draft);
 assert.equal(converted[0].expected_answer,'A');
 assert.equal(converted[0].marks_available,1);
 assert.equal(converted[0].question_type,'mcq');
});
test('generator uses structured provider and validates the result',async()=>{
 const request=async(url,opt)=>{
  const body=JSON.parse(opt.body);assert.equal(body.store,false);
  assert.match(body.instructions,/original British English/);
  return {ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(original)}]}]})};
 };
 const draft=await generateWorksheet({source:'A synthetic lesson on gases released during photosynthesis and respiration.',qualification:'GCSE',subject:'Biology',count:1,types:['mcq'],difficulty:'mixed',key:'mock',request});
 assert.equal(draft.questions[0].expected_answer,'A');
});
