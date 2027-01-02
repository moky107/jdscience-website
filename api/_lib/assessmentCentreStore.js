// Storage for the multi-institution Assessment Centre.
//
// * "supabase": production. Tables from supabase/migrations/20261217_assessment_centre.sql, Supabase Auth
//   for teachers, Cloudflare R2 for papers and mark schemes (bucket jdscience-resources, prefix assessments/).
//   Only used when ASSESSMENT_CENTRE_STORE=supabase (or =auto and Supabase is reachable).
// * "r2": the production default while the Supabase project is restricted. Same tables kept as one JSON
//   document in R2 (assessments/centre-data/centre.json) with simple email/password teacher accounts. This is
//   real data: switching production to Supabase later does not copy it across automatically.
// * "preview": non-production Vercel deployments. Same as "r2" but with a separate test document
//   (assessments/preview-data/centre.json), so test accounts never mix with real ones.
// * "local": `vite dev` on a developer machine. JSON document and files on disk in .assessment-centre-local/.
//
// ASSESSMENT_CENTRE_STORE (or ASSESSMENT_CENTRE_BACKEND) overrides the choice: local | r2 | preview |
// supabase | auto (auto = Supabase when reachable, otherwise R2).
import { createHash, createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AwsClient } from 'aws4fetch';
import { createClient } from '@supabase/supabase-js';
import { deadlineFor,markAnswer,summarise,defaultBoundaries,availability } from '../../src/assessment-centre/marking.js';

export const clean = value => String(value || '').trim().replace(/^["']|["']$/g, '').trim();
export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class StoreError extends Error {
  constructor(message, status = 500, code) { super(message); this.status = status; this.code = code; }
}

export const supabaseUrl = env => clean(env.SUPABASE_URL || env.VITE_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL) || 'https://xugsznxfvpbifpzpuoek.supabase.co';
export const supabaseAnonKey = env => clean(env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY) || 'sb_publishable_hPyUFmC3SzL4kcdpzzVdMA_UDlx6_PC';

export function r2Config(env = process.env) {
  const account = clean(env.R2_ACCOUNT_ID), accessKeyId = clean(env.R2_ACCESS_KEY_ID), secretAccessKey = clean(env.R2_SECRET_ACCESS_KEY);
  if (!/^[0-9a-f]{32}$/.test(account) || !accessKeyId || !secretAccessKey) return null;
  return { account, accessKeyId, secretAccessKey, bucket: clean(env.R2_BUCKET_NAME) || 'jdscience-resources' };
}

const QUOTA_MESSAGE = 'The JD Science database is temporarily unavailable (the Supabase project is restricted because its storage quota has been exceeded).';

// ------------------------------------------------------------------ table drivers
function supabaseTables(client) {
  const check = ({ data, error, status }) => {
    if (error) {
      if (error.code === '23505') throw new StoreError('Duplicate value', 409, 'duplicate');
      if (status === 402 || /quota|restricted/i.test(error.message || '')) throw new StoreError(QUOTA_MESSAGE, 503, 'unavailable');
      throw new StoreError(error.message || 'Database error', 500);
    }
    return data || [];
  };
  const applyMatch=(q,match)=>{for(const [k,v] of Object.entries(match))q=v==null?q.is(k,null):q.eq(k,v);return q;};
  return {
    async select(table, match = {}, opts = {}) {
      if (opts.in && !opts.in[1].length) return [];
      let q = client.from(table).select(opts.columns || '*').match(match);
      if (opts.in) q = q.in(opts.in[0], opts.in[1]);
      if (opts.order) q = q.order(opts.order[0], { ascending: opts.order[1] !== 'desc' });
      return check(await q);
    },
    async insert(table, rows) { return check(await client.from(table).insert(rows).select()); },
    async appendMarkitRows(assessmentId,teacherId,input) {
      const [assessment]=await this.select('assessments',{id:assessmentId,teacher_id:teacherId});
      const questions=await this.select('assessment_questions',{assessment_id:assessmentId});
      const own=await this.select('submissions',{assessment_id:assessmentId});
      const linked=await this.select('submissions',{}, {in:['work_key',input.map(s=>s.work_key)]});
      const submissions=[...new Map([...own,...linked].map(s=>[s.id,s])).values()];
      const answers=await this.select('submission_answers',{}, {in:['submission_id',submissions.map(s=>s.id)]});
      const plan=planMarkitAppend(assessment,teacherId,questions,submissions,answers,input);
      if(!plan.newRows.length)return {submission_ids:plan.ids,new_submission_ids:[],markable_submission_ids:plan.markable};
      let saved=[];
      try{
        saved=await this.insert('submissions',plan.newRows);
        await this.insert('submission_answers',plan.answerRows);
        // Check again for a concurrent name collision; remove only rows added
        // by this request, never previously marked work.
        const current=await this.select('submissions',{assessment_id:assessmentId});
        if(saved.some(s=>current.some(x=>x.id!==s.id&&x.student_name.toLowerCase()===s.student_name.toLowerCase())))throw new StoreError('A learner was added concurrently. Refresh and confirm the names.',409);
        return {submission_ids:plan.ids,new_submission_ids:saved.map(s=>s.id),markable_submission_ids:plan.markable};
      }catch(e){
        for(const row of saved)await this.remove('submissions',{id:row.id,assessment_id:assessmentId}).catch(()=>{});
        throw e;
      }
    },
    async upsert(table, rows, conflict) { return rows.length ? check(await client.from(table).upsert(rows, { onConflict: conflict }).select()) : []; },
    async update(table, match, patch) { return check(await applyMatch(client.from(table).update(patch),match).select()); },
    async updateMany(table, changes) {
      // Each change has an optimistic match; never overwrite a teacher's concurrent review.
      const out=[];
      for(const {match,patch} of changes)out.push(...check(await client.from(table).update(patch).match(match).select()));
      return out;
    },
    async remove(table, match) { check(await client.from(table).delete().match(match)); },
  };
}

const DEFAULTS = {
  assessments: () => ({ status: 'active', results_released: false, question_count: 0, total_marks: 0, created_at: now(), updated_at: now() }),
  assessment_questions: () => ({ tolerance: 0, question_type: 'short', marks_available: 1 }),
  submissions: () => ({ started_at: now(), status: 'in_progress', flagged_count: 0 }),
  submission_answers: () => ({ student_answer: '', teacher_reviewed: false, updated_at: now() }),
  teachers: () => ({ created_at: now() }),
};
const UNIQUE = {
  assessments: [['access_code'],['results_code']],
  assessment_questions: [['assessment_id', 'position']],
  submissions: [['id'],['work_key'],['assessment_id','candidate_secret_hash']],
  markit_usage: [['teacher_id','slot'],['teacher_id','submission_id']],
  submission_answers: [['submission_id', 'question_id']],
  teachers: [['email']],
};
// Plan append-only writes against the current job. The existing submissions and
// answers are never modified. Replaying an already attached upload is safe.
function planMarkitAppend(assessment,teacherId,questions,submissions,answers,input){
  if(!assessment||assessment.teacher_id!==teacherId||assessment.workflow!=='markit'||assessment.status!=='active')throw new StoreError('Choose an active Markit job.',409);
  if(!questions.length||questions.length!==Number(assessment.question_count))throw new StoreError('The saved assessment criteria are incomplete.',409);
  const newRows=[],answerRows=[],ids=[],markable=[];
  for(const item of input){
    const existing=submissions.find(s=>s.work_key===item.work_key);
    if(existing){
      if(existing.assessment_id!==assessment.id||existing.student_name!==item.student_name||answers.filter(a=>a.submission_id===existing.id).length!==questions.length)throw new StoreError('This upload is already linked to a different or incomplete script. Refresh the job.',409);
      ids.push(existing.id);if(['pending','failed'].includes(existing.auto_mark_status))markable.push(existing.id);continue;
    }
    if([...submissions,...newRows].some(s=>s.assessment_id===assessment.id&&s.student_name.trim().toLowerCase()===item.student_name.trim().toLowerCase()))throw new StoreError('A learner with this name or ID is already in the assessment. Use a unique confirmed reference.',409);
    const row={...item,assessment_id:assessment.id};
    newRows.push(row);ids.push(row.id);markable.push(row.id);
    for(const q of questions)answerRows.push({id:randomUUID(),submission_id:row.id,question_id:q.id,student_answer:'',suggested_mark:null,final_mark:null,teacher_reviewed:false,flag_status:'amber',ai_reasoning:'External work awaiting teacher/AI marking.',updated_at:row.submitted_at});
  }
  return {newRows,answerRows,ids,markable};
}
const now = () => new Date().toISOString();
const matches = (row, match) => Object.entries(match).every(([k, v]) => row[k] === v);
const copy = value => JSON.parse(JSON.stringify(value));

function documentTables(backend) {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function mutate(fn) {
    for (let attempt = 0; attempt < 8; attempt++) {
      const { doc, etag } = await backend.read();
      const out = fn(doc);
      if (await backend.write(doc, etag)) return copy(out);
      await sleep(40 * 2 ** attempt + Math.random() * 60);
    }
    console.error('Assessment Centre store: conditional save rejected 8 times in a row');
    throw new StoreError('The service is busy. Please try again.', 503);
  }
  const tableOf = (doc, name) => (doc[name] ||= []);
  const assertUnique = (rows, row, table, self = row) => {
    for (const keys of UNIQUE[table] || []) {
      if(keys.some(k=>row[k]==null))continue;
      if (rows.some(r => r !== self && keys.every(k => r[k] === row[k]))) throw new StoreError('Duplicate value', 409, 'duplicate');
    }
  };
  function cascade(doc, table, removed) {
    const ids = new Set(removed.map(r => r.id));
    const drop = (name, field) => {
      const rows = tableOf(doc, name), gone = rows.filter(r => ids.has(r[field]));
      doc[name] = rows.filter(r => !ids.has(r[field]));
      return gone;
    };
    if (table === 'assessments') { drop('assessment_questions', 'assessment_id'); cascade(doc, 'submissions', drop('submissions', 'assessment_id')); }
    if (table === 'submissions') drop('submission_answers', 'submission_id');
    if (table === 'assessment_questions') drop('submission_answers', 'question_id');
  }
  return {
    async select(table, match = {}, opts = {}) {
      const { doc } = await backend.read();
      let rows = tableOf(doc, table).filter(r => matches(r, match));
      if (opts.in) { const set = new Set(opts.in[1]); rows = rows.filter(r => set.has(r[opts.in[0]])); }
      if (opts.order) {
        const [field, dir] = opts.order;
        rows.sort((a, b) => (a[field] > b[field] ? 1 : a[field] < b[field] ? -1 : 0) * (dir === 'desc' ? -1 : 1));
      }
      return copy(rows);
    },
    insert(table, input) {
      return mutate(doc => {
        const rows = tableOf(doc, table);
        return [].concat(input).map(values => {
          const row = { id: randomUUID(), ...(DEFAULTS[table]?.() || {}), ...values };
          assertUnique(rows, row, table);
          rows.push(row);
          return row;
        });
      });
    },
    // Roster and attempt creation share the same document CAS, so a join
    // cannot use a stale access list or claim an already-used identifier.
    joinWithAudience(assessmentId,expectedRoster,values){
      return mutate(doc=>{
        const assessment=tableOf(doc,'assessments').find(a=>a.id===assessmentId);
        if(!assessment||assessment.workflow==='markit'||availability(assessment)!=='open')throw new StoreError('This assessment is not currently available.',403);
        if(JSON.stringify(assessment.access_roster??null)!==JSON.stringify(expectedRoster))throw new StoreError('Assessment access has changed. Reload and try again.',409);
        const rows=tableOf(doc,'submissions'),row={id:randomUUID(),...DEFAULTS.submissions(),...values};
        assertUnique(rows,row,'submissions');rows.push(row);return [row];
      });
    },
    strictExamFinalise(assessmentId,id,auto){
      return mutate(doc=>{
        const a=tableOf(doc,'assessments').find(x=>x.id===assessmentId);
        const s=tableOf(doc,'submissions').find(x=>x.id===id&&x.assessment_id===assessmentId);
        if(!a?.strict_exam_mode||!s)throw new StoreError('Strict exam attempt not found.',404);
        if(s.status!=='in_progress')return s;
        const at=Date.now(),deadline=deadlineFor(a,s.started_at);
        if(!s.integrity_finalising&&at<=deadline+90000)throw new StoreError('Assessment has not closed.',409);
        const questions=tableOf(doc,'assessment_questions').filter(q=>q.assessment_id===a.id);
        const answers=tableOf(doc,'submission_answers');
        const rows=questions.map(q=>{
          let row=answers.find(x=>x.submission_id===id&&x.question_id===q.id);
          const patch={submission_id:id,question_id:q.id,student_answer:row?.student_answer||'',...markAnswer(q,row?.student_answer||''),final_mark:null,teacher_reviewed:false,updated_at:now()};
          if(row)Object.assign(row,patch);else{row={id:randomUUID(),...patch};answers.push(row);}return row;
        });
        const summary=summarise(questions,rows,Array.isArray(a.grade_boundaries)&&a.grade_boundaries.length?a.grade_boundaries:defaultBoundaries(a.qualification||''));
        Object.assign(s,{status:auto?'auto_submitted':'submitted',submitted_at:new Date(auto?Math.min(at,deadline):at).toISOString(),total_mark:summary.total,percentage:summary.percentage,grade:summary.grade,flagged_count:summary.flagged,integrity_finalising:false,integrity_resume_allowed:false});
        return s;
      });
    },
    // Strict exam writes, locks and authorised browser recovery share the
    // document CAS. A stale request cannot write after a lock or token rotation.
    strictExamAttempt(input) {
      return mutate(doc=>{
        const assessment=tableOf(doc,'assessments').find(a=>a.id===input.assessmentId);
        const s=tableOf(doc,'submissions').find(r=>r.id===input.id&&r.assessment_id===input.assessmentId);
        if(!assessment?.strict_exam_mode||!s)throw new StoreError('Strict exam attempt not found.',404);
        const op=input.op,at=Date.now(),deadline=deadlineFor(assessment,s.started_at);
        if(op==='unlock'){
          if(assessment.teacher_id!==input.teacherId)throw new StoreError('Assessment not found.',404);
          if(s.status!=='in_progress'||s.integrity_finalising||!s.integrity_locked_at||s.integrity_locked_at!==input.expectedLock||at>=deadline)
            throw new StoreError('The attempt is closed, changed or time has expired. Refresh results.',409);
          s.integrity_locked_at=null;s.integrity_resume_allowed=true;
          return {status:'in_progress',submission:s};
        }
        if(s.access_token_hash!==input.tokenHash)throw new StoreError('This assessment session has changed. Ask your teacher.',401);
        if(s.status!=='in_progress'||s.integrity_finalising)return {status:s.status==='in_progress'?'closing':s.status,submission:s};
        if(at>deadline+90000)return {status:'expired',submission:s};
        if(op==='recover'){
          if(s.integrity_resume_allowed&&!s.integrity_locked_at&&at<deadline){
            s.access_token_hash=input.newTokenHash;s.integrity_resume_allowed=false;
            return {status:'in_progress',submission:s,reissued:true};
          }
          if(!s.integrity_locked_at){
            s.integrity_locked_at=now();s.integrity_reason='browser-session-change';
            s.integrity_incidents=(Number(s.integrity_incidents)||0)+1;s.integrity_resume_allowed=false;
          }
          return {status:'locked',submission:s};
        }
        if(s.integrity_locked_at)return {status:'locked',submission:s};
        if(!['save','lock','submit'].includes(op))throw new StoreError('Invalid integrity action.',400);
        // Use only already-validated response rows supplied by the API.
        const answers=tableOf(doc,'submission_answers');
        for(const row of input.rows||[]){
          const old=answers.find(r=>r.submission_id===s.id&&r.question_id===row.question_id);
          if(old)Object.assign(old,row);else answers.push({id:randomUUID(),...DEFAULTS.submission_answers(),...row});
        }
        if(Number.isSafeInteger(input.tabExits))s.tab_exits=Math.max(s.tab_exits||0,Math.min(100000,input.tabExits));
        if(Number.isSafeInteger(input.pasteAttempts))s.paste_attempts=Math.max(s.paste_attempts||0,Math.min(100000,input.pasteAttempts));
        s.last_saved_at=now();s.integrity_resume_allowed=false;
        if(op==='lock'){
          s.integrity_locked_at=now();s.integrity_reason=input.reason;
          s.integrity_incidents=(Number(s.integrity_incidents)||0)+1;
          return {status:'locked',submission:s,applied:true};
        }
        if(op==='submit')s.integrity_finalising=true;
        return {status:op==='submit'?'closing':'in_progress',submission:s};
      });
    },
    appendMarkitRows(assessmentId,teacherId,input) {
      return mutate(doc=>{
        const assessment=tableOf(doc,'assessments').find(a=>a.id===assessmentId);
        const questions=tableOf(doc,'assessment_questions').filter(q=>q.assessment_id===assessmentId);
        const submissions=tableOf(doc,'submissions'),answers=tableOf(doc,'submission_answers');
        const plan=planMarkitAppend(assessment,teacherId,questions,submissions,answers,input);
        for(const item of plan.newRows){assertUnique(submissions,item,'submissions');submissions.push(item);}
        for(const item of plan.answerRows){assertUnique(answers,item,'submission_answers');answers.push(item);}
        return {submission_ids:plan.ids,new_submission_ids:plan.newRows.map(s=>s.id),markable_submission_ids:plan.markable};
      });
    },
    upsert(table, input, conflict) {
      const keys = conflict.split(',');
      return mutate(doc => {
        const rows = tableOf(doc, table);
        return [].concat(input).map(values => {
          const existing = rows.find(r => keys.every(k => r[k] === values[k]));
          if (existing) return Object.assign(existing, values);
          const row = { id: randomUUID(), ...(DEFAULTS[table]?.() || {}), ...values };
          rows.push(row);
          return row;
        });
      });
    },
    update(table, match, patch) {
      return mutate(doc => {
        const rows = tableOf(doc, table);
        const hit = rows.filter(r => matches(r, match));
        if(table==='assessments'&&patch.access_roster!==undefined&&hit.some(row=>JSON.stringify(row.access_roster??null)!==JSON.stringify(patch.access_roster)&&tableOf(doc,'submissions').some(s=>s.assessment_id===row.id)))throw new StoreError('Assessment access is locked after a learner starts.',409);
        for (const row of hit) { assertUnique(rows, { ...row, ...patch }, table, row); Object.assign(row, patch); }
        return hit;
      });
    },
    updateMany(table, changes) {
      // R2 is a versioned JSON document. Persist an entire batch with one conditional write,
      // rather than a slow read/write round-trip for each answer.
      if(!changes.length)return Promise.resolve([]);
      return mutate(doc=>{
        const rows=tableOf(doc,table),hits=[];
        for(const {match,patch} of changes) for(const row of rows.filter(r=>matches(r,match))) {
          assertUnique(rows,{...row,...patch},table,row);Object.assign(row,patch);hits.push(row);
        }
        return hits;
      });
    },
    remove(table, match) {
      return mutate(doc => {
        const rows = tableOf(doc, table), removed = rows.filter(r => matches(r, match));
        doc[table] = rows.filter(r => !matches(r, match));
        cascade(doc, table, removed);
        return removed.length;
      });
    },
  };
}

function fileDocument(file) {
  // The local test/development driver must compare and write synchronously in
  // one event-loop turn, not await between its ETag comparison and replacement.
  const read = () => {
    try {
      const text = fs.readFileSync(file, 'utf8');
      return { doc: JSON.parse(text), etag: createHash('sha256').update(text).digest('hex') };
    } catch { return { doc: {}, etag: null }; }
  };
  return {
    read,
    async write(doc, etag) {
      if (read().etag !== etag) return false;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + '.tmp', JSON.stringify(doc));
      fs.renameSync(file + '.tmp', file);
      return true;
    },
  };
}

function r2Client(cfg) {
  const client = new AwsClient({ accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey, service: 's3', region: 'auto', retries: 1 });
  const url = key => `https://${cfg.account}.r2.cloudflarestorage.com/${cfg.bucket}/${key.split('/').map(encodeURIComponent).join('/')}`;
  return { client, url };
}

// Cloudflare compresses JSON responses and then marks the ETag as weak (W/"..."). R2 compares If-Match
// strongly against the stored object's ETag, so a weak ETag never matches and every save after the first
// one failed with "The service is busy". Strip the W/ prefix to get back the object's real ETag.
export const strongEtag = etag => (etag ? etag.trim().replace(/^W\//i, '') : null);

function r2Document(cfg, key) {
  const { client, url } = r2Client(cfg);
  return {
    async read() {
      const r = await client.fetch(url(key), { method: 'GET', signal: AbortSignal.timeout(12000) });
      if (r.status === 404) return { doc: {}, etag: null };
      if (!r.ok) throw new StoreError('Assessment Centre storage could not be read.', 503);
      return { doc: await r.json(), etag: strongEtag(r.headers.get('etag')) };
    },
    async write(doc, etag) {
      const headers = { 'Content-Type': 'application/json', ...(etag ? { 'If-Match': etag } : { 'If-None-Match': '*' }) };
      const r = await client.fetch(url(key), { method: 'PUT', body: JSON.stringify(doc), headers, signal: AbortSignal.timeout(12000) });
      if (r.status === 412 || r.status === 409) return false;
      if (!r.ok) {
        console.error('Assessment Centre R2 save failed', r.status, (await r.text().catch(() => '')).slice(0, 300));
        throw new StoreError('Assessment Centre storage could not be saved.', 503);
      }
      return true;
    },
  };
}

// Private credential attempts use a separate, bounded CAS-protected document
// per shard. No names, passwords or IPs are persisted, only keyed hashes.
// Reserving before verification makes parallel guesses count atomically.
const ATTEMPT_WINDOW_MS=15*60*1000;
export function learnerAttemptLimiter(backendForShard,secret,clock=Date.now){
  const keyFor=(window,kind,value)=>createHmac('sha256',secret).update(JSON.stringify(['learner-attempt-v1',window,kind,value])).digest('hex');
  const sleep=ms=>new Promise(r=>setTimeout(r,ms));
  async function change(key,window,limit,delta){
    const backend=backendForShard(key.slice(0,2));
    for(let retry=0;retry<12;retry++){
      const {doc,etag}=await backend.read();
      // A shard is shared by several unrelated HMAC keys. Rotation also
      // discards expired counters; late successful checks cannot change it.
      if(delta<0&&doc.window!==window)return;
      if(delta>0&&Number(doc.window)>window)throw new StoreError('Please try again shortly.',429,'rate_limited');
      const counts=doc.window===window&&doc.counts&&typeof doc.counts==='object'?doc.counts:{};
      const count=Number(counts[key])||0;
      if(delta>0&&(count>=limit||(!count&&Object.keys(counts).length>=2000)))
        throw new StoreError('Too many sign-in attempts. Please wait 15 minutes and try again.',429,'rate_limited');
      if(delta<0&&!count)return;
      const next=count+delta;
      if(next>0)counts[key]=next;else delete counts[key];
      if(await backend.write({window,counts},etag))return;
      await sleep(Math.min(500,20*2**retry)+Math.random()*100);
    }
    throw new StoreError('Sign-in is busy. Please try again shortly.',503);
  }
  return async({assessment,identity,ip,scope='recover'})=>{
    const window=Math.floor(clock()/ATTEMPT_WINDOW_MS);
    // Per-IP budget is large enough for a classroom shared connection; only
    // unsuccessful attempts remain charged after a successful verification.
    const keys=[[keyFor(window,scope+'-ip',ip||'unknown'),120],[keyFor(window,scope+'-identity',[assessment,identity]),12]];
    for(const [key,limit] of keys)await change(key,window,limit,1);
    return async()=>{for(const [key,limit] of keys)await change(key,window,limit,-1);};
  };
}

// ------------------------------------------------------------------ file (blob) storage

function fileLinks(secret) {
  return {
    async getUrl(key, { name, seconds = 7200 } = {}) {
      const exp = String(Date.now() + seconds * 1000);
      const sig = createHmac('sha256', secret).update(`assessment-file|${key}|${exp}`).digest('base64url');
      return `/api/assessment-centre?${new URLSearchParams({ action: 'blob', key, exp, sig, name: name || '' })}`;
    },
    verify(key, exp, sig) {
      const want = createHmac('sha256', secret).update(`assessment-file|${key}|${exp}`).digest();
      const got = Buffer.from(String(sig || ''), 'base64url');
      return Number(exp) > Date.now() && got.length === want.length && timingSafeEqual(got, want);
    },
  };
}

export function r2Blobs(cfg) {
  const { client, url } = r2Client(cfg);
  const signed = async (method, key, seconds, params = {}) => {
    const u = new URL(url(key));
    u.searchParams.set('X-Amz-Expires', String(seconds));
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    return (await client.sign(u.toString(), { method, aws: { signQuery: true } })).url;
  };
  return {
    prefix: 'r2:',
    async put(key, body, type) {
      const r = await client.fetch(url(key), { method: 'PUT', body, headers: { 'Content-Type': type || 'application/octet-stream' }, signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new StoreError('The file could not be stored. Please try again.', 502);
    },
    presignPut: key => signed('PUT', key, 900),
    ...fileLinks(cfg.secretAccessKey),
    async open(key, range) {
      const headers = range ? { Range: range } : {};
      return client.fetch(url(key), { headers, signal: AbortSignal.timeout(30000) });
    },
    async size(key) {
      const r = await client.fetch(url(key), { method: 'HEAD', signal: AbortSignal.timeout(12000) });
      return r.ok ? Number(r.headers.get('content-length')) : null;
    },
    async remove(key) { await client.fetch(url(key), { method: 'DELETE', signal: AbortSignal.timeout(12000) }).catch(() => {}); },
  };
}

function localBlobs(root, secret) {
  const file = key => {
    const full = path.resolve(root, key);
    if (!full.startsWith(path.resolve(root) + path.sep)) throw new StoreError('Invalid file', 400);
    return full;
  };
  return {
    prefix: 'local:',
    async put(key, body, type) {
      fs.mkdirSync(path.dirname(file(key)), { recursive: true });
      fs.writeFileSync(file(key), body);
      fs.writeFileSync(file(key) + '.type', type || 'application/octet-stream');
    },
    presignPut: async () => null, // browser uploads go through the API locally
    ...fileLinks(secret),
    read(key) { return fs.readFileSync(file(key)); },
    async size(key) { try { return fs.statSync(file(key)).size; } catch { return null; } },
    async remove(key) { try { fs.rmSync(file(key)); fs.rmSync(file(key) + '.type'); } catch { /* already gone */ } },
  };
}

// ------------------------------------------------------------------ teacher accounts for preview/local modes
export function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  return { salt, hash: scryptSync(String(password), salt, 32).toString('hex') };
}
export function checkPassword(password, salt, hash) {
  const got = scryptSync(String(password), salt, 32), want = Buffer.from(hash, 'hex');
  return got.length === want.length && timingSafeEqual(got, want);
}
export function issueToken(secret, teacher, days = 30) {
  const body = Buffer.from(JSON.stringify({ sub: teacher.id, email: teacher.email, name: teacher.name, exp: Date.now() + days * 86400000 })).toString('base64url');
  return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`;
}
export function readToken(secret, token) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig) return null;
  const want = createHmac('sha256', secret).update(body).digest(), got = Buffer.from(sig, 'base64url');
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, 'base64url').toString());
    return data.exp > Date.now() && uuidPattern.test(data.sub) ? { id: data.sub, email: data.email, name: data.name } : null;
  } catch { return null; }
}

// ------------------------------------------------------------------ choosing a store
async function probeSupabase(env) {
  const key = clean(env.SUPABASE_SERVICE_ROLE_KEY);
  if (!key) return { ok: false, reason: 'The server has no Supabase service key configured.' };
  try {
    const r = await fetch(`${supabaseUrl(env)}/rest/v1/assessment_questions?select=id&limit=1`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(6000),
    });
    if (r.ok) return { ok: true };
    if (r.status === 402) return { ok: false, reason: QUOTA_MESSAGE };
    if (r.status === 404) return { ok: false, reason: 'The Assessment Centre database tables have not been created yet (migration 20261217_assessment_centre.sql).' };
    return { ok: false, reason: `The database returned an error (${r.status}).` };
  } catch {
    return { ok: false, reason: 'The database could not be reached.' };
  }
}

export function localStore(env = process.env, root = path.resolve(clean(env.ASSESSMENT_CENTRE_LOCAL_DIR) || '.assessment-centre-local')) {
  const secret = clean(env.ASSESSMENT_CENTRE_SECRET) || 'local-development-only';
  return {
    mode: 'local', auth: 'local', secret,
    notice: 'Local development mode: data is stored on this computer only.',
    db: documentTables(fileDocument(path.join(root, 'db.json'))),
    learnerAttempts: learnerAttemptLimiter(shard=>fileDocument(path.join(root,'learner-attempts',shard+'.json')),secret),
    blobs: localBlobs(path.join(root, 'files'), secret),
  };
}

function previewStore(env, cfg, reason) {
  const secret = clean(env.ASSESSMENT_CENTRE_SECRET) || createHmac('sha256', cfg.secretAccessKey).update('jd-assessment-centre-preview').digest('hex');
  return {
    mode: 'preview', auth: 'local', secret,
    notice: `Preview test mode: ${reason} Accounts and results created here are for testing only and will not carry over.`,
    db: documentTables(r2Document(cfg, 'assessments/preview-data/centre.json')),
    learnerAttempts: learnerAttemptLimiter(shard=>r2Document(cfg,'assessments/preview-data/learner-attempts/'+shard+'.json'),secret),
    blobs: r2Blobs(cfg),
  };
}

// Real accounts and results kept in R2 only, so the Assessment Centre works without Supabase.
function r2Store(env, cfg) {
  const secret = clean(env.ASSESSMENT_CENTRE_SECRET) || createHmac('sha256', cfg.secretAccessKey).update('jd-assessment-centre-r2').digest('hex');
  return {
    mode: 'r2', auth: 'local', secret, notice: '',
    db: documentTables(r2Document(cfg, 'assessments/centre-data/centre.json')),
    learnerAttempts: learnerAttemptLimiter(shard=>r2Document(cfg,'assessments/centre-data/learner-attempts/'+shard+'.json'),secret),
    blobs: r2Blobs(cfg),
  };
}

function supabaseStore(env, cfg) {
  const client = createClient(supabaseUrl(env), clean(env.SUPABASE_SERVICE_ROLE_KEY), { auth: { persistSession: false, autoRefreshToken: false } });
  const secret=clean(env.ASSESSMENT_CENTRE_SECRET)||createHmac('sha256',clean(env.SUPABASE_SERVICE_ROLE_KEY)).update('jd-assessment-centre-supabase').digest('hex');
  return { mode: 'supabase', auth: 'supabase', secret, notice: '', db: supabaseTables(client), learnerAttempts: cfg ? learnerAttemptLimiter(shard=>r2Document(cfg,'assessments/'+(clean(env.VERCEL_ENV)==='production'?'supabase-data':'supabase-preview')+'/learner-attempts/'+shard+'.json'),secret) : null, blobs: cfg ? r2Blobs(cfg) : null };
}

let cached = null;
export async function getStore(env = process.env) {
  if (cached && cached.until > Date.now()) return cached.store;
  const production = clean(env.VERCEL_ENV) === 'production';
  const forced = clean(env.ASSESSMENT_CENTRE_STORE || env.ASSESSMENT_CENTRE_BACKEND).toLowerCase()
    || (!env.VERCEL ? 'local' : production ? 'r2' : '');
  const cfg = r2Config(env);
  let store;
  if (forced === 'local') store = localStore(env);
  else if (forced === 'r2') store = cfg ? r2Store(env, cfg) : null;
  else if (forced === 'preview') store = cfg ? previewStore(env, cfg, 'preview storage was requested.') : null;
  else {
    const probe = await probeSupabase(env);
    if (probe.ok) store = supabaseStore(env, cfg);
    else if (forced !== 'supabase' && cfg) store = production || forced === 'auto' ? r2Store(env, cfg) : previewStore(env, cfg, probe.reason);
    else store = { mode: 'unavailable', notice: `${probe.reason} Please try again later.` };
  }
  store ||= { mode: 'unavailable', notice: 'File storage is not configured on this deployment.' };
  cached = { store, until: Date.now() + (store.mode === 'unavailable' ? 15000 : 120000) };
  return store;
}
export const resetStoreCache = () => { cached = null; };

