import {test} from 'node:test';
import assert from 'node:assert/strict';
import {markAnswer,aiMarkPatch,questionGuidance,conciseQuestionFeedback,teacherPerspective,developmentSummary,feedbackNarrative} from '../src/assessment-centre/marking.js';
import {grade} from '../api/_lib/schemeGrader.js';

const q={id:'q',question_number:'2(b)',marks_available:3,question_type:'extended',expected_answer:'PRIVATE ANSWER KEY'};
const suggestion={mark:1,confidence:'high',review_reason:'',evidence:'PRIVATE TEACHER EVIDENCE',feedback:'You identified the trend.',strength:'You correctly identified the trend.',improvement:'Your graph is missing the direction of change and the axis unit.',next_step:'Explain the direction of change and label the vertical axis with its required unit.',topic:'Graph interpretation'};
const a={question_id:q.id,student_answer:'Increasing',...aiMarkPatch(q,{student_answer:'Increasing'},suggestion)};

test('confirmed partial feedback specifies missing marks and the concrete next steps in both views',()=>{
  const learner=questionGuidance(q,a);
  assert.equal(learner.lost,2);
  assert.equal(learner.feedback,suggestion.feedback);
  assert.equal(learner.improvement,suggestion.improvement);
  assert.equal(learner.next_step,suggestion.next_step);
  const teacher=questionGuidance(q,a,{audience:'teacher'});
  assert.match(teacher.feedback,/^The learner identified/);
  assert.match(teacher.strength,/^The learner correctly identified/);
  assert.match(teacher.improvement,/The learner’s graph/);
  assert.match(teacher.next_step,/The learner should explain/);
  for(const g of [learner,teacher]){
    assert.doesNotMatch(JSON.stringify(g),/PRIVATE ANSWER KEY|PRIVATE TEACHER EVIDENCE/);
  }
});
test('no unconfirmed, out-of-range, or superseded AI guidance reaches learners',()=>{
  assert.equal(questionGuidance(q,{...a,flag_status:'amber'}),null);
  assert.equal(questionGuidance(q,{...a,suggested_mark:4}),null);
  const full=questionGuidance(q,{...a,teacher_reviewed:true,final_mark:3});
  assert.equal(full.lost,0);
  assert.equal(full.improvement,null);
  assert.equal(full.next_step,null);
  assert.doesNotMatch(JSON.stringify(full),/missing the direction/);
  const revised=questionGuidance(q,{...a,teacher_reviewed:true,final_mark:2,teacher_note:'Link the evidence to the claim.'});
  assert.equal(revised.lost,1);
  assert.equal(revised.improvement,'Link the evidence to the claim.');
  assert.doesNotMatch(JSON.stringify(revised),/missing the direction/);
});
test('manual or rule-only gaps are transparent and do not invent missing criteria',()=>{
  const scan=questionGuidance(q,{student_answer:'',flag_status:'green',teacher_reviewed:true,final_mark:1},{scanned:true});
  assert.doesNotMatch(scan.improvement,/No answer was recorded/i);
  assert.match(scan.improvement,/has not been recorded/);
  const wrong=questionGuidance({...q,question_type:'numerical'},{student_answer:'3',flag_status:'red',suggested_mark:0});
  assert.match(wrong.improvement,/final value did not match/);
  assert.match(wrong.next_step,/show each step/);
});
test('same evidence produces natural third-person teacher and second-person learner narrative',()=>{
  const summary=developmentSummary([q],[a]);
  const student=feedbackNarrative(summary,'Jamie Learner');
  assert.match(student,/^Jamie, .*you/i);
  assert.match(student,/your graph is missing/i);
  const teacher=feedbackNarrative(summary,'Jamie Learner','teacher');
  assert.match(teacher,/^The learner /);
  assert.doesNotMatch(teacher,/\b(?:you|your)\b/i);
  assert.match(teacher,/the learner should explain/i);
  assert.ok(student.split(/\s+/).length<65);
  assert.equal(teacherPerspective('You have demonstrated a clear method. Check your units.'),'The learner has demonstrated a clear method. The learner should check the learner’s units.');
  assert.equal(teacherPerspective('You wrote "you are correct".'),'The learner wrote "you are correct".');
});
test('marking request explicitly asks for concrete missing criteria without a full answer key',async()=>{
  let instructions;
  const request=async(_url,{body})=>{
    instructions=JSON.parse(body).instructions;
    return {ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({results:[{label:q.question_number,...suggestion}]})}]}]})};
  };
  const out=await grade({paper:{name:'paper.pdf',bytes:Buffer.from('synthetic')},scheme:{name:'scheme.pdf',bytes:Buffer.from('synthetic')},questions:[q],answers:[a],key:'test',request});
  assert.match(instructions,/for every question with a defensible mark below its maximum/i);
  assert.match(instructions,/additional or corrected evidence/);
  assert.match(instructions,/without revealing the entire answer key/);
  assert.equal(out[0].improvement,suggestion.improvement);
});

test('released rule-marked feedback identifies the exact missing option, numerical value or criterion',()=>{
  const make=(q,student_answer)=>({student_answer,...markAnswer(q,student_answer)});
  let q={id:'rule',question_number:'1',question_type:'mcq',marks_available:1,expected_answer:'B'};
  const m=make(q,'A');
  assert.match(questionGuidance(q,m).improvement,/select option B/);
  q={...q,question_type:'numerical',marks_available:2,expected_answer:'42',tolerance:.2};
  assert.match(questionGuidance(q,make(q,'40')).improvement,/calculate 42/);
  q={...q,question_type:'short',marks_available:2,expected_answer:'chlorophyll; sunlight'};
  assert.match(questionGuidance(q,make(q,'')).improvement,/chlorophyll; sunlight/);
});


test('concise result feedback uses current awarded marks and the exact question correction, never a pending suggestion',()=>{
 const q={id:'q',question_number:'1',question_type:'mcq',marks_available:1,expected_answer:'Correct answer: aerobic respiration.'};
 const wrong={student_answer:'photosynthesis',flag_status:'red',suggested_mark:0,teacher_reviewed:false};
 assert.equal(conciseQuestionFeedback(questionGuidance(q,wrong,{scanned:true})).text,'Incorrect. Correct answer: aerobic respiration.');
 const right={...wrong,teacher_reviewed:true,final_mark:1};
 assert.equal(conciseQuestionFeedback(questionGuidance(q,right,{scanned:true})).text,'Correct.');
 assert.equal(conciseQuestionFeedback(questionGuidance(q,{...wrong,flag_status:'amber'})),null);
 const multi={...q,question_type:'extended',marks_available:3,expected_answer:'Mention x, y and z.'};
 const partial={student_answer:'x',...aiMarkPatch(multi,{student_answer:'x'},{...suggestion,mark:1,improvement:'Include y and z.'})};
 assert.equal(conciseQuestionFeedback(questionGuidance(multi,partial)).text,'Partly correct. To gain 2 more marks: Include y and z.');
});
