import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'ac-api-'));
process.env.ASSESSMENT_CENTRE_STORE = 'local';
process.env.ASSESSMENT_CENTRE_LOCAL_DIR = dir;
const { default: handler } = await import('../api/_lib/assessmentCentre.js');

async function call(action, { method = 'GET', query = {}, body, token, raw, headers = {} } = {}) {
  const req = { method, query: { action, ...query }, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, body: raw ?? body };
  const res = { statusCode: 0, headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(v) { this.raw = v; } };
  await handler(req, res);
  let json = null;
  try { json = JSON.parse(res.raw); } catch { /* binary */ }
  return { status: res.statusCode, body: json, res };
}

const iso = ms => new Date(Date.now() + ms).toISOString();
async function resultGrant(teacher,assessment,joined,name,{release=true}={}){
  const row=release?(await call('release',{method:'POST',token:teacher,body:{id:assessment.id,released:true}})).body.assessment:assessment;
  assert.match(row.results_code,/^[A-F0-9]{16}$/);
  const grant=await call('retrieve-results',{method:'POST',body:{results_code:row.results_code,name,personal_secret:joined.personal_secret}});
  assert.equal(grant.status,200,JSON.stringify(grant.body));
  return grant.body.token;
}


test('teacher to learner to results, end to end (local store)', async () => {
  assert.equal((await call('config')).body.mode, 'local');
  assert.equal((await call('list')).status, 401);

  const signup = await call('signup', { method: 'POST', body: { email: 'Teacher@Example.ac.uk', password: 'longpassword', name: 'Ms Teacher' } });
  assert.equal(signup.status, 200, JSON.stringify(signup.body));
  assert.equal((await call('signup', { method: 'POST', body: { email: 'teacher@example.ac.uk', password: 'longpassword', name: 'X' } })).status, 409);
  assert.equal((await call('signin', { method: 'POST', body: { email: 'teacher@example.ac.uk', password: 'wrong-password' } })).status, 401);
  const { token } = (await call('signin', { method: 'POST', body: { email: 'teacher@example.ac.uk', password: 'longpassword' } })).body;

  assert.equal((await call('upload', { method: 'POST', token, query: { name: 'virus.exe' }, raw: Buffer.from('x') })).status, 400);
  const up = await call('upload', { method: 'POST', token, query: { name: 'paper.pdf', type: 'application/pdf' }, raw: Buffer.from('%PDF-1.4 test') });
  assert.equal(up.status, 200, JSON.stringify(up.body));

  const scheme = await call('upload', { method: 'POST', token, query: { name: 'scheme.pdf', type: 'application/pdf' }, raw: Buffer.from('%PDF private criteria') });
  const questions = [
    { question_number: '1', prompt: 'Choose the pigment', area: { page: 1, x: 0.1, y: 0.2, w: 0.5, h: 0.1, source_pages:[1,2] }, question_type: 'mcq', expected_answer: 'B', marks_available: 1 },
    { question_number: '2', area:{source_pages:[3,4]}, question_type: 'numerical', expected_answer: '9.8', tolerance: 0.1, marks_available: 2 },
    { question_number: '3', question_type: 'short', expected_answer: 'chlorophyll; light', marks_available: 2 },
    { question_number: '4', question_type: 'extended', expected_answer: 'diffusion; gradient', marks_available: 4 },
  ];
  const base = { exam_mode: true, title: 'Photosynthesis quiz', type: 'end_of_topic', subject: 'Biology', qualification: 'GCSE', exam_board: 'AQA', results_release: 'immediately', questions };
  assert.equal((await call('create', { method: 'POST', token, body: { ...base, start_time: iso(-60000), end_time: iso(-120000) } })).status, 400);
  const invalid = questions => call('create', { method: 'POST', token, body: { ...base, start_time: iso(-60000), end_time: iso(3600000), questions } });
  assert.equal((await invalid([questions[0], questions[0]])).status, 400);
  assert.equal((await invalid([{ ...questions[0], area: { ...questions[0].area, w: 2 } }])).status, 400);
  const created = await call('create', { method: 'POST', token, body: { ...base, start_time: iso(-60000), end_time: iso(3600000), duration_minutes: 30, mark_scheme: { key: scheme.body.key, name:'scheme.pdf', type:'application/pdf' }, paper: { key: up.body.key, name: 'paper.pdf', type: 'application/pdf' } } });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const { assessment } = created.body;
  assert.match(assessment.access_code, /^[A-Z0-9]{6}$/);
  assert.equal(assessment.total_marks, 9);

  // Another teacher cannot see it.
  const other = (await call('signup', { method: 'POST', body: { email: 'other@example.com', password: 'longpassword', name: 'Other' } })).body.token;
  assert.equal((await call('list', { token: other })).body.assessments.length, 0);
  assert.equal((await call('results', { token: other, query: { id: assessment.id } })).status, 404);

  // A scheduled assessment is not available yet.
  const later = await call('create', { method: 'POST', token, body: { ...base, start_time: iso(3600000), end_time: iso(7200000) } });
  const notYet = await call('join', { method: 'POST', body: { code: later.body.assessment.access_code, name: 'Sam Learner', agreed: true } });
  assert.equal(notYet.status, 403);
  assert.equal(notYet.body.error, 'This assessment is not currently available.');

  const look = await call('lookup', { query: { code: assessment.access_code.toLowerCase() } });
  assert.equal(look.body.availability, 'open');
  assert.equal(look.body.assessment.access_code, undefined);
  assert.equal((await call('join', { method: 'POST', body: { code: assessment.access_code, name: 'Sam Learner', agreed: false } })).status, 400);
  const joined = await call('join', { method: 'POST', body: { code: assessment.access_code, name: 'Sam Learner', agreed: true } });
  assert.equal(joined.status, 200);
  const s = joined.body.submission_id, t = joined.body.token;

  const state = await call('sit', { query: { s, t } });
  assert.equal(state.body.questions.length, 4);
  assert.equal(state.body.questions[0].expected_answer, undefined, 'learners never receive answers');
  assert.equal((await call('sit', { query: { s, t: 'wrong' } })).status, 401);
  assert.equal(state.body.questions[0].prompt, 'Choose the pigment');
  assert.equal(state.body.questions[0].area.page, 1);
  assert.deepEqual(state.body.questions[0].area.source_pages,[1,2]);
  assert.deepEqual(state.body.questions[1].area,{source_pages:[3,4]});
  assert.equal((await invalid([{...questions[0],area:{source_pages:[4,3]}}])).status,400);
  assert.equal(state.body.assessment.exam_mode, true);
  assert.equal((await call('update', { method: 'POST', token, body: { id: assessment.id, exam_mode: false } })).status, 409);
  const paper = await call('paper', { query: { s, t } });
  assert.match(paper.body.url, /action=blob/);
  const blobQuery = Object.fromEntries(new URL(paper.body.url, 'http://x').searchParams);
  const file = await call('blob', { query: blobQuery });
  assert.equal(file.res.raw.toString(), '%PDF-1.4 test');

  const q = Object.fromEntries(state.body.questions.map(x => [x.question_number, x.id]));
  const saved = await call('save', { method: 'POST', body: { s, t, tab_exits: 2, answers: { [q[1]]: 'b', [q[2]]: '9.75 m/s2' } } });
  assert.equal(saved.body.status, 'in_progress');
  const done = await call('submit', { method: 'POST', body: { s, t, answers: { [q[3]]: 'light only', [q[4]]: 'particles move by diffusion' } } });
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.equal(done.body.submission.status, 'submitted');
  assert.equal(done.body.result,null,'Automatic marking does not release learner results');
  assert.equal((await call('submit', { method: 'POST', body: { s, t, answers: { [q[1]]: 'D' } } })).body.result,null);
  const rt=await resultGrant(token,assessment,joined.body,'Sam Learner');
  const early=(await call('sit',{query:{s},token:rt})).body.result;
  assert.equal(early.total,6);
  assert.equal(early.provisional,true);
  assert.equal(early.developmental_feedback.pending,2);
  assert.equal(early.developmental_feedback.confirmed,2);

  const listed = (await call('list', { token })).body.assessments.find(a => a.id === assessment.id);
  assert.equal(listed.submission_count, 1);
  assert.equal(listed.flagged_count, 2);

  const results = await call('results', { token, query: { id: assessment.id } });
  assert.equal(results.status, 200);
  assert.equal(results.body.submissions[0].tab_exits, 2);
  const sub = results.body.submissions[0];
  assert.equal(sub.student_name, 'Sam Learner');
  assert.equal(sub.access_token_hash, undefined);
  assert.equal(results.body.stats.awaiting_review, 2);
  const byQ = Object.fromEntries(sub.answers.map(a => [a.question_id, a]));
  assert.deepEqual([q[1], q[2], q[3], q[4]].map(id => byQ[id].flag_status), ['green', 'green', 'amber', 'amber']);

  const aiBody = {id:assessment.id,submission_id:sub.id,consent:true};
  assert.equal(state.body.assessment.mark_scheme_url,undefined);
  assert.equal((await call('suggest-marks',{method:'POST',token:other,body:aiBody})).status,404);
  assert.equal((await call('suggest-marks',{method:'POST',token,body:{...aiBody,consent:false}})).status,400);
  const oldKey=process.env.OPENAI_API_KEY, oldFetch=globalThis.fetch;
  try {
    process.env.OPENAI_API_KEY='test-only';
    globalThis.fetch=async(url,options)=>{
      assert.equal(url,'https://api.openai.com/v1/responses');
      assert.ok(options.body.includes(Buffer.from('%PDF private criteria').toString('base64')));
      assert.ok(!options.body.includes('Sam Learner'));
      const results=questions.map((x,i)=>({label:x.question_number,mark:[1,2,1,2][i],feedback:'Check your explanation',evidence:'Observed evidence',confidence:i<2?'high':'low',review_reason:i<2?'':'Uncertain wording',strength:i===0?'You selected the correct pigment.':i===1?'You calculated the value.':'Unconfirmed strength',improvement:i<2?null:'Unconfirmed improvement',next_step:i<2?null:'Unconfirmed next step'}));
      return {ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({results})}]}]})};
    };
    const ai=await call('suggest-marks',{method:'POST',token,body:aiBody});
    assert.equal(ai.status,200,JSON.stringify(ai.body));
    assert.equal(ai.body.suggestions[1].id,q[2]);
    const persisted=(await call('results',{token,query:{id:assessment.id}})).body;
    assert.equal(persisted.stats.awaiting_review,2);
    assert.match(persisted.submissions[0].answers.find(a=>a.question_id===q[3]).ai_reasoning,/Uncertain wording/);
    const learner=(await call('sit',{query:{s},token:rt})).body.result;
    assert.equal(learner.marks[q[1]].note,'Check your explanation');
    assert.equal(learner.marks[q[3]].note,null);
    assert.equal(learner.marks[q[3]].guidance,null);
    assert.equal(learner.marks[q[1]].guidance.lost,0);
    assert.ok(learner.developmental_feedback.strengths.some(x=>x.text==='You selected the correct pigment.'));
    assert.ok(!JSON.stringify(learner.developmental_feedback).includes('Unconfirmed'));
    assert.equal((await call('sit',{query:{s},token:rt})).body.result.total,6);
  } finally {
    globalThis.fetch=oldFetch;
    if(oldKey===undefined)delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY=oldKey;
  }

  // Green answers are locked until unlocked; amber answers can be accepted or changed.
  assert.equal((await call('mark', { method: 'POST', token, body: { answer_id: byQ[q[1]].id, decision: 'set', mark: 0 } })).status, 409);
  const unlocked = await call("mark", { method: "POST", token, body: { answer_id: byQ[q[1]].id, decision: "set", mark: 0, unlocked: true } });
  assert.equal(unlocked.body?.summary?.total, 5, JSON.stringify(unlocked.body));
  assert.equal((await call('mark', { method: 'POST', token, body: { answer_id: byQ[q[3]].id, decision: 'accept' } })).body.summary.flagged, 1);
  assert.equal((await call('mark', { method: 'POST', token, body: { answer_id: byQ[q[4]].id, decision: 'set', mark: 9 } })).status, 400);
  const final = await call('mark', { method: 'POST', token, body: { answer_id: byQ[q[4]].id, decision: 'set', mark: 3, note: 'Good use of terms' } });
  assert.deepEqual({ ...final.body.summary }, { total: 6, available: 9, percentage: 66.7, grade: '7', flagged: 0 });
  assert.equal((await call('mark', { method: 'POST', token: other, body: { answer_id: byQ[q[4]].id, decision: 'accept' } })).status, 404);

  // Teacher-controlled release hides results until released.
  await call('update', { method: 'POST', token, body: { id: assessment.id, results_release: 'teacher' } });
  assert.equal((await call('sit', { query: { s, t } })).body.result, null);
  const newGrant=await resultGrant(token,assessment,joined.body,'Sam Learner');
  const released=(await call('sit',{query:{s},token:newGrant})).body.result;
  assert.equal(released.total,6);
  assert.equal(released.developmental_feedback.pending,0);
  assert.ok(!released.developmental_feedback.strengths.some(x=>x.question==='1'));

  // Questions cannot be added once learners have started; answers can still be corrected.
  const current = (await call('get', { token, query: { id: assessment.id } })).body.questions;
  assert.equal((await call('update', { method: 'POST', token, body: { id: assessment.id, questions: [...current, { question_type: 'short', marks_available: 1 }] } })).status, 409);
  const edited = current.map(x => (x.question_number === '1' ? { ...x, expected_answer: 'D' } : x));
  assert.equal((await call('update', { method: 'POST', token, body: { id: assessment.id, questions: edited } })).status, 200);

  assert.equal((await call('delete', { method: 'POST', token, body: { id: assessment.id } })).status, 200);
  assert.equal((await call('sit', { query: { s, t } })).status, 401);
});

test('time limit: overdue work is auto-submitted on the next request', async () => {
  const { token } = (await call('signup', { method: 'POST', body: { email: 'timer@example.com', password: 'longpassword', name: 'Timer' } })).body;
  const created = await call('create', { method: 'POST', token, body: {
    title: 'Plenary', type: 'plenary', results_release: 'after_deadline', start_time: iso(-60000), end_time: iso(3600000), duration_minutes: 1,
    questions: [{ question_type: 'mcq', expected_answer: 'A', marks_available: 1 }],
  } });
  const { submission_id: s, token: t } = (await call('join', { method: 'POST', body: { code: created.body.assessment.access_code, name: 'Alex', agreed: true } })).body;
  const qid = (await call('sit', { query: { s, t } })).body.questions[0].id;
  await call('save', { method: 'POST', body: { s, t, answers: { [qid]: 'A' } } });
  // Move the learner's start time back so the one-minute limit (plus grace) has passed.
  const dbFile = path.join(dir, 'db.json');
  const db = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
  db.submissions.find(x => x.id === s).started_at = iso(-10 * 60000);
  fs.writeFileSync(dbFile, JSON.stringify(db));
  const late = await call('save', { method: 'POST', body: { s, t, answers: { [qid]: 'B' } } });
  assert.equal(late.body.status, 'auto_submitted');
  const state = await call('sit', { query: { s, t } });
  assert.equal(state.body.answers[qid], 'A', 'late changes are not accepted');
  assert.equal(state.body.result, null);
  assert.match(state.body.results_message, /teacher will release your results and give you a result code/);
});


test('every question-based assessment type shares marking and personalised developmental feedback', async () => {
  const {feedbackNarrative,ASSESSMENT_TYPES}=await import('../src/assessment-centre/marking.js');
  const {token}=(await call('signup',{method:'POST',body:{email:'alltypes@example.com',password:'longpassword',name:'Teacher'}})).body;
  for(const [type] of ASSESSMENT_TYPES.filter(([t])=>t!=='assignment')){
    const created=await call('create',{method:'POST',token,body:{type,title:`${type} feedback`,results_release:'immediately',start_time:iso(-60000),end_time:iso(3600000),questions:[
      {question_number:'1',prompt:'Choose the correct answer',question_type:'mcq',expected_answer:'B',marks_available:1},
      {question_number:'2',prompt:'Explain your answer',question_type:'extended',expected_answer:'protons; nucleus',marks_available:2}
    ]}});
    assert.equal(created.status,200,`${type}: ${JSON.stringify(created.body)}`);
    const a=created.body.assessment;
    const joined=await call('join',{method:'POST',body:{code:a.access_code,name:'Jamie Learner',agreed:true}});
    assert.equal(joined.status,200,type);
    const {submission_id:s,token:t}=joined.body;
    const {questions}= (await call('sit',{query:{s,t}})).body;
    const submitted=await call('submit',{method:'POST',body:{s,t,answers:{[questions[0].id]:'B',[questions[1].id]:'protons'}}});
    assert.equal(submitted.status,200,type);
    assert.equal(submitted.body.result,null,type);
    const rt=await resultGrant(token,a,joined.body,'Jamie Learner');
    const releasedResult=(await call('sit',{query:{s},token:rt})).body.result;
    const summary=releasedResult.developmental_feedback;
    assert.equal(summary.confirmed,1,type);
    assert.equal(summary.pending,1,type);
    assert.equal(releasedResult.marks[questions[0].id].guidance.lost,0,type);
    assert.equal(releasedResult.marks[questions[1].id].guidance,null,type);
    assert.match(feedbackNarrative(summary,'Jamie Learner'),/^Jamie, /,type);
    const teacherResults=(await call('results',{token,query:{id:a.id}})).body;
    const pending=teacherResults.submissions[0].answers.find(x=>x.question_id===questions[1].id);
    assert.equal(pending.flag_status,'amber',type);
    const checked=await call('mark',{method:'POST',token,body:{answer_id:pending.id,decision:'set',mark:1,note:'Explain how proton number identifies an element.'}});
    assert.equal(checked.status,200,type);
    const result=(await call('sit',{query:{s},token:rt})).body.result;
    assert.equal(result.developmental_feedback.pending,0,type);
    assert.equal(result.developmental_feedback.confirmed,2,type);
    const guidance=result.marks[questions[1].id].guidance;
    assert.equal(guidance.lost,1,type);
    assert.equal(guidance.improvement,'Explain how proton number identifies an element.',type);
    assert.ok(guidance.next_step,type);
    assert.match(feedbackNarrative(result.developmental_feedback,'Jamie Learner'),/However, /,type);
    assert.match(feedbackNarrative(result.developmental_feedback,'Jamie Learner'),/explain how proton number identifies an element/i,type);
    assert.ok(feedbackNarrative(result.developmental_feedback,'Jamie Learner').split(/\s+/).length<=65,type);
  }
});

test('authorised automatic AI marking runs once after submission and retains provisional results on failure',async()=>{
  const {token}= (await call('signup',{method:'POST',body:{email:'auto-mark@example.test',password:'longpassword',name:'Auto Teacher'}})).body;
  const oldKey=process.env.OPENAI_API_KEY,oldFetch=globalThis.fetch;let requests=0,failProvider=false;
  try{
    process.env.OPENAI_API_KEY='test-only';
    globalThis.fetch=async(url,options)=>{assert.equal(url,'https://api.openai.com/v1/responses');assert.ok(!options.body.includes('Synthetic Auto Learner'));requests++;
      if(failProvider)throw Error('Synthetic provider failure');
      const results=[{label:'1',mark:1,confidence:'high',feedback:'Correct',evidence:'Option B',review_reason:'',strength:'You selected the correct option.',improvement:null,next_step:null,topic:'Atomic number'},{label:'2',mark:1,confidence:'low',feedback:'Review explanation',evidence:'Some evidence',review_reason:'Unclear explanation',strength:null,improvement:null,next_step:null,topic:'Atomic number'}];
      return {ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({results})}]}]})};};
    const paper=(await call('upload',{method:'POST',token,query:{name:'auto.pdf',type:'application/pdf'},raw:Buffer.from('%PDF synthetic')})).body;
    const scheme=(await call('upload',{method:'POST',token,query:{name:'auto-scheme.pdf',type:'application/pdf'},raw:Buffer.from('%PDF synthetic criteria')})).body;
    const setup={type:'exam',title:'Auto marking exam',results_release:'immediately',start_time:iso(-60000),end_time:iso(3600000),auto_ai_marking:true,paper:{key:paper.key,name:'auto.pdf',type:'application/pdf'},mark_scheme:{key:scheme.key,name:'auto-scheme.pdf',type:'application/pdf'},questions:[{question_number:'1',question_type:'mcq',expected_answer:'B',marks_available:1},{question_number:'2',question_type:'extended',expected_answer:'protons; nucleus',marks_available:2}]};
    assert.equal((await call('create',{method:'POST',token,body:setup})).status,400,'explicit consent required');
    const create=await call('create',{method:'POST',token,body:{...setup,ai_consent:true}});assert.equal(create.status,200,JSON.stringify(create.body));
    async function complete(){const joined=(await call('join',{method:'POST',body:{code:create.body.assessment.access_code,name:'Synthetic Auto Learner',agreed:true}})).body;const {submission_id:s,token:t}=joined;const {questions,result}= (await call('sit',{query:{s,t}})).body;assert.equal(result,null);const submitted=await call('submit',{method:'POST',body:{s,t,answers:{[questions[0].id]:'B',[questions[1].id]:'protons'}}});assert.equal(submitted.status,200,JSON.stringify(submitted.body));return {s,t,joined,data:submitted.body,questions};}
    const first=await complete();assert.equal(first.data.submission.auto_mark_status,'done');assert.equal(first.data.result,null);
    const firstGrant=await resultGrant(token,create.body.assessment,first.joined,'Synthetic Auto Learner');
    const firstResult=(await call('sit',{token:firstGrant,query:{s:first.s}})).body.result;
    assert.equal(firstResult.total,2);assert.equal(firstResult.marks[first.questions[1].id].flag,'amber');assert.equal(requests,1);
    await call('submit',{method:'POST',body:{s:first.s,t:first.t,answers:{}}});await call('sit',{query:{s:first.s,t:first.t}});assert.equal(requests,1,'AI did not run twice');
    failProvider=true;const second=await complete();assert.equal(second.data.submission.status,'submitted');assert.equal(second.data.submission.auto_mark_status,'failed');assert.equal(second.data.result,null);const teacherRow=(await call('results',{token,query:{id:create.body.assessment.id}})).body.submissions.find(s=>s.id===second.s);assert.equal(teacherRow.total_mark,2);assert.equal(teacherRow.auto_mark_status,'failed');assert.equal(requests,2);
  }finally{globalThis.fetch=oldFetch;if(oldKey===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=oldKey;}
});

test('production OIDC marks a submitted paper against the uploaded scheme',async()=>{
  const saved={OPENAI_API_KEY:process.env.OPENAI_API_KEY,AI_GATEWAY_API_KEY:process.env.AI_GATEWAY_API_KEY,VERCEL_OIDC_TOKEN:process.env.VERCEL_OIDC_TOKEN,VERCEL:process.env.VERCEL,VERCEL_ENV:process.env.VERCEL_ENV,ASSESSMENT_AI_GATEWAY:process.env.ASSESSMENT_AI_GATEWAY};
  const oldFetch=globalThis.fetch;
  const restore=()=>{for(const [k,v] of Object.entries(saved)){if(v===undefined)delete process.env[k];else process.env[k]=v;} globalThis.fetch=oldFetch;};
  try{
    for(const k of ['OPENAI_API_KEY','AI_GATEWAY_API_KEY','VERCEL_OIDC_TOKEN','ASSESSMENT_AI_GATEWAY']) delete process.env[k];
    process.env.VERCEL='1';
    process.env.VERCEL_ENV='production';
    assert.equal((await call('config')).body.markingAvailable,false);
    const oidc={'x-vercel-oidc-token':'production-oidc-token'};
    assert.equal((await call('config',{headers:oidc})).body.markingAvailable,true);
    const {token}=(await call('signup',{method:'POST',body:{email:'oidc-mark@example.test',password:'longpassword',name:'OIDC Teacher'}})).body;
    const paper=(await call('upload',{method:'POST',token,query:{name:'oidc-paper.pdf',type:'application/pdf'},raw:Buffer.from('%PDF oidc paper')})).body;
    const scheme=(await call('upload',{method:'POST',token,query:{name:'oidc-scheme.pdf',type:'application/pdf'},raw:Buffer.from('%PDF oidc scheme criteria')})).body;
    const created=await call('create',{method:'POST',token,headers:oidc,body:{type:'exam',title:'OIDC scheme marking',results_release:'teacher',start_time:iso(-60000),end_time:iso(3600000),paper:{key:paper.key,name:'oidc-paper.pdf',type:'application/pdf'},mark_scheme:{key:scheme.key,name:'oidc-scheme.pdf',type:'application/pdf'},questions:[{question_number:'1',question_type:'short',expected_answer:'osmosis',marks_available:2}]}});
    assert.equal(created.status,200,JSON.stringify(created.body));
    const {submission_id:s,token:learner}=(await call('join',{method:'POST',body:{code:created.body.assessment.access_code,name:'Synthetic OIDC Learner',agreed:true}})).body;
    const question=(await call('sit',{query:{s,t:learner}})).body.questions[0];
    assert.equal((await call('submit',{method:'POST',body:{s,t:learner,answers:{[question.id]:'water moves by osmosis'}}})).status,200);
    let gatewayCalls=0;
    globalThis.fetch=async(url,options)=>{
      gatewayCalls++;
      assert.equal(url,'https://ai-gateway.vercel.sh/v1/responses');
      assert.equal(options.headers.Authorization,'Bearer production-oidc-token');
      assert.match(JSON.parse(options.body).model,/^openai\//);
      assert.ok(options.body.includes(Buffer.from('%PDF oidc scheme criteria').toString('base64')));
      assert.ok(options.body.includes(Buffer.from('%PDF oidc paper').toString('base64')));
      assert.ok(!options.body.includes('Synthetic OIDC Learner'));
      const results=[{label:'1',mark:2,confidence:'high',feedback:'You named osmosis.',evidence:'osmosis',review_reason:'',strength:'You identified osmosis.',improvement:null,next_step:null,topic:'Osmosis'}];
      return {ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({results})}]}]})};
    };
    const before=await call('results',{token,headers:oidc,query:{id:created.body.assessment.id}});
    assert.equal(before.body.markingKeyConfigured,true);
    assert.equal(before.body.markingGateway,true);
    const marked=await call('suggest-marks',{method:'POST',token,headers:oidc,body:{id:created.body.assessment.id,submission_id:s,consent:true}});
    assert.equal(marked.status,200,JSON.stringify(marked.body));
    assert.equal(marked.body.suggestions[0].mark,2);
    assert.equal(gatewayCalls,1);
    const after=await call('results',{token,headers:oidc,query:{id:created.body.assessment.id}});
    assert.equal(after.body.submissions[0].answers[0].suggested_mark,2);
  }finally{restore();}
});


test('long running paper saves successful batches, resumes failed marking and awards a grade', async()=>{
  const {token}=(await call('signup',{method:'POST',body:{email:'longpaper@example.test',name:'Long Paper Teacher',password:'longpassword'}})).body;
  const oldKey=process.env.OPENAI_API_KEY,oldFetch=globalThis.fetch;
  let requests=0,failed=false;
  try {
    process.env.OPENAI_API_KEY='synthetic-test-key';
    globalThis.fetch=async(url,options)=>{
      assert.equal(url,'https://api.openai.com/v1/responses');
      requests++;
      const data=JSON.parse(options.body);
      const rows=JSON.parse(data.input[0].content.at(-1).text);
      assert.ok(rows.length<=8);
      assert.ok(!options.body.includes('Long Paper Learner'));
      if(requests===2&&!failed){failed=true;throw Error('simulated interruption');}
      const results=rows.map(row=>({label:row.label,mark:2,feedback:'Well explained.',evidence:'Correct explanation',confidence:'high',review_reason:'',strength:'You explained the concept correctly.',improvement:null,next_step:null,topic:'Chemistry'}));
      return {ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({results})}]}]})};
    };
    const paper=(await call('upload',{method:'POST',token,query:{name:'long-paper.pdf',type:'application/pdf'},raw:Buffer.from('%PDF test')})).body;
    const scheme=(await call('upload',{method:'POST',token,query:{name:'long-scheme.pdf',type:'application/pdf'},raw:Buffer.from('%PDF test scheme')})).body;
    const created=await call('create',{method:'POST',token,body:{type:'exam',title:'18 part paper',qualification:'GCSE',results_release:'immediately',auto_ai_marking:true,ai_consent:true,start_time:iso(-60000),end_time:iso(3600000),
      paper:{key:paper.key,name:'long-paper.pdf',type:'application/pdf'},mark_scheme:{key:scheme.key,name:'long-scheme.pdf',type:'application/pdf'},
      questions:Array.from({length:18},(_,i)=>({question_number:String(i+1),question_type:'extended',prompt:'Explain concept '+(i+1),marks_available:2}))}});
    assert.equal(created.status,200);
    const joined=(await call('join',{method:'POST',body:{code:created.body.assessment.access_code,name:'Long Paper Learner',agreed:true}})).body;
    const s=joined.submission_id,t=joined.token;
    const state=(await call('sit',{query:{s,t}})).body;
    assert.equal(state.questions.length,18);
    const done=(await call('submit',{method:'POST',body:{s,t,answers:Object.fromEntries(state.questions.map(q=>[q.id,'A detailed explanation']))}})).body;
    assert.equal(done.submission.auto_mark_status,'pending');assert.equal(done.result,null);assert.equal((await call('results',{token,query:{id:created.body.assessment.id}})).body.submissions.find(x=>x.id===s).total_mark,16);
    const interruption=(await call('sit',{query:{s,t}})).body;
    assert.equal(interruption.submission.auto_mark_status,'failed');assert.equal(interruption.result,null);assert.equal((await call('results',{token,query:{id:created.body.assessment.id}})).body.submissions.find(x=>x.id===s).total_mark,16);
    const retry={id:created.body.assessment.id,submission_id:s,consent:true};
    assert.equal((await call('suggest-marks',{method:'POST',token,body:retry})).body.remaining,true);
    assert.equal((await call('suggest-marks',{method:'POST',token,body:retry})).body.remaining,false);
    const grant=await resultGrant(token,created.body.assessment,joined,'Long Paper Learner');
    const final=(await call('sit',{query:{s},token:grant})).body;
    assert.equal(final.submission.auto_mark_status,'done');assert.equal(final.result.total,36);assert.equal(final.result.percentage,100);assert.equal(final.result.grade,'9');assert.equal(final.result.provisional,false);assert.equal(Object.keys(final.result.marks).length,18);
    assert.equal(requests,4);
  } finally {globalThis.fetch=oldFetch;if(oldKey===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=oldKey;}
});

test('worksheet generation is teacher-only and supports material, official research and video fail-closed',async()=>{
  const {token}=(await call('signup',{method:'POST',body:{email:'worksheet@example.test',name:'Worksheet Teacher',password:'longpassword'}})).body;
  const oldKey=process.env.OPENAI_API_KEY,oldFetch=globalThis.fetch;
  let mode='material';
  try {
    process.env.OPENAI_API_KEY='synthetic-test-key';
    globalThis.fetch=async(url,options)=>{
      // The source-verification flow first tries the known official PDF, then
      // a research-only call, then a separate structured generation request.
      if(url!=='https://api.openai.com/v1/responses')return {ok:false,status:404};
      const body=JSON.parse(options.body);
      if(body.tools){
        assert.notEqual(mode,'material');assert.equal(body.tools[0].type,'web_search');assert.equal(body.tool_choice,'required');
        const source=mode==='curriculum'?'https://www.aqa.org.uk/subjects/chemistry':'https://example.com/unrelated';
        return {ok:true,json:async()=>({status:'completed',output:[{type:'web_search_call',action:{sources:[{url:source}]}},{content:[{type:'output_text',text:'Verified curriculum summary.'}]}]})};
      }
      assert.equal(body.tools,undefined);
      if(mode==='material')assert.match(options.body,/collision theory/);
      else assert.match(options.body,/Verified curriculum summary/);
      return {ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({title:'Rates of reaction',source_sufficient:true,source_summary:'Test source',questions:Array.from({length:3},(_,i)=>({question:'Question '+(i+1),answer:'Model answer '+(i+1),marks:2}))})}]}]})};
    };
    assert.equal((await call('generate-worksheet',{method:'POST',body:{material:'collision theory',count:3}})).status,401);
    const material=await call('generate-worksheet',{method:'POST',token,body:{material:'collision theory',count:3}});
    assert.equal(material.status,200);assert.equal(material.body.questions.length,3);assert.equal(material.body.total_marks,6);assert.equal(material.body.mode,'material');
    mode='curriculum';
    const curriculum=await call('generate-worksheet',{method:'POST',token,body:{qualification:'GCSE',exam_board:'AQA',subject:'Chemistry',topic:'rates of reaction',count:3}});
    assert.equal(curriculum.status,200);assert.equal(curriculum.body.sources.length,1);
    mode='video';
    const unrelated=await call('generate-worksheet',{method:'POST',token,body:{video:'https://www.youtube.com/watch?v=ABcdEFghijk',count:3}});
    assert.equal(unrelated.status,422);assert.match(unrelated.body.error,/transcript/);
    assert.equal((await call('generate-worksheet',{method:'POST',token,body:{video:'https://localhost/private',count:3}})).status,400);
  }finally{globalThis.fetch=oldFetch;if(oldKey===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=oldKey;}
});

test('teacher uploads scanned handwritten script, preserves original, marks and flags uncertainty',async()=>{
  const {token}=(await call('signup',{method:'POST',body:{email:'scans@example.test',name:'Scan Teacher',password:'longpassword'}})).body;
  const other=(await call('signup',{method:'POST',body:{email:'other-scan@example.test',name:'Other Teacher',password:'longpassword'}})).body.token;
  const original=Buffer.from('%PDF original paper'),criteria=Buffer.from('%PDF official criteria'),scan=Buffer.from('%PDF synthetic scan evidence');
  const upload=async(name,body,t=token,purpose)=>await call('upload',{method:'POST',token:t,query:{name,type:'application/pdf',...(purpose?{purpose}:{})},raw:body});
  const paper=(await upload('paper.pdf',original)).body;
  const scheme=(await upload('scheme.pdf',criteria)).body;
  const created=await call('create',{method:'POST',token,body:{type:'exam',title:'Handwritten chemistry examination',qualification:'GCSE',results_release:'teacher',start_time:iso(-3600000),end_time:iso(-60000),
    paper:{key:paper.key,name:'paper.pdf',type:'application/pdf'},mark_scheme:{key:scheme.key,name:'scheme.pdf',type:'application/pdf'},
    questions:[{question_number:'1',prompt:'Select the particle with positive charge',question_type:'mcq',expected_answer:'B',marks_available:1},{question_number:'2',prompt:'Explain the reaction',question_type:'extended',marks_available:2}]}});
  assert.equal(created.status,200);
  const id=created.body.assessment.id;
  assert.equal((await upload('not-a-scan.docx',Buffer.from('not scan'),token,'scan')).status,400);
  const u=await upload('learner.pdf',scan,token,'scan');
  assert.equal(u.status,200);assert.match(u.body.key,/^assessments\/scans\//);
  const details={id,student_name:'Synthetic Scanned Learner',key:u.body.key,consent:true};
  assert.equal((await call('create-scanned-submission',{method:'POST',token:other,body:details})).status,404);
  assert.equal((await call('create-scanned-submission',{method:'POST',token,body:{...details,key:paper.key}})).status,400);
  assert.equal((await call('create-scanned-submission',{method:'POST',token,body:{...details,consent:false}})).status,400);
  const accepted=await call('create-scanned-submission',{method:'POST',token,body:details});
  assert.equal(accepted.status,200,JSON.stringify(accepted.body));
  const sid=accepted.body.submission_id;
  assert.equal((await call('create-scanned-submission',{method:'POST',token,body:details})).status,409);
  const file=await call('scanned-file',{token,query:{id,submission_id:sid}});
  assert.equal(file.status,200);assert.equal(file.body.ext,'pdf');
  assert.equal((await call('scanned-file',{token:other,query:{id,submission_id:sid}})).status,404);
  const blobQuery=Object.fromEntries(new URL(file.body.url,'http://x').searchParams);
  const img=await call('blob',{query:blobQuery});
  assert.ok(Buffer.from(img.res.raw).equals(scan));
  const before=(await call('results',{token,query:{id}})).body.submissions[0];
  assert.equal(before.auto_mark_status,'pending');assert.equal(before.grade,null);assert.equal(before.answers.length,2);assert.ok(before.answers.every(a=>a.suggested_mark===null));
  // An unmarked scan must not depress a completed learner's attainment statistics.
  const cleanUpload=await upload('complete.pdf',scan,token,'scan');
  const clean=(await call('create-scanned-submission',{method:'POST',token,body:{...details,key:cleanUpload.body.key,student_name:'Complete Learner'}})).body.submission_id;
  const cleanSub=() => call('results',{token,query:{id}}).then(r=>r.body.submissions.find(s=>s.id===clean));
  for(const [i,a] of (await cleanSub()).answers.entries()){
    assert.equal((await call('mark',{method:'POST',token,body:{answer_id:a.id,decision:'set',mark:i===0?1:2}})).status,200);
  }
  const pending=(await call('results',{token,query:{id}})).body.stats;
  assert.equal(pending.pending_scans,1);assert.equal(pending.average_percentage,100);assert.equal(pending.highest,100);assert.equal(pending.lowest,100);
  assert.ok(pending.breakdown.every(q=>q.percentage===100));
  const oldKey=process.env.OPENAI_API_KEY,oldFetch=globalThis.fetch,models=new Set();
  try {
    process.env.OPENAI_API_KEY='scan-test-only';
    globalThis.fetch=async(url,options)=>{
      assert.equal(url,'https://api.openai.com/v1/responses');
      assert.ok(options.body.includes(scan.toString('base64')));
      assert.ok(options.body.includes(criteria.toString('base64')));
      assert.ok(!options.body.includes('Synthetic Scanned Learner'));
      const payload=JSON.parse(options.body);
      assert.ok(payload.text.format.schema.properties.results.items.required.includes('transcription'));models.add(payload.model);
      const results=[
        {label:'1',mark:1,scan_page:1,transcription:'B',feedback:'Correct selected option.',evidence:'Box B ticked.',confidence:'high',review_reason:'',strength:'You identified the proton.',improvement:null,next_step:null,topic:'Atomic structure'},
        {label:'2',mark:2,scan_page:1,transcription:'[unclear]',feedback:'Check the handwritten response.',evidence:'Illegible response',confidence:'high',review_reason:'',strength:null,improvement:null,next_step:null,topic:'Reactions'}
      ];
      return {ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({results})}]}]})};
    };
    const marked=await call('suggest-marks',{method:'POST',token,body:{id,submission_id:sid,consent:true}});
    assert.equal(marked.status,200,JSON.stringify(marked.body));
    assert.equal(marked.body.remaining,false);
    assert.equal(marked.body.suggestions[1].mark,null,'An unreadable scan must not receive invented marks');
    assert.equal(models.size,2,'Two distinct models must inspect scan independently');
    const after=(await call('results',{token,query:{id}})).body.submissions.find(s=>s.id===sid);
    assert.equal(after.auto_mark_status,'done');assert.equal(after.total_mark,null);assert.equal(after.grade,null);assert.equal(after.flagged_count,2);
    assert.equal(after.answers[0].suggested_mark,1);assert.equal(after.answers[0].flag_status,'amber','Scanned MCQ requires teacher confirmation, even when both models agree.');
    const mcqReviewed=await call('mark',{method:'POST',token,body:{answer_id:after.answers[0].id,decision:'accept'}});
    assert.equal(mcqReviewed.status,200);assert.equal(mcqReviewed.body.submission.grade,null,'Illegible Q2 still pending after Q1 review.');
    assert.equal(after.answers[0].student_answer,'B');assert.equal(after.answers[1].student_answer,'[unclear]');
    const override=await call('mark',{method:'POST',token,body:{answer_id:after.answers[1].id,decision:'set',mark:2,note:'Checked the original script.'}});
    assert.equal(override.status,200);
    assert.equal(override.body.summary.total,3);assert.equal(override.body.summary.grade,'9');assert.equal(override.body.summary.flagged,0);
    assert.equal((await call('results',{token,query:{id}})).body.stats.pending_scans,0);
  }finally{globalThis.fetch=oldFetch;if(oldKey===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=oldKey;}
  assert.equal((await call('delete',{method:'POST',token,body:{id}})).status,200);
  assert.notEqual((await call('blob',{query:blobQuery})).status,200,'Deleting the assessment must remove the scan');
});

test('QR candidate idempotency prevents repeat and cross-owner scan imports without orphaning the duplicate blob',async()=>{
  const {randomUUID}=await import('node:crypto');
  const makeTeacher=async email=>(await call('signup',{method:'POST',body:{email,name:'Synthetic batch teacher',password:'longpassword'}})).body.token;
  const owner=await makeTeacher('qr-batch-owner@example.test'),other=await makeTeacher('qr-batch-other@example.test');
  const upload=async (token,name,purpose,data)=> (await call('upload',{method:'POST',token,query:{name,type:'application/pdf',...(purpose?{purpose}:{})},raw:Buffer.from(data)})).body;
  const assessment=async token=>{
    const paper=await upload(token,'paper.pdf',null,'%PDF original'),scheme=await upload(token,'scheme.pdf',null,'%PDF scheme');
    const r=await call('create',{method:'POST',token,body:{title:'Synthetic QR batch',type:'exam',qualification:'GCSE',start_time:iso(-60000),end_time:iso(600000),results_release:'teacher',
      paper:{key:paper.key,name:'paper.pdf',type:'application/pdf'},mark_scheme:{key:scheme.key,name:'scheme.pdf',type:'application/pdf'},
      questions:[{question_number:'1',prompt:'Select an option',question_type:'mcq',expected_answer:'B',marks_available:1}]}});
    assert.equal(r.status,200);return r.body.assessment.id;
  };
  const id=await assessment(owner),otherId=await assessment(other),candidate=randomUUID();
  const body={id,student_name:'Candidate 001',batch_candidate_id:candidate,consent:true};
  const submit=(token,b)=>call('create-scanned-submission',{method:'POST',token,body:b});
  const a=await upload(owner,'candidate.pdf','scan','%PDF original candidate scan');
  const first=await submit(owner,{...body,key:a.key});
  assert.equal(first.status,200);assert.equal(first.body.submission_id,candidate);
  const duplicate=await upload(owner,'duplicate.pdf','scan','%PDF duplicate object');
  const second=await submit(owner,{...body,key:duplicate.key});
  assert.equal(second.status,200);assert.equal(second.body.submission_id,candidate);assert.equal(second.body.already_imported,true);
  assert.ok(!fs.existsSync(path.join(dir,'files',duplicate.key)),'Duplicate upload was discarded, not orphaned');
  assert.ok(fs.existsSync(path.join(dir,'files',a.key)),'Original scan was never overwritten or deleted');
  const alternate=await upload(other,'other.pdf','scan','%PDF different learner');
  const collision=await submit(other,{...body,id:otherId,key:alternate.key});
  assert.equal(collision.status,409);
  assert.ok(!fs.existsSync(path.join(dir,'files',alternate.key)),'Colliding cross-owner upload was discarded');
  const rename=await upload(owner,'renamed.pdf','scan','%PDF another reference');
  const changed=await submit(owner,{...body,student_name:'Another learner',key:rename.key});
  assert.equal(changed.status,409);
  assert.ok(!fs.existsSync(path.join(dir,'files',rename.key)));
  const before=(await call('results',{token:owner,query:{id}})).body;
  assert.equal(before.submissions.length,1);
  assert.equal(before.submissions[0].student_name,'Candidate 001');
  assert.equal(before.submissions[0].grade,null);assert.equal(before.submissions[0].answers[0].flag_status,'amber');
  const privateFile=await call('scanned-file',{token:owner,query:{id,submission_id:candidate}});
  const blob=await call('blob',{query:Object.fromEntries(new URL(privateFile.body.url,'https://example.test').searchParams)});
  assert.equal(blob.res.raw.toString(),'%PDF original candidate scan');
  assert.equal((await call('results',{token:other,query:{id:otherId}})).body.submissions.length,0);
  await call('delete',{method:'POST',token:owner,body:{id}});await call('delete',{method:'POST',token:other,body:{id:otherId}});
});

test('reviewed paper total blocks incorrect configured question parts; manual paperless assessment still works',async()=>{
  const {token}=(await call('signup',{method:'POST',body:{email:'qa-paper-review@example.invalid',password:'longpassword',name:'Paper Review QA'}})).body;
  const rows=[{question_number:'1(a)',prompt:'Explain the result.',question_type:'short',marks_available:2,expected_answer:'reason'},
    {question_number:'1(b)',prompt:'Choose the correct option.',question_type:'mcq',marks_available:1,expected_answer:'B'}];
  const base={title:'Synthetic reviewed paper',type:'exam',start_time:iso(-60000),end_time:iso(3600000),results_release:'teacher',questions:rows};
  const review={confirmed:true,total_marks:100,part_count:2};
  assert.equal((await call('create',{method:'POST',token,body:{...base,paper_review:review}})).status,400);
  assert.equal((await call('create',{method:'POST',token,body:{...base,paper_review:{confirmed:false,total_marks:3,part_count:2}}})).status,400);
  const ok=await call('create',{method:'POST',token,body:{...base,paper_review:{confirmed:true,total_marks:3,part_count:2}}});
  assert.equal(ok.status,200,JSON.stringify(ok.body));
  assert.equal(ok.body.assessment.question_count,2);assert.equal(ok.body.assessment.total_marks,3);
  const manual=await call('create',{method:'POST',token,body:{...base,title:'Teacher-created questions'}});
  assert.equal(manual.status,200);assert.equal(manual.body.assessment.total_marks,3);
});

test('paperless teacher criteria support bulk and automatic AI; concurrent requests claim a learner once',async()=>{
 const {token}=(await call('signup',{method:'POST',body:{email:'class-bulk@example.test',name:'Synthetic Class Teacher',password:'longpassword'}})).body;
 const oldKey=process.env.OPENAI_API_KEY,oldFetch=globalThis.fetch;process.env.OPENAI_API_KEY='synthetic-bulk-only';
 let requests=0,release,entered;
 const gate=new Promise(resolve=>{release=resolve}),started=new Promise(resolve=>{entered=resolve});
 try{
   const setup={type:'homework',title:'Paperless class assessment',qualification:'GCSE',subject:'Biology',results_release:'teacher',start_time:iso(-60000),end_time:iso(3600000),questions:[{question_number:'1',question_type:'extended',prompt:'Explain the cell membrane.',expected_answer:'Controls movement; selectively permeable',marks_available:2}]};
   const created=await call('create',{method:'POST',token,body:setup});assert.equal(created.status,200);
   const a=created.body.assessment;
   async function submitOne(assessment,name){
      const j=(await call('join',{method:'POST',body:{code:assessment.access_code,name,agreed:true}})).body;
      const q=(await call('sit',{query:{s:j.submission_id,t:j.token}})).body.questions;
      const s=await call('submit',{method:'POST',body:{s:j.submission_id,t:j.token,answers:{[q[0].id]:'Controls movement through the membrane'}}});
      assert.equal(s.status,200);return {id:j.submission_id,done:s.body};
   }
   const learners=await Promise.all([submitOne(a,'Synthetic One'),submitOne(a,'Synthetic Two')]);
   globalThis.fetch=async(_url,options)=>{
     requests++;const payload=JSON.parse(options.body),rows=JSON.parse(payload.input[0].content.at(-1).text);
     assert.equal(rows[0].teacherCriteria,'Controls movement; selectively permeable');
     assert.ok(!options.body.includes('Synthetic One')&&!options.body.includes('Synthetic Two'));
     if(requests===1){entered();await gate;}
     return {ok:true,json:async()=>({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({results:rows.map(q=>({label:q.label,mark:1,feedback:'You described movement.',evidence:'Controls movement',confidence:'high',review_reason:'',strength:'You identified movement.',improvement:'Explain selective permeability.',next_step:'Compare which particles cross.',topic:'Cell membranes'}))})}]}]})};
   };
   const req={method:'POST',token,body:{id:a.id,submission_id:learners[0].id,consent:true}};
   const first=call('suggest-marks',req);await started;
   const duplicate=await call('suggest-marks',req);assert.equal(duplicate.status,409);release();
   assert.equal((await first).status,200);
   assert.equal((await call('suggest-marks',{...req,body:{...req.body,submission_id:learners[1].id}})).status,200);
   const out=(await call('results',{token,query:{id:a.id}})).body;
   assert.equal(out.submissions.length,2);assert.ok(out.submissions.every(s=>s.total_mark===1&&s.auto_mark_status==='done'&&s.answers[0].ai_reasoning.includes('AI_MARK_V1:')));assert.equal(requests,2);
   const auto=await call('create',{method:'POST',token,body:{...setup,title:'Automatic manual criteria',auto_ai_marking:true,ai_consent:true}});
   assert.equal(auto.status,200);const done=await submitOne(auto.body.assessment,'Synthetic Auto');assert.equal(done.done.submission.auto_mark_status,'done');assert.equal(requests,3);
 }finally{release();globalThis.fetch=oldFetch;if(oldKey===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=oldKey}
});
