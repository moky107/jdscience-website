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

test('teacher imports scripts privately and manual marks require explicit review',async ctx=>{
  ctx.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const account=async email=>(await call('signup',{method:'POST',body:{email,name:'Test teacher',password:'example-password'}})).body.token;
  const token=await account('teacher@example.org'),other=await account('other@example.org');
  const post=(action,body,auth=token)=>call(action,{method:'POST',token:auth,body});
  async function upload(name){
    const query={name,type:'application/pdf'};
    const r=await call('upload',{method:'POST',token,query,raw:Buffer.from('%PDF sample')});
    return {...query,key:r.body.key};
  }
  const created=await post('create',{title:'Synthetic mock',type:'exam',start_time:iso(-60000),end_time:iso(3600000),results_release:'teacher',paper:await upload('paper.pdf'),mark_scheme:await upload('scheme.pdf'),questions:[{question_number:'1',question_type:'extended',marks_available:2}]});
  assert.equal(created.status,200,JSON.stringify(created.body));
  const id=created.body.assessment.id;
  const raw=Buffer.from('%PDF-1.4 candidate script');
  const query={id,candidate:'Candidate A',ext:'pdf',permission:'1'};
  const send=(auth=token,q=query,bytes=raw)=>call('import-script',{method:'POST',query:q,token:auth,raw:bytes});
  assert.equal((await send(other)).status,404);
  assert.equal((await send(token,{...query,permission:'0'})).status,400);
  assert.equal((await send(token,query,Buffer.from('bad'))).status,400);
  const imported=await send();
  assert.equal(imported.status,200,JSON.stringify(imported.body));
  const results=await call('results',{token,query:{id}});
  const candidate=results.body.submissions[0];
  assert.equal(candidate.flagged_count,1);
  assert.equal(candidate.answers[0].teacher_reviewed,false);
  const fileQuery={id,submission_id:imported.body.id};
  assert.equal((await call('script-file',{token:other,query:fileQuery})).status,404);
  assert.equal((await call('script-file',{token,query:fileQuery})).status,200);
  const answer_id=candidate.answers[0].id;
  assert.equal((await post('mark',{answer_id,decision:'accept'})).status,400);
  assert.equal((await post('mark',{answer_id,decision:'set',mark:2})).status,200);
  const final=(await call('results',{token,query:{id}})).body.submissions[0];
  assert.equal(final.total_mark,2);assert.equal(final.flagged_count,0);
});
