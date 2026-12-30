import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {generateWorksheet,officialCurriculumSource} from '../api/_lib/worksheetGenerator.js';
import {worksheetLines,worksheetPdf,worksheetFilename} from '../src/assessment-centre/worksheetOutput.js';
import {findOfficialSpecification,downloadOfficialSpecification} from '../api/_lib/worksheetSpecification.js';

const questions=[
  {question:'State the charge of an electron.',marks:1,answer:'Negative.'},
  {question:'State the location of a proton.',marks:1,answer:'Nucleus.'},
  {question:'Explain why an atom is neutral.',marks:2,answer:'Equal numbers of positive protons and negative electrons.'}
];
const result={title:'Atomic structure',source_summary:'GCSE atomic structure',source_sufficient:true,questions};
function mock(citedUrls=[],{specification=false,annotations=false}={}){
  const requests=[];
  const request=async(url,options)=>{
    if(!options.body){
      requests.push({url,body:null,method:options.method,redirect:options.redirect});
      return specification?new Response('%PDF-1.7 mock official specification',{headers:{'Content-Type':'application/pdf'}}):new Response('not available',{status:404});
    }
    const body=JSON.parse(options.body);
    requests.push({url,body});
    if(body.tools){
      const refs=annotations?[]:[{type:'web_search_call',action:{sources:citedUrls.map(url=>({type:'url',url}))}}];
      return {ok:true,json:async()=>({status:'completed',output:[
        ...refs,{content:[{type:'output_text',text:'Official scope: atoms and isotopes.',annotations:annotations?citedUrls.map(url=>({type:'url_citation',url})):[]}]}
      ]})};
    }
    return {ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(result)}]}]})};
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
  const research=requests.find(r=>r.body?.tools);
  const generation=requests.find(r=>r.body?.text?.format?.type==='json_schema');
  assert.equal(research.url,'https://ai-gateway.vercel.sh/v1/responses');
  assert.equal(research.body.tools[0].type,'web_search');
  assert.deepEqual(research.body.tools[0].filters.allowed_domains,['aqa.org.uk']);
  assert.equal(research.body.text,undefined);
  assert.equal(generation.body.tools,undefined);
  assert.match(generation.body.input[0].content[0].text,/Official scope: atoms and isotopes/);
  assert.deepEqual(out.sources,['https://www.aqa.org.uk/subjects/chemistry/gcse']);
  assert.equal(out.mode,'curriculum');
  assert.equal(officialCurriculumSource('https://qualifications.pearson.com/chemistry','Pearson Edexcel'),true);
  assert.equal(officialCurriculumSource('https://qualifications.pearson.com/chemistry','AQA'),false);
  assert.equal(officialCurriculumSource('https://www.gov.uk/government/publications/national-curriculum',''),true);
  await assert.rejects(generateWorksheet(curriculum,provider,mock(['https://qualifications.pearson.com/chemistry']).request),/No applicable official specification/);
});

test('catalogue match downloads actual official PDF and includes it in the AI request before returning a citation',async()=>{
  const ref=findOfficialSpecification({qualification:'GCSE',subject:'Chemistry',board:'AQA'});
  assert.equal(ref.url,'https://filestore.aqa.org.uk/resources/chemistry/specifications/AQA-8462-SP-2016.PDF');
  assert.equal(findOfficialSpecification({qualification:'IGCSE',subject:'Chemistry',board:'AQA'}),null);
  assert.equal(findOfficialSpecification({qualification:'T-Level',subject:'Science',board:'NCFE'}),null);
  assert.equal(findOfficialSpecification({qualification:'A-Level',subject:'Biology',board:'Pearson Edexcel'}),null);
  const {request,requests}=mock([],{specification:true});
  const out=await generateWorksheet(curriculum,provider,request);
  assert.deepEqual(out.sources,[ref.url]);
  assert.equal(requests[0].redirect,'error');
  assert.equal(requests[1].body.tools,undefined);
  const attached=requests[1].body.input[0].content.find(c=>c.type==='input_file');
  assert.match(Buffer.from(attached.file_data.split(',')[1],'base64').toString(),/mock official specification/);
  assert.equal(await downloadOfficialSpecification({url:'https://example.com/spec.pdf'},request),null);
  assert.equal(await downloadOfficialSpecification(ref,async()=>new Response('not a PDF',{headers:{'Content-Type':'application/pdf'}})),null);
});

test('plain research citations are accepted, but model-invented URLs in unannotated prose are not',async()=>{
  const source='https://www.aqa.org.uk/subjects/chemistry/gcse';
  const out=await generateWorksheet(curriculum,provider,mock([source],{annotations:true}).request);
  assert.deepEqual(out.sources,[source]);
  await assert.rejects(generateWorksheet(curriculum,provider,async(url,options)=>{
    if(!options.body)return new Response('not available',{status:404});
    return {ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:'Official AQA: '+source}]}]})};
  }),/No applicable official specification/);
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
