import test from 'node:test';
import assert from 'node:assert/strict';
import {assessmentModel,assessmentModelOptions,assessmentModelPair} from '../api/_lib/assessmentModels.js';
import {buildRequest,extractOutput} from '../api/_lib/assessmentAi.js';
import {gradeScanned,researchCriteria} from '../api/_lib/schemeGrader.js';
import {gradeMarkit,extractMarkitDraft} from '../api/_lib/markitGrader.js';
import {generateWorksheet} from '../api/_lib/worksheetGenerator.js';
import {PDFDocument} from 'pdf-lib';

const terra='gpt-6.1-terra',luna='gpt-6-luna';
test('role defaults and old aliases/snapshots resolve to current models without retiring fallback',()=>{
  const old={ASSESSMENT_MARKING_MODEL:'openai/gpt-4.1-2025-04-14',ASSESSMENT_SCAN_VALIDATOR_MODEL:'gpt-4.1-mini-2025-04-14',
    ASSESSMENT_WORKSHEET_MODEL:'gpt-4o-mini',ASSESSMENT_RESEARCH_MODEL:'gpt-4o'};
  assert.deepEqual(assessmentModelPair(old),{primary:terra,validator:luna});
  for(const role of ['legacy','worksheet','draft','research'])assert.equal(assessmentModel(role,old),luna);
  assert.equal(assessmentModel('marking',{ASSESSMENT_MARKING_MODEL:'openai/gpt-6-luna'}),luna);
  assert.throws(()=>assessmentModelPair({ASSESSMENT_MARKING_MODEL:'openai/'+luna}),/distinct/);
  assert.throws(()=>assessmentModel('legacy',{ASSESSMENT_AI_MODEL:'other/vendor'}),/Invalid/);
});
test('reasoning configuration is role-specific and compatible with direct and Gateway Responses',()=>{
  assert.deepEqual(assessmentModelOptions('marking',{env:{}}),{model:terra,reasoning:{effort:'low'},max_output_tokens:16000});
  assert.deepEqual(assessmentModelOptions('validator',{gateway:true,env:{ASSESSMENT_SCAN_VALIDATOR_MODEL_REASONING_EFFORT:'medium'}}),
    {model:'openai/'+luna,reasoning:{effort:'medium'},max_output_tokens:16000});
  assert.deepEqual(assessmentModelOptions('legacy',{model:'custom-model',env:{}}),{model:'custom-model',max_output_tokens:12000});
  assert.throws(()=>assessmentModelOptions('marking',{env:{ASSESSMENT_MARKING_MODEL_REASONING_EFFORT:'minimal'}}),/reasoning/);
});
const document=await PDFDocument.create();document.addPage();const pdf={name:'sample.pdf',bytes:Buffer.from(await document.save())};
const img={name:'sample.png',bytes:Buffer.from([137,80,78,71])};
const q={id:'q1',question_number:'1',prompt:'Name one property of a metal.',marks_available:1,question_type:'short'};
const row={label:'1',mark:1,transcription:'Conducts electricity',scan_page:1,confidence:'high',evidence:'Correct property',feedback:'Correct.',review_reason:'',strength:'You named a property.',improvement:null,next_step:null,topic:'Materials'};
const response=value=>({ok:true,json:async()=>({status:'completed',output:[{type:'reasoning',summary:[]},{type:'message',content:[{type:'output_text',text:JSON.stringify(value)}]}]})});
function schemaCheck(payload,model){
  assert.equal(payload.model,model);
  assert.deepEqual(payload.reasoning,{effort:'low'});
  assert.equal(payload.store,false);assert.equal(payload.text?.format?.strict,true);
  assert.equal(payload.temperature,undefined);assert.equal(payload.top_p,undefined);assert.ok(payload.max_output_tokens>0);
}
test('legacy request accepts PDF and image, rejects partial reasoning response',()=>{
  const r=buildRequest({action:'scheme',consent:true,data:'data:application/pdf;base64,YQ=='},'gpt-4.1-mini');
  schemaCheck(r,luna);assert.equal(r.input[0].content[1].type,'input_file');
  const i=buildRequest({action:'transcribe',consent:true,images:['data:image/png;base64,YQ=='],questions:[q]},luna);
  schemaCheck(i,luna);assert.equal(i.input[0].content[1].type,'input_image');
  assert.throws(()=>extractOutput({status:'incomplete',output:[{content:[{type:'output_text',text:'{}'}]}]}),/incomplete/);
});
test('scanned online and Markit both call distinct current models on exact same source evidence',async()=>{
  for(const gateway of [false,true]){
    for(const kind of ['scan','markit']){
      const calls=[];
      const request=async(url,init)=>{calls.push({url,body:JSON.parse(init.body)});return response({results:[row]});};
      const provider={key:'mock',gateway};
      const opts={paper:pdf,scheme:pdf,scan:img,questions:[q],answers:[],request,provider,context:{subject:'Science'},...provider};
      const results=await (kind==='scan'?gradeScanned(opts):gradeMarkit(opts));
      const byModel=new Map(calls.map(c=>[c.body.model,c]));
      const prefix=gateway?'openai/':'';
      assert.equal(byModel.size,2);
      for(const id of [terra,luna]){
        const call=byModel.get(prefix+id);schemaCheck(call.body,prefix+id);
        assert.equal(call.url,gateway?'https://ai-gateway.vercel.sh/v1/responses':'https://api.openai.com/v1/responses');
        assert.ok(call.body.input[0].content.some(c=>c.type==='input_file'));
        assert.ok(call.body.input[0].content.some(c=>c.type==='input_image'));
        assert.equal(call.body.tools,undefined);
      }
      assert.deepEqual(calls[0].body.input,calls[1].body.input);
      assert.equal(results[0].mark,1);
    }
  }
});
test('Markit draft, web reference and worksheet use Luna; private marking not sent to web',async()=>{
  const calls=[];const provider={key:'mock',gateway:true};
  const draft=await extractMarkitDraft({scan:img,context:{subject:'Science'},provider,request:async(url,init)=>{
    calls.push(JSON.parse(init.body));return response({questions:[{label:'1',prompt:q.prompt,type:'short',maximum:1,criteria:'one valid property'}],guidance:''});
  }});
  assert.equal(draft.draft,true);schemaCheck(calls[0],'openai/'+luna);assert.equal(calls[0].tools,undefined);
  await researchCriteria({questions:[q],key:'mock',request:async(url,init)=>{
    const body=JSON.parse(init.body);assert.equal(body.model,luna);assert.deepEqual(body.reasoning,{effort:'low'});assert.equal(body.tools[0].type,'web_search');
    return {ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:'Verified reference',annotations:[{type:'url_citation',url:'https://example.org/reference'}]}]}]})};
  }});
  const generated=await generateWorksheet({material:'Metals conduct electricity.',count:3},provider,async(url,init)=>{
    const body=JSON.parse(init.body);schemaCheck(body,'openai/'+luna);assert.equal(body.tools,undefined);
    return response({title:'Materials',source_summary:'Teacher material',source_sufficient:true,
      questions:Array.from({length:3},(_,i)=>({question:'Property '+i,marks:1,answer:'Conductivity'}))});
  });
  assert.equal(generated.total_marks,3);
});
