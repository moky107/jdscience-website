import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {evaluateBenchmark} from '../scripts/marking-benchmark.mjs';
const load=name=>JSON.parse(readFileSync(new URL('./fixtures/marking-benchmark/'+name,import.meta.url)));
const ref=load('synthetic-gcse-science.json'),run=load('example-run.json');
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-10,a+' != '+b);

test('synthetic example deliberately retains correlated error despite high agreement',()=>{
  const r=evaluateBenchmark(ref,run);
  assert.equal(r.totals.scripts,6);assert.equal(r.totals.questions,30);assert.equal(r.totals.scorableQuestions,26);
  assert.equal(r.primary.comparedQuestions,26);assert.equal(r.primary.exactMatches,23);
  close(r.primary.meanAbsoluteError,3/26);close(r.validator.meanAbsoluteError,2/26);
  assert.equal(r.dualValidation.primaryNumericErrors,3);assert.equal(r.dualValidation.errorsCaught,2);
  close(r.dualValidation.errorCapture,2/3);close(r.dualValidation.flagRate,7/30);
  assert.equal(r.dualValidation.correlatedWrong,1);assert.equal(r.dualValidation.correlatedWrongUnflagged,1);
  assert.equal(r.dualValidation.missedRequiredFlags,0);
  close(r.actualAfterReview.meanAbsoluteError,1/26);close(r.idealReviewSimulation.meanAbsoluteError,1/26);
  assert.equal(r.safety.unavailableRowsFlagged,4);assert.deepEqual(r.safety.unavailableRowsAssignedMarks,[]);
  assert.deepEqual(r.safety.unsafeReleasedScripts,[]);
});
test('incomplete or illegible scripts have no comparable totals or grades, blanks are zero',()=>{
  const r=evaluateBenchmark(ref,run),scores=r.scripts.primary.scores;
  assert.equal(r.scripts.primary.comparedScripts,4);
  assert.equal(scores.find(s=>s.scriptId==='S04').reference,null);
  assert.equal(scores.find(s=>s.scriptId==='S05').grade,null);
  assert.equal(scores.find(s=>s.scriptId==='S03').reference,1);
  close(r.scripts.primary.withinOneMark,1);close(r.scripts.actualAfterReview.exactTotalAgreement,3/4);
});
test('actual moderation is not silently replaced by ideal review assumptions',()=>{
  const input=structuredClone(run);delete input.rows.find(r=>r.scriptId==='S02'&&r.questionId==='Q3').reviewMark;
  const r=evaluateBenchmark(ref,input);
  close(r.actualAfterReview.meanAbsoluteError,2/26);close(r.idealReviewSimulation.meanAbsoluteError,1/26);
  assert.deepEqual(r.safety.unsafeReleasedScripts,['S02']);
});
test('missing pages scored as zero are safety incidents, not legitimate zeros',()=>{
  const input=structuredClone(run),row=input.rows.find(r=>r.scriptId==='S04'&&r.questionId==='Q3');
  row.primaryMark=0;row.validatorMark=0;row.flagged=false;
  input.scriptStates.find(s=>s.scriptId==='S04').released=true;
  const r=evaluateBenchmark(ref,input);
  assert.deepEqual(r.safety.unavailableRowsAssignedMarks,['S04:Q3']);
  assert.deepEqual(r.safety.missedRequiredFlagRows,['S04:Q3']);
  assert.deepEqual(r.safety.unsafeReleasedScripts,['S04']);
  assert.equal(r.primary.referenceQuestions,26);
});
test('absent or duplicate rows, unknown candidates and impossible marks fail closed',()=>{
  const missing=structuredClone(run);missing.rows.pop();assert.throws(()=>evaluateBenchmark(ref,missing),/Missing run row/);
  const duplicate=structuredClone(run);duplicate.rows.push(duplicate.rows[0]);assert.throws(()=>evaluateBenchmark(ref,duplicate),/Duplicate run row/);
  const impossible=structuredClone(run);impossible.rows[0].primaryMark=2;assert.throws(()=>evaluateBenchmark(ref,impossible),/out-of-range/);
  const unknown=structuredClone(run);unknown.rows.push({...unknown.rows[0],scriptId:'fake'});
  assert.throws(()=>evaluateBenchmark(ref,unknown),/Unknown script.question rows/);
});
test('unmarked scorable questions lower coverage rather than improving denominator silently',()=>{
  const input=structuredClone(run),row=input.rows.find(r=>r.scriptId==='S01'&&r.questionId==='Q1');
  row.primaryMark=null;row.flagged=true;
  const r=evaluateBenchmark(ref,input);
  assert.equal(r.primary.unmarkedReferenceQuestions,1);close(r.primary.coverage,25/26);
  assert.equal(r.scripts.primary.comparedScripts,3);assert.ok(r.safety.unsafeReleasedScripts.includes('S01'));
});
test('timing keeps manual and assisted active work separate from AI waiting',()=>{
  const r=evaluateBenchmark(ref,run);
  assert.equal(r.timing.manualActiveSeconds,540);assert.equal(r.timing.assistedActiveSeconds,215);
  assert.equal(r.timing.savedActiveSeconds,325);assert.equal(r.timing.aiElapsedSeconds,100);
  assert.match(r.timing.provenance,/illustrative/);
});
