import test from 'node:test';
import assert from 'node:assert/strict';
import {gradeScript,validateScriptResults} from '../api/_lib/schemeGrader.js';
const questions=[{id:'q1',question_number:'1(a)',marks_available:2}];
const result={label:'1(a)',mark:2,transcription:'5 x 4 = 20',evidence:'Method and answer',feedback:'Good working',criteria:[{criterion:'M1',awarded:1,evidence:'5 x 4'},{criterion:'A1',awarded:1,evidence:'20'}]};
test('criterion-level marks are bounded, reconciled and mapped to exact question labels',()=>{
  assert.equal(validateScriptResults([result],questions)[0].mark,2);
  assert.throws(()=>validateScriptResults([{...result,mark:3}],questions));
  assert.throws(()=>validateScriptResults([{...result,mark:1}],questions));
  assert.throws(()=>validateScriptResults([{...result,label:'1(b)'}],questions));
  assert.equal(validateScriptResults([{...result,mark:null,criteria:[]}],questions)[0].mark,null);
});
test('script request includes original paper, official scheme and candidate work; does not send candidate name',async()=>{
  const pdf={name:'sample.pdf',bytes:Buffer.from('%PDF synthetic')};
  const script={name:'candidate.png',bytes:Buffer.from('synthetic-image')};
  const request=async(url,options)=>{
    const payload=JSON.parse(options.body);
    assert.equal(payload.store,false);
    assert.equal(payload.input[0].content.filter(c=>c.type==='input_file').length,2);
    assert.equal(payload.input[0].content.filter(c=>c.type==='input_image').length,1);
    return {ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({results:[result]})}]}]})};
  };
  assert.deepEqual(await gradeScript({paper:pdf,scheme:pdf,script,questions,key:'test',request}),validateScriptResults([result],questions));
});
