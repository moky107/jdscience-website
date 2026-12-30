import test from 'node:test';
import assert from 'node:assert/strict';
import {draftReferenceCriteria,selectDraftReference} from '../api/_lib/standaloneReference.js';

const provider={key:'synthetic-test-only',gateway:true};
const chemistry={subject:'Chemistry',qualification:'GCSE',board:'AQA',topic:'Atomic structure',
  questions:[{label:'1(a)',prompt:'State the relative electrical charge of a proton.',maximum:1}]};
const history={subject:'History',qualification:'GCSE',board:'OCR',topic:'Sources and interpretations',
  questionContext:'Teacher-provided context: analyse the listed sources in their historical context.',
  questions:[{label:'2',prompt:'Explain two ways a source can help a historian interpret this event.',maximum:4}]};
const aqa='https://filestore.aqa.org.uk/resources/chemistry/specifications/AQA-8462-SP-2016.PDF';
const ocr='https://www.ocr.org.uk/qualifications/gcse/history-b-j411-from-2016/';
function mock({source=ocr,sourceKind='metadata',pdf=false,transform=x=>x}={}){
  const calls=[];
  const request=async(url,options={})=>{
    if(!options.body){
      calls.push({kind:'pdf',url,redirect:options.redirect});
      return pdf?new Response('%PDF-1.7 synthetic spec',{headers:{'Content-Type':'application/pdf'}}):
        new Response('not available',{status:404});
    }
    const body=JSON.parse(options.body);
    if(body.tools){
      calls.push({kind:'research',url,body});
      const output=[{content:[{type:'output_text',text:'Verified subject and topic assessment guidance.',annotations:sourceKind==='annotation'?[{type:'url_citation',url:source}]:[]}]}];
      if(sourceKind==='metadata')output.unshift({type:'web_search_call',action:{sources:[{type:'url',url:source}]}});
      if(sourceKind==='text')output[0].content[0].text+=' '+source;
      return new Response(JSON.stringify({status:'completed',output}));
    }
    const input=JSON.parse(body.input[0].content[0].text);
    calls.push({kind:'draft',url,body,input});
    const result={source_sufficient:true,questions:input.questions.map(q=>({
      label:q.label,maximum:q.maximum,supported:true,scoring:'points',
      criteria:[{min:0,max:q.maximum,description:'Original draft criterion matched to the evidence.'}],source_urls:[input.referenceSources[0]]
    }))};
    return new Response(JSON.stringify({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(transform(result))}]}]}));
  };
  return {request,calls};
}

test('exact catalogue source PDF is downloaded and passed to isolated drafting without web tools',async()=>{
  const {request,calls}=mock({pdf:true});
  const result=await draftReferenceCriteria(chemistry,provider,request);
  assert.equal(calls.length,2);
  assert.equal(calls[0].kind,'pdf');assert.equal(calls[0].url,aqa);assert.equal(calls[0].redirect,'error');
  assert.equal(calls[1].kind,'draft');assert.ok(!calls[1].body.tools);
  assert.deepEqual(result.sources,[aqa]);assert.equal(result.draft,true);assert.equal(result.requiresReview,true);
  assert.match(result.criteria,/NOT an official mark scheme/);assert.match(result.criteria,/maximum 1/);
  assert.equal(result.questions[0].maximum,1);assert.match(result.questions[0].criteria,/1 mark:/);
  const attached=calls[1].body.input[0].content.find(c=>c.type==='input_file');
  assert.match(Buffer.from(attached.file_data.split(',')[1],'base64').toString(),/synthetic spec/);
  assert.ok(!result.grade&&!result.gradeBoundaries);
});

test('verified web lookup uses only subject-level teacher metadata, not questions, context or student data',async()=>{
  const {request,calls}=mock({sourceKind:'annotation'});
  const input={...history,student_name:'PRIVATE_LEARNER_NAME',student_answer:'PRIVATE_LEARNER_WORK',scan:'data:image/png;base64,PRIVATE_SCAN',
    questions:history.questions.map(q=>({...q,student_response:'PRIVATE_EMBEDDED_ANSWER',student_name:'PRIVATE_Q_NAME'}))};
  const result=await draftReferenceCriteria(input,provider,request);
  assert.equal(calls.length,2);assert.equal(calls[0].kind,'research');assert.equal(calls[1].kind,'draft');
  assert.deepEqual(JSON.parse(calls[0].body.input),{subject:'History',qualification:'GCSE',board:'OCR',topic:'Sources and interpretations'});
  assert.deepEqual(calls[0].body.tools[0].filters.allowed_domains,['ocr.org.uk']);
  assert.doesNotMatch(JSON.stringify(calls[0].body),/Teacher-provided context|Explain two ways|PRIVATE_/);
  assert.doesNotMatch(JSON.stringify(calls),/PRIVATE_/);
  assert.match(calls[1].input.questionContext,/Teacher-provided context/);
  assert.match(calls[1].input.questions[0].prompt,/Explain two ways/);
  assert.equal(calls[1].body.tools,undefined);assert.deepEqual(result.sources,[ocr]);
});

test('wrong board, deceptive domain, generic homepage and naked model-written source URLs fail closed',async()=>{
  for(const options of [
    {source:'https://www.aqa.org.uk/subjects/history/gcse/specification'},
    {source:'https://ocr.org.uk.example.invalid/qualifications/history/'},
    {source:'https://www.ocr.org.uk/'},
    {source:ocr,sourceKind:'text'}
  ]){
    const {request,calls}=mock(options);
    await assert.rejects(()=>draftReferenceCriteria(history,provider,request),/No applicable official reference was verified.*teacher-approved marking criteria/);
    assert.equal(calls.length,1);
  }
});

test('catalogue failure uses real research citations, never silently invents source',async()=>{
  const {request,calls}=mock({source:aqa,pdf:false});
  const result=await draftReferenceCriteria(chemistry,provider,request);
  assert.deepEqual(calls.map(x=>x.kind),['pdf','research','draft']);assert.deepEqual(result.sources,[aqa]);
  const bad=mock({source:aqa,pdf:false,sourceKind:'text'});
  await assert.rejects(()=>draftReferenceCriteria(chemistry,provider,bad.request),/No applicable official reference/);
});

test('non-science and FE curated matches are explicit; withdrawn/ambiguous course is not substituted',()=>{
  const select=(subject,qualification,board,topic='')=>selectDraftReference({subject,qualification,board,topic,questionContext:''});
  assert.match(select('English Language','GCSE','AQA').title,/8700/);
  assert.match(select('English Literature','GCSE','AQA').title,/8702/);
  assert.match(select('English','Functional Skills Level 2','Pearson Edexcel').title,/Levels 1 and 2/);
  assert.match(select('Health and Social Care','BTEC Level 3 National Extended Certificate','Pearson Edexcel').url,/Health-and-Social-Care/);
  assert.match(select('Applied Science','BTEC Level 3 National (2016)','Pearson Edexcel').url,/Applied-Science/);
  assert.match(select('Health','T-Level','Pearson Edexcel').url,/TLevels\/health\/2026/);
  assert.equal(select('Health and Social Care','BTEC','Pearson Edexcel'),null);
  assert.equal(select('Health and Social Care','BTEC Level 3 AAQ','Pearson Edexcel'),null);
  assert.equal(select('Health','T-Level','NCFE'),null);
});

test('draft must match exact labels, validated point allocations and actual source URLs',async()=>{
  for(const transform of [
    r=>({...r,source_sufficient:false}),
    r=>({...r,questions:[{...r.questions[0],label:'3'}]}),
    r=>({...r,questions:[{...r.questions[0],maximum:5}]}),
    r=>({...r,questions:[{...r.questions[0],source_urls:['https://invented.invalid/mark-scheme.pdf']}]}),
    r=>({...r,questions:[{...r.questions[0],criteria:[{min:0,max:3,description:'Wrong total'}]}]})
  ]){
    const {request}=mock({transform});
    await assert.rejects(()=>draftReferenceCriteria(history,provider,request),/teacher-approved marking criteria/);
  }
});

test('extended English or FE band criteria cover the teacher-specified maximum exactly',async()=>{
  const banded=r=>({...r,questions:[{...r.questions[0],scoring:'bands',criteria:[
    {min:0,max:0,description:'No creditable evidence.'},
    {min:1,max:2,description:'Basic relevant explanation.'},
    {min:3,max:4,description:'Developed evaluation with evidence.'}
  ]}]});
  const {request}=mock({transform:banded});
  const result=await draftReferenceCriteria(history,provider,request);
  assert.match(result.questions[0].criteria,/3–4 marks/);
  const wrong=mock({transform:r=>{
    const b=banded(r);b.questions[0].criteria[2].min=4;return b;
  }});
  await assert.rejects(()=>draftReferenceCriteria(history,provider,wrong.request),/gaps or overlaps/);
});

test('missing questions, personal-data indicators and unknown board are rejected before contact',async()=>{
  for(const input of [
    {...history,questions:[]},{...history,questions:[{...history.questions[0],maximum:undefined}]},
    {...history,questions:[{...history.questions[0],prompt:'Learner name: Synthetic Person'}]},
    {...history,questionContext:'student response: private work'},
    {...history,topic:'Contact learner at student@example.org'},
    {...history,board:'Unknown vendor'},
  ]){
    const m=mock();
    await assert.rejects(()=>draftReferenceCriteria(input,provider,m.request));
    assert.equal(m.calls.length,0);
  }
});
