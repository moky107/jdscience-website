import test from 'node:test';
import assert from 'node:assert/strict';
import {markLearnerBatch,markingSource,markingInProgress,teacherCriteriaReady} from '../src/assessment-centre/bulkMarking.js';
const qs=[{prompt:'Explain a cell.',expected_answer:'Nucleus and membrane',marks_available:2}];
test('both platforms use the same 30-script resumable batch; one interruption does not stop the class',async()=>{
  const students=Array.from({length:30},(_,i)=>({id:String(i),name:'Synthetic '+i}));
  const calls=new Map();let failedOnce=false;
  const mark=async sub=>{const n=(calls.get(sub.id)||0)+1;calls.set(sub.id,n);if(sub.id==='5'&&n===2&&!failedOnce){failedOnce=true;throw Error('interrupted');}return {remaining:n<2}};
  const result=await markLearnerBatch({submissions:[...students,students[0]],mark});
  assert.equal(result.complete.length,29);assert.equal(result.failed.length,1);assert.equal(result.failed[0].id,'5');
  assert.equal(calls.get('0'),2);const retry=await markLearnerBatch({submissions:students.filter(s=>result.failed.some(f=>f.id===s.id)),mark});
  assert.deepEqual(retry.complete,['5']);assert.equal(calls.get('0'),2);assert.equal(calls.size,30);
});
test('source selection respects paper, explicit teacher criteria, gateway and scan restrictions',()=>{
  assert.equal(markingSource({type:'exam',paper_url:'private',mark_scheme_url:'private'},[]),'scheme');
  assert.equal(markingSource({type:'homework'},qs),'teacher');
  assert.equal(markingSource({type:'exam',paper_url:'private'},[{...qs[0],expected_answer:''}]),'online');
  assert.equal(markingSource({type:'exam',paper_url:'private'},[{...qs[0],expected_answer:''}],{gateway:true}),null);
  assert.equal(markingSource({type:'exam'},qs,{scanned:true}),null);
  assert.equal(markingSource({type:'exam',workflow:'markit'},[],{scanned:true}),'markit');
  assert.equal(markingSource({type:'assignment'},qs),null);
  assert.equal(teacherCriteriaReady([{...qs[0],expected_answer:''}]),false);
  assert.equal(markingInProgress({auto_mark_status:'processing',auto_mark_started_at:new Date().toISOString()}),true);
  assert.equal(markingInProgress({auto_mark_status:'processing',auto_mark_started_at:new Date(Date.now()-130000).toISOString()}),false);
});
