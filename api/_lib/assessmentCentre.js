import {markingProvider} from './markingProvider.js';
import {reviewRequired,moderatedTotals} from '../../src/assessment-centre/moderation.js';
import {assessmentBoundaries,gradeBasis,normaliseGradePolicy,gradeForSubmission} from '../../src/assessment-centre/gradeBoundaries.js';
import {isMarkit,markitPrepare,markitResearch,markitCreate,markitList,markitConfig,markitGrade} from './markitWorkflow.js';
import {markitEntitlement,reserveMarkitUse,settleMarkitUse} from './markitQuota.js';
import {gradeMarkit} from './markitGrader.js';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
// /api/assessment-centre?action=... (routed through api/education-posts.js to stay within the function limit)
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  StoreError, getStore, uuidPattern, supabaseUrl, supabaseAnonKey, hashPassword, checkPassword, issueToken, readToken,
} from './assessmentCentreStore.js';
import {
  ASSESSMENT_TYPES, RELEASE_OPTIONS, QUESTION_TYPES, ACCEPTED_EXTENSIONS, accessCode, normaliseCode, markAnswer,
  summarise, defaultBoundaries, gradeFor, availability, deadlineFor, markOf, needsReview, aiMarkPatch, aiMarkDetails, learnerFeedback, developmentSummary, questionGuidance,
} from '../../src/assessment-centre/marking.js';

const GRACE_MS = 90_000; // allowance for slow connections when time runs out
const MAX_PROXY_UPLOAD = 4_200_000; // Vercel request bodies are limited to about 4.5 MB
const MAX_FILE = 30 * 1024 * 1024;
const TYPES = ASSESSMENT_TYPES.map(([v]) => v), RELEASES = RELEASE_OPTIONS.map(([v]) => v), QTYPES = QUESTION_TYPES.map(([v]) => v);
const PUBLIC_FIELDS = ['auto_ai_marking','exam_mode', 'id', 'title', 'type', 'subject', 'qualification', 'exam_board', 'start_time', 'end_time', 'duration_minutes', 'results_release', 'question_count', 'total_marks', 'paper_name', 'paper_mime', 'status'];

const fail = (message, status = 400) => { throw new StoreError(message, status); };
const pick = (row, fields) => Object.fromEntries(fields.map(f => [f, row[f] ?? null]));
const sha256 = value => createHash('sha256').update(String(value)).digest('hex');
const text = (value, max, label, required = false) => {
  const s = String(value ?? '').trim();
  if (required && !s) fail(`Please enter ${label}.`);
  if (s.length > max) fail(`${label[0].toUpperCase() + label.slice(1)} is too long (maximum ${max} characters).`);
  return s || null;
};
const time = (value, label) => {
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) fail(`Please choose a valid ${label}.`);
  return new Date(ms).toISOString();
};
const send = (res, status, body) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
};

async function jsonBody(req, limit = 1_000_000) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  const raw = typeof req.body === 'string' ? req.body : (await rawBody(req, limit)).toString('utf8');
  try { return raw ? JSON.parse(raw) : {}; } catch { fail('Invalid request.'); }
}
async function rawBody(req, limit) {
  if (Buffer.isBuffer(req.body)) return req.body;
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) fail('This file is too large to upload here (maximum 4 MB on this connection).', 413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

// ------------------------------------------------------------------ authentication
async function teacherFrom(req, store) {
  const token = String(req.headers?.authorization || '').replace(/^Bearer\s+/i, '');
  if (!token) fail('Please sign in to continue.', 401);
  if (store.auth === 'local') return readToken(store.secret, token) || fail('Your session has expired. Please sign in again.', 401);
  const r = await fetch(`${supabaseUrl(process.env)}/auth/v1/user`, {
    headers: { apikey: supabaseAnonKey(process.env), Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000),
  }).catch(() => fail('Sign-in could not be checked. Please try again.', 503));
  if (r.status === 402) fail('Teacher accounts are temporarily unavailable. Please try again later.', 503);
  if (!r.ok) fail('Your session has expired. Please sign in again.', 401);
  const user = await r.json();
  if (!uuidPattern.test(user?.id || '')) fail('Please sign in again.', 401);
  return { id: user.id, email: user.email, name: user.user_metadata?.full_name || user.user_metadata?.name || '' };
}

async function signup({ store, body }) {
  if (store.auth !== 'local') fail('Use the main sign-up form.', 400);
  const email = text(body.email, 200, 'your email address', true).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('Please enter a valid email address.');
  const name = text(body.name, 120, 'your name', true);
  if (String(body.password || '').length < 8) fail('Please choose a password of at least 8 characters.');
  const { salt, hash } = hashPassword(body.password);
  try {
    const [teacher] = await store.db.insert('teachers', { email, name, institution: text(body.institution, 160, 'institution'), salt, password_hash: hash });
    return { token: issueToken(store.secret, teacher), teacher: { id: teacher.id, email, name } };
  } catch (e) {
    if (e.code === 'duplicate') fail('An account with this email address already exists. Please sign in.', 409);
    throw e;
  }
}
async function signin({ store, body }) {
  if (store.auth !== 'local') fail('Use the main sign-in form.', 400);
  const email = String(body.email || '').trim().toLowerCase();
  const [teacher] = await store.db.select('teachers', { email });
  if (!teacher || !checkPassword(body.password || '', teacher.salt, teacher.password_hash)) fail('Incorrect email address or password.', 401);
  return { token: issueToken(store.secret, teacher), teacher: { id: teacher.id, email: teacher.email, name: teacher.name } };
}

// ------------------------------------------------------------------ helpers shared by teacher and learner actions
const boundariesOf = a => assessmentBoundaries(a,defaultBoundaries);
const safeGrade=(a,s)=>gradeForSubmission(a,s,defaultBoundaries,gradeFor);
const privateAssessment=a=>{if(!isMarkit(a))return {...a,grade_basis:gradeBasis(a)};const {access_code,...safe}=a;return {...safe,grade_basis:gradeBasis(a)};};
function policyFor(body,assessment){
  try{return normaliseGradePolicy(body??{mode:'none'},assessment);}
  catch(e){fail(e.message);}
}
const questionsOf = async (store, assessmentId) => store.db.select('assessment_questions', { assessment_id: assessmentId }, { order: ['position', 'asc'] });

async function owned(store, teacher, id) {
  if (!uuidPattern.test(String(id || ''))) fail('Assessment not found.', 404);
  const [row] = await store.db.select('assessments', { id, teacher_id: teacher.id });
  return row || fail('Assessment not found.', 404);
}

// A released calculation is a snapshot, not a live view of draft mark edits.
// The digest is derived on the server and also checked when retrieving results.
function moderationRevision(assessment,questions,answers){
  const byQuestion=new Map((answers||[]).map(a=>[a.question_id,a]));
  return sha256(JSON.stringify([
    assessment.id,assessment.qualification,assessment.exam_board,assessment.subject,assessment.total_marks,
    assessment.mark_scheme_url,assessment.grade_boundaries,assessment.grade_policy,boundariesOf(assessment),
    questions.map(q=>{const a=byQuestion.get(q.id);return [q.id,q.marks_available,q.expected_answer,q.tolerance,q.question_type,
      a?.id,a?.student_answer,a?.suggested_mark,a?.final_mark,a?.teacher_reviewed,a?.flag_status,a?.ai_reasoning,a?.teacher_note,a?.updated_at];})
  ]));
}
function moderationSummary(assessment,submission,questions,answers){
  if(isMarkit(assessment))return summarise(questions,answers,boundariesOf(assessment));
  const out=moderatedTotals(assessment,submission,questions,answers,boundariesOf(assessment));
  if(!out.flagged)out.grade=safeGrade(assessment,{...submission,status:'submitted',total_mark:out.total,flagged_count:0,auto_mark_status:'done'});
  return out;
}
function withdrawnResult(){
  return {results_released:false,results_released_at:null,results_release_nonce:randomUUID(),moderation_revision:null,moderation_calculated_at:null};
}
async function invalidateResult(store,assessment,submission){
  if(!isMarkit(assessment)&&assessment.type!=='assignment'&&submission.status!=='in_progress')
    await store.db.update('submissions',{id:submission.id},withdrawnResult());
}

async function recompute(store, assessment, questions, submission) {
  const answers = await store.db.select('submission_answers', { submission_id: submission.id });
  const s = moderationSummary(assessment,submission,questions,answers);
  const patch = submission.status === 'in_progress' ? { flagged_count: s.flagged } : { total_mark: s.total, percentage: s.percentage, grade: s.grade, flagged_count: s.flagged };
  if(isMarkit(assessment)){
    const unresolved=questions.filter(q=>!answers.some(a=>a.question_id===q.id&&a.teacher_reviewed&&a.final_mark!=null)).length;
    const ready=unresolved===0;
    const criterion=assessment.markit_metadata?.grade_mode==='criteria';
    const grade=ready?(assessment.grade_boundaries?.length&&!criterion?s.grade:submission.grade||null):null;
    Object.assign(patch,{flagged_count:unresolved,total_mark:ready?s.total:null,percentage:ready&&!criterion?s.percentage:null,grade});
    if(ready)patch.auto_mark_status='done';
    Object.assign(s,{flagged:unresolved,total:patch.total_mark,percentage:patch.percentage,grade:patch.grade});
  }else if(isScanned(submission)){
    const ready=questions.every(q=>answers.some(a=>a.question_id===q.id&&(a.teacher_reviewed?a.final_mark!=null:a.suggested_mark!=null&&!needsReview(a))));
    if(!ready)Object.assign(patch,{total_mark:null,percentage:null,grade:null});
    else patch.auto_mark_status='done';
  } else if(submission.status!=='in_progress' && ['pending','processing','failed'].includes(submission.auto_mark_status) &&
    questions.every(q=>answers.some(a=>a.question_id===q.id&&(a.teacher_reviewed?a.final_mark!=null:!!aiMarkDetails(a)&&a.suggested_mark!=null&&!needsReview(a))))){
    // A completed teacher/AI review can finish an interrupted automatic marking run.
    patch.auto_mark_status='done';
  }
  if(!isMarkit(assessment)&&assessment.type!=='assignment'&&submission.status!=='in_progress'){
    const revision=moderationRevision(assessment,questions,answers);
    // Do not clear a release for a harmless read/recomputation. A change
    // invalidates the calculated snapshot and the learner's old grant.
    if(submission.moderation_revision&&submission.moderation_revision!==revision)
      Object.assign(patch,withdrawnResult());
  }
  const [row] = await store.db.update('submissions', { id: submission.id }, patch);
  return { submission: row || { ...submission, ...patch }, answers, summary: s };
}

/** Marks every question (blank answers included) and closes the submission. */
async function finalise(store, assessment, questions, submission, auto, atTime = Date.now()) {
  const existing = await store.db.select('submission_answers', { submission_id: submission.id });
  const byQuestion = new Map(existing.map(a => [a.question_id, a]));
  const rows = questions.map(q => {
    const prior = byQuestion.get(q.id);
    const marked = markAnswer(q, prior?.student_answer || '');
    return { submission_id: submission.id, question_id: q.id, student_answer: prior?.student_answer || '', ...marked, final_mark: null, teacher_reviewed: false, updated_at: new Date().toISOString() };
  });
  await store.db.upsert('submission_answers', rows, 'submission_id,question_id');
  const deadline = deadlineFor(assessment, submission.started_at);
  const s = moderationSummary(assessment,submission,questions,rows);
  const [row] = await store.db.update('submissions', { id: submission.id, status: 'in_progress' }, {
    status: auto ? 'auto_submitted' : 'submitted', results_released:false,
    submitted_at: new Date(auto ? Math.min(atTime, deadline) : atTime).toISOString(),
    total_mark: s.total, percentage: s.percentage, grade: s.grade, flagged_count: s.flagged,
  });
  return row || (await store.db.select('submissions', { id: submission.id }))[0];
}

const overdue = (assessment, submission, at = Date.now()) => assessment.type!=='assignment' && submission.status === 'in_progress' && at > deadlineFor(assessment, submission.started_at) + GRACE_MS;

// ------------------------------------------------------------------ validation
function assessmentFields(body, teacher, partial = false) {
  const out = {};
  const has = key => !partial || body[key] !== undefined;
  if (has('exam_mode')) out.exam_mode = body.exam_mode === true;
  if(body.auto_ai_marking!==undefined){out.auto_ai_marking=body.auto_ai_marking===true;if(out.auto_ai_marking&&body.ai_consent!==true)fail('Confirm permission for automatic AI marking.');}
  if (has('title')) out.title = text(body.title, 200, 'a title', true);
  if (has('type')) { if (!TYPES.includes(body.type)) fail('Please choose an assessment type.'); out.type = body.type; }
  if (has('subject')) out.subject = text(body.subject, 120, 'subject');
  if (has('qualification')) out.qualification = text(body.qualification, 120, 'qualification');
  if (has('exam_board')) out.exam_board = text(body.exam_board, 120, 'exam board');
  if (has('start_time')) out.start_time = time(body.start_time, 'start time');
  if (has('end_time')) out.end_time = time(body.end_time, 'finish time');
  if (has('duration_minutes')) {
    const d = body.duration_minutes === '' || body.duration_minutes == null ? null : Math.round(Number(body.duration_minutes));
    if (d != null && !(d >= 1 && d <= 10080)) fail('The time limit must be between 1 and 10,080 minutes.');
    out.duration_minutes = d;
  }
  if (has('results_release')) { if (!RELEASES.includes(body.results_release)) fail('Invalid release option.'); out.results_release = 'teacher'; }
  if (body.status !== undefined) { if (!['active', 'archived'].includes(body.status)) fail('Invalid status.'); out.status = body.status; }
  // Result publication is performed only by the authenticated release action.
  if (has('grade_boundaries')) {
    const list = body.grade_boundaries;
    if (list != null && (!Array.isArray(list) || list.length > 20 || list.some(b => !b || !String(b.grade || '').trim() || String(b.grade).length > 30 || !(Number(b.min) >= 0 && Number(b.min) <= 100))))
      fail('Grade boundaries must be a list of grades with minimum percentages.');
    out.grade_boundaries = list?.length ? list.map(b => ({ grade: String(b.grade).trim(), min: Number(b.min) })).sort((a, b) => b.min - a.min) : null;
  }
  for (const kind of ['paper', 'mark_scheme']) {
    const file = body[kind];
    if (file === undefined) continue;
    if (file === null) { Object.assign(out, { [`${kind}_url`]: null, [`${kind}_name`]: null, [`${kind}_mime`]: null }); continue; }
    if (!fileKeyFor(teacher).test(String(file.key || ''))) fail('Please upload the file again.');
    Object.assign(out, { [`${kind}_url`]: file.key, [`${kind}_name`]: text(file.name, 200, 'file name') || 'file', [`${kind}_mime`]: text(file.type, 120, 'file type') });
  }
  return out;
}
const fileKeyFor = teacher => new RegExp(`^assessments/files/${teacher.id}/[0-9a-f-]{36}\\.(${ACCEPTED_EXTENSIONS.join('|')})$`);

function answerArea(area) {
  if (!area) return null;
  const { page, x, y, w, h, source_pages } = area;
  const source=source_pages==null?{}:{source_pages};
  if(source_pages!=null && (!Array.isArray(source_pages)||source_pages.length!==2||!source_pages.every(n=>Number.isInteger(n)&&n>=1&&n<=10000)||source_pages[1]<source_pages[0]))fail('Invalid original question page range.');
  if(page==null&&source_pages!=null)return source;
  if (!Number.isInteger(page) || page < 1 || page > 10000 ||
      ![x,y,w,h].every(Number.isFinite) || x < 0 || y < 0 || w < 0.06 || h < 0.025 ||
      x + w > 1.000001 || y + h > 1.000001) fail('Invalid PDF answer position.');
  return { page, x, y, w, h, ...source };
}

function questionRows(list) {
  if (!Array.isArray(list) || !list.length) fail('Please add at least one question.');
  if (list.length > 300) fail('An assessment can have up to 300 questions.');
  const labels = new Set();
  return list.map((q, i) => {
    const label = text(q.question_number, 20, 'question number') || String(i + 1);
    const normal = label.toLowerCase().replace(/\s/g, '');
    if (labels.has(normal)) fail('Duplicate question label: ' + label);
    labels.add(normal);
    if (q.marks_available === '' || q.marks_available == null) fail('Check marks for ' + label);
    const marks = Number(q.marks_available);
    if (!(marks >= 0 && marks <= 100)) fail(`Question ${i + 1}: marks must be between 0 and 100.`);
    if (!QTYPES.includes(q.question_type)) fail(`Question ${i + 1}: please choose a question type.`);
    const tolerance = Math.abs(Number(q.tolerance) || 0);
    return {
      id: uuidPattern.test(String(q.id || '')) ? q.id : undefined,
      position: i,
      question_number: label,
      area: answerArea(q.area),
      prompt: text(q.prompt, 5000, 'question text'),
      question_type: q.question_type,
      expected_answer: text(q.expected_answer, 5000, `the expected answer for question ${i + 1}`),
      marks_available: marks,
      tolerance,
    };
  });
}
const totalsOf = rows => ({ question_count: rows.length, total_marks: rows.reduce((s, q) => s + q.marks_available, 0) });
// A reviewed uploaded-paper draft carries its declared total and part count.
// Validate again at the API boundary; older/manual clients omit this metadata.
function checkPaperReview(body,rows){
  if(body.paper_review===undefined)return;
  const review=body.paper_review, totals=totalsOf(rows);
  if(!review||review.confirmed!==true||!Number.isInteger(review.part_count)||review.part_count!==totals.question_count||
    !Number.isFinite(review.total_marks)||review.total_marks<=0||Math.abs(review.total_marks-totals.total_marks)>1e-6||
    rows.some(q=>q.marks_available<=0))fail('Check the original paper total and every question part before publishing.');
}


async function checkFiles(store, fields) {
  for (const kind of ['paper', 'mark_scheme']) {
    const key = fields[`${kind}_url`];
    if (!key) continue;
    if (!store.blobs) fail('File storage is not configured on this deployment.', 503);
    const size = await store.blobs.size(key);
    if (size == null) fail(`The ${kind === 'paper' ? 'question paper' : 'mark scheme'} upload did not finish. Please upload it again.`);
    if (size > MAX_FILE) fail('Files must be 30 MB or smaller.');
    fields[`${kind}_url`] = store.blobs.prefix + key;
  }
  return fields;
}
const blobKey = (stored) => String(stored || '').replace(/^(r2|local):/, '');

// ------------------------------------------------------------------ teacher actions
async function list({ store, teacher }) {
  const assessments = (await store.db.select('assessments', { teacher_id: teacher.id }, { order: ['created_at', 'desc'] })).filter(a=>!isMarkit(a));
  const subs = await store.db.select('submissions', {}, { in: ['assessment_id', assessments.map(a => a.id)], columns: 'id,assessment_id,status,flagged_count' });
  return {
    teacher,
    assessments: assessments.map(a => {
      const mine = subs.filter(s => s.assessment_id === a.id);
      return {
        ...pick(a, [...PUBLIC_FIELDS, 'access_code', 'created_at', 'results_released', 'mark_scheme_name']),
        availability: availability(a),
        submission_count: mine.length,
        submitted_count: mine.filter(s => s.status !== 'in_progress').length,
        flagged_count: mine.reduce((n, s) => n + (s.flagged_count || 0), 0),
      };
    }),
  };
}

function checkAssignment(a,questions) {
  if(a.type!=='assignment')return;
  for(const kind of ['paper','mark_scheme']){
    if(!a[kind+'_url'] || !/\.(pdf|docx)$/i.test(a[kind+'_url']))fail('Upload the brief and criteria as PDF or DOCX.');
  }
  if(questions.length!==1 || !questions[0].prompt)fail('Enter the assignment instructions.');
  if(a.exam_mode || a.duration_minutes || a.results_release!=='teacher')fail('Assignments use a deadline and teacher approval.');
}

async function submitWork({store,req,query}) {
  const token=String(req.headers.authorization || '').replace(/^Bearer /i,'');
  const {assessment,submission,questions}=await learner(store,query.s,token);
  if(assessment.type!=='assignment' || submission.status!=='in_progress' || availability(assessment)!=='open')
    fail('This assignment is no longer accepting work.',409);
  const bytes=await rawBody(req,4000000);
  const ext=String(query.ext);
  if(!bytes.length || bytes.length>4000000)fail('Choose a non-empty file up to 4 MB.');
  if(ext==='docx'){
    const {unzipSync}=await import('fflate');
    let valid=false;
    try {
      valid=!!unzipSync(bytes,{filter:f=>f.name==='word/document.xml' && f.originalSize<10000000})['word/document.xml']?.length;
    } catch { /* reject malformed documents */ }
    if(!valid)fail('Choose a valid DOCX document or save it as PDF.');
  }else if(ext!=='pdf' || bytes.subarray(0,5).toString()!=='%PDF-')fail('Upload a PDF or DOCX file.');
  const key='assessments/work/'+submission.id+'/'+randomUUID()+'.'+ext;
  await store.blobs.put(key,bytes,'application/octet-stream');
  const [saved]=await store.db.update('submissions',{id:submission.id,status:'in_progress'},{
    work_key:key,status:'submitted',submitted_at:new Date().toISOString()
  });
  if(!saved){await store.blobs.remove(key);fail('Your work has already been submitted.',409)}
  return learnerState(store,assessment,questions,saved);
}

async function assignmentReview({store,teacher,body}){
  const a=await owned(store,teacher,body.id);
  if(a.type!=='assignment' || !uuidPattern.test(String(body.submission_id)))fail('Invalid assignment.');
  const [s]=await store.db.select('submissions',{id:body.submission_id,assessment_id:a.id});
  if(!s?.work_key)fail('No work submitted.',404);
  if(body.operation==='open')return {url:await store.blobs.getUrl(s.work_key,{name:'submission.'+s.work_key.split('.').pop(),seconds:600})};
  const feedback=text(body.feedback,3000,'feedback',body.operation!=='withdraw');
  const patch=body.operation==='withdraw'?{released_feedback:null,feedback_release_nonce:randomUUID()}:body.operation==='publish'?
    {released_feedback:feedback,feedback_draft:feedback,feedback_release_nonce:randomUUID()}:{feedback_draft:feedback};
  await store.db.update('submissions',{id:s.id},patch);
  if(body.operation==='publish'&&(!a.results_released||!a.results_code))await publishResultCode(store,a,true);
  return patch;
}

function checkAutoAi(a, req){
  if(!a.auto_ai_marking)return;
  if(a.type==='assignment'||!a.paper_url||!a.mark_scheme_url)fail('Automatic AI marking requires a question paper and uploaded marking scheme.');
  if(!markingProvider(process.env, req))fail('The AI marking provider is not configured. Turn off automatic AI or contact your administrator.',503);
}

async function create({ store, teacher, body, req }) {
  const fields = await checkFiles(store, assessmentFields(body, teacher));
  if (Date.parse(fields.end_time) <= Date.parse(fields.start_time)) fail('The finish time must be after the start time.');
  const questions = questionRows(body.questions);
  checkPaperReview(body,questions);
  if(body.grade_policy!==undefined){fields.grade_policy=policyFor(body.grade_policy,{...fields,...totalsOf(questions)});fields.grade_boundaries=null;}
  checkAssignment(fields,questions);
  checkAutoAi(fields, req);
  let assessment;
  for (let attempt = 0; !assessment; attempt++) {
    try {
      [assessment] = await store.db.insert('assessments', { ...fields, ...totalsOf(questions), teacher_id: teacher.id, access_code: accessCode() });
    } catch (e) { if (e.code !== 'duplicate' || attempt > 5) throw e; }
  }
  try {
    const saved = await store.db.insert('assessment_questions', questions.map(({ id, ...q }) => ({ ...q, assessment_id: assessment.id })));
    return { assessment:privateAssessment(assessment), questions: saved };
  } catch (e) {
    await store.db.remove('assessments', { id: assessment.id, teacher_id: teacher.id }).catch(() => {});
    throw e;
  }
}

async function get({ store, teacher, query }) {
  const assessment = await owned(store, teacher, query.id);
  const started = (await store.db.select('submissions', { assessment_id: assessment.id }, { columns: 'id' })).length > 0;
  return { assessment:privateAssessment(assessment), started, questions: await questionsOf(store, assessment.id) };
}

async function update({ store, teacher, body, req }) {
  const assessment = await owned(store, teacher, body.id);
  if(isMarkit(assessment))fail('Markit jobs use reviewed private criteria. Create a new private job to change its assessment criteria.',409);
  const fields = await checkFiles(store, assessmentFields(body, teacher, true));
  const start = fields.start_time || assessment.start_time, end = fields.end_time || assessment.end_time;
  if (Date.parse(end) <= Date.parse(start)) fail('The finish time must be after the start time.');
  let questions = await questionsOf(store, assessment.id);
  // Validate any boundary change against the final submitted question maximum,
  // before writing question edits. Old exam policies must be re-confirmed if
  // the board, qualification, subject or total changes.
  const boundaryTotals=body.questions!==undefined?totalsOf(questionRows(body.questions)):{question_count:assessment.question_count,total_marks:assessment.total_marks};
  const newBoundaryContext={...assessment,...fields,...boundaryTotals};
  const boundaryContextChanged=['subject','qualification','exam_board','type','total_marks'].some(k=>String(newBoundaryContext[k]??'')!==String(assessment[k]??''));
  if(body.grade_policy!==undefined){fields.grade_policy=policyFor(body.grade_policy,newBoundaryContext);fields.grade_boundaries=null;}
  else if(assessment.grade_policy&&boundaryContextChanged){
    if(assessment.grade_policy.mode!=='none')fail('Confirm a new grade boundary selection after changing subject, qualification, board or available marks.');
    fields.grade_policy=policyFor({mode:'none'},newBoundaryContext);
  }
  const started = (await store.db.select('submissions', { assessment_id: assessment.id }, { columns: 'id' })).length > 0;
  if(fields.type && (fields.type==='assignment')!==(assessment.type==='assignment'))fail('Create a new assessment to switch assignment mode.');
  if(fields.auto_ai_marking!==undefined&&started&&fields.auto_ai_marking!==!!assessment.auto_ai_marking)fail('Automatic AI marking cannot change after learners have started.',409);
  if((fields.auto_ai_marking===true&&!assessment.auto_ai_marking)||fields.mark_scheme_url!==undefined||fields.paper_url!==undefined)checkAutoAi({...assessment,...fields}, req);
  if(assessment.type==='assignment'){
    checkAssignment({...assessment,...fields},body.questions?questionRows(body.questions):questions);
    if(started && fields.mark_scheme_url!==undefined && fields.mark_scheme_url!==assessment.mark_scheme_url)fail('Criteria are locked after learners join.',409);
  }
  if (started && fields.paper_url !== undefined && fields.paper_url !== assessment.paper_url) fail('The original paper is locked after a learner starts.', 409);
  if (started && fields.exam_mode !== undefined && fields.exam_mode !== !!assessment.exam_mode) fail('Exam mode cannot change after a learner starts.', 409);
  let markingChanged=false;
  if (body.questions !== undefined) {
    const rows = questionRows(body.questions);
    checkPaperReview(body,rows);
    const sameSet = rows.length === questions.length && rows.every((r, i) => r.id === questions[i].id);
    if (started && sameSet && rows.some((q,i) => JSON.stringify(q.area) !== JSON.stringify(answerArea(questions[i].area)) || q.question_number !== questions[i].question_number || q.question_type !== questions[i].question_type || (q.prompt || '') !== (questions[i].prompt || ''))) fail('Question text and labels are locked after learners start.', 409);
    if (started && !sameSet) fail('Learners have already started this assessment, so questions cannot be added or removed. You can still change answers and marks.', 409);
    markingChanged=!sameSet||rows.some((q,i)=>['expected_answer','marks_available','tolerance','question_type'].some(k=>String(q[k]??'')!==String(questions[i][k]??'')));
    if (sameSet) {
      for (const { id, ...r } of rows) await store.db.update('assessment_questions', { id, assessment_id: assessment.id }, r);
    } else {
      await store.db.remove('assessment_questions', { assessment_id: assessment.id });
      await store.db.insert('assessment_questions', rows.map(({ id, ...q }) => ({ ...q, assessment_id: assessment.id })));
    }
    Object.assign(fields, totalsOf(rows));
    questions = await questionsOf(store, assessment.id);
  }
  const [saved] = await store.db.update('assessments', { id: assessment.id, teacher_id: teacher.id }, { ...fields, updated_at: new Date().toISOString() });
  if (markingChanged) await remarkAll(store,saved,questions);
  else if ((fields.grade_policy!==undefined&&JSON.stringify(fields.grade_policy)!==JSON.stringify(assessment.grade_policy))||(fields.grade_boundaries!==undefined&&JSON.stringify(fields.grade_boundaries)!==JSON.stringify(assessment.grade_boundaries))||(fields.qualification!==undefined&&fields.qualification!==assessment.qualification)) {
    for(const sub of await store.db.select('submissions',{assessment_id:assessment.id}))if(sub.status!=='in_progress'){await invalidateResult(store,saved,sub);await recompute(store,saved,questions,sub);}
  }
  for (const kind of ['paper', 'mark_scheme']) {
    if (fields[`${kind}_url`] !== undefined && assessment[`${kind}_url`] && assessment[`${kind}_url`] !== fields[`${kind}_url`]) await store.blobs?.remove(blobKey(assessment[`${kind}_url`]));
  }
  return { assessment: privateAssessment(saved), questions };
}

/** Re-marks answers the teacher has not reviewed, then refreshes every learner's totals. */
async function remarkAll(store, assessment, questions) {
  if(assessment.type==='assignment')return;
  const subs = await store.db.select('submissions', { assessment_id: assessment.id });
  for(const sub of subs)if(sub.status!=='in_progress')await invalidateResult(store,assessment,sub);
  const answers = await store.db.select('submission_answers', {}, { in: ['submission_id', subs.map(s => s.id)] });
  const byId = new Map(questions.map(q => [q.id, q]));
  const changed = answers.filter(a => !a.teacher_reviewed && byId.has(a.question_id) && subs.find(s => s.id === a.submission_id)?.status !== 'in_progress')
    .map(a => {
      const sub=subs.find(s=>s.id===a.submission_id);
      return {...a,...(isScanned(sub)?{suggested_mark:null,flag_status:'amber',ai_reasoning:'Mark scheme changed. Re-mark the scanned script.'}:markAnswer(byId.get(a.question_id),a.student_answer)),updated_at:new Date().toISOString()};
    });
  if (changed.length) await store.db.upsert('submission_answers', changed, 'submission_id,question_id');
  for (const s of subs) if (s.status !== 'in_progress') {
    if(isScanned(s))await store.db.update('submissions',{id:s.id},{auto_mark_status:'pending'});
    await recompute(store, assessment, questions, s);
  }
}

async function remove({ store, teacher, body }) {
  const assessment = await owned(store, teacher, body.id);
  let work;
  if(isMarkit(assessment)){
    // Close the private job to new marking claims before inspecting active work.
    // A claimed batch rechecks this state before reserving a free use/provider call.
    if(assessment.status==='active'){
      const [closed]=await store.db.update('assessments',{id:assessment.id,teacher_id:teacher.id,status:'active'},{status:'archived'});
      if(!closed)fail('This Markit job is changing. Refresh and try again.',409);
    }
    try{
      work=await store.db.select('submissions',{assessment_id:assessment.id});
      if(work.some(s=>s.auto_mark_status==='processing'&&Date.now()-Date.parse(s.auto_mark_started_at)<120000))fail('Wait for the active Markit batch to finish before deleting this job.',409);
      for(const s of work)await settleMarkitUse(store,teacher,s.id);
      await store.db.remove('assessments',{id:assessment.id,teacher_id:teacher.id});
    }catch(e){
      if(assessment.status==='active')await store.db.update('assessments',{id:assessment.id,status:'archived'},{status:'active'}).catch(()=>{});
      throw e;
    }
  }else{
    work=await store.db.select('submissions',{assessment_id:assessment.id});
    await store.db.remove('assessments', { id: assessment.id, teacher_id: teacher.id });
  }
  for(const s of work)if(s.work_key&&(assessment.type==='assignment'||isScanned(s)))await store.blobs?.remove(s.work_key);
  for (const key of [assessment.paper_url, assessment.mark_scheme_url]) if (key) await store.blobs?.remove(blobKey(key));
  return { ok: true };
}

const SCAN_EXTENSIONS=['pdf','png','jpg','jpeg','webp'];
const scanKeyFor=teacher=>new RegExp('^assessments/scans/'+teacher.id+'/[0-9a-f-]{36}\\.(?:'+SCAN_EXTENSIONS.join('|')+')$');
const isScanned=submission=>typeof submission?.work_key==='string'&&submission.work_key.startsWith('assessments/scans/');
function uploadTarget(teacher, name, purpose) {
  const ext = String(name || '').split('.').pop().toLowerCase();
  if(purpose==='scan'){
    if(!SCAN_EXTENSIONS.includes(ext))fail('Upload a scanned PDF, PNG, JPEG or WebP.');
    return `assessments/scans/${teacher.id}/${randomUUID()}.${ext}`;
  }
  if (!ACCEPTED_EXTENSIONS.includes(ext)) fail('Please upload a PDF, Word document or image (PDF, DOC, DOCX, ODT, RTF, PNG, JPG, WEBP or GIF).');
  return `assessments/files/${teacher.id}/${randomUUID()}.${ext}`;
}
async function uploadUrl({ store, teacher, body }) {
  if (!store.blobs) fail('File storage is not configured on this deployment.', 503);
  if (Number(body.size) > MAX_FILE) fail('Files must be 30 MB or smaller.');
  const key = uploadTarget(teacher, body.name, body.purpose);
  return { key, url: await store.blobs.presignPut(key), maxProxyUpload: MAX_PROXY_UPLOAD };
}
async function upload({ store, teacher, req, query }) {
  if (!store.blobs) fail('File storage is not configured on this deployment.', 503);
  const key = uploadTarget(teacher, query.name, query.purpose);
  const body = await rawBody(req, MAX_PROXY_UPLOAD);
  if (!body.length) fail('The file is empty.');
  await store.blobs.put(key, body, String(query.type || 'application/octet-stream').slice(0, 120));
  return { key, size: body.length };
}

// Handwritten scripts use the same existing assessment, paper, criteria and marking
// records. No live learner account or access code is needed to record a physical script.
async function createScannedSubmission({store,teacher,body}){
  const assessment=await owned(store,teacher,body.id);
  if(isMarkit(assessment))fail('Create a private Markit job to import external scripts; this job cannot accept additional public assessment scans.',409);
  if(assessment.type==='assignment'||!assessment.paper_url||!assessment.mark_scheme_url)
    fail('Create a question-based assessment with its original paper and marking scheme first.');
  if(assessment.status==='archived')fail('Restore the assessment before uploading scripts.',409);
  if(body.consent!==true)fail('Confirm that you have permission to upload and process this scanned script.');
  const name=text(body.student_name,120,'learner name',true),key=String(body.key||'');
  if(!scanKeyFor(teacher).test(key))fail('Please upload the scanned script again.');
  if(!store.blobs)fail('File storage is not configured.',503);
  const size=await store.blobs.size(key);
  if(!size||size>MAX_FILE)fail('Upload a readable scanned script of 30 MB or less.');
  const candidateId=body.batch_candidate_id==null?null:String(body.batch_candidate_id).toLowerCase();
  if(candidateId!==null&&!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(candidateId))fail('Invalid QR batch candidate reference.');
  // Candidate UUID comes from the printed batch manifest. It is an idempotency
  // key, not permission to overwrite a record or read another teacher's script.
  const alreadyImported=async()=>{
    if(!candidateId)return null;
    const [existing]=await store.db.select('submissions',{id:candidateId});
    if(!existing)return null;
    if(!(await store.db.select('submissions',{work_key:key})).length)await store.blobs.remove(key);
    if(existing.assessment_id!==assessment.id||existing.student_name!==name||!isScanned(existing)||!scanKeyFor(teacher).test(existing.work_key))fail('This batch candidate reference is already in use. Reload the original manifest and check your roster.',409);
    const savedAnswers=await store.db.select('submission_answers',{submission_id:existing.id});
    if(!savedAnswers.length||savedAnswers.length!==Number(assessment.question_count))fail('This candidate import is still being saved. Refresh before retrying.',409);
    return {submission_id:existing.id,already_imported:true};
  };
  const existing=await alreadyImported();
  if(existing)return existing;
  if((await store.db.select('submissions',{work_key:key})).length)fail('This scan has already been assigned to a learner.',409);
  const questions=await questionsOf(store,assessment.id);
  if(!questions.length)fail('Check the question labels and available marks before uploading scripts.');
  let submission;
  try{
    [submission]=await store.db.insert('submissions',{
      ...(candidateId?{id:candidateId}:{}),assessment_id:assessment.id,student_name:name,work_key:key,status:'submitted',results_released:false,
      submitted_at:new Date().toISOString(),started_at:new Date().toISOString(),agreed_terms:false,agreed_at:new Date().toISOString(),
      access_token_hash:sha256(randomBytes(32).toString('hex')),auto_mark_status:'pending',
      total_mark:null,percentage:null,grade:null,flagged_count:questions.length
    });
    await store.db.upsert('submission_answers',questions.map(q=>({
      submission_id:submission.id,question_id:q.id,student_answer:'',suggested_mark:null,
      final_mark:null,teacher_reviewed:false,flag_status:'amber',
      ai_reasoning:'Scanned response awaiting AI marking.',updated_at:new Date().toISOString()
    })),'submission_id,question_id');
  }catch(error){
    if(submission)await store.db.remove('submissions',{id:submission.id}).catch(()=>{});
    else if(error.code==='duplicate'&&candidateId){
      // A competing import won the unique primary-key insert. Do not overwrite
      // its answers or grade; discard only our unreferenced uploaded object.
      const duplicate=await alreadyImported();
      if(duplicate)return duplicate;
    }
    throw error;
  }
  return {submission_id:submission.id};
}
async function scannedFile({store,teacher,query}){
  const assessment=await owned(store,teacher,query.id);
  if(!uuidPattern.test(String(query.submission_id||'')))fail('Script not found.',404);
  const [sub]=await store.db.select('submissions',{assessment_id:assessment.id,id:query.submission_id});
  if(!isScanned(sub)||!scanKeyFor(teacher).test(sub.work_key))fail('Script not found.',404);
  const ext=sub.work_key.split('.').pop();
  return {url:await store.blobs.getUrl(sub.work_key,{name:'scanned-script.'+ext,seconds:600}),ext};
}
async function readScanned(store,submission){
  if(!isScanned(submission))return null;
  const key=submission.work_key;
  const source=store.blobs.open?await store.blobs.open(key):null;
  if(source&&!source.ok)fail('Could not retrieve the scanned script.',502);
  return {bytes:source?Buffer.from(await source.arrayBuffer()):store.blobs.read(key),name:'scanned-script.'+key.split('.').pop()};
}

async function fileLink(store, assessment, kind) {
  const stored = assessment[`${kind}_url`];
  if (!stored || !store.blobs) fail('No file has been uploaded.', 404);
  return { url: await store.blobs.getUrl(blobKey(stored), { type: assessment[`${kind}_mime`], name: assessment[`${kind}_name`] }), name: assessment[`${kind}_name`], mime: assessment[`${kind}_mime`] };
}
// Teacher-authorised AI marking. Uncertain suggestions stay provisional until reviewed.
async function suggestMarks({store,teacher,body,req}) {
  const assessment=await owned(store,teacher,body.id);
  if(!uuidPattern.test(String(body.submission_id)))fail('Invalid submission.');
  const [submission]=await store.db.select('submissions',{assessment_id:assessment.id,id:body.submission_id});
  if(!submission || submission.status==='in_progress')fail('Choose a submitted paper.');
  if(isMarkit(assessment)&&assessment.status!=='active')fail('This private Markit job is no longer accepting marking.',409);
  if(!isMarkit(assessment)&&!assessment.paper_url)fail('Upload a question paper first.');
  if(!isMarkit(assessment)&&!assessment.mark_scheme_url && (assessment.type==='assignment'||isScanned(submission)||body.online_reference!==true))fail('Upload a marking scheme or explicitly choose online reference marking.');
  if(body.consent!==true)fail('Confirm permission to process this paper.');
  const provider=markingProvider(process.env, req);
  if(!provider)fail('AI marking needs a server credential.',503);
  async function read(kind) {
    const path=blobKey(assessment[kind+'_url']);
    const source=store.blobs.open ? await store.blobs.open(path) : null;
    if(source && !source.ok)fail('Could not retrieve the assessment file.',502);
    const bytes=source ? Buffer.from(await source.arrayBuffer()) : store.blobs.read(path);
    return {bytes,name:assessment[kind+'_name']};
  }
  const questions=await questionsOf(store,assessment.id);
  if(assessment.type==='assignment'){
    if(!submission.work_key)fail('No assignment uploaded.');
    const {develop}=await import('./schemeGrader.js');
    const work={name:'submission.'+submission.work_key.split('.').pop()};
    const source=store.blobs.open?await store.blobs.open(submission.work_key):null;
    if(source && !source.ok)fail('Unable to read submitted work.',502);
    work.bytes=source?Buffer.from(await source.arrayBuffer()):store.blobs.read(submission.work_key);
    const brief=await read('paper'), criteria=await read('mark_scheme');
    if(brief.bytes.length+criteria.bytes.length+work.bytes.length>45000000)fail('Combined files exceed 45 MB.');
    const feedback_draft=await develop({brief,criteria,work,instructions:questions[0].prompt,...provider});
    await store.db.update('submissions',{id:submission.id},{feedback_draft});
    return {feedback_draft};
  }
  if(submission.auto_mark_status==='processing'&&Date.now()-Date.parse(submission.auto_mark_started_at)<120000)fail('Automatic marking is already running. Refresh and try again shortly.',409);
  if(isScanned(submission)){
    // Claim this batch so a double click or a second teacher window cannot run it twice.
    const [claimed]=await store.db.update('submissions',{id:submission.id,auto_mark_status:submission.auto_mark_status},{auto_mark_status:'processing',auto_mark_started_at:new Date().toISOString()});
    if(!claimed)fail('This script is already being marked.',409);
    try{
      if(isMarkit(assessment)){
        const [currentJob]=await store.db.select('assessments',{id:assessment.id,teacher_id:teacher.id,status:'active'});
        if(!currentJob)fail('This private Markit job is being removed.',409);
        const prior=await store.db.select('submission_answers',{submission_id:submission.id});
        if(prior.some(a=>!a.teacher_reviewed&&!aiMarkDetails(a)))await reserveMarkitUse(store,teacher,submission.id);
      }
      const result=await gradeQuestionSubmission({store,assessment,submission,questions,provider,read,timeout:40000});
      if(isMarkit(assessment))await settleMarkitUse(store,teacher,submission.id);
      await store.db.update('submissions',{id:submission.id,auto_mark_status:'processing'},{auto_mark_status:result.remaining?'pending':'done'});
      return result;
    }catch(error){
      if(isMarkit(assessment))await settleMarkitUse(store,teacher,submission.id).catch(()=>{});
      await store.db.update('submissions',{id:submission.id,auto_mark_status:'processing'},{auto_mark_status:'failed'}).catch(()=>{});
      throw error;
    }
  }
  const result=await gradeQuestionSubmission({store,assessment,submission,questions,provider,read});
  if(assessment.auto_ai_marking&&!result.remaining)await store.db.update('submissions',{id:submission.id},{auto_mark_status:'done'});
  return result;
}

// Limit each AI request and persist each batch before taking the next one. Every
// question remains in the official paper; scores accumulate across successful batches.
const MARK_BATCH = 8;
async function gradeQuestionSubmission({store,assessment,submission,questions,provider,read,timeout}){
  const answers=await store.db.select('submission_answers',{submission_id:submission.id});
  const byAnswer=new Map(answers.map(a=>[a.question_id,a]));
  const waiting=questions.filter(q=>{
    const a=byAnswer.get(q.id);
    return a && !a.teacher_reviewed && !aiMarkDetails(a);
  });
  if(!waiting.length){await recompute(store,assessment,questions,submission);return {suggestions:[],remaining:false};}
  const batch=waiting.slice(0,MARK_BATCH);
  const {grade,gradeScanned,researchCriteria}=await import('./schemeGrader.js');
  const markit=isMarkit(assessment);
  const reference=markit||assessment.mark_scheme_url?null:await researchCriteria({questions:batch,...provider});
  const paper=assessment.paper_url?await read('paper'):null,scheme=assessment.mark_scheme_url?await read('mark_scheme'):null,scan=await readScanned(store,submission);
  if(scan&&(paper?.bytes.length||0)+(scheme?.bytes.length||0)+scan.bytes.length>32_000_000)fail('The combined paper, scheme and scan exceed 32 MB. Compress the scan and try again.',413);
  const suggestions=markit?await gradeMarkit({paper,scheme,scan,questions:batch,provider,usageScope:submission.id,context:{
    subject:assessment.subject,qualification:assessment.qualification,board:assessment.exam_board,...assessment.markit_metadata
  }}):await (scan?gradeScanned:grade)({paper,scheme,scan,reference,questions:batch,answers,timeout,...provider});
  const byQuestion=new Map(batch.map(q=>[q.id,q]));
  const changes=[];
  for(const suggestion of suggestions){
    const answer=byAnswer.get(suggestion.id);
    if(!answer||answer.teacher_reviewed)continue;
    const observed=scan?{...answer,student_answer:suggestion.transcription}:answer;
    const patch=aiMarkPatch(byQuestion.get(suggestion.id),observed,suggestion);
    if(scan)patch.student_answer=suggestion.transcription;
    changes.push({match:{id:answer.id,teacher_reviewed:false,updated_at:answer.updated_at},patch});
  }
  if(changes.length){await invalidateResult(store,assessment,submission);await store.db.updateMany('submission_answers',changes);}
  const updated=await recompute(store,assessment,questions,submission);
  const remaining=updated.answers.some(a=>!a.teacher_reviewed&&!aiMarkDetails(a));
  return {suggestions,remaining};
}

// Claim a batch once, after durable submission. Failure never loses saved answers
// or previous marks. Teacher-directed retry can resume the unfinished questions.
async function autoMarkSubmission(store,assessment,questions,submission,req){
  if(isScanned(submission)||!assessment.auto_ai_marking||submission.status==='in_progress'||submission.auto_mark_status!=='pending')return submission;
  const [claimed]=await store.db.update('submissions',{id:submission.id,auto_mark_status:'pending'},{auto_mark_status:'processing',auto_mark_started_at:new Date().toISOString()});
  if(!claimed)return (await store.db.select('submissions',{id:submission.id}))[0]||submission;
  try{
    const provider=markingProvider(process.env, req);if(!provider||!assessment.paper_url||!assessment.mark_scheme_url)throw Error('AI provider or marking scheme unavailable');
    async function read(kind){const key=blobKey(assessment[kind+'_url']);const source=store.blobs.open?await store.blobs.open(key):null;if(source&&!source.ok)throw Error('Paper unavailable');return {name:assessment[kind+'_name'],bytes:source?Buffer.from(await source.arrayBuffer()):store.blobs.read(key)};}
    const {remaining}=await gradeQuestionSubmission({store,assessment,submission,questions,provider,read,timeout:35000});
    await store.db.update('submissions',{id:submission.id,auto_mark_status:'processing'},{auto_mark_status:remaining?'pending':'done'});
  }catch(e){
    // Fixed diagnostic only: never log provider payload, credentials or learner content.
    console.warn('assessment-centre automatic marking failed',e instanceof StoreError?e.status:'provider-or-storage');
    await store.db.update('submissions',{id:submission.id,auto_mark_status:'processing'},{auto_mark_status:'failed'}).catch(()=>{});
  }
  return (await store.db.select('submissions',{id:submission.id}))[0]||submission;
}

async function file({ store, teacher, query }) {
  const assessment = await owned(store, teacher, query.id);
  return fileLink(store, assessment, query.kind === 'mark_scheme' ? 'mark_scheme' : 'paper');
}

async function results({ store, teacher, query, req }) {
  let assessment = await owned(store, teacher, query.id);
  const questions = await questionsOf(store, assessment.id);
  let subs = await store.db.select('submissions', { assessment_id: assessment.id }, { order: ['started_at', 'asc'] });
  for (const s of subs.filter(s => overdue(assessment, s))) {
    const done = await finalise(store, assessment, questions, s, true);
    await autoMarkSubmission(store, assessment, questions, done, req);
  }
  subs = (await store.db.select('submissions', { assessment_id: assessment.id }, { order: ['started_at', 'asc'] })).map(({ access_token_hash, candidate_secret_hash, ...s }) => ({...s, has_personal_secret:!!candidate_secret_hash}));
  const answers = await store.db.select('submission_answers', {}, { in: ['submission_id', subs.map(s => s.id)] });
  const done = subs.filter(s => s.status !== 'in_progress');
  const confirmedById=new Map(assessment.type==='assignment'?[]:done.map(s=>[s.id,moderationSummary(assessment,s,questions,answers.filter(a=>a.submission_id===s.id))]));
  const doneIds = new Set(done.map(s => s.id));
  // Do not turn not-yet-marked scripts into zero attainment in reports.
  const markit=isMarkit(assessment);
  const pendingScanIds=new Set(done.filter(s=>isScanned(s)&&((markit?s.total_mark==null:s.percentage==null)||s.flagged_count>0||s.auto_mark_status!=='done')).map(s=>s.id));
  const breakdown = questions.map(q => {
    const qa = answers.filter(a => a.question_id === q.id && doneIds.has(a.submission_id));
    const assessed=qa.filter(a=>!pendingScanIds.has(a.submission_id)&&!confirmedById.get(a.submission_id)?.flagged);
    const avg = assessed.length ? assessed.reduce((n, a) => n + Number(markOf(a)), 0) / assessed.length : null;
    return {
      question_id: q.id, question_number: q.question_number, marks_available: q.marks_available,
      average: avg == null ? null : Math.round(avg * 100) / 100,
      percentage: avg == null || !q.marks_available ? null : Math.round((avg / q.marks_available) * 1000) / 10,
      green: qa.filter(a => a.flag_status === 'green').length, amber: qa.filter(a => a.flag_status === 'amber').length,
      red: qa.filter(a => a.flag_status === 'red').length, awaiting: qa.filter(a => a.flag_status === 'amber' && !a.teacher_reviewed).length,
    };
  });
  const pct = done.filter(s=>!pendingScanIds.has(s.id)&&!confirmedById.get(s.id)?.flagged&&s.percentage!=null).map(s => Number(s.percentage));
  const entitlement=markit?await markitEntitlement(store,teacher):null;
  const usage=markit?await store.db.select('markit_usage',{teacher_id:teacher.id}):[];
  function draftFor(submission,learnerAnswers){
    if(!markit||submission.total_mark!=null||!questions.length)return null;
    const values=questions.map(q=>{
      const answer=learnerAnswers.find(a=>a.question_id===q.id);
      const value=answer?.teacher_reviewed?answer.final_mark:answer?.suggested_mark;
      return value!=null&&Number.isFinite(Number(value))&&Number(value)>=0&&Number(value)<=Number(q.marks_available)?Number(value):null;
    });
    if(values.some(v=>v===null))return null;
    const criterion=assessment.markit_metadata?.grade_mode==='criteria';
    const summary=summarise(questions,learnerAnswers,boundariesOf(assessment));
    return {status:'provisional',total:Math.round(values.reduce((n,v)=>n+v,0)*100)/100,
      percentage:criterion?null:summary.percentage,grade:criterion||!assessment.grade_boundaries?.length?null:summary.grade};
  }
  return {
    assessment: { ...privateAssessment(assessment), availability: markit?'private':availability(assessment), boundaries: boundariesOf(assessment) },
    ...(markit?{markitEntitlement:entitlement}:{}),
    questions,
    markingKeyConfigured: Boolean(markingProvider(process.env, req)),
    markingGateway: !!markingProvider(process.env, req)?.gateway,
    submissions: subs.map(s => {
      const learnerAnswers=answers.filter(a=>a.submission_id===s.id);
      const used=usage.find(u=>u.submission_id===s.id)?.status;
      const summary=confirmedById.get(s.id);
      const calculated=!markit&&!!summary&&!summary.flagged&&s.moderation_revision===moderationRevision(assessment,questions,learnerAnswers);
      return {...s,...(!markit&&assessment.type!=='assignment'&&!summary?{results_released:false,moderation_calculated:false,moderation_ready:false}:{}),...(!markit&&summary?{flagged_count:summary.flagged,total_mark:isScanned(s)&&summary.flagged?null:summary.total,percentage:summary.percentage,grade:calculated||s.results_released==null&&assessment.results_released===true?summary.grade:null,moderation_ready:!summary.flagged,moderation_calculated:calculated,results_released:s.results_released===true&&calculated||s.results_released==null&&assessment.results_released===true&&!!assessment.results_code&&!summary.flagged}:{}),...(markit?{markit_usage:used==='consumed'?'used':used||null,markit_draft:draftFor(s,learnerAnswers)}:{}),answers:learnerAnswers};
    }),
    stats: {
      started: subs.length, submitted: done.length, in_progress: subs.length - done.length,pending_scans:pendingScanIds.size,
      average_percentage: pct.length ? Math.round((pct.reduce((a, b) => a + b, 0) / pct.length) * 10) / 10 : null,
      highest: pct.length ? Math.max(...pct) : null, lowest: pct.length ? Math.min(...pct) : null,
      awaiting_review: done.reduce((n, s) => n + (confirmedById.get(s.id)?.flagged ?? s.flagged_count ?? 0), 0),
      breakdown,
    },
  };
}

async function mark({ store, teacher, body }) {
  if (!uuidPattern.test(String(body.answer_id || ''))) fail('Answer not found.', 404);
  const [answer] = await store.db.select('submission_answers', { id: body.answer_id });
  const [submission] = answer ? await store.db.select('submissions', { id: answer.submission_id }) : [];
  if (!submission) fail('Answer not found.', 404);
  if(submission.status==='in_progress')fail('Wait for the learner to submit before marking.',409);
  const assessment = await owned(store, teacher, submission.assessment_id);
  const questions = await questionsOf(store, assessment.id);
  const question = questions.find(q => q.id === answer.question_id) || fail('Question not found.', 404);
  const patch = { updated_at: new Date().toISOString() };
  const locked = !reviewRequired(assessment,submission,question,answer) && answer.flag_status !== 'amber' && !answer.teacher_reviewed && !body.unlocked;
  if (body.note !== undefined) patch.teacher_note = text(body.note, 2000, 'the note');
  if (body.decision === 'accept') {
    if (answer.suggested_mark == null || !Number.isFinite(Number(answer.suggested_mark)) || Number(answer.suggested_mark)<0 || Number(answer.suggested_mark)>Number(question.marks_available)) fail('No reliable AI mark. Enter a mark after reviewing the answer.');
    Object.assign(patch, { final_mark: answer.suggested_mark, teacher_reviewed: true });
  }
  else if (body.decision === 'set') {
    if (locked) fail('This answer is locked. Unlock it first if you want to change the mark.', 409);
    if(body.mark==null||!String(body.mark).trim())fail('Enter a mark explicitly.');
    const value = Number(body.mark);
    if (!Number.isFinite(value)||!(value >= 0 && value <= Number(question.marks_available))) fail(`The mark must be between 0 and ${question.marks_available}.`);
    Object.assign(patch, { final_mark: value, teacher_reviewed: true });
  } else if (body.decision === 'reset') Object.assign(patch, { final_mark: null, teacher_reviewed: false });
  else if (body.note === undefined) fail('Nothing to change.');
  await invalidateResult(store,assessment,submission);
  const [saved] = await store.db.update('submission_answers', { id: answer.id, updated_at:answer.updated_at }, patch);
  if(!saved)fail('This mark changed during review. Refresh and try again.',409);
  const { submission: updated, summary } = await recompute(store, assessment, questions, isMarkit(assessment)&&body.decision?{...submission,grade:null}:submission);
  const { access_token_hash, candidate_secret_hash, ...safe } = updated;
  return { answer: saved, submission: safe, summary };
}

function newResultCode(){return randomBytes(8).toString('hex').toUpperCase();}
async function publishResultCode(store, assessment, released){
  // Existing releases keep their code; withdrawing removes it and invalidates
  // every result grant. A subsequent release always receives a fresh code.
  const code=released?(assessment.results_released&&assessment.results_code||newResultCode()):null;
  const [saved]=await store.db.update('assessments',{id:assessment.id,teacher_id:assessment.teacher_id},{
    results_release:'teacher',results_released:released,results_code:code,updated_at:new Date().toISOString(),
  });
  if(!saved)fail('Assessment not found.',404);
  return saved;
}
async function ownedSubmission(store,assessment,id){
  if(!uuidPattern.test(String(id||'')))fail('Student submission not found.',404);
  const [submission]=await store.db.select('submissions',{id,assessment_id:assessment.id});
  if(!submission)fail('Student submission not found.',404);
  return submission;
}
async function calculation(store,assessment,submission){
  if(submission.status==='in_progress')fail('Wait for this learner to submit.',409);
  const questions=await questionsOf(store,assessment.id);
  const {summary}=await recompute(store,assessment,questions,submission);
  const answers=await store.db.select('submission_answers',{submission_id:submission.id});
  const current=moderationSummary(assessment,submission,questions,answers);
  if(current.flagged||summary.flagged)fail('Resolve all questions needing review before recalculating the final result.',409);
  const revision=moderationRevision(assessment,questions,answers);
  const [saved]=await store.db.update('submissions',{id:submission.id,assessment_id:assessment.id},{
    total_mark:current.total,percentage:current.percentage,grade:current.grade,flagged_count:0,
    ...(['pending','processing','failed'].includes(submission.auto_mark_status)?{auto_mark_status:'done'}:{}),
    moderation_revision:revision,moderation_calculated_at:new Date().toISOString()
  });
  if(!saved)fail('Student submission not found.',404);
  const {access_token_hash,candidate_secret_hash,...safe}=saved;
  return {submission:safe,summary:current};
}
async function recalculateResult({store,teacher,body}){
  const assessment=await owned(store,teacher,body.id);
  if(isMarkit(assessment)||assessment.type==='assignment')fail('Use the marking or assignment workflow for this assessment.',409);
  const submission=await ownedSubmission(store,assessment,body.submission_id);
  return calculation(store,assessment,submission);
}
async function releaseCandidate(store,assessment,submission,released,marksOnly=false){
  if(!released){
    const [saved]=await store.db.update('submissions',{id:submission.id,assessment_id:assessment.id},{results_released:false,results_released_at:null,results_release_nonce:randomUUID()});
    if(!saved)fail('Student submission not found.',404);
    return saved;
  }
  if(submission.status==='in_progress')fail('The learner has not submitted.',409);
  const questions=await questionsOf(store,assessment.id),answers=await store.db.select('submission_answers',{submission_id:submission.id});
  const s=moderationSummary(assessment,submission,questions,answers),revision=moderationRevision(assessment,questions,answers);
  if(s.flagged)fail('Review all outstanding questions before releasing this learner’s result.',409);
  if(!submission.moderation_revision||submission.moderation_revision!==revision||submission.total_mark!==s.total||submission.percentage!==s.percentage||submission.grade!==s.grade)
    fail('Recalculate and confirm the final result before releasing it.',409);
  if(s.grade==null&&!marksOnly)fail('No verified grade is available. Confirm a marks-only report, or configure the grading criteria first.',409);
  const [saved]=await store.db.update('submissions',{id:submission.id,assessment_id:assessment.id,moderation_revision:revision},{
    results_released:true,results_released_at:new Date().toISOString(),results_release_nonce:randomUUID()
  });
  if(!saved)fail('The marks changed. Recalculate the result and try again.',409);
  return saved;
}
async function release({ store, teacher, body }) {
  const assessment=await owned(store,teacher,body.id);
  if(isMarkit(assessment))fail('Markit is a private teacher marking workflow. Download and share approved feedback separately.',409);
  if(typeof body.released!=='boolean')fail('Choose whether to release or withdraw results.');
  if(assessment.type==='assignment')return {assessment:await publishResultCode(store,assessment,body.released)};
  if(body.submission_id!==undefined){
    const submission=await ownedSubmission(store,assessment,body.submission_id);
    const saved=await releaseCandidate(store,assessment,submission,body.released,body.marks_only===true);
    const {access_token_hash,candidate_secret_hash,...safe}=saved;
    // The learner enters the original assessment code; no new class-wide
    // release code is generated for a question-based assessment.
    return {submission:safe};
  }
  // Only already-submitted, explicitly recalculated scripts may be released
  // as a class. In-progress, provisional and future attempts stay private.
  const subs=await store.db.select('submissions',{assessment_id:assessment.id});
  let released_count=0,skipped=0;
  for(const submission of subs){
    try{await releaseCandidate(store,assessment,submission,body.released,body.marks_only===true);released_count++;}
    catch(e){if(e instanceof StoreError&&e.status===409)skipped++;else throw e;}
  }
  if(body.released&&!released_count)fail('No final recalculated results are ready to release.',409);
  return {assessment,released_count,skipped};
}

async function remark({ store, teacher, body }) {
  const assessment = await owned(store, teacher, body.id);
  if(isMarkit(assessment))fail('Use Markit marking and individual teacher review to revise this job.',409);
  await remarkAll(store, assessment, await questionsOf(store, assessment.id));
  return { ok: true };
}

// ------------------------------------------------------------------ learner actions
async function byCode(store, code) {
  const c = normaliseCode(code);
  if (c.length !== 6) fail('Access codes have six letters and numbers.');
  const [assessment] = await store.db.select('assessments', { access_code: c });
  return assessment&&!isMarkit(assessment)?assessment:fail('No assessment matches that code. Please check it and try again.', 404);
}
const unavailableMessage = 'This assessment is not currently available.';

async function lookup({ store, query }) {
  const assessment = await byCode(store, query.code);
  return { assessment: pick(assessment, PUBLIC_FIELDS), availability: availability(assessment), code: assessment.access_code, message: availability(assessment) === 'open' ? null : unavailableMessage };
}

const identity=value=>String(value||'').trim().replace(/\s+/g,' ').toLocaleLowerCase('en-GB');
const secretAlphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const tidySecret=value=>String(value||'').trim().toUpperCase().replace(/[\s-]/g,'');
// Twelve random base32 characters provide 60 bits of entropy. Keep accepting existing 24-character credentials.
const validSecret=value=>[12,24].includes(value.length)&&[...value].every(c=>secretAlphabet.includes(c));
const newPersonalSecret=()=>Array.from(randomBytes(12),b=>secretAlphabet[b&31]).join('');
const resultCode=value=>String(value||'').trim().toUpperCase().replace(/[\s-]/g,'');
const sameHash=(a,b)=>typeof a==='string'&&typeof b==='string'&&a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const privateHash=(store,assessment,name,secret)=>createHmac('sha256',store.secret).update(JSON.stringify(['learner-secret-v1',assessment.id,identity(name),secret])).digest('hex');
const wrongIdentity=()=>fail('The assessment code, name or private access key does not match. Check the details or ask your teacher.',401);
async function join({ store, body }) {
  const assessment = await byCode(store, body.code);
  if (availability(assessment) !== 'open') fail(unavailableMessage, 403);
  const name = text(String(body.name || '').replace(/\s+/g, ' '), 120, 'your surname or name', true);
  if (name.length < 2) fail('Please enter your surname or full name.');
  if (body.agreed !== true) fail('Please read and accept the assessment terms.');
  // Older clients may not yet send a secret. Give them a secure generated one
  // rather than granting result access through the in-exam session token.
  const secret=body.personal_secret==null?newPersonalSecret():tidySecret(body.personal_secret);
  if(!validSecret(secret))fail('Enter the private access key shown at sign-in.');
  const hash=privateHash(store,assessment,name,secret);
  const token = randomBytes(24).toString('base64url');
  const at = new Date().toISOString();
  try{
    const [submission] = await store.db.insert('submissions', {
      assessment_id: assessment.id, ...(assessment.auto_ai_marking?{auto_mark_status:'pending'}:{}), student_name: name, agreed_terms: true, agreed_at: at, started_at: at, status: 'in_progress', results_released:false, access_token_hash: sha256(token),candidate_secret_hash:hash,
    });
    return { submission_id: submission.id, token, personal_secret:secret };
  }catch(e){if(e.code==='duplicate')fail('You already used this private secret for this assessment. Continue your existing attempt.',409);throw e;}
}
const learnerCredential = (req, fallback) => String(req?.headers?.authorization || '').replace(/^Bearer /i,'') || (/^r1\./.test(String(fallback||''))?null:fallback);
// A result grant is distinct from the sitting key. It is scoped to the
// candidate, explicit teacher release revision, current recovery key and expiry.
const releaseAvailable=(assessment,submission)=>{
  if(submission.status==='in_progress')return false;
  // The old assignment workflow uses teacher-approved feedback. Explicit
  // per-candidate flags win for exams; older released records stay accessible
  // only when their marking is actually complete.
  if(assessment.type==='assignment')return assessment.results_released===true&&!!submission.released_feedback;
  if(submission.results_released!=null)return submission.results_released===true&&!!submission.results_release_nonce;
  return assessment.results_released===true&&!!assessment.results_code&&(submission.flagged_count||0)===0&&submission.total_mark!=null;
};
// The moderation helpers are supplied by the individual-release workflow.
// Verify current answers as well as the release flag; a mark or boundary
// changed after release must not be exposed using a stale result grant.
async function releasedResultVerified(store,assessment,submission,questions,answers=null){
  if(!releaseAvailable(assessment,submission))return false;
  if(assessment.type==='assignment')return true;
  const latestAnswers=answers??await store.db.select('submission_answers',{submission_id:submission.id});
  const summary=moderationSummary(assessment,submission,questions,latestAnswers);
  if(summary.flagged!==0)return false;
  if(submission.results_released==null)return true;
  return submission.moderation_revision===moderationRevision(assessment,questions,latestAnswers)&&submission.total_mark!=null&&submission.percentage!=null&&Number(submission.total_mark)===Number(summary.total)&&Number(submission.percentage)===Number(summary.percentage)&&submission.grade===summary.grade;
}
function grantMac(store,assessment,submission,expires){
  return createHmac('sha256',store.secret).update(JSON.stringify(['learner-result-v2',assessment.id,submission.id,submission.results_released===true?submission.results_release_nonce:assessment.results_code||'',submission.moderation_revision||'',submission.access_token_hash,submission.candidate_secret_hash||'',submission.feedback_release_nonce||'',expires])).digest('base64url');
}
function issueResultGrant(store,assessment,submission){
  const expires=Date.now()+60*60*1000;
  return 'r1.'+expires+'.'+grantMac(store,assessment,submission,expires);
}
function validGrant(store,assessment,submission,token){
  if(!releaseAvailable(assessment,submission))return false;
  const m=String(token||'').match(/^r1\.(\d{13})\.([A-Za-z0-9_-]{43})$/);
  return !!m&&Number(m[1])>Date.now()&&sameHash(m[2],grantMac(store,assessment,submission,Number(m[1])));
}
async function learner(store, id, token, allowResults=false) {
  if (!uuidPattern.test(String(id || '')) || !token) fail('Please join the assessment again with your access code.', 401);
  const [submission] = await store.db.select('submissions', { id });
  if(!submission)fail('Please join the assessment again with your access code.',401);
  const [assessment] = await store.db.select('assessments', { id: submission.assessment_id });
  if (!assessment||isMarkit(assessment)) fail('This assessment is not available.', 404);
  const questions=await questionsOf(store,assessment.id);
  const resultsAuthorised=allowResults&&validGrant(store,assessment,submission,token)&&await releasedResultVerified(store,assessment,submission,questions);
  const ok=typeof submission.access_token_hash==='string'&&/^[0-9a-f]{64}$/.test(submission.access_token_hash)&&sameHash(sha256(token),submission.access_token_hash);
  if(!ok&&!resultsAuthorised)fail('Private access has expired or is invalid. Enter your name and private secret again.',401);
  return { submission, assessment, questions, resultsAuthorised };
}
function learnerReturnStatus(assessment,submission,resultsAuthorised=false) {
  if(submission.status==='in_progress')return 'in_progress';
  if(resultsAuthorised)return 'ready';
  if(assessment.type!=='assignment'&&((submission.flagged_count||0)>0||['pending','processing','failed'].includes(submission.auto_mark_status)||submission.total_mark==null))return 'awaiting_marking';
  if(!releaseAvailable(assessment,submission))return 'awaiting_release';
  return resultsAuthorised?'ready':'awaiting_code';
}
async function refreshSubmission(store,assessment,questions,submission,req){
  if(overdue(assessment,submission))submission=await finalise(store,assessment,questions,submission,true);
  if(submission.auto_mark_status==='processing'&&Date.now()-Date.parse(submission.auto_mark_started_at)>120000){
    const [expired]=await store.db.update('submissions',{id:submission.id,auto_mark_status:'processing'},{auto_mark_status:'failed'});submission=expired||submission;
  }
  if(submission.status!=='in_progress')submission=await autoMarkSubmission(store,assessment,questions,submission,req);
  return submission;
}
async function resumeLearner({store,body,req}){
  let {assessment,submission,questions}=await learner(store,body.s,body.t);
  if(body.legacy_active_only===true&&(submission.status!=='in_progress'||body.name===undefined))wrongIdentity();
  if(body.access_code!==undefined||body.name!==undefined){
    if(!identity(body.name)||identity(body.name)!==identity(submission.student_name)||
      (body.access_code!==undefined&&normaliseCode(body.access_code)!==assessment.access_code))wrongIdentity();
  }
  submission=await refreshSubmission(store,assessment,questions,submission,req);
  return {submission_id:submission.id,access_code:assessment.access_code,status:submission.status,return_status:learnerReturnStatus(assessment,submission)};
}
// The secret is looked up by a keyed hash, never by a public name or class
// code alone. Legacy learner/teacher-issued private UUID.token codes remain
// usable; in-exam tokens cannot bypass the separate secret for new candidates.
async function recoverIdentity(store,assessment,name,secret){
  if(!identity(name)||String(name).length>120||String(secret||'').length>200)wrongIdentity();
  const tidy=tidySecret(secret);
  if(validSecret(tidy)){
    const hash=privateHash(store,assessment,name,tidy);
    const [candidate]=await store.db.select('submissions',{assessment_id:assessment.id,candidate_secret_hash:hash});
    if(candidate&&identity(candidate.student_name)===identity(name))return candidate;
  }
  const old=String(secret||'').trim().match(/^([0-9a-f-]{36})\.([A-Za-z0-9_-]{32})$/i);
  if(old&&uuidPattern.test(old[1])){
    const [candidate]=await store.db.select('submissions',{assessment_id:assessment.id,id:old[1]});
    if(candidate&&!candidate.candidate_secret_hash&&identity(candidate.student_name)===identity(name)&&sameHash(candidate.access_token_hash,sha256(old[2])))return candidate;
  }
  wrongIdentity();
}
async function recoverLearner({store,body,req}){
  let assessment;
  try{assessment=await byCode(store,body.access_code);}catch{wrongIdentity();}
  let submission=await recoverIdentity(store,assessment,body.name,body.personal_secret);
  submission=await refreshSubmission(store,assessment,await questionsOf(store,assessment.id),submission,req);
  // Returning to an active assessment reissues the sitting key. A completed
  // candidate using the same exam code, name and key receives a result grant
  // only after the examiner explicitly releases their confirmed result.
  let token;
  if(submission.status==='in_progress'){
    token=randomBytes(24).toString('base64url');
    const [saved]=await store.db.update('submissions',{id:submission.id,access_token_hash:submission.access_token_hash},{access_token_hash:sha256(token)});
    if(!saved)fail('This assessment session changed. Try again.',409);
  }else if(await releasedResultVerified(store,assessment,submission,await questionsOf(store,assessment.id))){token=issueResultGrant(store,assessment,submission);return {submission_id:submission.id,access_code:assessment.access_code,status:submission.status,return_status:'ready',token};}
  const status=learnerReturnStatus(assessment,submission);
  return {submission_id:submission.id,access_code:assessment.access_code,status:submission.status,return_status:status==='awaiting_code'?'awaiting_release':status,...(token?{token}:{})};
}
async function retrieveResults({store,body,req}){
  // New clients use the same six-character assessment code as at sign-in.
  // Keep old result-code links/forms working, but do not require a second code.
  let assessment;
  if(body.access_code!==undefined){
    try{assessment=await byCode(store,body.access_code);}catch{wrongIdentity();}
    if(body.results_code!==undefined&&resultCode(body.results_code)!==assessment.results_code)wrongIdentity();
  }else{
    const code=resultCode(body.results_code);
    if(!/^[A-F0-9]{16}$/.test(code))wrongIdentity();
    [assessment]=await store.db.select('assessments',{results_code:code,results_released:true});
  }
  if(!assessment||isMarkit(assessment))wrongIdentity();
  let submission=await recoverIdentity(store,assessment,body.name,body.personal_secret);
  submission=await refreshSubmission(store,assessment,await questionsOf(store,assessment.id),submission,req);
  if(!await releasedResultVerified(store,assessment,submission,await questionsOf(store,assessment.id)))fail('Your results are not yet released.',403);
  return {submission_id:submission.id,access_code:assessment.access_code,token:issueResultGrant(store,assessment,submission),return_status:learnerReturnStatus(assessment,submission,true)};
}
async function issueLearnerAccess({store,teacher,body}){
  const assessment=await owned(store,teacher,body.id);
  if(isMarkit(assessment))fail('External Markit work is teacher-only. Download the approved result to share with authorised recipients.',409);
  if(!uuidPattern.test(String(body.submission_id||'')))fail('Submission not found.',404);
  const [submission]=await store.db.select('submissions',{id:body.submission_id,assessment_id:assessment.id});
  if(!submission)fail('Submission not found.',404);
  if(submission.status==='in_progress')fail('Access can only be reissued after submission.',409);
  const token=randomBytes(24).toString('base64url');
  const [saved]=await store.db.update('submissions',{id:submission.id,assessment_id:assessment.id,access_token_hash:submission.access_token_hash},{access_token_hash:sha256(token),candidate_secret_hash:null});
  if(!saved)fail('The access code was changed. Refresh and try again.',409);
  return {submission_id:saved.id,token};
}
async function learnerOriginalWork({store,query,req}){
  const {assessment,submission,resultsAuthorised}=await learner(store,query.s,learnerCredential(req,query.t),true);
  if(!resultsAuthorised||!releaseAvailable(assessment,submission))fail('Your results have not been released yet.',403);
  const scan=isScanned(submission);
  const assignment=assessment.type==='assignment' && submission.work_key?.startsWith('assessments/work/'+submission.id+'/');
  if(!scan&&!assignment)fail('No original submitted file is available.',404);
  const ext=submission.work_key.split('.').pop().toLowerCase();
  const mime=({pdf:'application/pdf',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp'})[ext];
  if(!mime)fail('No original submitted file is available.',404);
  return {url:await store.blobs.getUrl(submission.work_key,{name:'submitted-work.'+ext,type:mime,seconds:600}),name:'submitted-work.'+ext,mime,ext};
}

async function learnerState(store, assessment, questions, submission,resultsAuthorised=false) {
  const answers = await store.db.select('submission_answers', { submission_id: submission.id });
  const visible = resultsAuthorised&&await releasedResultVerified(store,assessment,submission,questions,answers);
  const byQuestion = new Map(questions.map(q=>[q.id,q]));
  // Preserve existing private online saved responses before release; the results UI does not display them until release.
  const revealWork = !isScanned(submission) || visible;
  const qs = revealWork ? questions.map(q => pick(q, ['id', 'position', 'area', 'prompt', 'question_number', 'question_type', 'marks_available'])) : [];
  return {
    assessment: pick(assessment, PUBLIC_FIELDS),
    questions: qs,
    answers: revealWork ? Object.fromEntries(answers.map(a => [a.question_id, a.student_answer])) : {},
    submission: {
      has_personal_secret:!!submission.candidate_secret_hash, auto_mark_status:submission.auto_mark_status||null, tab_exits: submission.tab_exits || 0, id: submission.id, student_name: submission.student_name, status: submission.status, started_at: submission.started_at,
      submitted_at: submission.submitted_at, last_saved_at: submission.last_saved_at, deadline: new Date(deadlineFor(assessment, submission.started_at)).toISOString(),
    },
    server_time: new Date().toISOString(),
    return_status:learnerReturnStatus(assessment,submission,visible),
    ...(visible?{original_work_available:!!submission.work_key,scanned:isScanned(submission)}:{}),
    ...(assessment.type==='assignment'?{feedback:visible?submission.released_feedback||null:null}:{}),
    result: visible && assessment.type!=='assignment' ? {
      total: submission.total_mark, available: assessment.total_marks, percentage: submission.percentage, grade: safeGrade(assessment,submission), grade_basis:gradeBasis(assessment),
      provisional: (submission.flagged_count || 0) > 0 || ['pending','processing','failed'].includes(submission.auto_mark_status),
      developmental_feedback:developmentSummary(questions,answers,{assessment,scanned:isScanned(submission)}),
      marks: Object.fromEntries(answers.map(a => [a.question_id, { mark: a.suggested_mark == null && !a.teacher_reviewed ? null : markOf(a), flag: a.flag_status, reviewed: a.teacher_reviewed, note: learnerFeedback(a), guidance: questionGuidance(byQuestion.get(a.question_id),a,{scanned:isScanned(submission)}) }])),
    } : null,
    results_message: submission.status === 'in_progress' ? null : visible ? null
      : releaseAvailable(assessment,submission)?'Sign in with the same assessment code, surname or name and private access key to see your results.':'Your teacher will review and release your results.',
  };
}

async function sit({ store, query, req }) {
  let { submission, assessment, questions,resultsAuthorised } = await learner(store, query.s, learnerCredential(req,query.t),true);
  if (overdue(assessment, submission)) submission = await finalise(store, assessment, questions, submission, true);
  if(submission.auto_mark_status==='processing'&&Date.now()-Date.parse(submission.auto_mark_started_at)>120000){const [expired]=await store.db.update('submissions',{id:submission.id,auto_mark_status:'processing'},{auto_mark_status:'failed'});submission=expired||submission;}
  if(submission.status!=='in_progress')submission=await autoMarkSubmission(store,assessment,questions,submission,req);
  return learnerState(store, assessment, questions, submission,resultsAuthorised);
}

async function writeAnswers(store, questions, submission, answers) {
  if (!answers || typeof answers !== 'object') return;
  const ids = new Set(questions.map(q => q.id));
  const rows = Object.entries(answers).filter(([id]) => ids.has(id)).map(([question_id, value]) => {
    const student_answer = String(value ?? '');
    if (student_answer.length > 20000) fail('One of your answers is too long (maximum 20,000 characters).');
    return { submission_id: submission.id, question_id, student_answer, updated_at: new Date().toISOString() };
  });
  await store.db.upsert('submission_answers', rows, 'submission_id,question_id');
}

function activity(assessment, submission, body) {
  if (!assessment.exam_mode || !Number.isSafeInteger(body.tab_exits)) return {};
  return { tab_exits: Math.max(submission.tab_exits || 0, Math.min(100000, body.tab_exits)) };
}

async function save({ store, body, req }) {
  let { submission, assessment, questions } = await learner(store, body.s, body.t);
  if(assessment.type==='assignment')fail('Upload your assignment file instead.');
  if (submission.status !== 'in_progress') return { status: submission.status };
  if (overdue(assessment, submission)) {
    submission = await finalise(store, assessment, questions, submission, true);
    submission = await autoMarkSubmission(store, assessment, questions, submission, req);
    return { status: submission.status };
  }
  await writeAnswers(store, questions, submission, body.answers);
  const saved_at = new Date().toISOString();
  await store.db.update('submissions', { id: submission.id }, { last_saved_at: saved_at, ...activity(assessment, submission, body) });
  return { status: 'in_progress', saved_at };
}

async function submit({ store, body, req }) {
  let { submission, assessment, questions } = await learner(store, body.s, body.t);
  if(assessment.type==='assignment')fail('Upload your assignment file instead.');
  if (submission.status === 'in_progress') {
    const counts = activity(assessment, submission, body);
    if (counts.tab_exits > (submission.tab_exits || 0)) await store.db.update('submissions', { id: submission.id }, counts);
    const late = overdue(assessment, submission);
    if (!late) await writeAnswers(store, questions, submission, body.answers);
    const auto = late || (!!body.auto && Date.now() >= deadlineFor(assessment, submission.started_at) - 5000);
    submission = await finalise(store, assessment, questions, submission, auto);
  }
  submission=await autoMarkSubmission(store,assessment,questions,submission,req);
  return learnerState(store, assessment, questions, submission);
}

export async function blob({ store, query, req, res }) {
  const { key, exp, sig } = query;
  if (typeof key !== 'string' || typeof exp !== 'string' || !store.blobs?.verify(key, exp, sig)) fail('This link has expired.', 403);
  // Never serve a teacher-supplied active content type on the website origin.
  const types = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
  const type = types[key.split('.').pop()];
  const range = req.headers.range;
  if (range && !/^bytes=(?:\d+-\d*|-\d+)$/.test(range)) fail('Invalid byte range.', 416);
  const source = store.blobs.open ? await store.blobs.open(key, range) : null;
  if (source && !source.ok) fail('Paper unavailable. Please reload or contact your teacher.', source.status === 416 ? 416 : 502);
  res.statusCode = source?.status || 200;
  res.setHeader('Content-Type', type || 'application/octet-stream');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Disposition', `${type ? 'inline' : 'attachment'}; filename="${String(query.name || 'file').replace(/[^\w. ()-]+/g, '_')}"`);
  if (!source) return void res.end(store.blobs.read(key));
  for (const header of ['content-range', 'accept-ranges', 'content-length']) {
    const value = source.headers.get(header);
    if (value) res.setHeader(header, value);
  }
  await pipeline(Readable.fromWeb(source.body), res);
}

async function paper({ store, query, req }) {
  const { assessment,submission,resultsAuthorised } = await learner(store, query.s, learnerCredential(req,query.t),true);
  if(submission.status!=='in_progress'&&(!resultsAuthorised||!releaseAvailable(assessment,submission)))fail('Your results have not been released yet.',403);
  return fileLink(store, assessment, assessment.type==='assignment' && query.criteria==='1'?'mark_scheme':'paper');
}

const ACTIONS = {
  'markit-list':{method:'GET',teacher:true,run:markitList},
  'markit-config':{method:'GET',teacher:true,run:markitConfig},
  'markit-prepare':{method:'POST',teacher:true,run:ctx=>markitPrepare({...ctx,provider:markingProvider(process.env,ctx.req)})},
  'markit-research':{method:'POST',teacher:true,run:ctx=>markitResearch({...ctx,questionRows,provider:markingProvider(process.env,ctx.req)})},
  'markit-create':{method:'POST',teacher:true,run:ctx=>markitCreate({...ctx,questionRows})},
  'markit-grade':{method:'POST',teacher:true,run:ctx=>markitGrade({...ctx,owned,questionsOf})},
  'create-scanned-submission':{method:'POST',teacher:true,run:createScannedSubmission},
  'scanned-file':{method:'GET',teacher:true,run:scannedFile},
  'generate-worksheet': {method:'POST',teacher:true,run:async ({body,req})=>{
    const {generateWorksheet}=await import('./worksheetGenerator.js');
    return generateWorksheet(body,markingProvider(process.env,req));
  }},
  'submit-work': {method:'POST',raw:true,run:submitWork},
  'assignment-review': {method:'POST',teacher:true,run:assignmentReview},
  'suggest-marks': { method: 'POST', teacher: true, run: suggestMarks },
  signup: { method: 'POST', run: signup },
  signin: { method: 'POST', run: signin },
  me: { method: 'GET', teacher: true, run: ({ teacher }) => ({ teacher }) },
  list: { method: 'GET', teacher: true, run: list },
  create: { method: 'POST', teacher: true, run: create },
  get: { method: 'GET', teacher: true, run: get },
  update: { method: 'POST', teacher: true, run: update },
  delete: { method: 'POST', teacher: true, run: remove },
  release: { method: 'POST', teacher: true, run: release },
  'recalculate-result': {method:'POST',teacher:true,run:recalculateResult},
  remark: { method: 'POST', teacher: true, run: remark },
  'upload-url': { method: 'POST', teacher: true, run: uploadUrl },
  upload: { method: 'POST', teacher: true, raw: true, run: upload },
  file: { method: 'GET', teacher: true, run: file },
  results: { method: 'GET', teacher: true, run: results },
  mark: { method: 'POST', teacher: true, run: mark },
  lookup: { method: 'GET', run: lookup },
  join: { method: 'POST', run: join },
  'resume-learner':{method:'POST',run:resumeLearner},
  'recover-learner':{method:'POST',run:recoverLearner},
  'retrieve-results':{method:'POST',run:retrieveResults},
  'issue-learner-access':{method:'POST',teacher:true,run:issueLearnerAccess},
  'learner-original-work':{method:'GET',run:learnerOriginalWork},
  sit: { method: 'GET', run: sit },
  paper: { method: 'GET', run: paper },
  save: { method: 'POST', run: save },
  submit: { method: 'POST', run: submit },
  blob: { method: 'GET', run: blob },
};

export default async function assessmentCentre(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const query = req.query || {};
  const action = String(query.action || '');
  try {
    const store = await getStore();
    if (action === 'config') return send(res, 200, { paperDelivery: 'same-origin', mode: store.mode, auth: store.auth || null, notice: store.notice || '', available: store.mode !== 'unavailable', markingAvailable:!!markingProvider(process.env, req) });
    if (store.mode === 'unavailable') fail(store.notice, 503);
    const handler = ACTIONS[action] || fail('Unknown action.', 404);
    if (req.method !== handler.method) { res.setHeader('Allow', handler.method); fail('Method not allowed.', 405); }
    const ctx = { req, res, store, query, body: handler.method === 'POST' && !handler.raw ? await jsonBody(req, action === 'generate-worksheet' ? 3_500_000 : 1_000_000) : {} };
    if (handler.teacher) ctx.teacher = await teacherFrom(req, store);
    const out = await handler.run(ctx);
    if (out !== undefined) send(res, 200, out);
  } catch (error) {
    const status = error instanceof StoreError ? error.status : 500;
    if (status >= 500) console.error('assessment-centre', action, error?.message || error);
    if (!res.headersSent) send(res, status, { error: status === 500 ? 'Something went wrong. Please try again.' : error.message });
  }
}


