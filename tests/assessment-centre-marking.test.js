import test from 'node:test';
import assert from 'node:assert/strict';
import {
  markAnswer, parseNumber, expectedNumber, markPoints, gradeFor, defaultBoundaries, parseBoundaries,
  summarise, accessCode, normaliseCode, availability, deadlineFor, resultsVisible, parseAnswerList,
} from '../src/assessment-centre/marking.js';

const q = (question_type, expected_answer, marks_available = 1, extra = {}) => ({ id: 'q', question_type, expected_answer, marks_available, ...extra });

test('multiple choice: exact letter match is green, anything else red', () => {
  assert.deepEqual(markAnswer(q('mcq', 'B'), ' b ').flag_status, 'green');
  assert.equal(markAnswer(q('mcq', 'B'), '(B)').suggested_mark, 1);
  assert.equal(markAnswer(q('mcq', 'B) Mitochondria'), 'b) mitochondria').flag_status, 'green');
  assert.equal(markAnswer(q('mcq', 'A, C', 2), 'C and A').suggested_mark, 2);
  const wrong = markAnswer(q('mcq', 'B'), 'D');
  assert.equal(wrong.flag_status, 'red'); assert.equal(wrong.suggested_mark, 0);
});

test('numbers: standard form, units, commas and tolerance', () => {
  assert.equal(parseNumber('3.2 x 10^4 m'), 32000);
  assert.equal(parseNumber('3.2×10⁻³'), 0.0032);
  assert.equal(parseNumber('1,500 J'), 1500);
  assert.equal(parseNumber('−4.5'), -4.5);
  assert.equal(parseNumber('about 2e3'), 2000);
  assert.equal(parseNumber('no number'), null);
  assert.deepEqual(expectedNumber('9.81 ± 0.05'), { value: 9.81, tolerance: 0.05 });
  assert.equal(expectedNumber('200 +/- 5%').tolerance, 10);
  assert.equal(markAnswer(q('numerical', '9.81', 2, { tolerance: 0.1 }), '9.9 m/s²').flag_status, 'green');
  assert.equal(markAnswer(q('numerical', '9.81', 2, { tolerance: 0.1 }), '9.9 m/s²').suggested_mark, 2);
  assert.equal(markAnswer(q('numerical', '0.1'), '0.10').flag_status, 'green');
  assert.equal(markAnswer(q('numerical', '9.81'), '12').flag_status, 'red');
  assert.equal(markAnswer(q('numerical', '9.81'), 'nine point eight').flag_status, 'amber');
});

test('short answers: keyword points, alternatives, plurals and "any N"', () => {
  assert.deepEqual(markPoints('chlorophyll; light / sunlight'), [['chlorophyll'], ['light', 'sunlight']]);
  const both = markAnswer(q('short', 'chlorophyll; light/sunlight', 2), 'Chlorophyll absorbs sunlight');
  assert.equal(both.flag_status, 'green'); assert.equal(both.suggested_mark, 2);
  const part = markAnswer(q('short', 'chlorophyll; light', 2), 'It needs light from the Sun to make glucose');
  assert.equal(part.flag_status, 'amber'); assert.equal(part.suggested_mark, 1);
  assert.equal(markAnswer(q('short', 'cell'), 'Many cells').flag_status, 'green');
  assert.equal(markAnswer(q('short', 'mitochondria'), 'nucleus').flag_status, 'red');
  assert.equal(markAnswer(q('short', 'mitochondria'), 'it is where energy gets released for the cell').flag_status, 'amber');
  // Four acceptable points for two marks: any two earn full marks.
  assert.equal(markAnswer(q('short', 'a; b; c; d', 2), 'b and d').suggested_mark, 2);
});

test('extended answers always need review; empty answers are red', () => {
  const ext = markAnswer(q('extended', 'diffusion; concentration gradient; partially permeable; net movement', 4), 'Net movement by diffusion down a concentration gradient');
  assert.equal(ext.flag_status, 'amber'); assert.equal(ext.suggested_mark, 3);
  assert.equal(markAnswer(q('extended', 'x', 6), '   ').flag_status, 'red');
  assert.equal(markAnswer(q('short', '', 2), 'something').flag_status, 'amber');
});

test('grades: qualification defaults and custom boundaries', () => {
  assert.equal(gradeFor(81, defaultBoundaries('GCSE')), '9');
  assert.equal(gradeFor(35, defaultBoundaries('GCSE')), '3');
  assert.equal(gradeFor(72, defaultBoundaries('A-Level')), 'A');
  assert.equal(gradeFor(56, defaultBoundaries('BTEC')), 'Merit');
  assert.equal(gradeFor(10, defaultBoundaries('BTEC')), 'Unclassified');
  assert.equal(gradeFor(65, defaultBoundaries('Higher Education')), '2:1');
  const custom = parseBoundaries('Pass: 50, Fail: 0');
  assert.equal(gradeFor(49.9, custom), 'Fail');
  assert.equal(parseBoundaries('nonsense'), null);
});

test('summary uses teacher marks over suggestions and counts unreviewed ambers', () => {
  const questions = [{ id: 'a', marks_available: 2 }, { id: 'b', marks_available: 3 }];
  const answers = [
    { question_id: 'a', suggested_mark: 2, flag_status: 'green' },
    { question_id: 'b', suggested_mark: 1, final_mark: 2, flag_status: 'amber', teacher_reviewed: true },
  ];
  assert.deepEqual(summarise(questions, answers, defaultBoundaries('A-Level')), { total: 4, available: 5, percentage: 80, grade: 'A*', flagged: 0 });
  answers[1].teacher_reviewed = false; answers[1].final_mark = null;
  assert.equal(summarise(questions, answers).flagged, 1);
  assert.equal(summarise(questions, answers).total, 3);
});

test('codes, windows, deadlines and release rules', () => {
  const code = accessCode();
  assert.match(code, /^[A-HJ-NP-Z2-9]{6}$/);
  assert.equal(normaliseCode(' ab-c12 3x '), 'ABC123');
  const a = { start_time: '2026-12-17T09:00:00Z', end_time: '2026-12-17T10:00:00Z', status: 'active', duration_minutes: 30 };
  assert.equal(availability(a, Date.parse('2026-12-17T08:59:00Z')), 'scheduled');
  assert.equal(availability(a, Date.parse('2026-12-17T09:30:00Z')), 'open');
  assert.equal(availability(a, Date.parse('2026-12-17T10:01:00Z')), 'closed');
  assert.equal(deadlineFor(a, '2026-12-17T09:10:00Z'), Date.parse('2026-12-17T09:40:00Z'));
  assert.equal(deadlineFor(a, '2026-12-17T09:50:00Z'), Date.parse('2026-12-17T10:00:00Z'));
  assert.equal(resultsVisible({ ...a, results_release: 'immediately' }), true);
  assert.equal(resultsVisible({ ...a, results_release: 'after_deadline' }, Date.parse('2026-12-17T09:30:00Z')), false);
  assert.equal(resultsVisible({ ...a, results_release: 'after_deadline' }, Date.parse('2026-12-17T10:30:00Z')), true);
  assert.equal(resultsVisible({ ...a, results_release: 'teacher', results_released: false }), false);
  assert.equal(resultsVisible({ ...a, results_release: 'teacher', results_released: true }), true);
});

test('bulk answer list detects question types and marks', () => {
  const rows = parseAnswerList('1 B\n2) 9.8 ± 0.1 m/s²\n3. chlorophyll; light [2]\nQ4a: mitochondria');
  assert.deepEqual(rows.map(r => r.question_type), ['mcq', 'numerical', 'short', 'short']);
  assert.deepEqual(rows.map(r => r.question_number), ['1', '2', '3', '4a']);
  assert.equal(rows[2].marks_available, 2);
  assert.equal(rows[2].expected_answer, 'chlorophyll; light');
});

test('nested subquestions retain labels and separate answers', () => {
  const rows = parseAnswerList('1(a)(i) A\n1(a)(ii): B\n2.1 C');
  assert.deepEqual(rows.map(q => [q.question_number, q.expected_answer]), [['1(a)(i)', 'A'], ['1(a)(ii)', 'B'], ['2.1', 'C']]);
});

import {aiMarkPatch,aiMarkDetails,learnerFeedback} from '../src/assessment-centre/marking.js';
test('AI uncertainty is amber independently of correctness; only clear marks are auto accepted',()=>{
  const question=q('mcq','B'), answer={student_answer:'B'};
  const suggestion={mark:1,confidence:'low',review_reason:'Unclear handwriting',feedback:'Check the label',evidence:'Possibly B'};
  let patch=aiMarkPatch(question,answer,suggestion);
  assert.equal(patch.flag_status,'amber');
  assert.equal(aiMarkDetails(patch).reason,'Unclear handwriting');
  assert.equal(learnerFeedback(patch),null);
  patch=aiMarkPatch(question,answer,{...suggestion,confidence:'high'});
  assert.equal(patch.flag_status,'green');
  assert.equal(learnerFeedback(patch),'Check the label');
  patch=aiMarkPatch(question,answer,{...suggestion,confidence:'high',mark:0});
  assert.equal(patch.flag_status,'amber');
  assert.match(aiMarkDetails(patch).reason,/disagree/);
  patch=aiMarkPatch(question,answer,{...suggestion,confidence:'high',mark:null});
  assert.equal(patch.suggested_mark,null);
  assert.equal(patch.flag_status,'amber');
  assert.equal(learnerFeedback({...patch,teacher_reviewed:true,teacher_note:'Teacher feedback'}),'Teacher feedback');
});


import {developmentSummary} from '../src/assessment-centre/marking.js';
test('personalised feedback uses current marked evidence and omits unresolved answers',()=>{
  const questions=[
    {id:'a',question_number:'1(a)',question_type:'numerical',marks_available:3,expected_answer:'42'},
    {id:'b',question_number:'1(b)',question_type:'extended',marks_available:4},
    {id:'c',question_number:'2',question_type:'short',marks_available:2},
    {id:'d',question_number:'3',question_type:'mcq',marks_available:1,expected_answer:'A'}
  ];
  const a={question_id:'a',student_answer:'42',...aiMarkPatch(questions[0],{student_answer:'42'},{mark:3,confidence:'high',strength:'You calculated the final value accurately.',improvement:'Not applicable',feedback:'Well done',evidence:'Exact value'})};
  const b={question_id:'b',student_answer:'The particles move.',...aiMarkPatch(questions[1],{student_answer:'The particles move.'},{mark:2,confidence:'high',strength:'You identified particle movement.',improvement:'Explain the direction of movement.',next_step:'Practise explaining movement with a labelled diagram.',feedback:'Develop the explanation',evidence:'Particle movement'})};
  const c={question_id:'c',student_answer:'Unclear',...aiMarkPatch(questions[2],{student_answer:'Unclear'},{mark:1,confidence:'low',strength:'Unverified strength',improvement:'Unverified gap',next_step:'Unverified action',evidence:'Ambiguous'})};
  const d={question_id:'d',student_answer:'',suggested_mark:0,flag_status:'red'};
  const summary=developmentSummary(questions,[a,b,c,d]);
  assert.equal(summary.confirmed,3);assert.equal(summary.pending,1);
  assert.equal(summary.strengths[0].text,'You calculated the final value accurately.');
  assert.equal(summary.improvements[0].text,'Explain the direction of movement.');
  assert.equal(summary.next_steps[0].text,'Practise explaining movement with a labelled diagram.');
  assert.ok(summary.improvements.some(x=>x.question==='3'&&x.text.includes('No answer')));
  assert.ok(!JSON.stringify(summary).includes('Unverified'));
  const revised={...b,teacher_reviewed:true,final_mark:4,teacher_note:'Teacher awarded full marks.'};
  const updated=developmentSummary(questions,[a,revised,c,d]);
  assert.ok(!updated.improvements.some(x=>x.question==='1(b)'));
  assert.ok(!JSON.stringify(updated).includes('Explain the direction of movement'));
  assert.equal(learnerFeedback(revised),'Teacher awarded full marks.');
  assert.equal(learnerFeedback({...revised,teacher_note:null}),null);
});

import {feedbackNarrative} from '../src/assessment-centre/marking.js';
test('discursive feedback addresses learner directly and groups marked topic evidence',()=>{
  const questions=[1,2,3,4,5].map(i=>({id:String(i),question_number:String(i),question_type:'short',marks_available:2}));
  const outputs=[
    {mark:2,topic:'atomic number',strength:'You explained the meaning of atomic number correctly.'},
    {mark:2,topic:'Atomic number',strength:'You correctly identified the number of protons.'},
    {mark:1,topic:'atomic number',strength:'You identified the element.',improvement:'Your explanation needs more scientific detail.',next_step:'Practise explaining the relationship between protons and atomic number.'},
    {mark:2,topic:'electron configuration',strength:'You represented the electron shells accurately.'},
    {mark:0,topic:'atomic number',confidence:'low',improvement:'UNCONFIRMED GAP'}
  ];
  const answers=questions.map((q,i)=>({question_id:q.id,student_answer:'response',...aiMarkPatch(q,{student_answer:'response'},{confidence:'high',evidence:'Observed evidence',feedback:'Feedback',...outputs[i]})}));
  const summary=developmentSummary(questions,answers);
  assert.equal(summary.pending,1);
  assert.deepEqual(summary.topic_strengths,[{topic:'atomic number',total:3,correct:2}]);
  const comment=feedbackNarrative(summary,'JD Science');
  assert.match(comment,/^JD, you have done very well in the answers marked so far, earning 7 of 8 confirmed marks\./);
  assert.match(comment,/You did well with questions on atomic number \(5\/6 marks\)\./);
  assert.match(comment,/However, in question 3, your explanation needs more scientific detail\./);
  assert.match(comment,/To improve further, practise explaining/);
  assert.ok(!comment.includes('UNCONFIRMED GAP'));
  assert.ok(!comment.includes('\n'));
  assert.match(feedbackNarrative({confirmed:0,pending:2},'JD'),/JD, your work is still being marked/);
});

test('overall feedback identifies actual strong and weak topics, gives specific improvement and ignores unfinished marking',()=>{
 const qs=Array.from({length:5},(_,i)=>({id:String(i),question_number:String(i+1),question_type:'short',marks_available:2}));
 const specs=[{mark:2,topic:'atomic structure',strength:'You correctly named the subatomic particles.'},{mark:2,topic:'Atomic structure',strength:'You identified their charges.'},{mark:0,topic:'osmosis',improvement:'You need to explain water movement through a partially permeable membrane.',next_step:'Practise comparing water concentrations.'},{mark:1,topic:'Osmosis',improvement:'You should distinguish water movement from solute movement.',next_step:'Use a diagram to show the water concentration gradient.'},{mark:0,topic:'plate tectonics',confidence:'low',improvement:'UNCONFIRMED TOPIC'}];
 const answers=qs.map((q,i)=>({question_id:q.id,student_answer:'A response',...aiMarkPatch(q,{student_answer:'A response'},{confidence:'high',evidence:'Observed',feedback:'Feedback',...specs[i]})}));
 const summary=developmentSummary(qs,answers);
 const text=feedbackNarrative(summary,'Jordan');
 assert.match(text,/Jordan, you have generally done well/);
 assert.match(text,/You did well with questions on atomic structure \(4\/4 marks\)/i);
 assert.match(text,/However, you need to work on osmosis \(1\/4 marks\)/i);
 assert.match(text,/partially permeable membrane/i);
 assert.match(text,/practise comparing water concentrations/i);
 assert.doesNotMatch(text,/plate tectonics|UNCONFIRMED TOPIC/);
});
