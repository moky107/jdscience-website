import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { uploadedExamReviewReady } from '../src/assessment-centre/examUpload.js';
import { detectPaperParts } from '../src/assessment-centre/questionParts.js';

const rows=[{question_number:'1(a)',marks_available:4,prompt:'Describe a process.',question_type:'extended'},
  {question_number:'1(b)',marks_available:2,prompt:'Give a reason.',question_type:'short'}];
const input={extraction:{rows,declaredTotal:6,uncertain:false,issues:[]},questions:rows,validParts:true,totalsMatch:true,pending:false};
test('a verified uploaded exam is ready for the single terms confirmation',()=>{
 assert.equal(uploadedExamReviewReady(input),true);
 const specimen={...input,extraction:{...input.extraction,uncertain:true,issues:['Could not reliably reconcile the uploaded mark scheme. Review question labels and marks.']}};
 assert.equal(uploadedExamReviewReady(specimen),true,'independently verified paper may be accepted when teacher confirms the scheme belongs to it');
});
test('mismatch, duplicate, unreadable file, edit and pending extraction cannot bypass review',()=>{
 for(const patch of [{pending:true},{totalsMatch:false},{validParts:false},{extraction:null},{questions:[{...rows[0],marks_available:3},{...rows[1],marks_available:3}]},
 {extraction:{...input.extraction,declaredTotal:null}},
 ...['Duplicate question label 1(a).','Paper and mark scheme disagree on marks for 1(a).','Paper and mark scheme disagree on total marks for question 1.','The uploaded mark scheme could not be read for cross-checking.','Check printed marks for 1(a).'].map(issue=>({extraction:{...input.extraction,uncertain:true,issues:[issue]}}))]){
   assert.equal(uploadedExamReviewReady({...input,...patch}),false,JSON.stringify(patch));
 }
});
test('a printed scheme total which differs from the paper is always a real issue',()=>{
 const p=['Total marks for this paper is 6.','1 (a) Describe a process. (4)\n(b) Give a reason. (2)\nTotal for Question 1 = 6 marks'];
 const s=['1(a) Response (3)\n1(b) Reason (2)\nTotal for Question 1 = 5 marks'];
 const extracted=detectPaperParts(p,s);
 assert.ok(extracted.issues.some(x=>x.includes('disagree on total marks')));
 assert.equal(uploadedExamReviewReady({extraction:extracted,questions:extracted.rows,validParts:true,totalsMatch:true,pending:false}),false);
});
test('the teacher terms replace the AI confirmation only on the PDF exam upload path',()=>{
 const source=readFileSync(new URL('../src/assessment-centre/CreateAssessment.jsx',import.meta.url),'utf8');
 assert.match(source,/const quickExam=!id&&form\.type==='exam'&&sourceMode==='upload'/);
 assert.match(source,/if\(quickExam&&\(!canAcceptExamTerms\|\|!examTerms\)\)/);
 assert.match(source,/if\(!id&&!quickExam&&!window\.confirm\('Allow automatic AI marking/);
 assert.match(source,/quickExam\?'Submit exam':'Create assessment'/);
 assert.match(source,/Review questions \(optional\)/);
 assert.match(source,/sourceMode==='manual'/);
 assert.match(source,/Edit questions and marking criteria/);
 assert.match(source,/paper_review=\{confirmed:finalPaperConfirmed,total_marks:targetTotal,part_count:questions\.length\}/);
});
