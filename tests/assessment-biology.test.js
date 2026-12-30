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
import {pack} from '../src/assessment-centre/response.js';
import {PDFDocument} from 'pdf-lib';

// Run this file alone with JD_LIVE_BIOLOGY=1 to exercise the provider.
// No learner records or production database are used.
test('June 2023 Unit 1 biology Q1, from uploaded files to released feedback',async ctx=>{
  const live=process.env.JD_LIVE_BIOLOGY==='1';
  const {markingProvider}=await import('../api/_lib/markingProvider.js');
  const credentials=['OPENAI_API_KEY','AI_GATEWAY_API_KEY','VERCEL_OIDC_TOKEN'];
  const saved=credentials.map(k=>process.env[k]);
  const restore=()=>credentials.forEach((k,i)=>{if(saved[i])process.env[k]=saved[i];else delete process.env[k]});
  if(live)assert.ok(markingProvider(),'Live run needs a provider credential');
  ctx.after(()=>{
    restore();
    fs.rmSync(dir,{recursive:true,force:true});
  });
  const teacher=await call('signup',{method:'POST',body:{email:'biology@example.org',name:'Test teacher',password:'synthetic-demo-only'}});
  const token=teacher.body.token;
  async function post(action,body,auth=token) {
    const r=await call(action,{method:'POST',token:auth,body});
    assert.equal(r.status,200,action+' '+(r.body?.error || ''));
    return r.body;
  }
  const base='../public/resources/pearson/btec/applied-science/';
  async function upload(folder,kind) {
    const name='unit1-biology-june-2023-'+kind+'.pdf',type='application/pdf';
    const raw=fs.readFileSync(new URL(base+folder+'/'+name,import.meta.url));
    const r=await call('upload',{method:'POST',token,query:{name,type},raw});
    assert.equal(r.status,200);
    return {name,type,key:r.body.key};
  }
  const paper=await upload('past-questions','question-paper');
  const mark_scheme=await upload('mark-schemes','mark-scheme');
  const labels=['1(a)','1(b)(i)','1(b)(ii)'];
  const questions=labels.map((question_number,i)=>({question_number,marks_available:[2,2,1][i],question_type:['short','numerical','mcq'][i]}));
  const {assessment}=await post('create',{title:'Unit 1 Biology Q1',type:'end_of_topic',subject:'Biology',qualification:'BTEC',exam_board:'Pearson Edexcel',
    results_release:'teacher',questions,paper,mark_scheme,start_time:iso(-60000),end_time:iso(3600000)});
  const {id}=assessment;
  const {submission_id:s,token:t,personal_secret}=await post('join',{code:assessment.access_code,name:'Synthetic Candidate',agreed:true},null);
  const sit=async()=> (await call('sit',{query:{s,t}})).body;
  const ids=(await sit()).questions.map(q=>q.id);
  const answers={
    [ids[0]]:pack('',[{p:2,x:155,y:530,t:'tissue'},{p:2,x:155,y:562,t:'organ system'}]),
    [ids[1]]:pack('40 / 10',[{p:3,d:[833,648,814,671,842,671]},{p:3,d:[835,651,835,680]}]),
    [ids[2]]:'A'
  };
  await post('save',{s,t,answers},null);
  assert.deepEqual((await sit()).answers,answers);
  assert.equal((await post('submit',{s,t,answers},null)).result,null);
  const body={id,submission_id:s,consent:true};
  for(const k of credentials)delete process.env[k];
  const results=async()=> (await call('results',{token,query:{id}})).body;
  assert.equal((await results()).markingKeyConfigured,false);
  assert.equal((await call('suggest-marks',{method:'POST',token,body})).status,503);
  if(live)restore(); else process.env.OPENAI_API_KEY='mock-only';
  const expected=[2,2,0];
  if(!live)ctx.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,'https://api.openai.com/v1/responses');
    assert.ok(!options.body.includes('Synthetic Candidate'));
    const content=JSON.parse(options.body).input[0].content;
    for(const [index,pages] of [[1,16],[3,10]]){
      const pdf=await PDFDocument.load(Buffer.from(content[index].file_data.split(',')[1],'base64'));
      assert.equal(pdf.getPageCount(),pages);
    }
    const results=labels.map((label,i)=>({label,mark:expected[i],evidence:'Synthetic test',feedback:['Correct sequence.','Correct calculation.','Review the resolution of a light microscope.'][i]}));
    return {ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({results})}]}]})};
  });
  const {suggestions}=await post('suggest-marks',body);
  assert.deepEqual(suggestions.map(r=>r.mark),expected);
  const report=await results();
  assert.equal(report.markingKeyConfigured,true);
  assert.ok(report.submissions[0].answers.every(a=>!a.teacher_reviewed));
  for(const r of suggestions){
    assert.ok(r.feedback.trim());
    const answer=report.submissions[0].answers.find(a=>a.question_id===r.id);
    await post('mark',{answer_id:answer.id,decision:'set',mark:r.mark,note:r.feedback,unlocked:true});
  }
  assert.equal((await sit()).result,null);
  await post('recalculate-result',{id,submission_id:s});
  await post('release',{id,submission_id:s,released:true,marks_only:true});
  assert.equal((await sit()).result,null);
  const grant=await post('recover-learner',{access_code:assessment.access_code,name:'Synthetic Candidate',personal_secret},null);
  const {result}=(await call('sit',{query:{s},token:grant.token})).body;
  assert.equal(result.total,4);
  assert.equal(result.available,5);
  assert.equal(result.marks[ids[2]].note,suggestions[2].feedback);
  ctx.diagnostic((live?'Live':'Simulated')+' provider, 4/5 released with feedback');
});
