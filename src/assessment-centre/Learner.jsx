import {AssignmentUpload} from './Assignment.jsx';
import WordPaper from './WordPaper.jsx';
import Paper from './Paper.jsx';
import {hasWork,pack,unpack} from './response.js';
import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, CircleCheck, Clock, ExternalLink, FileText, KeyRound, RefreshCw, Save, Send, Timer, TriangleAlert } from 'lucide-react';
import { Link, Notice, TopBar, useCentre } from './AssessmentCentre.jsx';
import { call, formatDateTime, formatTime, lastLearnerFor, learnerToken, rememberLearner } from './api.js';
import { normaliseCode, typeLabel } from './marking.js';

const fmt = n => (n == null ? '–' : Number.isInteger(Number(n)) ? String(n) : Number(n).toFixed(1));
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const SAVE_EVERY_MS = 15_000;

const TERMS = [
  'I am the person named above and this work is entirely my own.',
  'I will not use notes, books, websites, AI tools or help from anyone else, unless my teacher has said I may.',
  'My teacher will see my name and my answers.',
  'Your teacher may use AI to suggest marks and feedback. Leave personal details out of your answers.',
  'My answers are saved automatically as I work and will be submitted automatically when the time runs out.',
  'I will not share the questions or answers with anyone who has not yet taken this assessment.',
];

function AssessmentFacts({ a }) {
  return (
    <ul className="acc-facts">
      <li><FileText size={15} />{typeLabel(a.type)}{a.subject ? ` · ${a.subject}` : ''}{a.qualification ? ` · ${a.qualification}` : ''}</li>
      <li><Clock size={15} />Open {formatDateTime(a.start_time)} – {formatDateTime(a.end_time)}</li>
      {a.duration_minutes ? <li><Timer size={15} />{plural(a.duration_minutes, 'minute')} once you start</li> : null}
      <li><CircleCheck size={15} />{a.type==='assignment'?'One file · Written feedback':<>{plural(a.question_count || 0, 'question')} · {plural(Number(a.total_marks) || 0, 'mark')}</>}</li>
    </ul>
  );
}

// ------------------------------------------------------------------ joining
export function Join({ initialCode }) {
  const { go } = useCentre();
  const [code, setCode] = useState(normaliseCode(initialCode));
  const [info, setInfo] = useState(null);
  const [name, setName] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function find(value = code) {
    setBusy(true); setError(''); setInfo(null);
    try { setInfo(await call('lookup', { query: { code: value } })); }
    catch (e) { setError(e.message); }
    setBusy(false);
  }
  useEffect(() => { if (code.length === 6) find(code); }, []);

  async function start(e) {
    e.preventDefault();
    if (!agreed) { setError('Please tick the box to confirm that you accept the assessment terms.'); return; }
    setBusy(true); setError('');
    try {
      const out = await call('join', { method: 'POST', body: { code: info.code, name: name.trim(), agreed: true } });
      rememberLearner(out.submission_id, out.token, info.code);
      go(`/assessment-centre/sit/${out.submission_id}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
      if (err.status === 403) find(info.code);
    }
  }

  const a = info?.assessment;
  const resumeId = info && lastLearnerFor(info.code);
  const canResume = resumeId && learnerToken(resumeId);
  const open = info?.availability === 'open';

  return (
    <div className="assess acc acc-join">
      <TopBar><Link to="/assessment-centre">Teachers</Link></TopBar>
      {!info ? (
        <form className="acc-card" onSubmit={e => { e.preventDefault(); find(); }}>
          <div className="acc-card-head"><i className="acc-learner"><KeyRound size={22} /></i><div><h1>Join an assessment</h1><span>Enter the six-character code from your teacher</span></div></div>
          <label>Access code
            <input className="acc-code-input" value={code} onChange={e => setCode(normaliseCode(e.target.value))} placeholder="e.g. K7Q4PX" autoFocus autoCapitalize="characters" autoComplete="off" spellCheck="false" inputMode="text" />
          </label>
          <Notice tone="error">{error}</Notice>
          <button className="primary acc-wide-btn" disabled={busy || code.length !== 6}>{busy ? 'Checking…' : <>Continue <ArrowRight size={16} /></>}</button>
        </form>
      ) : (
        <form className="acc-card" onSubmit={start}>
          <small className="acc-eyebrow">Access code {info.code}</small>
          <h1>{a.title}</h1>
          <AssessmentFacts a={a} />
          {!open && (
            <Notice tone="warn">
              <b>This assessment is not currently available.</b>{' '}
              {info.availability === 'scheduled' && `It opens on ${formatDateTime(a.start_time)}.`}
              {info.availability === 'closed' && `It closed on ${formatDateTime(a.end_time)}.`}
            </Notice>
          )}
          {canResume && (
            <div className="acc-resume">
              <span>You have already started this assessment on this device.</span>
              <button type="button" className="primary" onClick={() => go(`/assessment-centre/sit/${resumeId}`)}>Continue where you left off <ArrowRight size={16} /></button>
            </div>
          )}
          {open && <>
            <label>Your full name
              <input required minLength={2} maxLength={120} autoComplete="name" value={name} onChange={e => setName(e.target.value)} placeholder="First name and surname" />
            </label>
            {a.exam_mode && <Notice>Supervised exam. Paste and drop are disabled. Your teacher can see how often you hide this tab. Tell your teacher about accidental interruptions.</Notice>}
            <div className="acc-terms">
              <h2>Assessment terms</h2>
              <ul>{(a.type==='assignment'?[TERMS[0],'I will follow the brief and submit my own PDF or DOCX. My teacher may use AI to review my work and will approve feedback before release.']:TERMS).map(t => <li key={t}>{t}</li>)}</ul>
              <label className="acc-check"><input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} /> I have read and accept these terms</label>
            </div>
            {a.duration_minutes ? <p className="acc-muted acc-small">Your {plural(a.duration_minutes, 'minute')} start as soon as you press Start.</p> : null}
          </>}
          <Notice tone="error">{error}</Notice>
          <div className="acc-actions">
            <button type="button" onClick={() => { setInfo(null); setError(''); }}>Use a different code</button>
            {open && <button className="primary acc-big" disabled={busy || name.trim().length < 2 || !agreed}>{busy ? 'Starting…' : <>Start <ArrowRight size={18} /></>}</button>}
          </div>
        </form>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ taking the assessment
function remainingLabel(ms) {
  if (ms <= 0) return '0:00';
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (d > 0) return `${plural(d, 'day')} ${h} h`;
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}

function PaperViewer({ assessment, paper, onReload, ...writer }) {
  const [zoom, setZoom] = useState(1);
  if (!assessment.paper_name) return <div className="acc-paper-empty"><FileText size={30} /><p>Your teacher has not uploaded a question paper. Follow their instructions for where to find the questions.</p></div>;
  if (!paper) return <div className="acc-paper-empty"><p>Loading the question paper…</p></div>;
  if (paper.error) return <div className="acc-paper-empty"><p>{paper.error}</p><button onClick={onReload}><RefreshCw size={15} />Try again</button></div>;
  const mime = paper.mime || '';
  const ext = String(paper.name || '').split('.').pop().toLowerCase();
  const isPdf = mime === 'application/pdf' || ext === 'pdf';
  if (isPdf) return <Paper url={paper.url} reload={onReload} {...writer}/>;
  const isImage = mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext);
  const office = `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(new URL(paper.url, location.origin).href)}`;
  if(ext==='docx')return <WordPaper url={paper.url} office={office} {...writer}/>;
  return (
    <>
      <div className="acc-paper-bar">
        <b title={paper.name}><FileText size={15} />{paper.name}</b>
        {isImage && <span className="acc-zoom"><button onClick={() => setZoom(z => Math.max(0.5, z - 0.25))} aria-label="Zoom out">−</button>{Math.round(zoom * 100)}%<button onClick={() => setZoom(z => Math.min(3, z + 0.25))} aria-label="Zoom in">+</button></span>}
        <button className="acc-link-btn" onClick={onReload} title="Reload the paper"><RefreshCw size={14} />Reload</button>
        {!assessment.exam_mode && <a href={paper.url} target="_blank" rel="noreferrer"><ExternalLink size={14} />Open in new tab</a>}
      </div>
      {isImage ? <div className="acc-paper-image"><img src={paper.url} alt="Question paper" style={{ width: `${zoom * 100}%` }} /></div>
        : <iframe className="acc-paper-frame" src={office} title="Question paper" />}
    </>
  );
}

function AnswerBox({ question, value, onChange, disabled }) {
  const id = `acc-q-${question.id}`;
  const label = <><label htmlFor={id} className="acc-answer-label"><b>Question {question.question_number}</b><span>{plural(Number(question.marks_available) || 0, 'mark')}</span></label>
    {question.prompt && <p style={{whiteSpace:'pre-wrap', overflowWrap:'anywhere'}}>{question.prompt}</p>}</>;
  if (question.question_type === 'mcq') {
    const picked = value.toUpperCase().replace(/[^A-H]/g, '');
    return (
      <div className="acc-answer" id={`acc-a-${question.id}`}>
        {label}
        <div className="acc-letters" role="group" aria-label={`Choose an answer for question ${question.question_number}`}>
          {'ABCDEF'.split('').map(l => (
            <button key={l} type="button" disabled={disabled} aria-pressed={picked.includes(l)} className={picked.includes(l) ? 'acc-picked' : ''} onClick={() => onChange(picked === l ? '' : l)}>{l}</button>
          ))}
        </div>
        <input id={id} value={value} disabled={disabled} maxLength={40} onChange={e => onChange(e.target.value)} placeholder="Or type your answer, e.g. B or A, C" autoComplete="off" />
      </div>
    );
  }
  const common = { id, value, disabled, onChange: e => onChange(e.target.value), autoComplete: 'off', spellCheck: question.question_type !== 'numerical' };
  return (
    <div className="acc-answer" id={`acc-a-${question.id}`}>
      {label}
      {question.question_type === 'numerical' && <input {...common} maxLength={200} placeholder="Your answer, with units if asked" />}
      {question.question_type === 'short' && <textarea {...common} rows={2} maxLength={20000} placeholder="Your answer" />}
      {question.question_type === 'extended' && <>
        <textarea {...common} rows={9} maxLength={20000} placeholder="Write your answer in full sentences" />
        <span className="acc-muted acc-small">{plural(value.trim() ? value.trim().split(/\s+/).length : 0, 'word')}</span>
      </>}
    </div>
  );
}

function Finished({ state, onRefresh, refreshing }) {
  const { assessment, submission, result, results_message, questions } = state;
  const marks = result?.marks || {};
  const aiState=submission.auto_ai_state;
  const processing=['pending','running'].includes(aiState);
  const learnerFlag = m => (!m ? 'none' : m.flag === 'amber' && !m.reviewed ? 'amber' : m.flag);
  const FLAG_TEXT = { green: 'Correct', red: 'Incorrect', amber: 'Being checked', none: 'Not marked' };
  return (
    <div className="assess acc acc-finished">
      <TopBar />
      <div className="acc-card acc-done">
        <CircleCheck size={44} className="acc-ok" />
        <h1>Your answers have been submitted</h1>
        <p><b>{assessment.title}</b></p>
        <p className="acc-muted">Submitted by {submission.student_name} on {formatDateTime(submission.submitted_at)}.</p>
        {submission.status === 'auto_submitted' && <Notice tone="info">The time ran out, so your saved answers were submitted automatically.</Notice>}
        {processing ? <Notice>Initial marking complete. AI is checking written responses against the marking scheme. Keep this page open for the updated provisional result.</Notice> :
          ['failed','unavailable','allowance_reached'].includes(aiState) ? <Notice tone="warn">AI review could not complete. Your submitted answers and initial marking are saved for teacher review.</Notice> :
          aiState==='completed' ? <Notice>Automatic marking complete. Suggested written-response marks remain provisional until reviewed by your teacher.</Notice> :
          <p className="acc-muted acc-small">You can close this page now.</p>}
      </div>
      {result ? (
        <div className="acc-card">
          <h2>Your results</h2>
          <div className="acc-summary acc-summary-left">
            <div><b>{fmt(result.total)} / {fmt(result.available)}</b><span>Marks</span></div>
            <div><b>{result.percentage == null ? '–' : `${fmt(result.percentage)}%`}</b><span>Score</span></div>
            {result.grade && <div><b>{result.grade}</b><span>Grade</span></div>}
          </div>
          {result.provisional && <Notice tone="warn">Some of your answers are still being checked by your teacher, so these results may change.</Notice>}
          <div className="acc-table-wrap">
            <table className="acc-table">
              <thead><tr><th>Question</th><th>Mark</th><th>Result and feedback</th></tr></thead>
              <tbody>
                {questions.map(q => {
                  const m = marks[q.id];
                  const flag = learnerFlag(m);
                  return (
                    <tr key={q.id}>
                      <td>Q{q.question_number}</td>
                      <td>{m ? `${fmt(m.mark)} / ${fmt(q.marks_available)}` : `– / ${fmt(q.marks_available)}`}</td>
                      <td><span className={`acc-flag acc-flag-${flag}`}><i aria-hidden="true" />{FLAG_TEXT[flag] || FLAG_TEXT.none}</span>{(m?.feedback || m?.note) && <div className="acc-small">{m.feedback || m.note}</div>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <button onClick={onRefresh} disabled={refreshing}><RefreshCw size={15} />{refreshing ? 'Checking…' : 'Refresh feedback'}</button>
        </div>
      ) : (
        <div className="acc-card">
          <h2>Results</h2>
          <p>{results_message}</p>
          <button onClick={onRefresh} disabled={refreshing}><RefreshCw size={15} />{refreshing ? 'Checking…' : 'Check for results'}</button>
        </div>
      )}
    </div>
  );
}

export function Sit({ id }) {
  const token = learnerToken(id);
  const draftKey = `jdAcDraft:${id}`;
  const [state, setState] = useState(null);
  const [error, setError] = useState(token ? '' : 'Please join the assessment again with your access code.');
  const [answers, setAnswers] = useState({});
  const [saveInfo, setSaveInfo] = useState({ status: 'idle' });
  const [paper, setPaper] = useState(null);
  const [now, setNow] = useState(Date.now());
  const [phase, setPhase] = useState(null); // null | 'manual' | 'auto'
  const [submitError, setSubmitError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const aiRequest=useRef('');
  const [aiError,setAiError]=useState('');
  const [selected,setSelected]=useState('');
  const [booklet,setBooklet]=useState(false);
  const [pane, setPane] = useState('answers');
  const offset = useRef(0);
  const dirty = useRef(false);
  const saving = useRef(false);
  const submitting = useRef(false);
  const hiddenCount = useRef(0);
  const [warning, setWarning] = useState('');
  const latest = useRef({});

  const readDraft = () => { try { return JSON.parse(localStorage.getItem(draftKey) || 'null'); } catch { return null; } };
  const writeDraft = value => { try { localStorage.setItem(draftKey, JSON.stringify(value)); } catch { /* storage full or blocked */ } };

  function apply(data) {
    offset.current = Date.parse(data.server_time) - Date.now();
    setNow(Date.now());
    hiddenCount.current = Math.max(hiddenCount.current, data.submission.tab_exits || 0);
    setState(data);
  }

  async function load() {
    try {
      const data = await call('sit', { query: { s: id, t: token } });
      let merged = data.answers || {};
      if (data.submission.status === 'in_progress') {
        const ids = new Set(data.questions.map(q => q.id));
        const draft = Object.fromEntries(Object.entries(readDraft() || {}).filter(([k]) => ids.has(k)));
        if (Object.keys(draft).some(k => draft[k] !== (merged[k] || ''))) dirty.current = true;
        merged = { ...merged, ...draft };
      } else localStorage.removeItem(draftKey);
      latest.current = merged;
      setAnswers(merged);
      apply(data);
      setError('');
      return data;
    } catch (e) { setError(e.message); return null; }
  }
  const loadPaper = () => call('paper', { query: { s: id, t: token } }).then(setPaper)
    .catch(e => setPaper({ error: e.status === 404 ? 'The question paper could not be found.' : e.message }));

  useEffect(() => {
    if (!token) return;
    load().then(data => { if (data?.submission.status === 'in_progress' && data.assessment.paper_name) loadPaper(); });
  }, [id]);

  function setAnswer(questionId, value) {
    if (value.length>20000) return setWarning('This answer is full. Shorten the text or undo a drawing.');
    setSelected(questionId);
    latest.current = { ...latest.current, [questionId]: value };
    setAnswers(latest.current);
    dirty.current = true;
    writeDraft(latest.current);
  }

  async function save() {
    if (!dirty.current || saving.current || submitting.current) return;
    saving.current = true;
    dirty.current = false;
    setSaveInfo(s => ({ ...s, status: 'saving' }));
    try {
      const out = await call('save', { method: 'POST', body: { s: id, t: token, tab_exits: hiddenCount.current, answers: latest.current } });
      if (out.status !== 'in_progress') await load();
      else setSaveInfo({ status: 'saved', at: out.saved_at });
    } catch (e) {
      dirty.current = true;
      if (e.status === 401 || e.status === 404) setError(e.message);
      setSaveInfo({ status: e.status === 0 ? 'offline' : 'error', message: e.message });
    } finally { saving.current = false; }
  }
  const saveRef = useRef(save);
  saveRef.current = save;

  async function submit(auto = false) {
    if (submitting.current) return;
    if (!auto) {
      const blank = state.questions.filter(q => !hasWork(latest.current[q.id])).length;
      const warning = blank ? `You have not answered ${plural(blank, 'question')}. ` : '';
      if (!confirm(`${warning}Submit your answers now? You will not be able to change them afterwards.`)) return;
    }
    submitting.current = true;
    setPhase(auto ? 'auto' : 'manual');
    setSubmitError('');
    for (let attempt = 0; attempt < (auto ? 6 : 1); attempt++) {
      try {
        const data = await call('submit', { method: 'POST', body: { s: id, t: token, tab_exits: hiddenCount.current, answers: latest.current, auto } });
        localStorage.removeItem(draftKey);
        dirty.current = false;
        apply(data);
        setPhase(null);
        submitting.current = false;
        return;
      } catch (e) {
        if (e.status === 401 || e.status === 404) { setError(e.message); break; }
        setSubmitError(auto
          ? 'The time is up, but your answers could not be sent yet. Keep this page open; we are trying again. Your answers are kept on this device.'
          : `Your answers could not be submitted: ${e.message} Please try again.`);
        if (auto) await new Promise(r => setTimeout(r, 5000));
      }
    }
    submitting.current = false;
    setPhase(null);
    if (auto) load();
  }
  const submitRef = useRef(submit);
  submitRef.current = submit;

  const inProgress = state?.assessment.type!=='assignment' && state?.submission.status === 'in_progress';
  const deadline = state ? Date.parse(state.submission.deadline) : 0;
  const remaining = deadline - (now + offset.current);

  useEffect(() => {
    if (!inProgress) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const autosave = setInterval(() => saveRef.current(), SAVE_EVERY_MS);
    const onHide = () => {
      if (!document.hidden) return;
      if (state.assessment.exam_mode) {
        hiddenCount.current++;
        dirty.current = true;
        setWarning('The assessment page was hidden. This count is shared with your teacher.');
      }
      saveRef.current();
    };
    const onLeave = e => { if (dirty.current) { saveRef.current(); e.preventDefault(); e.returnValue = ''; } };
    const onOnline = () => saveRef.current();
    document.addEventListener('visibilitychange', onHide);
    addEventListener('beforeunload', onLeave);
    addEventListener('online', onOnline);
    return () => {
      clearInterval(tick); clearInterval(autosave);
      document.removeEventListener('visibilitychange', onHide);
      removeEventListener('beforeunload', onLeave);
      removeEventListener('online', onOnline);
    };
  }, [inProgress]);

  // Start the second stage only after the server has saved the initial result.
  const aiState=state?.submission.auto_ai_state;
  useEffect(()=>{
    if(aiState!=='pending'||aiRequest.current===id)return;
    aiRequest.current=id;setAiError('');
    call('auto-ai-mark',{method:'POST',body:{s:id,t:token}}).then(apply).catch(()=>{
      aiRequest.current='';setAiError('Unable to check AI marking. Refresh your feedback to retry; your answers are saved.');
    });
  },[id,aiState]);
  useEffect(()=>{
    if(aiState!=='running')return;
    const tick=setInterval(load,5000);
    return ()=>clearInterval(tick);
  },[id,aiState]);
  // Submit when the time runs out, retrying every 15 seconds until the server confirms.
  const timeUpStep = remaining <= 0 ? Math.floor(-remaining / 15_000) : -1;
  useEffect(() => { if (inProgress && timeUpStep >= 0) submitRef.current(true); }, [inProgress, timeUpStep]);

  if (error && !state) {
    return (
      <div className="assess acc acc-join">
        <TopBar />
        <div className="acc-card">
          <h1>Assessment</h1>
          <Notice tone="error">{error}</Notice>
          <Link to="/assessment-centre/join" className="acc-button primary">Go to the join page</Link>
        </div>
      </div>
    );
  }
  if (!state) return <div className="assess acc"><TopBar /><p className="acc-muted">Loading your assessment…</p></div>;
  if(state.assessment.type==='assignment')return <AssignmentUpload state={state} token={token} paper={paper} refresh={load} apply={apply}/>;
  if (!inProgress) return <><Notice tone="warn">{aiError}</Notice><Finished state={state} refreshing={refreshing} onRefresh={async () => { setRefreshing(true); const refreshed=await load(); if(refreshed?.submission.auto_ai_state==='pending'&&aiRequest.current!==id){aiRequest.current=id;try{apply(await call('auto-ai-mark',{method:'POST',body:{s:id,t:token}}));setAiError('')}catch{aiRequest.current='';setAiError('Unable to check AI marking. Refresh to retry.')}} setRefreshing(false); }} /></>;

  const { assessment, questions, submission } = state;
  function blockTransfer(event) {
    if (!assessment.exam_mode) return;
    event.preventDefault();
    setWarning('Paste and drag-and-drop are disabled. Type your own answer.');
  }
  const answered = questions.filter(q => hasWork(answers[q.id])).length;
  const untimed = remaining > 7 * 86400_000;
  const timerTone = remaining <= 60_000 ? ' acc-timer-danger' : remaining <= 300_000 ? ' acc-timer-warn' : '';
  const saveText = {
    idle: dirty.current ? 'Not saved yet' : 'Answers save automatically',
    saving: 'Saving…',
    saved: `Saved at ${formatTime(saveInfo.at)}`,
    offline: 'Offline: answers kept on this device',
    error: 'Not saved: retrying',
  }[saveInfo.status];

  return (
    <div className="assess acc acc-sit">
      <div className="acc-sit-bar">
        <div className="acc-sit-title">
          <b>{assessment.title}</b>
          <span>{submission.student_name} · {answered} of {plural(questions.length, 'question')} answered</span>
        </div>
        <div className={`acc-timer${timerTone}`} role="timer" aria-label="Time remaining">
          <Timer size={18} />
          {untimed ? <span>Due {formatDateTime(submission.deadline)}</span> : <><span className="acc-sr">Time remaining </span>{remainingLabel(remaining)}</>}
        </div>
        <span className={`acc-save acc-save-${saveInfo.status}`} aria-live="polite"><Save size={14} />{saveText}</span>
        <button className="primary" onClick={() => submit(false)} disabled={!!phase}><Send size={16} />{phase ? 'Submitting…' : 'Submit'}</button>
      </div>
      {!untimed && remaining <= 300_000 && remaining > 0 && (
        <Notice tone="warn"><TriangleAlert size={15} /> {remaining <= 60_000 ? 'Less than one minute left.' : 'Five minutes left.'} Your answers will be submitted automatically when the time runs out.</Notice>
      )}
      {phase === 'auto' && <Notice tone="info">The time is up. Submitting your answers…</Notice>}
      <Notice tone="error">{submitError || error}</Notice>
      <div className="acc-pane-tabs" role="tablist">
        <button role="tab" aria-selected={pane === 'paper'} onClick={() => setPane('paper')}>Question paper</button>
        <button role="tab" aria-selected={pane === 'answers'} onClick={() => setPane('answers')}>My answers</button>
      </div>
      <div className={`acc-sit-panes ${booklet?'acc-booklet':''} acc-show-${pane}`}>
        <div className="acc-paper" onBlur={()=>saveRef.current()} onPaste={blockTransfer} onDrop={blockTransfer}>
          <PaperViewer assessment={assessment} paper={paper} onReload={loadPaper} {...{questions,answers,selected,onSelect:setSelected,change:setAnswer,disabled:!!phase}} />
        </div>
        <form onPaste={blockTransfer} onDrop={blockTransfer} className="acc-answers" onSubmit={e => { e.preventDefault(); submit(false); }} onBlur={() => saveRef.current()}>
          {warning && <Notice tone="warn">{warning} <button type="button" onClick={() => setWarning('')}>Dismiss</button></Notice>}
          {questions.some(q=>q.prompt) && <button type="button" className="acc-book-toggle" onClick={()=>setBooklet(!booklet)}>{booklet?'Show original alongside':'Answers and questions only'}</button>}
          <div className="acc-qnav" aria-label="Jump to a question">
            {questions.map(q => (
              <a key={q.id} href={`#acc-a-${q.id}`} className={hasWork(answers[q.id]) ? 'acc-done-q' : ''}
                onClick={e => { e.preventDefault(); setSelected(q.id); document.getElementById(`acc-a-${q.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>
                {q.question_number}
              </a>
            ))}
          </div>
          {/\.pdf$/i.test(assessment.paper_name) ? <p>Choose the part on the paper toolbar, then select Type or Draw and tap the page. You can also use the spaces below.</p> : <p>Type each answer in the space matching the part on your paper.</p>}
          {questions.map(q => {
            const {text,items}=unpack(answers[q.id]);
            return <div key={q.id} onFocus={()=>setSelected(q.id)}>
              {items.length>0 && <small>Q{q.question_number} · On page {[...new Set(items.map(a=>a.p))].join(', ')}</small>}
              <AnswerBox question={q} value={text} disabled={!!phase} onChange={v=>setAnswer(q.id,pack(v,items))}/>
            </div>;
          })}
          <div className="acc-answers-end">
            <p className="acc-muted acc-small">Check your answers, then submit. You cannot change them after submitting.</p>
            <button className="primary acc-big" disabled={!!phase}><Send size={18} />Submit my answers</button>
          </div>
        </form>
      </div>
    </div>
  );
}
