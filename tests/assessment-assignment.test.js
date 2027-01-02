import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'ac-api-'));
process.env.ASSESSMENT_CENTRE_STORE = 'local';
process.env.ASSESSMENT_CENTRE_LOCAL_DIR = dir;
const { default: handler } = await import('../api/_lib/assessmentCentre.js');

async function call(action, { method = 'GET', query = {}, body, token, raw } = {}) {
  const req = { method, query: { action, ...query }, headers: token ? { authorization: `Bearer ${token}` } : {}, body: raw ?? body };
  const res = { statusCode: 0, headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(v) { this.raw = v; } };
  await handler(req, res);
  let json = null;
  try { json = JSON.parse(res.raw); } catch { /* binary */ }
  return { status: res.statusCode, body: json, res };
}

const iso = ms => new Date(Date.now() + ms).toISOString();
import {PDFDocument} from 'pdf-lib';
async function pdf(lines){
  const doc=await PDFDocument.create(),page=doc.addPage();
  lines.forEach((line,i)=>page.drawText(line,{x:30,y:750-i*20,size:12}));
  return Buffer.from(await doc.save());
}
test('assignment upload, teacher-only feedback and individual release',async ctx=>{
  const live=process.env.JD_LIVE_ASSIGNMENT==='1';
  const key=process.env.OPENAI_API_KEY;
  ctx.after(()=>{
    if(key)process.env.OPENAI_API_KEY=key;else delete process.env.OPENAI_API_KEY;
    fs.rmSync(dir,{recursive:true,force:true});
  });
  const account=async email=>(await call('signup',{method:'POST',body:{email,name:'Demo teacher',password:'example-only-password'}})).body.token;
  const token=await account('course@example.org'),other=await account('other@example.org');
  async function upload(name,lines){
    const query={name,type:'application/pdf'};
    const r=await call('upload',{method:'POST',token,query,raw:await pdf(lines)});
    assert.equal(r.status,200);
    return {...query,key:r.body.key};
  }
  const paper=await upload('brief.pdf',['Describe how temperature affects enzymes and explain the results of the investigation.']);
  const mark_scheme=await upload('criteria.pdf',['P1 Describe a pattern using at least two measurements.','M1 Explain the fall in activity above the optimum in terms of active site shape.']);
  const body={title:'Enzyme investigation',start_time:iso(-60000),end_time:iso(3600000),type:'assignment',results_release:'teacher',paper,mark_scheme,
    questions:[{question_type:'extended',question_number:'1',marks_available:0,prompt:'Use the criterion codes. Focus on the difference between describing and explaining.'}]};
  const post=(action,body,auth=token)=>call(action,{method:'POST',token:auth,body});
  assert.equal((await post('create',{...body,paper:null,mark_scheme:null})).status,400);
  const briefOnly=await post('create',{...body,title:'Brief-only unit assignment',mark_scheme:null});assert.equal(briefOnly.status,200,JSON.stringify(briefOnly.body));
  const rubricOnly=await post('create',{...body,title:'Rubric-only unit assignment',paper:null});assert.equal(rubricOnly.status,200,JSON.stringify(rubricOnly.body));
  const created=await post('create',body);
  assert.equal(created.status,200,JSON.stringify(created.body));
  const {id,access_code:code}=created.body.assessment;
  const {submission_id:s,token:t,personal_secret}=(await post('join',{code,name:'Synthetic learner',agreed:true},null)).body;
  const sit=async()=> (await call('sit',{query:{s,t}})).body;
  const work=await pdf(['At 20 C the enzyme produced 3 ml of gas per minute. At 37 C it produced 8 ml.','At 65 C it produced 1 ml. The rate rose to 37 C, then fell.']);
  const send=(raw,auth=t)=>call('submit-work',{method:'POST',token:auth,raw,query:{s,ext:'pdf'}});
  assert.equal((await send(work,'wrong')).status,401);
  assert.equal((await send(Buffer.from('not pdf'))).status,400);
  assert.equal((await post('submit',{s,t},null)).status,400);
  const sent=await send(work);
  assert.equal(sent.status,200,JSON.stringify(sent.body));
  assert.equal(sent.body.submission.status,'submitted');
  assert.equal((await send(work)).status,409);
  const req={id,submission_id:s,consent:true};
  assert.equal((await post('suggest-marks',req,other)).status,404);
  assert.equal((await post('assignment-review',{...req,operation:'open'},other)).status,404);
  const opened=await post('assignment-review',{...req,operation:'open'});
  const query=Object.fromEntries(new URL(opened.body.url,'https://example.org').searchParams);
  assert.deepEqual((await call('blob',{query})).res.raw,work);
  let expectedFiles=3;
  if(!live){
    process.env.OPENAI_API_KEY='mock-only';
    ctx.mock.method(globalThis,'fetch',async(url,options)=>{
      const input=JSON.parse(options.body).input[0].content;
      assert.equal(input.filter(c=>c.type==='input_file').length,expectedFiles);
      assert.ok(!options.body.includes('Synthetic learner'));
      assert.ok(input.at(-1).file_data.endsWith(work.toString('base64')));
      assert.match(input[0].text,/describing and explaining/);
      const report={readable:true,criteria:[{code:'P1',requirement:'Describe a pattern using two measurements',status:'Achieved',reason:'You have used 3 ml and 8 ml to describe the rise clearly.',location:'Page 1: At 20 C the enzyme produced 3 ml',annotation:'P1 achieved: two measurements show the pattern.',nextStep:'Refer to the published criterion.'},{code:'M1',requirement:'Explain the fall in activity above the optimum',status:'Partially achieved',reason:'You have described the fall but not its physiological cause.',location:'Page 1: The rate rose to 37 C, then fell.',annotation:'M1: description rather than explanation.',nextStep:'Review the published criterion independently.'}],summary:'You have described the changing rate accurately, but have not explained its cause.',grade:'No overall grade specified',gradeBasis:'Not supplied'};
      return {ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(report)}]}]})};
    });
  }
  const draft=await post('suggest-marks',req);
  assert.equal(draft.status,200,JSON.stringify(draft.body));
  const feedback=draft.body.feedback_draft;
  assert.match(feedback,/P1/i);assert.match(feedback,/M1/i);
  assert.match(feedback,/P1[^\n]*\nStatus: Achieved/);assert.match(feedback,/M1[^\n]*\nStatus: Partially achieved/);assert.match(feedback,/Criterion summary/);assert.match(feedback,/Evidence: Page 1/);assert.match(feedback,/Annotation:/);assert.match(feedback,/Overall qualification outcome \(assessor review\)/);
  if(live)ctx.diagnostic(feedback);
  assert.equal((await sit()).feedback,null);
  assert.equal((await sit()).result,null);
  assert.equal((await post('assignment-review',{...req,operation:'publish',feedback},other)).status,404);
  await post('assignment-review',{...req,operation:'publish',feedback});
  assert.equal((await sit()).feedback,null,'sitting token cannot read released feedback');
  const released=(await call('results',{token,query:{id}})).body.assessment;
  const grant=(await post('retrieve-results',{results_code:released.results_code,name:'Synthetic learner',personal_secret},null)).body.token;
  assert.match(grant,/^r1\./);
  const review=()=>call('sit',{token:grant,query:{s}});
  assert.equal((await review()).body.feedback,feedback);
  await post('assignment-review',{...req,operation:'save',feedback:'Unapproved edit'});
  assert.equal((await review()).body.feedback,feedback);
  await post('assignment-review',{...req,operation:'withdraw'});
  assert.equal((await review()).status,401);
  assert.equal((await sit()).feedback,null);
  await post('assignment-review',{...req,operation:'publish',feedback});
  assert.equal((await review()).status,401,'re-publishing cannot restore a withdrawn result grant');
  if(!live){
    expectedFiles=2;
    for(const [variant,hasBrief] of [[briefOnly,true],[rubricOnly,false]]){
      const a=variant.body.assessment;
      const joined=(await post('join',{code:a.access_code,name:'Synthetic learner variant',agreed:true},null)).body;
      const sat=(await call('sit',{token:joined.token,query:{s:joined.submission_id}})).body;
      assert.equal(!!sat.assessment.paper_name,hasBrief);assert.equal(sat.assessment.assignment_criteria_available,!hasBrief);
      assert.equal((await call('paper',{token:joined.token,query:{s:joined.submission_id,...(hasBrief?{}:{criteria:'1'})}})).status,200);
      assert.notEqual((await call('paper',{token:joined.token,query:{s:joined.submission_id,...(hasBrief?{criteria:'1'}:{})}})).status,200);
      const saved=await call('submit-work',{method:'POST',token:joined.token,raw:work,query:{s:joined.submission_id,ext:'pdf'}});assert.equal(saved.status,200);
      const draft=await post('suggest-marks',{id:a.id,submission_id:joined.submission_id,consent:true});assert.equal(draft.status,200,JSON.stringify(draft.body));assert.match(draft.body.feedback_draft,/P1/i);
    }
  }
});
