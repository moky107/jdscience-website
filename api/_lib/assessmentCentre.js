import {hasWork} from '../../src/assessment-centre/response.js';
import {markingProvider} from './markingProvider.js';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
// /api/assessment-centre?action=... (routed through api/education-posts.js to stay within the function limit)
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  StoreError, getStore, uuidPattern, supabaseUrl, supabaseAnonKey, hashPassword, checkPassword, issueToken, readToken,
} from './assessmentCentreStore.js';
import {
  ASSESSMENT_TYPES, RELEASE_OPTIONS, QUESTION_TYPES, ACCEPTED_EXTENSIONS, accessCode, normaliseCode, markAnswer,
  summarise, defaultBoundaries, availability, deadlineFor, resultsVisible, markOf, learnerFeedback,
} from '../../src/assessment-centre/marking.js';

const GRACE_MS = 90_000; // allowance for slow connections when time runs out
const MAX_PROXY_UPLOAD = 4_200_000; // Vercel request bodies are limited to about 4.5 MB
const MAX_FILE = 30 * 1024 * 1024;
const TYPES = ASSESSMENT_TYPES.map(([v]) => v), RELEASES = RELEASE_OPTIONS.map(([v]) => v), QTYPES = QUESTION_TYPES.map(([v]) => v);
const PUBLIC_FIELDS = ['exam_mode', 'auto_ai_marking', 'id', 'title', 'type', 'subject', 'qualification', 'exam_board', 'start_time', 'end_time', 'duration_minutes', 'results_release', 'question_count', 'total_marks', 'paper_name', 'paper_mime', 'status'];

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

async function jsonBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  const raw = typeof req.body === 'string' ? req.body : (await rawBody(req, 1_000_000)).toString('utf8');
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
const boundariesOf = a => (Array.isArray(a.grade_boundaries) && a.grade_boundaries.length ? a.grade_boundaries : defaultBoundaries(a.qualification || ''));
const questionsOf = async (store, assessmentId) => store.db.select('assessment_questions', { assessment_id: assessmentId }, { order: ['position', 'asc'] });

async function owned(store, teacher, id) {
  if (!uuidPattern.test(String(id || ''))) fail('Assessment not found.', 404);
  const [row] = await store.db.select('assessments', { id, teacher_id: teacher.id });
  return row || fail('Assessment not found.', 404);
}

async function recompute(store, assessment, questions, submission) {
  const answers = await store.db.select('submission_answers', { submission_id: submission.id });
  const s = summarise(questions, answers, boundariesOf(assessment));
  const patch = submission.status === 'in_progress' ? { flagged_count: s.flagged } : { total_mark: s.total, percentage: s.percentage, grade: s.grade, flagged_count: s.flagged };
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
  const s = summarise(questions, rows, boundariesOf(assessment));
  const [row] = await store.db.update('submissions', { id: submission.id, status: 'in_progress' }, {
    status: auto ? 'auto_submitted' : 'submitted',
    ...(assessment.auto_ai_marking ? {auto_ai_state:'pending'} : {}),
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
  if(body.auto_ai_marking===true || (partial && body.auto_ai_marking===false))out.auto_ai_marking=body.auto_ai_marking;
  if(body.auto_ai_marking===true){
    const limit=Number(body.auto_ai_limit??40);
    if(!Number.isSafeInteger(limit)||limit<1||limit>100)fail('Choose an AI marking allowance of 1–100 submissions.');
    out.auto_ai_limit=limit;
  }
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
  if (has('results_release')) { if (!RELEASES.includes(body.results_release)) fail('Please choose when results are released.'); out.results_release = body.results_release; }
  if (body.status !== undefined) { if (!['active', 'archived'].includes(body.status)) fail('Invalid status.'); out.status = body.status; }
  if (body.results_released !== undefined) out.results_released = !!body.results_released;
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
  const { page, x, y, w, h } = area;
  if (!Number.isInteger(page) || page < 1 || page > 10000 ||
      ![x,y,w,h].every(Number.isFinite) || x < 0 || y < 0 || w < 0.06 || h < 0.025 ||
      x + w > 1.000001 || y + h > 1.000001) fail('Invalid PDF answer position.');
  return { page, x, y, w, h };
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
  const assessments = await store.db.select('assessments', { teacher_id: teacher.id }, { order: ['created_at', 'desc'] });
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

function checkAutoMarking(a){
  if(!a.auto_ai_marking)return;
  if(a.type==='assignment')fail('Automatic AI marking is for online assessments only.');
  if(![a.paper_name,a.mark_scheme_name].every(name=>/\.(pdf|docx|doc|png|jpe?g|webp)$/i.test(name||'')))
    fail('Automatic AI marking requires an uploaded paper and mark scheme in a supported format.');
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
  const patch=body.operation==='withdraw'?{released_feedback:null}:body.operation==='publish'?
    {released_feedback:feedback,feedback_draft:feedback}:{feedback_draft:feedback};
  await store.db.update('submissions',{id:s.id},patch);
  return patch;
}

async function create({ store, teacher, body }) {
  const fields = await checkFiles(store, assessmentFields(body, teacher));
  if (Date.parse(fields.end_time) <= Date.parse(fields.start_time)) fail('The finish time must be after the start time.');
  const questions = questionRows(body.questions);
  checkAssignment(fields,questions);
  checkAutoMarking(fields);
  if(fields.auto_ai_marking)fields.auto_ai_used=0;
  let assessment;
  for (let attempt = 0; !assessment; attempt++) {
    try {
      [assessment] = await store.db.insert('assessments', { ...fields, ...totalsOf(questions), teacher_id: teacher.id, access_code: accessCode() });
    } catch (e) { if (e.code !== 'duplicate' || attempt > 5) throw e; }
  }
  try {
    const saved = await store.db.insert('assessment_questions', questions.map(({ id, ...q }) => ({ ...q, assessment_id: assessment.id })));
    return { assessment, questions: saved };
  } catch (e) {
    await store.db.remove('assessments', { id: assessment.id, teacher_id: teacher.id }).catch(() => {});
    throw e;
  }
}

async function get({ store, teacher, query }) {
  const assessment = await owned(store, teacher, query.id);
  const started = (await store.db.select('submissions', { assessment_id: assessment.id }, { columns: 'id' })).length > 0;
  return { assessment, started, questions: await questionsOf(store, assessment.id) };
}

async function update({ store, teacher, body }) {
  const assessment = await owned(store, teacher, body.id);
  const fields = await checkFiles(store, assessmentFields(body, teacher, true));
  const start = fields.start_time || assessment.start_time, end = fields.end_time || assessment.end_time;
  if (Date.parse(end) <= Date.parse(start)) fail('The finish time must be after the start time.');
  let questions = await questionsOf(store, assessment.id);
  const started = (await store.db.select('submissions', { assessment_id: assessment.id }, { columns: 'id' })).length > 0;
  if(!assessment.auto_ai_marking && fields.auto_ai_marking===false)delete fields.auto_ai_marking;
  checkAutoMarking({...assessment,...fields});
  if(started && (fields.auto_ai_marking!==undefined && fields.auto_ai_marking!==!!assessment.auto_ai_marking ||
    fields.auto_ai_limit!==undefined && fields.auto_ai_limit!==assessment.auto_ai_limit))fail('AI marking permission and allowance are locked after learners start.',409);
  if(fields.auto_ai_marking && !assessment.auto_ai_marking)fields.auto_ai_used=0;
  if(started && assessment.auto_ai_marking && fields.mark_scheme_url!==undefined && fields.mark_scheme_url!==assessment.mark_scheme_url)fail('The AI marking scheme is locked after learners start.',409);
  if(fields.type && (fields.type==='assignment')!==(assessment.type==='assignment'))fail('Create a new assessment to switch assignment mode.');
  if(assessment.type==='assignment'){
    checkAssignment({...assessment,...fields},body.questions?questionRows(body.questions):questions);
    if(started && fields.mark_scheme_url!==undefined && fields.mark_scheme_url!==assessment.mark_scheme_url)fail('Criteria are locked after learners join.',409);
  }
  if (started && fields.paper_url !== undefined && fields.paper_url !== assessment.paper_url) fail('The original paper is locked after a learner starts.', 409);
  if (started && fields.exam_mode !== undefined && fields.exam_mode !== !!assessment.exam_mode) fail('Exam mode cannot change after a learner starts.', 409);
  if (body.questions !== undefined) {
    const rows = questionRows(body.questions);
    const sameSet = rows.length === questions.length && rows.every((r, i) => r.id === questions[i].id);
    if (started && sameSet && rows.some((q,i) => JSON.stringify(q.area) !== JSON.stringify(answerArea(questions[i].area)) || q.question_number !== questions[i].question_number || q.question_type !== questions[i].question_type || (q.prompt || '') !== (questions[i].prompt || ''))) fail('Question text and labels are locked after learners start.', 409);
    if(started && assessment.auto_ai_marking && sameSet && rows.some((q,i)=>Number(q.marks_available)!==Number(questions[i].marks_available) || (q.expected_answer||'')!==(questions[i].expected_answer||'') || Number(q.tolerance)!==Number(questions[i].tolerance)))fail('Marking criteria are locked after learners start an AI-marked assessment.',409);
    if (started && !sameSet) fail('Learners have already started this assessment, so questions cannot be added or removed. You can still change answers and marks.', 409);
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
  if (body.questions !== undefined || fields.grade_boundaries !== undefined || fields.qualification !== undefined) await remarkAll(store, saved, questions);
  for (const kind of ['paper', 'mark_scheme']) {
    if (fields[`${kind}_url`] !== undefined && assessment[`${kind}_url`] && assessment[`${kind}_url`] !== fields[`${kind}_url`]) await store.blobs?.remove(blobKey(assessment[`${kind}_url`]));
  }
  return { assessment: saved, questions };
}

/** Re-marks answers the teacher has not reviewed, then refreshes every learner's totals. */
async function remarkAll(store, assessment, questions) {
  if(assessment.type==='assignment')return;
  const subs = await store.db.select('submissions', { assessment_id: assessment.id });
  const answers = await store.db.select('submission_answers', {}, { in: ['submission_id', subs.map(s => s.id)] });
  const byId = new Map(questions.map(q => [q.id, q]));
  const changed = answers.filter(a => !a.teacher_reviewed && !a.auto_ai_suggestion && byId.has(a.question_id) && subs.some(s => s.id === a.submission_id && s.status !== 'in_progress' && !s.work_key))
    .map(a => ({ ...a, ...markAnswer(byId.get(a.question_id), a.student_answer), updated_at: new Date().toISOString() }));
  if (changed.length) await store.db.upsert('submission_answers', changed, 'submission_id,question_id');
  for (const s of subs) if (s.status !== 'in_progress') await recompute(store, assessment, questions, s);
}

async function remove({ store, teacher, body }) {
  const assessment = await owned(store, teacher, body.id);
  const work=await store.db.select('submissions',{assessment_id:assessment.id});
  await store.db.remove('assessments', { id: assessment.id, teacher_id: teacher.id });
  for(const s of work)if(s.work_key)await store.blobs.remove(s.work_key);
  for (const key of [assessment.paper_url, assessment.mark_scheme_url]) if (key) await store.blobs?.remove(blobKey(key));
  return { ok: true };
}

function uploadTarget(teacher, name) {
  const ext = String(name || '').split('.').pop().toLowerCase();
  if (!ACCEPTED_EXTENSIONS.includes(ext)) fail('Please upload a PDF, Word document or image (PDF, DOC, DOCX, ODT, RTF, PNG, JPG, WEBP or GIF).');
  return `assessments/files/${teacher.id}/${randomUUID()}.${ext}`;
}
async function uploadUrl({ store, teacher, body }) {
  if (!store.blobs) fail('File storage is not configured on this deployment.', 503);
  if (Number(body.size) > MAX_FILE) fail('Files must be 30 MB or smaller.');
  const key = uploadTarget(teacher, body.name);
  return { key, url: await store.blobs.presignPut(key), maxProxyUpload: MAX_PROXY_UPLOAD };
}
async function upload({ store, teacher, req, query }) {
  if (!store.blobs) fail('File storage is not configured on this deployment.', 503);
  const key = uploadTarget(teacher, query.name);
  const body = await rawBody(req, MAX_PROXY_UPLOAD);
  if (!body.length) fail('The file is empty.');
  await store.blobs.put(key, body, String(query.type || 'application/octet-stream').slice(0, 120));
  return { key, size: body.length };
}

async function fileLink(store, assessment, kind) {
  const stored = assessment[`${kind}_url`];
  if (!stored || !store.blobs) fail('No file has been uploaded.', 404);
  return { url: await store.blobs.getUrl(blobKey(stored), { type: assessment[`${kind}_mime`], name: assessment[`${kind}_name`] }), name: assessment[`${kind}_name`], mime: assessment[`${kind}_mime`] };
}
// Teacher imports are private, with no learner access token issued.
async function importScript({store,teacher,req,query}) {
  const assessment=await owned(store,teacher,query.id);
  if(assessment.type==='assignment'||!assessment.paper_url||!assessment.mark_scheme_url)fail('Choose an assessment with a paper and mark scheme.');
  if(query.permission!=='1')fail('Confirm permission to upload the candidate script.');
  const name=text(query.candidate,120,'candidate reference',true);
  const ext=String(query.ext||'').toLowerCase();
  const bytes=await rawBody(req,4000000);
  const valid=ext==='pdf'?bytes.subarray(0,5).toString()==='%PDF-':
    ext==='png'?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):
    ['jpg','jpeg'].includes(ext)?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:
    ext==='webp'?bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP':false;
  if(!valid||bytes.length>4000000)fail('Choose a valid PDF, PNG, JPEG or WebP up to 4 MB.');
  const questions=await questionsOf(store,assessment.id);
  if(!questions.length)fail('Define the question labels and maximum marks first.');
  const id=randomUUID(), key='assessments/work/'+id+'/'+randomUUID()+'.'+ext, now=new Date().toISOString();
  await store.blobs.put(key,bytes,'application/octet-stream');
  try {
    await store.db.insert('submissions',{id,assessment_id:assessment.id,student_name:name,agreed_terms:true,agreed_at:now,
      access_token_hash:sha256(randomBytes(32).toString('hex')),status:'submitted',started_at:now,submitted_at:now,work_key:key,flagged_count:questions.length});
    await store.db.insert('submission_answers',questions.map(q=>({submission_id:id,question_id:q.id,student_answer:'',
      suggested_mark:null,flag_status:'amber',teacher_reviewed:false})));
    return {id};
  } catch(error) {
    await store.db.remove('submissions',{id,assessment_id:assessment.id});
    await store.blobs.remove(key);
    throw error;
  }
}
async function scriptFile({store,teacher,query}) {
  const assessment=await owned(store,teacher,query.id);
  if(!uuidPattern.test(String(query.submission_id||'')))fail('Script not found.',404);
  const [s]=await store.db.select('submissions',{id:query.submission_id,assessment_id:assessment.id});
  if(assessment.type==='assignment'||!s?.work_key)fail('Script not found.',404);
  return {url:await store.blobs.getUrl(s.work_key,{name:'candidate.'+s.work_key.split('.').pop(),seconds:600})};
}
// Teacher-only suggestions. Nothing is released until a teacher saves a decision.
async function suggestMarks({store,teacher,body}) {
  const assessment=await owned(store,teacher,body.id);
  if(!uuidPattern.test(String(body.submission_id)))fail('Invalid submission.');
  const [submission]=await store.db.select('submissions',{assessment_id:assessment.id,id:body.submission_id});
  if(!submission || submission.status==='in_progress')fail('Choose a submitted paper.');
  if(!assessment.mark_scheme_url || !assessment.paper_url)fail('Upload a question paper and marking scheme first.');
  if(body.consent!==true)fail('Confirm permission to process this paper.');
  const provider=markingProvider();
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
  if(submission.work_key){
    const source=store.blobs.open?await store.blobs.open(submission.work_key):null;
    if(source&&!source.ok)fail('Could not retrieve candidate script.',502);
    const script={name:'candidate.'+submission.work_key.split('.').pop(),bytes:source?Buffer.from(await source.arrayBuffer()):store.blobs.read(submission.work_key)};
    const paper=await read('paper'),scheme=await read('mark_scheme');
    if(paper.bytes.length+scheme.bytes.length+script.bytes.length>45000000)fail('Combined documents exceed 45 MB.');
    const {gradeScript}=await import('./schemeGrader.js');
    const suggestions=await gradeScript({paper,scheme,script,questions,...provider});
    await store.db.update('submissions',{id:submission.id},{script_suggestions:suggestions});
    return {suggestions};
  }
  const answers=await store.db.select('submission_answers',{submission_id:submission.id});
  const {grade}=await import('./schemeGrader.js');
  return {suggestions:await grade({paper:await read('paper'),scheme:await read('mark_scheme'),questions,answers,...provider})};
}

async function file({ store, teacher, query }) {
  const assessment = await owned(store, teacher, query.id);
  return fileLink(store, assessment, query.kind === 'mark_scheme' ? 'mark_scheme' : 'paper');
}

async function results({ store, teacher, query }) {
  let assessment = await owned(store, teacher, query.id);
  const questions = await questionsOf(store, assessment.id);
  let subs = await store.db.select('submissions', { assessment_id: assessment.id }, { order: ['started_at', 'asc'] });
  for (const s of subs.filter(s => overdue(assessment, s))) await finalise(store, assessment, questions, s, true);
  subs = (await store.db.select('submissions', { assessment_id: assessment.id }, { order: ['started_at', 'asc'] })).map(({ access_token_hash, ...s }) => s);
  const answers = await store.db.select('submission_answers', {}, { in: ['submission_id', subs.map(s => s.id)] });
  const done = subs.filter(s => s.status !== 'in_progress');
  const doneIds = new Set(done.map(s => s.id));
  const importedIds=new Set(done.filter(s=>s.work_key).map(s=>s.id));
  const breakdown = questions.map(q => {
    const qa = answers.filter(a => a.question_id === q.id && doneIds.has(a.submission_id));
    const reviewed=qa.filter(a=>!importedIds.has(a.submission_id)||a.teacher_reviewed);
    const avg = reviewed.length ? reviewed.reduce((n, a) => n + Number(markOf(a)), 0) / reviewed.length : null;
    return {
      question_id: q.id, question_number: q.question_number, marks_available: q.marks_available,
      average: avg == null ? null : Math.round(avg * 100) / 100,
      percentage: avg == null || !q.marks_available ? null : Math.round((avg / q.marks_available) * 1000) / 10,
      green: qa.filter(a => a.flag_status === 'green').length, amber: qa.filter(a => a.flag_status === 'amber').length,
      red: qa.filter(a => a.flag_status === 'red').length, awaiting: qa.filter(a => a.flag_status === 'amber' && !a.teacher_reviewed).length,
    };
  });
  const pct = done.filter(s=>!s.work_key||!s.flagged_count).map(s => Number(s.percentage) || 0);
  return {
    assessment: { ...assessment, availability: availability(assessment), boundaries: boundariesOf(assessment) },
    questions,
    markingKeyConfigured: Boolean(markingProvider()),
    markingGateway: !!markingProvider()?.gateway,
    submissions: subs.map(s => ({ ...s, answers: answers.filter(a => a.submission_id === s.id) })),
    stats: {
      started: subs.length, submitted: done.length, in_progress: subs.length - done.length,
      average_percentage: pct.length ? Math.round((pct.reduce((a, b) => a + b, 0) / pct.length) * 10) / 10 : null,
      highest: pct.length ? Math.max(...pct) : null, lowest: pct.length ? Math.min(...pct) : null,
      awaiting_review: done.reduce((n, s) => n + (s.flagged_count || 0), 0),
      breakdown,
    },
  };
}

async function mark({ store, teacher, body }) {
  if (!uuidPattern.test(String(body.answer_id || ''))) fail('Answer not found.', 404);
  const [answer] = await store.db.select('submission_answers', { id: body.answer_id });
  const [submission] = answer ? await store.db.select('submissions', { id: answer.submission_id }) : [];
  if (!submission) fail('Answer not found.', 404);
  const assessment = await owned(store, teacher, submission.assessment_id);
  const questions = await questionsOf(store, assessment.id);
  const question = questions.find(q => q.id === answer.question_id) || fail('Question not found.', 404);
  const patch = { updated_at: new Date().toISOString() };
  const locked = answer.flag_status !== 'amber' && !answer.teacher_reviewed && !body.unlocked;
  if (body.note !== undefined) patch.teacher_note = text(body.note, 2000, 'the note');
  if (submission.work_key && assessment.type!=='assignment' && body.decision==='accept') fail('Enter and save the mark after checking the original script.');
  if (body.decision === 'accept') Object.assign(patch, { final_mark: answer.suggested_mark ?? 0, teacher_reviewed: true });
  else if (body.decision === 'set') {
    if (locked) fail('This answer is locked. Unlock it first if you want to change the mark.', 409);
    const value = Number(body.mark);
    if (!(value >= 0 && value <= Number(question.marks_available))) fail(`The mark must be between 0 and ${question.marks_available}.`);
    Object.assign(patch, { final_mark: value, teacher_reviewed: true });
  } else if (body.decision === 'reset') Object.assign(patch, { final_mark: null, teacher_reviewed: false });
  else if (body.note === undefined) fail('Nothing to change.');
  const [saved] = await store.db.update('submission_answers', { id: answer.id }, patch);
  const { submission: updated, summary } = await recompute(store, assessment, questions, submission);
  const { access_token_hash, ...safe } = updated;
  return { answer: saved, submission: safe, summary };
}

async function release({ store, teacher, body }) {
  const assessment = await owned(store, teacher, body.id);
  const [saved] = await store.db.update('assessments', { id: assessment.id, teacher_id: teacher.id }, { results_released: !!body.released, updated_at: new Date().toISOString() });
  return { assessment: saved };
}

async function remark({ store, teacher, body }) {
  const assessment = await owned(store, teacher, body.id);
  await remarkAll(store, assessment, await questionsOf(store, assessment.id));
  return { ok: true };
}

// ------------------------------------------------------------------ learner actions
async function byCode(store, code) {
  const c = normaliseCode(code);
  if (c.length !== 6) fail('Access codes have six letters and numbers.');
  const [assessment] = await store.db.select('assessments', { access_code: c });
  return assessment || fail('No assessment matches that code. Please check it and try again.', 404);
}
const unavailableMessage = 'This assessment is not currently available.';

async function lookup({ store, query }) {
  const assessment = await byCode(store, query.code);
  return { assessment: pick(assessment, PUBLIC_FIELDS), availability: availability(assessment), code: assessment.access_code, message: availability(assessment) === 'open' ? null : unavailableMessage };
}

async function join({ store, body }) {
  const assessment = await byCode(store, body.code);
  if (availability(assessment) !== 'open') fail(unavailableMessage, 403);
  const name = text(String(body.name || '').replace(/\s+/g, ' '), 120, 'your full name', true);
  if (name.length < 2) fail('Please enter your full name.');
  if (body.agreed !== true) fail('Please read and accept the assessment terms.');
  const token = randomBytes(24).toString('base64url');
  const at = new Date().toISOString();
  const [submission] = await store.db.insert('submissions', {
    assessment_id: assessment.id, student_name: name, agreed_terms: true, agreed_at: at, started_at: at, status: 'in_progress', access_token_hash: sha256(token),
  });
  return { submission_id: submission.id, token };
}

async function learner(store, id, token) {
  if (!uuidPattern.test(String(id || '')) || !token) fail('Please join the assessment again with your access code.', 401);
  const [submission] = await store.db.select('submissions', { id });
  const ok = submission && timingSafeEqual(Buffer.from(sha256(token)), Buffer.from(String(submission.access_token_hash)));
  if (!ok) fail('Please join the assessment again with your access code.', 401);
  const [assessment] = await store.db.select('assessments', { id: submission.assessment_id });
  if (!assessment) fail('This assessment has been removed by the teacher.', 404);
  return { submission, assessment, questions: await questionsOf(store, assessment.id) };
}

async function learnerState(store, assessment, questions, submission) {
  const answers = await store.db.select('submission_answers', { submission_id: submission.id });
  const visible = submission.status !== 'in_progress' && resultsVisible(assessment);
  const qs = questions.map(q => pick(q, ['id', 'position', 'area', 'prompt', 'question_number', 'question_type', 'marks_available']));
  return {
    assessment: pick(assessment, PUBLIC_FIELDS),
    questions: qs,
    answers: Object.fromEntries(answers.map(a => [a.question_id, a.student_answer])),
    submission: {
      tab_exits: submission.tab_exits || 0, id: submission.id, student_name: submission.student_name, status: submission.status, started_at: submission.started_at,
      auto_ai_state: submission.auto_ai_state==='running' && Date.now()-Date.parse(submission.auto_ai_started_at)>90000 ? 'failed' : submission.auto_ai_state||null,
      submitted_at: submission.submitted_at, last_saved_at: submission.last_saved_at, deadline: new Date(deadlineFor(assessment, submission.started_at)).toISOString(),
    },
    server_time: new Date().toISOString(),
    ...(assessment.type==='assignment'?{feedback:submission.released_feedback || null}:{}),
    result: visible && assessment.type!=='assignment' ? {
      total: submission.total_mark, available: assessment.total_marks, percentage: submission.percentage, grade: submission.grade,
      provisional: (submission.flagged_count || 0) > 0 || ['pending','running'].includes(submission.auto_ai_state),
      marks: Object.fromEntries(answers.map(a => [a.question_id, { mark: markOf(a), flag: a.flag_status, reviewed: a.teacher_reviewed, note: a.teacher_note || null, feedback: learnerFeedback(questions.find(q=>q.id===a.question_id)||{},a,Date.now()>=Date.parse(assessment.end_time)) }])),
    } : null,
    results_message: submission.status === 'in_progress' ? null : visible ? null
      : assessment.results_release === 'after_deadline' ? 'Your results will be available after the assessment closes.' : 'Your teacher will release your results.',
  };
}

// Run once per submitted script. The learner gets the rules-based result first.
// The allowance is a compare-and-set counter, so concurrent submissions cannot overspend it.
async function claimAutoAI(store,assessment){
  for(let attempt=0;attempt<8;attempt++){
    const [a]=await store.db.select('assessments',{id:assessment.id});
    if(!a?.auto_ai_marking || a.auto_ai_used>=a.auto_ai_limit)return false;
    const [claimed]=await store.db.update('assessments',{id:a.id,auto_ai_used:a.auto_ai_used},{auto_ai_used:a.auto_ai_used+1});
    if(claimed)return true;
  }
  return false;
}
async function runAutoAI({store,body,teacher}){
  let assessment,submission,questions;
  if(teacher){
    assessment=await owned(store,teacher,body.id);
    if(!uuidPattern.test(String(body.submission_id||'')))fail('Invalid submission.');
    [submission]=await store.db.select('submissions',{id:body.submission_id,assessment_id:assessment.id});
    if(!submission)fail('Submission not found.',404);
    questions=await questionsOf(store,assessment.id);
  }else ({assessment,submission,questions}=await learner(store,body.s,body.t));
  const response=async()=>{
    const [latest]=await store.db.select('submissions',{id:submission.id});
    return teacher?{status:latest.auto_ai_state}:learnerState(store,assessment,questions,latest);
  };
  if(assessment.type==='assignment'||!assessment.auto_ai_marking||submission.work_key||submission.status==='in_progress')fail('Automatic AI marking is not available for this submission.',409);
  if(submission.auto_ai_state!=='pending')return response();
  const [claimed]=await store.db.update('submissions',{id:submission.id,auto_ai_state:'pending'},{auto_ai_state:'running',auto_ai_started_at:new Date().toISOString()});
  if(!claimed)return response();
  const finish=async state=>store.db.update('submissions',{id:submission.id,auto_ai_state:'running'},{auto_ai_state:state});
  try{
    const answers=await store.db.select('submission_answers',{submission_id:submission.id});
    const byId=new Map(answers.map(a=>[a.question_id,a]));
    const eligible=questions.filter(q=>{
      const a=byId.get(q.id);
      return a&&!a.teacher_reviewed&&hasWork(a.student_answer)&&q.question_type!=='mcq'&&Number(q.marks_available)>0&&
        (q.question_type!=='numerical'||Number(a.suggested_mark)<Number(q.marks_available));
    });
    if(!eligible.length){await finish('completed');return response();}
    const provider=markingProvider();
    if(!provider){await finish('unavailable');return response();}
    if(!await claimAutoAI(store,assessment)){await finish('allowance_reached');return response();}
    async function read(kind){
      const path=blobKey(assessment[kind+'_url']);
      const size=await store.blobs.size(path);
      if(size==null||size>20000000)fail('Document unavailable or too large.',422);
      const source=store.blobs.open?await store.blobs.open(path):null;
      if(source&&!source.ok)fail('Document unavailable.',502);
      return {name:assessment[kind+'_name'],bytes:source?Buffer.from(await source.arrayBuffer()):store.blobs.read(path)};
    }
    const paper=await read('paper'),scheme=await read('mark_scheme');
    if(paper.bytes.length+scheme.bytes.length>20000000)fail('Combined documents exceed 20 MB.',422);
    const {grade}=await import('./schemeGrader.js');
    const suggestions=await grade({paper,scheme,questions:eligible,answers,...provider,detailed:true});
    // No teacher decisions are overwritten, even if a teacher marks while the AI request runs.
    for(const suggestion of suggestions){
      const prior=byId.get(suggestion.id);
      await store.db.update('submission_answers',{id:prior.id,teacher_reviewed:false,updated_at:prior.updated_at},{
        flag_status:'amber',suggested_mark:suggestion.mark??prior.suggested_mark,
        auto_ai_suggestion:{...suggestion,previous_mark:prior.suggested_mark,previous_reason:prior.ai_reasoning},
        updated_at:new Date().toISOString()
      });
    }
    await recompute(store,assessment,questions,submission);
    await finish('completed');
  }catch(e){
    // Do not expose model/provider errors or exam materials to learners.
    console.warn('Assessment automatic marking did not complete:',e?.status||'error');
    await recompute(store,assessment,questions,submission).catch(()=>{});
    await finish('failed');
  }
  return response();
}

async function sit({ store, query }) {
  let { submission, assessment, questions } = await learner(store, query.s, query.t);
  if (overdue(assessment, submission)) submission = await finalise(store, assessment, questions, submission, true);
  return learnerState(store, assessment, questions, submission);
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

async function save({ store, body }) {
  let { submission, assessment, questions } = await learner(store, body.s, body.t);
  if(assessment.type==='assignment')fail('Upload your assignment file instead.');
  if (submission.status !== 'in_progress') return { status: submission.status };
  if (overdue(assessment, submission)) {
    submission = await finalise(store, assessment, questions, submission, true);
    return { status: submission.status };
  }
  await writeAnswers(store, questions, submission, body.answers);
  const saved_at = new Date().toISOString();
  await store.db.update('submissions', { id: submission.id }, { last_saved_at: saved_at, ...activity(assessment, submission, body) });
  return { status: 'in_progress', saved_at };
}

async function submit({ store, body }) {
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

async function paper({ store, query }) {
  const { assessment } = await learner(store, query.s, query.t);
  return fileLink(store, assessment, assessment.type==='assignment' && query.criteria==='1'?'mark_scheme':'paper');
}

const ACTIONS = {
  'generate-worksheet': {method:'POST',teacher:true,run:async({body})=>{
    if(body.consent!==true)fail('Confirm authorisation to process this teaching material.');
    const provider=markingProvider();
    if(!provider)fail('AI generation needs a configured server credential.',503);
    const {generateWorksheet}=await import('./worksheetGenerator.js');
    return {worksheet:await generateWorksheet({...body,...provider,request:fetch})};
  }},
  'auto-ai-mark': {method:'POST',run:runAutoAI},
  'teacher-auto-ai-mark': {method:'POST',teacher:true,run:runAutoAI},
  'import-script': {method:'POST',raw:true,teacher:true,run:importScript},
  'script-file': {method:'GET',teacher:true,run:scriptFile},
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
  remark: { method: 'POST', teacher: true, run: remark },
  'upload-url': { method: 'POST', teacher: true, run: uploadUrl },
  upload: { method: 'POST', teacher: true, raw: true, run: upload },
  file: { method: 'GET', teacher: true, run: file },
  results: { method: 'GET', teacher: true, run: results },
  mark: { method: 'POST', teacher: true, run: mark },
  lookup: { method: 'GET', run: lookup },
  join: { method: 'POST', run: join },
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
    if (action === 'config') return send(res, 200, { paperDelivery: 'same-origin', mode: store.mode, auth: store.auth || null, notice: store.notice || '', available: store.mode !== 'unavailable' });
    if (store.mode === 'unavailable') fail(store.notice, 503);
    const handler = ACTIONS[action] || fail('Unknown action.', 404);
    if (req.method !== handler.method) { res.setHeader('Allow', handler.method); fail('Method not allowed.', 405); }
    const ctx = { req, res, store, query, body: handler.method === 'POST' && !handler.raw ? await jsonBody(req) : {} };
    if (handler.teacher) ctx.teacher = await teacherFrom(req, store);
    const out = await handler.run(ctx);
    if (out !== undefined) send(res, 200, out);
  } catch (error) {
    const status = error instanceof StoreError ? error.status : 500;
    if (status >= 500) console.error('assessment-centre', action, error?.message || error);
    if (!res.headersSent) send(res, status, { error: status === 500 ? 'Something went wrong. Please try again.' : error.message });
  }
}
