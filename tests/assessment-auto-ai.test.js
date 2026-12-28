import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ac-auto-'));
process.env.ASSESSMENT_CENTRE_STORE='local';
process.env.ASSESSMENT_CENTRE_LOCAL_DIR=dir;
const {default:handler}=await import('../api/_lib/assessmentCentre.js');
async function call(action,{method='GET',query={},body,token,raw}={}){
  const req={method,query:{action,...query},headers:token?{authorization:'Bearer '+token}:{},body:raw??body};
  const res={statusCode:0,setHeader(){},end(v){this.raw=v}};
  await handler(req,res);
  return {status:res.statusCode,body:JSON.parse(res.raw)};
}
const iso=ms=>new Date(Date.now()+ms).toISOString();
test('online AI marking is opt-in, bounded, idempotent and provisional; initial marking remains instant',async ctx=>{
  ctx.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const token=(await call('signup',{method:'POST',body:{name:'Teacher',email:'teacher@example.org',password:'example-password'}})).body.token;
  const post=(action,body,auth=token)=>call(action,{method:'POST',token:auth,body});
  async function upload(name){
    const query={name,type:'application/pdf'};
    const r=await call('upload',{method:'POST',token,query,raw:Buffer.from('%PDF-1.4 synthetic')});
    return {...query,key:r.body.key};
  }
  const template={title:'Synthetic quiz',type:'homework',start_time:iso(-60000),end_time:iso(3600000),results_release:'immediately',
    auto_ai_marking:true,auto_ai_limit:1,questions:[
      {question_number:'1',question_type:'mcq',expected_answer:'A',marks_available:1},
      {question_number:'2',question_type:'extended',prompt:'Explain the process.',expected_answer:'diffusion; gradient',marks_available:3}
    ]};
  assert.equal((await post('create',template)).status,400);
  const created=await post('create',{...template,paper:await upload('paper.pdf'),mark_scheme:await upload('scheme.pdf')});
  assert.equal(created.status,200,JSON.stringify(created.body));
  const {assessment:a,questions:q}=created.body;
  const join=async name=>(await post('join',{code:a.access_code,name,agreed:true},null)).body;
  const first=await join('Candidate 1'),second=await join('Candidate 2');
  assert.equal((await post('auto-ai-mark',{s:first.submission_id,t:first.token},null)).status,409);
  assert.equal((await post('auto-ai-mark',{s:first.submission_id,t:'wrong'},null)).status,401);
  const key=process.env.OPENAI_API_KEY;process.env.OPENAI_API_KEY='mock';
  ctx.after(()=>{if(key===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=key;});
  let calls=0;
  ctx.mock.method(globalThis,'fetch',async(url,opt)=>{
    calls++;
    const body=JSON.parse(opt.body);
    assert.ok(!opt.body.includes('Candidate 1'));
    const rows=JSON.parse(body.input[0].content.at(-1).text);
    assert.equal(rows.length,1);assert.equal(rows[0].label,'2');
    return {ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({results:[{
      label:'2',mark:3,transcription:'Particles move from high to low concentration.',evidence:'All criteria satisfied',
      feedback:'DETAILED KEY EXPLANATION',criteria:[{criterion:'M1',awarded:3,evidence:'Learner explanation'}]
    }]})}]}]})};
  });
  const submit=async x=>post('submit',{s:x.submission_id,t:x.token,answers:{[q[0].id]:'A',[q[1].id]:'Particles move from high to low concentration.'}},null);
  const initial=await submit(first);
  assert.equal(initial.status,200);
  assert.equal(initial.body.submission.auto_ai_state,'pending');
  assert.equal(calls,0);
  assert.equal(initial.body.result.provisional,true);
  const run=x=>post('auto-ai-mark',{s:x.submission_id,t:x.token},null);
  const done=await run(first);
  assert.equal(done.status,200,JSON.stringify(done.body));
  assert.equal(done.body.submission.auto_ai_state,'completed');
  assert.equal(done.body.result.total,4);
  assert.equal(done.body.result.provisional,true);
  assert.doesNotMatch(JSON.stringify(done.body),/DETAILED KEY EXPLANATION|M1/);
  await run(first);assert.equal(calls,1);
  await submit(second);
  assert.equal((await run(second)).body.submission.auto_ai_state,'allowance_reached');assert.equal(calls,1);
  const result=(await call('results',{token,query:{id:a.id}})).body;
  const row=result.submissions.find(s=>s.id===first.submission_id).answers.find(x=>x.question_id===q[1].id);
  assert.equal(row.auto_ai_suggestion.mark,3);
  assert.equal(row.auto_ai_suggestion.criteria[0].criterion,'M1');
  assert.equal(row.flag_status,'amber');
  assert.equal((await post('mark',{answer_id:row.id,decision:'set',mark:2})).status,200);
  assert.equal((await run(first)).body.result.total,3);
});
