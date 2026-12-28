import test from 'node:test';
import assert from 'node:assert/strict';
import {markAnswer,learnerFeedback} from '../src/assessment-centre/marking.js';
test('instant learner feedback does not disclose the marking key while the exam is open',()=>{
 const q={question_type:'mcq',expected_answer:'B',marks_available:1};
 const a={student_answer:'C',...markAnswer(q,'C')};
 assert.match(learnerFeedback(q,a),/Revisit/);
 assert.doesNotMatch(learnerFeedback(q,a),/correct option is B/i);
 assert.match(learnerFeedback(q,a,true),/correct option is B/i);
 assert.equal(learnerFeedback(q,{...a,teacher_note:'Check the diagram.'}),'Check the diagram.');
 const e={question_type:'extended',expected_answer:'diffusion; gradient',marks_available:2};
 assert.match(learnerFeedback(e,{student_answer:'diffusion',...markAnswer(e,'diffusion')}),/Provisional/);
});
