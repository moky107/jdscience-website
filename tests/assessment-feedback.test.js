import { coaching, markAnswer } from '../src/assessment-centre/marking.js';
import test from 'node:test';
import assert from 'node:assert/strict';
function check(question_type,expected_answer,student_answer,closed=true,extra={}) {
  const q={question_type,expected_answer,marks_available:question_type==='extended'?6:1};
  return coaching(q,{student_answer,...markAnswer(q,student_answer),...extra},closed);
}
test('extended feedback identifies evidence and a next point',()=>{
 const s=check('extended','chlorophyll;light energy;glucose','Chlorophyll absorbs sunlight');
 for(const term of ['Provisional','chlorophyll','light energy','because']) assert.ok(s.includes(term),s);
});
test('withhold answer hints while open',()=>{
 assert.doesNotMatch(check('short','mitochondria','cells',false),/mitochondria/);
 assert.doesNotMatch(check('numerical','120','12',false),/120/);
 assert.doesNotMatch(check('mcq','B','A',false),/option was B/);
});
test('calculation and choice guidance',()=>{
 assert.match(check('numerical','120','12'),/power of ten/);
 assert.match(check('mcq','B','A'),/option was B/);
});
test('teacher takes precedence and blank answers get support',()=>{
 assert.equal(check('short','cells','cell',true,{teacher_note:'Reviewed'}),'');
 assert.match(check('short','cells',''),/No answer/);
 assert.doesNotMatch(check('short','cells','cell',true,{teacher_reviewed:true,final_mark:0}),/full marks/);
});
