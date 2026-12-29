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
  const r={label:q.question_number,mark:1,feedback:'Explain the graph.',evidence:'One point',confidence:'low',review_reason:'Unclear graph label',strength:'You plotted a data point.',improvement:'The axis label is missing.',next_step:'Practise drawing a labelled graph.'};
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
  assert.equal(result.strength,'You plotted a data point.');
  assert.equal(result.improvement,'The axis label is missing.');
  assert.equal(result.next_step,'Practise drawing a labelled graph.');
  r.confidence='high'; r.mark=null; assert.equal((await run())[0].confidence,'low');
  r.mark=3; await assert.rejects(run,/Invalid AI/);
  r.mark=1; r.label='2'; await assert.rejects(run,/Invalid AI/);
});

import {markingProvider} from '../api/_lib/markingProvider.js';
test('provider keys are scoped to the intended endpoint',()=>{
  const oidc={VERCEL_OIDC_TOKEN:'temporary',VERCEL_ENV:'production'};
  assert.deepEqual(markingProvider(oidc),{key:'temporary',gateway:true});
  assert.deepEqual(markingProvider({...oidc,VERCEL_ENV:'preview'}),{key:'temporary',gateway:true});
  assert.equal(markingProvider({VERCEL_ENV:'production'}),null);
  assert.equal(markingProvider({...oidc,ASSESSMENT_AI_GATEWAY:'0'}),null);
  assert.deepEqual(markingProvider({VERCEL_OIDC_TOKEN:'temporary',ASSESSMENT_AI_GATEWAY:'1'}),{key:'temporary',gateway:true});
  assert.deepEqual(markingProvider({...oidc,OPENAI_API_KEY:'direct',AI_GATEWAY_API_KEY:'gateway'}),{key:'direct',gateway:false});
  assert.deepEqual(markingProvider({VERCEL:'1',VERCEL_ENV:'production'},{headers:{'x-vercel-oidc-token':'from-request'}}),{key:'from-request',gateway:true});
  assert.equal(markingProvider({},{headers:{'x-vercel-oidc-token':'spoofed'}}),null);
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


import {sketchBook,researchCriteria} from '../api/_lib/schemeGrader.js';
import {detectParts,choiceOptions} from '../src/assessment-centre/questionParts.js';
test('question import keeps MCQ choices and all nested parts in order',()=>{
  const rows=detectParts('1 Which gas?\nA Oxygen\nB Carbon dioxide\nC Nitrogen\nD Hydrogen\n[1]\n2 (a) Draw a graph. [2]\n(b)(i) Name a variable. [1]\n(ii) Explain it. [2]\n3.1 Calculate. [2]');
  assert.deepEqual(rows.map(x=>x.question_number),['1','2(a)','2(b)(i)','2(b)(ii)','3.1']);
  assert.equal(rows[0].question_type,'mcq');
  assert.deepEqual(choiceOptions(rows[0].prompt).map(x=>x.letter),['A','B','C','D']);
  assert.equal(markAnswer({...rows[0],expected_answer:'B'},'B').suggested_mark,1);
});
test('separate drawings survive answer storage and are embedded in an exact-label booklet',async()=>{
  const sketch={p:1,s:true,d:[10,20,300,400,550,100]};
  const answer=pack('my working',[sketch]);
  assert.deepEqual(unpack(answer),{text:'my working',items:[sketch]});
  assert.equal(markAnswer(q,answer).flag_status,'amber');
  const booklet=await sketchBook([{label:q.question_number,items:[sketch]},{label:'2',items:[]}]);
  assert.equal(booklet.pageByLabel[q.question_number],1);
  assert.equal((await PDFDocument.load(booklet.bytes)).getPageCount(),1);
  const doc=await PDFDocument.create();doc.addPage();const bytes=Buffer.from(await doc.save());
  await grade({paper:{name:'paper.pdf',bytes},scheme:{name:'scheme.pdf',bytes},questions:[q],answers:[{question_id:q.id,student_answer:answer}],key:'fake',
    request:async(url,opts)=>{
      const content=JSON.parse(opts.body).input[0].content;
      assert.equal(content[1].file_data.split(',')[1],bytes.toString('base64'));
      assert.equal(content.at(-2).filename,'document.pdf');
      assert.equal(JSON.parse(content.at(-1).text)[0].separateDrawingPage,1);
      return {ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({results:[{label:q.question_number,mark:1,confidence:'low',review_reason:'Review sketch',feedback:'Label axes',evidence:'Axis'}]})}]}]})};
    }});
});
test('online reference research searches teacher question text only and forces review',async()=>{
  const questions=[{...q,prompt:'Describe photosynthesis'}];
  const reference=await researchCriteria({questions,key:'fake',request:async(url,opts)=>{
    const body=JSON.parse(opts.body);assert.equal(body.tools[0].type,'web_search');assert.equal(body.store,false);
    assert.equal(JSON.parse(body.input)[0].prompt,'Describe photosynthesis');
    assert.ok(!body.input.includes('expected_answer'));
    return {ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:'One point for light energy.',annotations:[{type:'url_citation',url:'https://example.org/science'}]}]}]})};
  }});
  assert.deepEqual(reference.sources,['https://example.org/science']);
  const doc=await PDFDocument.create();doc.addPage();const bytes=Buffer.from(await doc.save());
  const [result]=await grade({paper:{name:'paper.pdf',bytes},reference,questions,answers:[{question_id:q.id,student_answer:'Light energy'}],key:'fake',request:async(url,opts)=>{
    assert.ok(opts.body.includes('Reference-based draft criteria'));
    return {ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({results:[{label:q.question_number,mark:1,confidence:'high',review_reason:'',feedback:'Good',evidence:'Light energy'}]})}]}]})};
  }});
  assert.equal(result.confidence,'low');assert.deepEqual(result.sources,reference.sources);
});

import {questionPageHints} from '../src/assessment-centre/questionParts.js';
test('PDF question navigation follows exact labels across source pages without inventing a page',()=>{
  const questions=[{id:'a',question_number:'1'},{id:'b',question_number:'2(a)'},{id:'c',question_number:'2(b)(i)'},{id:'d',question_number:'2(b)(ii)'},{id:'e',question_number:'7'}];
  assert.deepEqual(questionPageHints(['1 Which gas? [1]','2(a) Draw the graph [2]\n(b)(i) Name a variable [1]','(ii) Explain [2]'],questions),{a:1,b:2,c:2,d:3});
  assert.deepEqual(questionPageHints(['1 Which gas? [1]','1 Repeated label [1]'],questions),{});
  assert.deepEqual(questionPageHints(['',''],questions),{});
});

import {questionSourceRanges,sourceRangeFor} from '../src/assessment-centre/questionParts.js';
test('import links every part to source pages including shared earlier diagrams and image-only continuation',()=>{
  const pages=['1 Name the gas [1]','2 Study the diagram\n(a) Name the part [1]','','(b) Explain the graph [2]','3 Complete the table [2]'];
  const qs=[{id:'a',question_number:'1'},{id:'b',question_number:'2(a)'},{id:'c',question_number:'2(b)'},{id:'d',question_number:'3'}];
  const ranges=questionSourceRanges(pages,qs);
  assert.deepEqual(ranges,{a:[1,1],b:[2,4],c:[2,4],d:[5,5]});
  assert.deepEqual(sourceRangeFor({...qs[1],area:{source_pages:[3,4]}},ranges),[3,4]);
  assert.deepEqual(questionSourceRanges(['1 First [1]','1 Repeat [1]'],[qs[0]]),{});
});
