import test from 'node:test';
import assert from 'node:assert/strict';
import {PUBLISHED_BOUNDARIES,gradeLookup,normaliseGradePolicy,gradeBasis,assessmentBoundaries,gradeForSubmission,parseRawGradeScale,validGradeSourceUrl} from '../src/assessment-centre/gradeBoundaries.js';
import {gradeFor,defaultBoundaries,summarise} from '../src/assessment-centre/marking.js';
const a={type:'exam',exam_board:'AQA',qualification:'GCSE',subject:'Biology',total_marks:100};
const aq={year:2018,session:'June',specification:'8461',component:'1H',tier:'Higher'};
function selected(a,q){const l=gradeLookup(a,q);assert.equal(l.matched,true,l.reason);return normaliseGradePolicy({...q,mode:'published',confirmed:true,catalog_id:l.row.id},a)}
test('verified exact AQA source row; withdrawn 82-mark version never rescaled',()=>{
 const p=selected(a,aq);assert.deepEqual(p.thresholds.map(x=>x.min),[64,56,48,40,32,25,18,0]);
 const basis=gradeBasis({...a,grade_policy:p});assert.equal(basis.status,'verified');assert.equal(basis.label,'Notional paper grade');assert.equal(basis.maximum,100);
 const shortened={...a,total_marks:82};assert.equal(gradeLookup(shortened,aq).matched,false);assert.match(gradeLookup(shortened,aq).reason,/100 raw marks.*82/);
 assert.throws(()=>normaliseGradePolicy({...aq,mode:'published',confirmed:true,catalog_id:p.id},shortened),/100 raw marks.*82/);
 assert.equal(gradeBasis({...shortened,grade_policy:p}).status,'unavailable');assert.deepEqual(assessmentBoundaries({...shortened,grade_policy:p},defaultBoundaries),[]);
});
test('all metadata is checked, no grade substitution for the wrong component or year',()=>{
 const e={type:'exam',exam_board:'Pearson Edexcel',qualification:'GCSE',subject:'Physics',total_marks:100};
 const q={year:2020,session:'November',specification:'1PH0',component:'1H',tier:'Higher'};
 const p=selected(e,q);assert.deepEqual(p.thresholds.map(x=>x.min),[77,67,57,43,30,17,10,0]);
 for(const bad of [{...q,session:'June'},{...q,year:2021},{...q,tier:'Foundation'},{...q,component:'9H'}])assert.equal(gradeLookup(e,bad).matched,false);
 assert.equal(gradeLookup({...e,subject:'Biology'},q).matched,false);
 const fake={...q,mode:'published',confirmed:true,catalog_id:p.id,thresholds:[{grade:'9',min:1}],source_url:'https://evil.invalid'};
 assert.deepEqual(normaliseGradePolicy(fake,e).thresholds,p.thresholds);assert.equal(normaliseGradePolicy(fake,e).source_url,p.source_url);
});
test('confirmed manual raw-mark estimate distinct from verified source and stale policies suppressed',()=>{
 const shortened={...a,total_marks:82};
 const input={...aq,mode:'teacher',confirmed:true,maximum:82,source_label:'Teacher-approved adjusted mock scale',scope:'teacher',thresholds:parseRawGradeScale('9: 60, 8: 54, 7: 48, U: 0')};
 const p=normaliseGradePolicy(input,shortened);
 assert.equal(gradeBasis({...shortened,grade_policy:p}).status,'teacher');
 assert.equal(gradeBasis({...shortened,total_marks:81,grade_policy:p}).status,'unavailable');
 assert.throws(()=>normaliseGradePolicy({...input,confirmed:false},shortened));
 assert.throws(()=>normaliseGradePolicy({...input,maximum:100},shortened));
 assert.throws(()=>normaliseGradePolicy({...input,source_url:'https://aqa.org.uk.evil.invalid/path'},shortened));
 assert.equal(validGradeSourceUrl('https://aqa.org.uk.evil.invalid'),null);
 assert.equal(validGradeSourceUrl('http://aqa.org.uk'),null);
 assert.equal(validGradeSourceUrl('https://filestore.aqa.org.uk/abc.pdf'),'https://filestore.aqa.org.uk/abc.pdf');
 assert.throws(()=>normaliseGradePolicy({...input,thresholds:parseRawGradeScale('A: 50, U: 0')},shortened));
 assert.throws(()=>normaliseGradePolicy({...input,thresholds:parseRawGradeScale('9: 90, U: 0')},shortened));
 assert.throws(()=>normaliseGradePolicy({...input,thresholds:parseRawGradeScale('9: 50, 8: 50, U: 0')},shortened));
});
test('support verified A-level, BTEC and T-level component rows; no overall qualification claim',()=>{
 for(const record of PUBLISHED_BOUNDARIES){
  const context={type:'exam',exam_board:record.board,qualification:record.qualification,subject:record.subject,total_marks:record.maximum};
  const p=selected(context,record);
  assert.ok(p.thresholds.every(x=>Number.isFinite(x.min)&&x.min>=0&&x.min<=record.maximum),record.id);
  const basis=gradeBasis({...context,grade_policy:p});assert.equal(basis.status,'verified');
  assert.notEqual(basis.scope,'qualification');
 }
 const b=PUBLISHED_BOUNDARIES.find(r=>r.qualification==='BTEC');assert.ok(b&&b.thresholds.some(x=>x.grade==='Near Pass'));
 const t=PUBLISHED_BOUNDARIES.find(r=>r.board==='NCFE');assert.equal(t.maximum,112);assert.ok(t.thresholds.some(x=>x.grade==='A*'));
});
test('same grade maths for reviewed results; no legacy exam or pending grade',()=>{
 const p=selected(a,aq),assessment={...a,grade_policy:p};
 const sub={status:'submitted',total_mark:56,flagged_count:0,auto_mark_status:'done',grade:'9'};
 assert.equal(gradeForSubmission(assessment,sub,defaultBoundaries,gradeFor),'8');
 assert.equal(gradeForSubmission(a,sub,defaultBoundaries,gradeFor),null);
 assert.equal(gradeForSubmission(assessment,{...sub,flagged_count:1},defaultBoundaries,gradeFor),null);
 assert.equal(gradeForSubmission(assessment,{...sub,auto_mark_status:'failed'},defaultBoundaries,gradeFor),null);
 // 49.96% rounds to 50.0% on screen, but it must not cross the 50% grade boundary.
 let questions=[{id:'x',marks_available:2500}],answers=[{question_id:'x',teacher_reviewed:true,final_mark:1249}];
 assert.equal(summarise(questions,answers,[{grade:'A',min:50},{grade:'U',min:0}]).grade,'U');
});

test('cover metadata hints exact AQA series and reused 2020 Pearson paper without confirming a grade',async()=>{
 const {paperGradeHint}=await import('../src/assessment-centre/gradeBoundaries.js');
 assert.deepEqual(paperGradeHint(['GCSE BIOLOGY\nIB/M/Jun18/E10 8461/1H']),{board:'AQA',year:2018,session:'June',specification:'8461',component:'1H',tier:'Higher'});
 assert.deepEqual(paperGradeHint(['Pearson Edexcel\nWednesday 20 May 2020\nPaper Reference 1PH0/1H']),{board:'Pearson Edexcel',year:2020,session:'November',specification:'1PH0',component:'1H',tier:'Higher'});
 assert.equal(paperGradeHint(['Test 1234/1H']),null);
});
