import test from 'node:test';
import assert from 'node:assert/strict';
import {PDFDocument} from 'pdf-lib';
import {unpack,pack,hasWork} from '../src/assessment-centre/response.js';
import {markAnswer} from '../src/assessment-centre/marking.js';
import {grade} from '../api/_lib/schemeGrader.js';

const items=[{p:1,x:30,y:300,t:'oxygen'},{p:1,d:[10,20,200,210]}];
const q={id:'q1',question_number:'1(a)(i)',marks_available:2,question_type:'short',expected_answer:'oxygen'};
test('page writing survives storage and drawings need human review',()=>{
  const saved=pack('working',items);
  assert.deepEqual(unpack(saved),{text:'working',items});
  assert.equal(hasWork(pack('',[{p:1,x:10,y:20,t:''}])),false);
  assert.equal(markAnswer(q,saved).flag_status,'amber');
  assert.equal(markAnswer(q,pack('',items.slice(0,1))).suggested_mark,2);
  assert.deepEqual(unpack('plain'),{text:'plain',items:[]});
});
test('AI request embeds annotated paper, exact scheme and answer, validates returned marks',async()=>{
  const doc=await PDFDocument.create(); doc.addPage().drawText('Name a gas');
  const bytes=Buffer.from(await doc.save());
  const scheme={name:'scheme.pdf',bytes};
  const r={label:q.question_number,mark:1,feedback:'Explain the graph.',evidence:'One point',confidence:'low',review_reason:'Unclear graph label'};
  const run=()=>grade({paper:{name:'test.pdf',bytes},scheme,questions:[q],key:'fake',
    answers:[{question_id:q.id,student_answer:pack('working',items)}],
    request:async(url,opts)=>{
      const payload=JSON.parse(opts.body);
      assert.equal(payload.store,false);
      const content=payload.input[0].content;
      assert.match(content.at(-1).text,/oxygen/);
      assert.notEqual(content[1].file_data,content[3].file_data);
      assert.ok(content[3].file_data.endsWith(bytes.toString('base64')));
      return {ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({results:[r]})}]}]})};
    }});
  const result=(await run())[0];
  assert.equal(result.mark,1);
  assert.equal(result.confidence,'low');
  assert.equal(result.review_reason,'Unclear graph label');
  r.confidence='high'; r.mark=null; assert.equal((await run())[0].confidence,'low');
  r.mark=3; await assert.rejects(run,/Invalid AI/);
  r.mark=1; r.label='2'; await assert.rejects(run,/Invalid AI/);
});

import {markingProvider} from '../api/_lib/markingProvider.js';
test('provider keys are scoped to the intended endpoint',()=>{
  const oidc={VERCEL_OIDC_TOKEN:'temporary',VERCEL_ENV:'production'};
  assert.equal(markingProvider(oidc),null);
  assert.deepEqual(markingProvider({...oidc,VERCEL_ENV:'preview'}),{key:'temporary',gateway:true});
  assert.deepEqual(markingProvider({...oidc,ASSESSMENT_AI_GATEWAY:'1'}),{key:'temporary',gateway:true});
  assert.deepEqual(markingProvider({...oidc,OPENAI_API_KEY:'direct',AI_GATEWAY_API_KEY:'gateway'}),{key:'direct',gateway:false});
});

test('gateway activation errors preserve the manual workflow and do not expose provider data',async()=>{
  const file={name:'fixture.pdf',bytes:Buffer.from('fixture')};
  await assert.rejects(grade({paper:file,scheme:file,questions:[q],answers:[],key:'temporary',gateway:true,
    request:async(url,opts)=>{
      assert.equal(url,'https://ai-gateway.vercel.sh/v1/responses');
      assert.match(JSON.parse(opts.body).model,/^openai\//);
      return {ok:false,status:403,json:async()=>({error:{message:'add a credit card, private diagnostic'}})};
    }}),e=>e.status===503 && /payment method/.test(e.message) && !e.message.includes('private diagnostic'));
});
