import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {generateWorksheet,officialCurriculumSource} from '../api/_lib/worksheetGenerator.js';
import {worksheetLines,worksheetPdf,worksheetFilename} from '../src/assessment-centre/worksheetOutput.js';

const questions=[
  {question:'State the charge of an electron.',marks:1,answer:'Negative.'},
  {question:'State the location of a proton.',marks:1,answer:'Nucleus.'},
  {question:'Explain why an atom is neutral.',marks:2,answer:'Equal numbers of positive protons and negative electrons.'}
];
const result={title:'Atomic structure',source_summary:'GCSE atomic structure',source_sufficient:true,questions};
function mock(citedUrls=[]){
  const requests=[];
  const request=async(url,options)=>{
    requests.push({url,body:JSON.parse(options.body)});
    return {ok:true,json:async()=>({status:'completed',output:[
      {type:'web_search_call',action:{sources:citedUrls.map(url=>({type:'url',url}))}},
      {content:[{type:'output_text',text:JSON.stringify(result)}]}
    ]})};
  };
  return {request,requests};
}
const provider={key:'test-only',gateway:false};
const curriculum={qualification:'GCSE',exam_board:'AQA',subject:'Chemistry',topic:'Atomic structure',count:3};

test('source text generates questions without a qualification, board or web search',async()=>{
  const {request,requests}=mock();
  const out=await generateWorksheet({material:'Atoms contain protons, neutrons and electrons.',count:3},provider,request);
  assert.equal(out.mode,'material');
  assert.equal(out.qualification,'');
  assert.equal(out.exam_board,'');
  assert.equal(out.total_marks,4);
  assert.deepEqual(out.questions,questions);
  assert.ok(!requests[0].body.tools);
});

test('official UK curriculum search checks the requested board and keeps real source references',async()=>{
  const {request,requests}=mock(['https://www.aqa.org.uk/subjects/chemistry/gcse','https://qualifications.pearson.com/chemistry','https://aqa.org.uk.evil.example/spec']);
  const out=await generateWorksheet(curriculum,{...provider,gateway:true},request);
  assert.equal(requests[0].url,'https://ai-gateway.vercel.sh/v1/responses');
  assert.equal(requests[0].body.tools[0].type,'web_search');
  assert.deepEqual(out.sources,['https://www.aqa.org.uk/subjects/chemistry/gcse']);
  assert.equal(out.mode,'curriculum');
  assert.equal(officialCurriculumSource('https://qualifications.pearson.com/chemistry','Pearson Edexcel'),true);
  assert.equal(officialCurriculumSource('https://qualifications.pearson.com/chemistry','AQA'),false);
  assert.equal(officialCurriculumSource('https://www.gov.uk/government/publications/national-curriculum',''),true);
  await assert.rejects(generateWorksheet(curriculum,provider,mock(['https://qualifications.pearson.com/chemistry']).request),/No applicable official specification/);
});

test('video-only generation demands a source for the exact YouTube video',async()=>{
  const video='https://youtu.be/abcdefghijk';
  const out=await generateWorksheet({video,count:3},provider,mock(['https://www.youtube.com/watch?v=abcdefghijk']).request);
  assert.equal(out.mode,'video');
  await assert.rejects(generateWorksheet({video,count:3},provider,mock(['https://example.org/abcdefghijk','https://www.youtube.com/watch?v=ABCDEFGHIJK']).request),/transcript for this exact video/);
});

test('a student PDF and copied worksheet never include answers or private source references',()=>{
  const worksheet={...result,qualification:'GCSE',exam_board:'AQA',subject:'Chemistry',sources:['https://www.aqa.org.uk/teacher-source'],total_marks:4};
  const student=worksheetLines(worksheet,false).join('\n');
  assert.match(student,/Name ____/);
  assert.match(student,/State the charge/);
  assert.doesNotMatch(student,/Negative\.|teacher-source/);
  const studentPdf=worksheetPdf(worksheet,false);
  assert.equal(studentPdf.pageSize,'A4');
  assert.match(JSON.stringify(studentPdf),/State the charge/);
  assert.doesNotMatch(JSON.stringify(studentPdf),/Negative\.|teacher-source/);
  assert.match(JSON.stringify(worksheetPdf(worksheet,true)),/Negative\.|teacher-source/);
  assert.match(worksheetFilename(worksheet,true,'docx'),/Mark Scheme\.docx$/);
});

test('provider resource limits and network errors are explicit',async()=>{
  await assert.rejects(generateWorksheet(curriculum,provider,async()=>({ok:false,status:402})),/provider access or allowance/);
  await assert.rejects(generateWorksheet(curriculum,provider,async()=>{throw new DOMException('timeout','TimeoutError')}),/timed out/);
});

test('teacher worksheet route requires auth and returns worksheet from actual API action',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'worksheet-api-'));
  const previous={key:process.env.OPENAI_API_KEY,store:process.env.ASSESSMENT_CENTRE_STORE,dir:process.env.ASSESSMENT_CENTRE_LOCAL_DIR,fetch:globalThis.fetch};
  process.env.OPENAI_API_KEY='test-only';
  process.env.ASSESSMENT_CENTRE_STORE='local';
  process.env.ASSESSMENT_CENTRE_LOCAL_DIR=dir;
  try {
    const {default:handler}=await import('../api/_lib/assessmentCentre.js');
    async function call(action,body,token){
      const req={method:'POST',query:{action},body,headers:token?{authorization:'Bearer '+token}:{}};
      const res={statusCode:0,setHeader(){},end(raw){this.raw=raw;}};
      await handler(req,res);
      return {status:res.statusCode,body:JSON.parse(res.raw)};
    }
    const body={material:'Atoms contain subatomic particles.',count:3};
    assert.equal((await call('generate-worksheet',body)).status,401);
    const signup=await call('signup',{email:'worksheet@example.org',password:'longpassword',name:'Synthetic Test'});
    assert.equal(signup.status,200,JSON.stringify(signup.body));
    const {request}=mock();
    globalThis.fetch=request;
    const out=await call('generate-worksheet',body,signup.body.token);
    assert.equal(out.status,200,JSON.stringify(out.body));
    assert.equal(out.body.total_marks,4);
    assert.deepEqual(out.body.questions,questions);
  }finally{
    globalThis.fetch=previous.fetch;
    for(const [key,val] of [['OPENAI_API_KEY',previous.key],['ASSESSMENT_CENTRE_STORE',previous.store],['ASSESSMENT_CENTRE_LOCAL_DIR',previous.dir]]){
      if(val===undefined)delete process.env[key];else process.env[key]=val;
    }
    fs.rmSync(dir,{recursive:true,force:true});
  }
});
