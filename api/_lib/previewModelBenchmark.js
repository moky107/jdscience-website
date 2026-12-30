// TEMPORARY synthetic-only preview benchmark. Never merge this branch.
import {createHash,timingSafeEqual} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {grade} from './schemeGrader.js';
import {gradeMarkit} from './markitGrader.js';
import {generateWorksheet} from './worksheetGenerator.js';

const BRANCH='codex/preview-marking-model-benchmark-20261230';
const ACTIVE_HASH='7f4ffe736aae5a2164b4c38320f008daac337a94c8583be70704221c08e32c8d';
const FIXTURE_DIRECTORY=new URL('./preview-model-fixtures/',import.meta.url);
const MODELS=Object.freeze({
  'gpt-6.1-terra':{input:0.000001,output:0.000005},
  'gpt-6-luna':{input:0.0000001,output:0.0000005}
});
const fixtures=Object.freeze(['GM-A','GM-B','GE-A','GE-B','FS-A','FS-B','HC-A','HC-B','TL-A','TL-B']);
const MAX_OUTPUT_TOKENS=16000;
const EXTRA=Object.freeze({'worksheet-pdf':'gpt-6-luna','worksheet-web':'gpt-6-luna','online-typed':'gpt-6.1-terra'});
const AQA_PDF='https://filestore.aqa.org.uk/resources/chemistry/specifications/AQA-8462-SP-2016.PDF';
const MAX_FIXTURE_PDF_BYTES=300000;
const TIMEOUT=45000;
function value(headers,name){
  const h=typeof headers?.get==='function'?headers.get(name):headers?.[name]??headers?.[name.toLowerCase()];
  return typeof h==='string'?h.trim():'';
}
function authorised(req,hash){
  const provided=value(req.headers,'x-jds-benchmark-key');
  if(!provided||provided.length>100||! /^[0-9a-f]{64}$/.test(hash))return false;
  const got=createHash('sha256').update(provided).digest(),expected=Buffer.from(hash,'hex');
  return timingSafeEqual(got,expected);
}
function cleanUsage(input){
  const n=value=>Number.isFinite(value)&&value>=0?value:null;
  return {input_tokens:n(input?.input_tokens),output_tokens:n(input?.output_tokens),total_tokens:n(input?.total_tokens),
    cached_input_tokens:n(input?.input_tokens_details?.cached_tokens),reasoning_tokens:n(input?.output_tokens_details?.reasoning_tokens)};
}
function file(name,readFile){
  const bytes=readFile(new URL(name,FIXTURE_DIRECTORY));
  if(!Buffer.isBuffer(bytes)||bytes.length>MAX_FIXTURE_PDF_BYTES||bytes.length===0||bytes.subarray(0,5).toString()!=='%PDF-')throw Error('Invalid fixed synthetic PDF fixture.');
  return {name,bytes};
}
export function loadBenchmarkFixture(id,{readFile=readFileSync}={}){
  if(!fixtures.includes(id))throw Error('Invalid fixed fixture.');
  const manifest=JSON.parse(readFile(new URL('reference.json',FIXTURE_DIRECTORY),'utf8'));
  const [subjectId,scriptId]=id.split('-');
  if(manifest.synthetic!==true||!Array.isArray(manifest.cases)||manifest.cases.length!==5)throw Error('Only the fixed synthetic manifest is allowed.');
  const c=manifest.cases.find(x=>x.id===subjectId);
  const s=c?.scripts?.find(x=>x[0]===scriptId);
  if(!c||!s||c.questions?.length!==3||s[2]?.length!==3)throw Error('Invalid fixed fixture reference.');
  // Never put reference answers, marks, hold labels or learner transcripts in model input.
  const questions=c.questions.map(([label,prompt,maximum,criteria])=>({id:'q'+label,question_number:String(label),prompt,marks_available:maximum,question_type:'extended',expected_answer:criteria}));
  return {id,subject:c.subject,qualification:c.qualification,board:c.board,mode:c.mode,paper:file(subjectId+'-paper.pdf',readFile),
    scheme:file(subjectId+'-scheme.pdf',readFile),scan:file(id+'-scan.pdf',readFile),questions,expected:s[2],holdLabels:s[3]};
}
export async function runSyntheticBenchmark({fixture,key,fetcher=fetch}){
  if(!fixtures.includes(fixture.id))throw Error('Unsupported benchmark fixture.');
  const calls=[],seen=new Set();
  const start=Date.now();
  // Invoke the actual migration branch Markit dual adapter unchanged. The
  // wrapper only records synthetic test results and usage; it refuses a
  // non-Gateway route or a model outside the exact candidate pair.
  const request=async(url,options)=>{
    const body=JSON.parse(options.body),model=String(body.model||'').replace(/^openai\//,'');
    if(url!=='https://ai-gateway.vercel.sh/v1/responses'||options.method!=='POST'||!Object.hasOwn(MODELS,model)||body.model!=='openai/'+model||body.store!==false||
       body.text?.format?.name!=='markit_grade'||!body.text.format.strict||body.text.format.type!=='json_schema'||body.reasoning?.effort!=='low'||body.max_output_tokens!==MAX_OUTPUT_TOKENS)
      throw Error('Unexpected migration model request options.');
    if(seen.has(model)||seen.size>=2)throw Error('One request per independent model only.');
    seen.add(model);
    const attachments=body.input?.flatMap(message=>message.content||[]).filter(part=>part.type==='input_file'||part.type==='input_image');
    if(attachments?.length!==3||attachments.some(part=>part.type!=='input_file'||!part.file_data?.startsWith('data:application/pdf;base64,')))throw Error('Unexpected fixed fixture attachment.');
    const started=Date.now();
    let response;
    try{response=await fetcher(url,options);}catch(e){calls.push({model:'openai/'+model,httpStatus:null,providerStatus:'request_error',elapsedMs:Date.now()-started,usage:cleanUsage(null),estimatedCostUsd:null,rows:[]});throw e;}
    const meta=await response.clone().json().catch(()=>null),usage=cleanUsage(meta?.usage);
    const estimate=usage.input_tokens!=null&&usage.output_tokens!=null?usage.input_tokens*MODELS[model].input+usage.output_tokens*MODELS[model].output:null;
    let raw=[];
    try{const parsed=JSON.parse(meta?.output?.flatMap(o=>o.content||[]).find(c=>c.type==='output_text')?.text);if(Array.isArray(parsed.results))raw=parsed.results;}catch{}
    const rows=fixture.questions.map((q,i)=>{
      const r=raw.find(v=>v?.label===q.question_number)||{};
      return {label:q.question_number,expected:fixture.expected[i],mark:Number.isFinite(r.mark)?r.mark:null,confidence:typeof r.confidence==='string'?r.confidence:null,
        scan_page:Number.isSafeInteger(r.scan_page)?r.scan_page:null,transcription:String(r.transcription||'').slice(0,1500),feedback:String(r.feedback||'').slice(0,700),review_reason:String(r.review_reason||'').slice(0,500)};
    });
    calls.push({model:'openai/'+model,providerModel:typeof meta?.model==='string'?meta.model.slice(0,100):null,httpStatus:response.status,providerStatus:meta?.status||null,
      elapsedMs:Date.now()-started,usage,estimatedCostUsd:estimate==null?null:Number(estimate.toFixed(8)),rows});
    return response;
  };
  let rows=[],failure=null;
  try{
    const suggestions=await gradeMarkit({paper:fixture.paper,scheme:fixture.scheme,scan:fixture.scan,questions:fixture.questions,provider:{key,gateway:true},request,
      context:{subject:fixture.subject,qualification:fixture.qualification,board:fixture.board,grade_mode:fixture.mode==='criteria'?'criteria':'marks',source_mode:'uploaded',criteria_text:'Apply the supplied teacher-approved local rubric.'}});
    rows=suggestions.map((v,i)=>({label:fixture.questions[i].question_number,expected:fixture.expected[i],mark:v.mark,confidence:v.confidence,scan_page:v.scan_page,
      scan_page_verified:v.scan_page_verified===true,transcription:String(v.transcription||'').slice(0,1500),feedback:String(v.feedback||'').slice(0,700),review_reason:String(v.review_reason||'').slice(0,500)}));
  }catch(e){failure={message:String(e?.message||'Benchmark marking failed.').slice(0,180)};}
  return {fixture:fixture.id,subject:fixture.subject,qualification:fixture.qualification,gradingMode:fixture.mode,reasoning:'low',responseSchema:'markit_grade',
    maxOutputTokens:MAX_OUTPUT_TOKENS,elapsedMs:Date.now()-start,calls,estimatedCostUsd:calls.length===2&&calls.every(c=>c.estimatedCostUsd!=null)?Number(calls.reduce((s,c)=>s+c.estimatedCostUsd,0).toFixed(8)):null,
    estimatedCostNote:'Uncached catalogue rate estimate; actual usage is reported by the provider.',ok:!failure,error:failure,rows};
}
export async function runCompatibilitySmoke({id,model,key,fetcher=fetch,readFile=readFileSync}){
  if(!Object.hasOwn(EXTRA,id)||EXTRA[id]!==model)throw Error('Unsupported fixed compatibility fixture.');
  const calls=[],officialFetches=[];
  const start=Date.now();
  const request=async(url,options)=>{
    // Only the exact curated AQA curriculum specification may be read outside Gateway.
    if(url===AQA_PDF&&id==='worksheet-pdf'&&officialFetches.length===0&&(!options.method||options.method==='GET')){
      const response=await fetcher(url,options);
      officialFetches.push({status:response.status});return response;
    }
    if(url!=='https://ai-gateway.vercel.sh/v1/responses'||options.method!=='POST')throw Error('Unexpected compatibility endpoint.');
    const body=JSON.parse(options.body);
    if(body.model!=='openai/'+model||body.store!==false||body.reasoning?.effort!=='low'||!Number.isSafeInteger(body.max_output_tokens)||body.max_output_tokens<1||body.max_output_tokens>MAX_OUTPUT_TOKENS)
      throw Error('Unexpected migration model request options.');
    const stage=body.tools?.some(t=>t.type==='web_search')?'research':body.text?.format?.name;
    const allowed=id==='worksheet-web'?['research','worksheet']:id==='worksheet-pdf'?['worksheet']:['marking'];
    if(!allowed.includes(stage)||calls.length>=allowed.length||calls.some(c=>c.stage===stage))throw Error('Unexpected compatibility request stage.');
    if(stage==='research'&&(body.tool_choice!=='required'||body.text?.format||body.max_output_tokens>5000))throw Error('Unexpected web research schema.');
    if(stage!=='research'&&(!body.text?.format?.strict||body.text.format.type!=='json_schema'))throw Error('Strict schema is required.');
    const attachmentCount=body.input?.flatMap?.(message=>message.content||[])?.filter(part=>part.type==='input_file'||part.type==='input_image').length||0;
    if((id==='worksheet-pdf'&&attachmentCount!==1)||(id==='worksheet-web'&&attachmentCount!==0)||(id==='online-typed'&&attachmentCount!==2))throw Error('Unexpected compatibility attachments.');
    const response=await fetcher(url,options),meta=await response.clone().json().catch(()=>null);
    const usage=cleanUsage(meta?.usage),searchCalls=meta?.output?.filter(o=>o.type==='web_search_call').length||0;
    const estimate=usage.input_tokens!=null&&usage.output_tokens!=null?usage.input_tokens*MODELS[model].input+usage.output_tokens*MODELS[model].output+searchCalls*.01:null;
    calls.push({stage,httpStatus:response.status,providerStatus:meta?.status||null,providerModel:meta?.model||null,attachmentCount,maxOutputTokens:body.max_output_tokens,usage,searchCalls,estimatedCostUsd:estimate==null?null:Number(estimate.toFixed(8))});
    return response;
  };
  let outcome=null,error=null;
  try{
    if(id==='online-typed'){
      const fixture=loadBenchmarkFixture('GM-A',{readFile}),question=fixture.questions[0];
      const suggestions=await grade({paper:fixture.paper,scheme:fixture.scheme,questions:[question],answers:[{question_id:question.id,student_answer:'48 × 0.25 = 12; 48 - 12 = £36'}],gateway:true,key,request,timeout:TIMEOUT});
      outcome={expected:3,mark:suggestions[0].mark,confidence:suggestions[0].confidence,feedback:suggestions[0].feedback};
    }else{
      const input=id==='worksheet-pdf'?{subject:'Chemistry',qualification:'GCSE',exam_board:'AQA',topic:'Atomic structure and isotopes',count:3}:
        {subject:'English Language',qualification:'GCSE',exam_board:'AQA',topic:'Reading comprehension and language analysis',count:3};
      const worksheet=await generateWorksheet(input,{key,gateway:true},request);
      outcome={questionCount:worksheet.questions.length,totalMarks:worksheet.total_marks,sources:worksheet.sources,title:worksheet.title};
    }
  }catch(e){error={message:String(e?.message||'Compatibility smoke failed.').slice(0,180)};}
  return {fixture:id,model:'openai/'+model,reasoning:'low',elapsedMs:Date.now()-start,calls,officialFetches,
    estimatedCostUsd:calls.every(c=>c.estimatedCostUsd!=null)?Number(calls.reduce((s,c)=>s+c.estimatedCostUsd,0).toFixed(8)):null,ok:!error,error,outcome};
}
export function makePreviewBenchmarkHandler({env=process.env,hash=ACTIVE_HASH,fetcher=fetch,readFile=readFileSync}={}){
  const used=new Set();
  return async function handler(req,res){
    res.setHeader('Cache-Control','no-store');
    // Even accidental production inclusion cannot access this route.
    if(env.VERCEL_ENV!=='preview'||env.VERCEL_GIT_COMMIT_REF!==BRANCH||!authorised(req,hash))return res.status(404).json({error:'Not found'});
    if(req.method!=='POST')return res.status(405).json({error:'Method not allowed'});
    if(req.body&&Object.keys(req.body).length)return res.status(400).json({error:'Fixed synthetic fixtures only; no request body'});
    if(Object.keys(req.query||{}).some(k=>!['kind','fixture','model'].includes(k)))return res.status(400).json({error:'Unknown parameter'});
    const id=req.query?.fixture,model=req.query?.model;
    if(typeof id!=='string'||typeof model!=='string'||(fixtures.includes(id)?model!=='dual':!Object.hasOwn(EXTRA,id)||EXTRA[id]!==model))return res.status(400).json({error:'Unknown fixed model/fixture'});
    // Use this deployment's Vercel OIDC; never retrieve, create or expose an API key.
    const key=env.VERCEL_OIDC_TOKEN?.trim()||value(req.headers,'x-vercel-oidc-token');
    if(!key||env.ASSESSMENT_AI_GATEWAY==='0')return res.status(503).json({error:'Preview Gateway OIDC unavailable'});
    const once=id+':'+model;
    if(used.has(once))return res.status(409).json({error:'This model/fixture already ran on this instance; do not retry automatically'});
    let fixture;
    try{if(fixtures.includes(id))fixture=loadBenchmarkFixture(id,{readFile});}catch{return res.status(500).json({error:'Fixed fixture is unavailable'});}
    used.add(once);
    const result=fixture?await runSyntheticBenchmark({fixture,key,fetcher}):await runCompatibilitySmoke({id,model,key,fetcher,readFile});
    return res.status(result.ok?200:502).json(result);
  };
}
export default makePreviewBenchmarkHandler();
