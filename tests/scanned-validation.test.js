import test from 'node:test';
import assert from 'node:assert/strict';
import {gradeScanned} from '../api/_lib/schemeGrader.js';

const question={id:'q1',question_number:'1',prompt:'Choose an option',marks_available:1};
const fakeFile={name:'file.pdf',bytes:Buffer.from('%PDF-1.4 sample')};
const base={label:'1',mark:1,scan_page:2,transcription:'B',feedback:'Correct option',evidence:'Box B ticked',confidence:'high',review_reason:'',strength:'You selected the correct option.',improvement:null,next_step:null,topic:'Particles'};
const makeResult=results=>({ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({results})}]}]})});

test('scanned marks need two distinct independent model results',async()=>{
  const calls=[];
  const result=await gradeScanned({paper:fakeFile,scheme:fakeFile,scan:fakeFile,questions:[question],answers:[],key:'test-only',request:async(_url,options)=>{
    const payload=JSON.parse(options.body);calls.push(payload);
    return makeResult([base]);
  }});
  assert.equal(calls.length,2);
  assert.notEqual(calls[0].model,calls[1].model);
  assert.deepEqual(calls[0].input,calls[1].input);
  assert.equal(calls[0].store,false);assert.equal(calls[1].store,false);
  assert.equal(result[0].mark,1);assert.equal(result[0].confidence,'high');
  assert.match(result[0].evidence,/Independent validator/);
});

test('different scores, transcription or source pages never award an automated mark',async()=>{
  for(const changed of [{mark:0},{transcription:'D'},{scan_page:3},{confidence:'medium'},{scan_page:null}]){
    let n=0;
    const result=await gradeScanned({paper:fakeFile,scheme:fakeFile,scan:fakeFile,questions:[question],answers:[],key:'test-only',request:async()=>makeResult([++n===1?base:{...base,...changed}])});
    assert.equal(result[0].mark,null);assert.equal(result[0].confidence,'low');
    assert.match(result[0].review_reason,/Check the original scan/);
  }
});

test('agreement that a scan is blank never finalises zero, because models may miss a tiny tick',async()=>{
  const invisibleTick={...base,mark:0,transcription:'',evidence:'Both failed to see B tick',strength:null};
  const result=await gradeScanned({paper:fakeFile,scheme:fakeFile,scan:fakeFile,questions:[{...question,question_type:'mcq'}],answers:[],key:'test-only',request:async()=>makeResult([invisibleTick])});
  assert.equal(result[0].mark,null);
  assert.equal(result[0].confidence,'low');
  assert.match(result[0].review_reason,/small ticks/);
});
test('clear scanned MCQ and zero suggestions still require teacher confirmation',async()=>{
  for(const [type,response] of [['mcq',base],['short',{...base,mark:0,transcription:'wrong',strength:null}]]){
    const result=await gradeScanned({paper:fakeFile,scheme:fakeFile,scan:fakeFile,questions:[{...question,question_type:type}],answers:[],key:'test-only',request:async()=>makeResult([response])});
    assert.equal(result[0].mark,response.mark);
    assert.equal(result[0].confidence,'medium');
    assert.match(result[0].review_reason,/before accepting/);
  }
});
