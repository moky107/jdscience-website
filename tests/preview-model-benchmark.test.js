import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {loadBenchmarkFixture,runSyntheticBenchmark,runCompatibilitySmoke,makePreviewBenchmarkHandler} from '../api/_lib/previewModelBenchmark.js';
const branch='codex/preview-marking-model-benchmark-20261230',nonce='synthetic-test-only';
const hash=createHash('sha256').update(nonce).digest('hex');
const terra='gpt-6.1-terra',luna='gpt-6-luna';
const env={VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:branch,VERCEL_OIDC_TOKEN:'not-a-real-credential'};
const req=(override={})=>({method:'POST',query:{kind:'preview-model-benchmark',fixture:'GM-A',model:'dual'},headers:{'x-jds-benchmark-key':nonce},...override});
const usage={input_tokens:1000,output_tokens:100,total_tokens:1100,output_tokens_details:{reasoning_tokens:20}};
function output(body,payload){return new Response(JSON.stringify({status:'completed',model:body.model,usage,output:[{content:[{type:'output_text',text:JSON.stringify(payload)}]}]}),{status:200});}
const row=(label,scan=true)=>({label,mark:label==='1'?3:2,feedback:'Good work',evidence:'Observed correct working',confidence:'high',review_reason:'',strength:'You used the correct method.',improvement:null,next_step:null,topic:'Mathematics',...(scan?{transcription:'Synthetic working',scan_page:1}:{})});
const gradeMock=async(url,options)=>{
  const body=JSON.parse(options.body);assert.equal(url,'https://ai-gateway.vercel.sh/v1/responses');
  assert.ok(['openai/'+terra,'openai/'+luna].includes(body.model));assert.deepEqual(body.reasoning,{effort:'low'});
  assert.equal(body.max_output_tokens,16000);
  assert.equal(body.input[0].content.filter(x=>x.type==='input_file').length,3);
  const content=JSON.parse(body.input[0].content.at(-1).text);
  assert.ok(content.questions.every(q=>typeof q.teacherCriteria==='string'));assert.ok(!content.questions.some(q=>'expected' in q||'student_answer' in q));
  return output(body,{results:['1','2','3'].map(x=>row(x))});
};
async function invoke(handler,r){
  let result;
  const res={setHeader(){},status(code){return {json(data){result={code,data};return result;}};}};
  await handler(r,res);return result;
}
test('fixture manifest loads all ten synthetic papers with exact original expected marks',()=>{
  for(const subject of ['GM','GE','FS','HC','TL'])for(const script of ['A','B']){
    const f=loadBenchmarkFixture(subject+'-'+script);assert.equal(f.questions.length,3);
    for(const file of [f.paper,f.scheme,f.scan])assert.equal(file.bytes.subarray(0,5).toString(),'%PDF-');
    assert.equal(f.expected.length,3);assert.ok(f.questions.every(q=>typeof q.expected_answer==='string'));
  }
  assert.throws(()=>loadBenchmarkFixture('../real-learner'),/Invalid fixed/);
  assert.deepEqual(loadBenchmarkFixture('FS-B').expected,[1,2,null]);
});
test('preview+branch+nonce guards, POST only, rejects arbitrary payloads and models; one call per fixture instance',async()=>{
  let requests=0;const fetcher=(...args)=>{requests++;return gradeMock(...args);};
  for(const invalidEnv of [{...env,VERCEL_ENV:'production'},{...env,VERCEL_GIT_COMMIT_REF:'main'}]){
    assert.equal((await invoke(makePreviewBenchmarkHandler({env:invalidEnv,hash,fetcher}),req())).code,404);
  }
  const h=makePreviewBenchmarkHandler({env,hash,fetcher});
  for(const invalid of [req({headers:{}}),req({headers:{'x-jds-benchmark-key':'wrong'}})])assert.equal((await invoke(h,invalid)).code,404);
  assert.equal((await invoke(h,req({method:'GET'}))).code,405);
  assert.equal((await invoke(h,req({body:{student_image:'bad'}}))).code,400);
  assert.equal((await invoke(h,req({query:{fixture:'GM-A',model:'arbitrary'}}))).code,400);
  assert.equal(requests,0);
  const good=await invoke(h,req());assert.equal(good.code,200);
  assert.ok(good.data.calls.every(c=>JSON.stringify(c.usage)===JSON.stringify({input_tokens:1000,output_tokens:100,total_tokens:1100,cached_input_tokens:null,reasoning_tokens:20})));
  assert.equal(good.data.estimatedCostUsd,.00165);
  assert.deepEqual(good.data.rows.map(r=>r.mark),[3,2,2]);
  assert.equal((await invoke(h,req())).code,409);assert.equal(requests,2);
});
test('typed smoke preserves actual non-scan strict schema and strict model options',async()=>{
  const r=await runCompatibilitySmoke({id:'online-typed',model:terra,key:'test',fetcher:async(url,options)=>{
    const body=JSON.parse(options.body);
    assert.equal(body.model,'openai/'+terra);
    assert.equal(body.input[0].content.filter(x=>x.type==='input_file').length,2);
    assert.ok(!body.text.format.schema.properties.results.items.required.includes('scan_page'));
    return output(body,{results:[row('1',false)]});
  }});
  assert.ok(r.ok);assert.equal(r.outcome.mark,3);assert.equal(r.calls.length,1);
});
const worksheet={title:'Practice',source_summary:'Based on verified source',source_sufficient:true,
  questions:[1,2,3].map(n=>({question:'Synthetic Q '+n,marks:1,answer:'Synthetic answer'}))};
test('curated official PDF worksheet path validates file input and structured output without arbitrary retrieval',async()=>{
  const r=await runCompatibilitySmoke({id:'worksheet-pdf',model:luna,key:'test',fetcher:async(url,options)=>{
    if(url.startsWith('https://filestore.aqa.org.uk/'))return new Response(loadBenchmarkFixture('GM-A').paper.bytes,{headers:{'content-type':'application/pdf'}});
    const body=JSON.parse(options.body);
    assert.equal(body.model,'openai/'+luna);assert.equal(body.input[0].content.filter(x=>x.type==='input_file').length,1);
    return output(body,worksheet);
  }});
  assert.ok(r.ok,r.error?.message);assert.equal(r.outcome.questionCount,3);assert.equal(r.calls.length,1);assert.equal(r.officialFetches[0].status,200);
});
test('web research smoke validates genuine official citations and separate structured generation',async()=>{
  const r=await runCompatibilitySmoke({id:'worksheet-web',model:luna,key:'test',fetcher:async(url,options)=>{
    const body=JSON.parse(options.body);
    if(body.tools)return new Response(JSON.stringify({status:'completed',model:body.model,usage,output:[{type:'web_search_call',action:{sources:[{url:'https://www.aqa.org.uk/subjects/english/gcse/english-language-8700/specification'}]}},{content:[{type:'output_text',text:'Synthetic overview of reading comprehension.'}]}]}),{status:200});
    return output(body,worksheet);
  }});
  assert.ok(r.ok,r.error?.message);assert.equal(r.outcome.questionCount,3);assert.deepEqual(r.calls.map(c=>c.stage),['research','worksheet']);assert.match(r.outcome.sources[0],/^https:\/\/www.aqa.org.uk\//);
});
