import QuestionSource,{useSourcePdf} from './QuestionSource.jsx';
import DevelopmentFeedback from './DevelopmentFeedback.jsx';
import {AssignmentUpload} from './Assignment.jsx';
import {choiceOptions} from './questionParts.js';
import SketchPad,{SketchImage} from './SketchPad.jsx';
import WordPaper from './WordPaper.jsx';
import Paper from './Paper.jsx';
import {hasWork,pack,unpack} from './response.js';
import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, ArrowLeft, CircleCheck, Clock, ExternalLink, FileText, KeyRound, RefreshCw, Save, Send, Timer, TriangleAlert } from 'lucide-react';
import { Link, Notice, TopBar, useCentre } from './AssessmentCentre.jsx';
import { call, formatDateTime, formatTime, learnerToken, savedLearnerToken, legacyLearnerToken, rememberLearner } from './api.js';
import { normaliseCode, typeLabel } from './marking.js';
import { ReturnCredentials } from './LearnerReturn.jsx';
import { parseResultsCode, generatePersonalSecret, tidyPersonalSecret, tidyTeacherResultCode } from './learnerAccess.js';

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
  const [personalSecret,setPersonalSecret]=useState(generatePersonalSecret),[secretConfirmation,setSecretConfirmation]=useState('');
  const [agreed, setAgreed] = useState(false);
  const [remember,setRemember]=useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [returnName,setReturnName]=useState(''),[returnCode,setReturnCode]=useState(''),[teacherCode,setTeacherCode]=useState(''),[returnRemember,setReturnRemember]=useState(false);
  const [returnStatus,setReturnStatus]=useState(null),[returnError,setReturnError]=useState(''),[returnBusy,setReturnBusy]=useState(false);
  const verified=useRef(null),returnRequest=useRef(0);
  function resetReturn(){
    returnRequest.current++;verified.current=null;
    setReturnStatus(null);setReturnError('');setReturnBusy(false);setReturnName('');setReturnCode('');setTeacherCode('');setReturnRemember(false);
  }
  async function find(value = code) {
    setBusy(true); setError(''); setInfo(null);resetReturn();
    try { setInfo(await call('lookup', { query: { code: value } })); }
    catch (e) { setError(e.message); }
    setBusy(false);
  }
  useEffect(() => { if (code.length === 6) find(code); }, []);

  async function start(e) {
    e.preventDefault();
    if (!agreed) { setError('Please tick the box to confirm that you accept the assessment terms.'); return; }
    if(tidyPersonalSecret(secretConfirmation)!==tidyPersonalSecret(personalSecret)){setError('Enter your private secret exactly as shown and keep it somewhere safe.');return;}
    setBusy(true); setError('');
    try {
      const out = await call('join', { method: 'POST', body: { code: info.code, name: name.trim(), agreed: true, personal_secret:secretConfirmation } });
      rememberLearner(out.submission_id, out.token, info.code,remember);
      go(`/assessment-centre/sit/${out.submission_id}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
      if (err.status === 403) find(info.code);
    }
  }

  const a = info?.assessment;
  const open = info?.availability === 'open';
  async function checkReturn(e){
    e?.preventDefault();
    const name=returnName.trim(),secret=returnCode.trim(),releasedCode=tidyTeacherResultCode(teacherCode);
    if(!name||!secret){setReturnError('Enter the same learner name and your private secret.');return;}
    const thisRequest=++returnRequest.current;
    setReturnBusy(true);setReturnError('');
    try{
      const legacy=parseResultsCode(secret);
      const out=await call(releasedCode?'retrieve-results':'recover-learner',{method:'POST',body:{
        access_code:info.code,name,personal_secret:legacy?legacy.s+'.'+legacy.t:secret,...(releasedCode?{results_code:releasedCode}:{})
      }});
      if(thisRequest!==returnRequest.current)return;
      verified.current=out;
      // Results grants only live in the current browser session. An active
      // assessment may still be remembered on a learner's own device.
      if(out.token)rememberLearner(out.submission_id,out.token,out.access_code,!releasedCode&&returnRemember);
      setReturnStatus(out.return_status);
      if(releasedCode&&out.token)go('/assessment-centre/sit/'+out.submission_id);
    }catch(e){
      if(thisRequest!==returnRequest.current)return;
      verified.current=null;setReturnStatus(null);setReturnError(e.status===401?'The details do not match. Check your name, private secret and result code, or ask your teacher.':e.message);
    }finally{if(thisRequest===returnRequest.current)setReturnBusy(false)}
  }
  const RETURN_LABEL={in_progress:'Continue assessment',ready:'View results',awaiting_marking:'Awaiting marking',awaiting_release:'Awaiting release',awaiting_code:'Results released – enter your teacher’s code'};
  return (
    <div className="assess acc acc-join">
      <TopBar><Link to="/assessment-centre">Teachers</Link></TopBar>
      {!info ? (
        <form className="acc-card" onSubmit={e => { e.preventDefault(); find(); }}>
          <div className="acc-card-head"><i className="acc-learner"><KeyRound size={22} /></i><div><h1>Join an assessment</h1></div></div>
          <label>Access code
            <input className="acc-code-input" value={code} onChange={e => setCode(normaliseCode(e.target.value))} placeholder="e.g. K7Q4PX" autoFocus autoCapitalize="characters" autoComplete="off" spellCheck="false" inputMode="text" />
          </label>
          <Notice tone="error">{error}</Notice>
          <button className="primary acc-wide-btn" disabled={busy || code.length !== 6}>{busy ? 'Checking…' : <>Continue <ArrowRight size={16} /></>}</button>
          <Link className="acc-button acc-wide-btn" to="/assessment-centre/return">View my results</Link>
        </form>
      ) : (
        <div className="acc-card">
          <small className="acc-eyebrow">Access code {info.code}</small>
          <h1>{a.title}</h1>
          <AssessmentFacts a={a} />
          {!open && <Notice>{info.availability==='scheduled'?'This assessment opens on '+formatDateTime(a.start_time)+'.':'Assessment closed. Your results remain accessible.'}</Notice>}
          <form className="acc-resume" onSubmit={e=>checkReturn(e)}>
            <h2>Already started or submitted?</h2>
            <label>Same full name you used for this assessment<input required value={returnName} onChange={e=>{setReturnName(e.target.value);setReturnStatus(null);verified.current=null;}} maxLength={120} autoComplete="off"/></label>
            <label>Private secret used at sign-in (or replacement personal code)<input required type="password" value={returnCode} onChange={e=>{setReturnCode(e.target.value);setReturnStatus(null);verified.current=null;}} autoComplete="off" spellCheck="false"/></label>
            <label>Result code supplied by your teacher<input value={teacherCode} onChange={e=>{setTeacherCode(e.target.value);setReturnStatus(null);verified.current=null;}} autoCapitalize="characters" autoComplete="off" spellCheck="false" placeholder="Only needed to view released results"/></label>
            <label className="acc-check"><input type="checkbox" checked={returnRemember} onChange={e=>setReturnRemember(e.target.checked)}/> Remember active assessment access on this personal device (not on a shared college device)</label>
            <button type="submit" className="primary" disabled={returnBusy||!returnName.trim()||!returnCode.trim()}>{returnBusy?'Checking…':teacherCode.trim()?'View released results':'Check status'}</button>
            {returnStatus&&<>
              <h3>{RETURN_LABEL[returnStatus]}</h3>
              {returnStatus==='in_progress'&&verified.current?.token&&<button type="button" className="primary" disabled={returnBusy} onClick={()=>go('/assessment-centre/sit/'+verified.current.submission_id)}>Continue assessment <ArrowRight size={16}/></button>}
              {returnStatus==='awaiting_marking'&&<p>Your submitted work is being marked.</p>}
              {returnStatus==='awaiting_release'&&<p>Your examiner will release results and supply a separate result code.</p>}
              {returnStatus==='awaiting_code'&&<p>Enter the result code your teacher supplies above, then select View released results.</p>}
            </>}
            <Notice tone="error">{returnError}</Notice>
          </form>
          {open&&<form onSubmit={start}>
            <h2>New assessment attempt</h2>
            <label>Your full name
              <input required minLength={2} maxLength={120} autoComplete="name" value={name} onChange={e => setName(e.target.value)} placeholder="First name and surname" />
            </label>
            <label>Your private secret (keep this somewhere safe)<input readOnly value={personalSecret} onFocus={e=>e.target.select()}/></label>
            <button type="button" onClick={()=>{setPersonalSecret(generatePersonalSecret());setSecretConfirmation('');}}>Generate a different secret</button>
            <label>Enter the private secret shown above<input required type="password" autoComplete="new-password" spellCheck="false" value={secretConfirmation} onChange={e=>setSecretConfirmation(e.target.value)}/></label>
            <p>Use the same name and secret when your teacher releases results and supplies a separate result code.</p>
            {a.exam_mode && <Notice>Supervised exam. Paste and drop are disabled. Your teacher can see how often you hide this tab. Tell your teacher about accidental interruptions.</Notice>}
            <div className="acc-terms">
              <h2>Assessment terms</h2>
              <ul>{(a.type==='assignment'?[TERMS[0],'I will follow the brief and submit my own PDF or DOCX. My teacher may use AI to review my work and will approve feedback before release.']:TERMS).map(t => <li key={t}>{t}</li>)}</ul>
              <label className="acc-check"><input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} /> I have read and accept these terms</label>
              <label className="acc-check"><input type="checkbox" checked={remember} onChange={e=>setRemember(e.target.checked)}/> Remember active assessment access on this personal device (leave unticked on shared computers)</label>
            </div>
            <Notice tone="error">{error}</Notice>
            <button type="submit" className="primary acc-big" disabled={busy || name.trim().length < 2 || !agreed||tidyPersonalSecret(secretConfirmation)!==tidyPersonalSecret(personalSecret)}>{busy ? 'Starting…' : <>Start <ArrowRight size={18} /></>}</button>
          </form>}
          <div className="acc-actions"><button type="button" onClick={() => { setInfo(null); setError('');resetReturn(); }}>Use a different code</button></div>
        </div>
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
  if (!assessment.paper_name) return <div className="acc-paper-empty"><FileText size={30} /><p>No question paper uploaded.</p></div>;
  if (!paper) return <div className="acc-paper-empty"><p>Loading the question paper…</p></div>;
  if (paper.error) return <div className="acc-paper-empty"><p>{paper.error}</p><button onClick={onReload}><RefreshCw size={15} />Try again</button></div>;
  const mime = paper.mime || '';
  const ext = String(paper.name || '').split('.').pop().toLowerCase();
  const isPdf = mime === 'application/pdf' || ext === 'pdf';
  if (isPdf) return <Paper url={paper.url} reload={onReload} {...writer}/>;
  const isImage = mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext);
  const office = `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(new URL(paper.url, location.origin).href)}`;
  if(ext==='docx')return <WordPaper url={paper.url} {...writer}/>;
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

function LazyOriginal({active,children}){
  const ref=useRef(null);const [near,setNear]=useState(false),[height,setHeight]=useState(0);
  const visible=active||near;
  useEffect(()=>{const el=ref.current;if(!el)return;if(typeof IntersectionObserver==='undefined'){setNear(true);return;}const observer=new IntersectionObserver(([entry])=>setNear(entry.isIntersecting),{rootMargin:'450px 0px'});observer.observe(el);return()=>observer.disconnect()},[]);
  useEffect(()=>{if(!visible||!ref.current||typeof ResizeObserver==='undefined')return;const observer=new ResizeObserver(([entry])=>{if(entry.contentRect.height>0)setHeight(entry.contentRect.height)});observer.observe(ref.current);return()=>observer.disconnect()},[visible]);
  return <div ref={ref} className="acc-lazy-original" style={!visible?{minHeight:height||120}:undefined}>{visible?children:<span className="acc-muted">Original question material</span>}</div>;
}

function AnswerBox({ question, value, onChange, disabled, original }) {
  const id = `acc-q-${question.id}`;
  const [extraOptions,setExtraOptions]=useState(false);
  const choices=choiceOptions(question.prompt);
  const isMCQ=question.question_type==='mcq';
  const multiple=/\b(?:choose|select|tick|identify)\s+(?:any\s+)?(?:two|three|four|2|3|4|all)\b/i.test(question.prompt||'');
  const prompt=isMCQ&&choices.length?String(question.prompt).split(/\r?\n/).filter(l=>!choices.some(c=>l.trim().match(new RegExp('^'+c.letter+'(?:[.):]|\\s)')))).join('\n'):question.prompt;
  const label = <><label htmlFor={id} className="acc-answer-label" tabIndex={-1}><b>Question {question.question_number}</b><span>{plural(Number(question.marks_available) || 0, 'mark')}</span></label>
    {original}
    {prompt && <p style={{whiteSpace:'pre-wrap', overflowWrap:'anywhere'}}>{prompt}</p>}</>;
  if (isMCQ) {
    const picked=value.toUpperCase().match(/[A-H]/g)||[];
    const options=choices.length?choices:[...(extraOptions||picked.some(l=>'EFGH'.includes(l))?'ABCDEFGH':'ABCD')].map(letter=>({letter,text:''}));
    return <div className="acc-answer" id={`acc-a-${question.id}`}>
      {label}
      <fieldset className="acc-choice-group"><legend>{multiple?'Tick the correct options':'Tick one correct answer'}</legend>
      {options.map(({letter,text})=><label key={letter} className={`acc-choice ${picked.includes(letter)?'acc-choice-selected':''}`}>
        <input type={multiple?'checkbox':'radio'} name={id} value={letter} checked={picked.includes(letter)} disabled={disabled} onChange={()=>{
          const next=multiple?(picked.includes(letter)?picked.filter(l=>l!==letter):[...picked,letter].sort()):[letter];
          onChange(next.join(', '));
        }}/>
        <strong>{letter}</strong>{text&&<span>{text}</span>}
      </label>)}</fieldset>
      {!choices.length&&!extraOptions&&<button type="button" onClick={()=>setExtraOptions(true)}>More options (E–H)</button>}
    </div>;
  }
  const common = { id, value, disabled, onChange: e => onChange(e.target.value), autoComplete: 'off', spellCheck: question.question_type !== 'numerical' };
  return (
    <div className="acc-answer" id={`acc-a-${question.id}`}>
      {label}
      {question.question_type === 'numerical' && <input {...common} maxLength={200} placeholder="Your answer" />}
      {question.question_type === 'short' && <textarea {...common} rows={2} maxLength={20000} placeholder="Your answer" />}
      {question.question_type === 'extended' && <>
        <textarea {...common} rows={9} maxLength={20000} placeholder="Your answer" />
        <span className="acc-muted acc-small">{plural(value.trim() ? value.trim().split(/\s+/).length : 0, 'word')}</span>
      </>}
    </div>
  );
}

function ReleasedPaper({state,token}){
  const {assessment,submission,questions,answers}=state;
  const [original,setOriginal]=useState(null),[work,setWork]=useState(null);
  const [show,setShow]=useState(false),[showWork,setShowWork]=useState(false);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  async function openPaper(){
    if(show){setShow(false);return;}
    setError('');setBusy(true);
    try{setOriginal(await call('paper',{learner:token,query:{s:submission.id}}));setShow(true);}
    catch(e){setError(e.message)}finally{setBusy(false)}
  }
  async function openWork(){
    if(showWork){setShowWork(false);return;}
    setError('');setBusy(true);
    try{setWork(await call('learner-original-work',{learner:token,query:{s:submission.id}}));setShowWork(true);}
    catch(e){setError(e.message)}finally{setBusy(false)}
  }
  // Render files locally, never give a private signed URL to the external Office viewer.
  function render(file,scanned){
    if(!file)return null;
    const ext=(file.name||'').split('.').pop().toLowerCase();
    return <div className="acc-paper" style={{height:'65vh'}}>
      {ext==='pdf'?<Paper url={file.url} questions={scanned?[]:questions} answers={scanned?{}:answers} disabled/>:
        ext==='docx'?<WordPaper url={file.url} questions={questions}/>:
        ['png','jpg','jpeg','webp','gif'].includes(ext)?<div className="acc-paper-image"><img src={file.url} alt={scanned?'Your submitted work':'Original question paper'} style={{maxWidth:'100%'}}/></div>:
        <p>Open this document in a compatible application using the link above.</p>}
    </div>;
  }
  return <section className="acc-card">
    <h2>Question paper and submitted work</h2>
    <div className="acc-actions">
      {assessment.paper_name&&<button type="button" disabled={busy} onClick={openPaper}>{show?'Hide question paper':'View original question paper'}</button>}
      {state.original_work_available&&<button type="button" disabled={busy} onClick={openWork}>{showWork?'Hide submitted work':'View my original submitted work'}</button>}
    </div>
    <Notice tone="error">{error}</Notice>
    {show&&original&&<><p><a href={original.url} target="_blank" rel="noreferrer">Open question paper in new tab</a></p>{render(original,false)}</>}
    {showWork&&work&&<><p><a href={work.url} target="_blank" rel="noreferrer">Open submitted work in new tab</a></p>{render(work,true)}</>}
    {!assessment.paper_name&&!state.original_work_available&&<p className="acc-muted">No original document was uploaded. The questions and your saved answers are available below.</p>}
  </section>;
}
function OwnAnswer({question,value,scanned}){
  const {text,items}=unpack(value);
  const selected=question.question_type==='mcq'?choiceOptions(question.prompt).filter(c=>text.toUpperCase().split(/[^A-H]+/).includes(c.letter)):[];
  const placed=items.filter(a=>!a.s&&a.t?.trim());
  const drawings=items.some(a=>a.d);
  return <div>
    {question.prompt&&<p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{question.prompt}</p>}
    <small className="acc-eyebrow">{scanned?'AI-transcribed response (check your original scan)':'Your answer'}</small>
    <p style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{text||(!placed.length&&!drawings?'No answer recorded.':'')}</p>
    {selected.length>0&&<ul>{selected.map(c=><li key={c.letter}>{c.letter}{c.text?' · '+c.text:''}</li>)}</ul>}
    {placed.map((a,i)=><p key={i}>Page {a.p}: {a.t}</p>)}
    <SketchImage items={items} label="Your saved drawing"/>
    {items.some(a=>!a.s&&a.d)&&<p className="acc-muted">Your on-paper drawing is visible on the original question paper.</p>}
  </div>;
}
function Finished({ state, token, onRefresh, refreshing }) {
  const { assessment, submission, result, results_message, questions } = state;
  const marks = result?.marks || {};
  const learnerFlag = m => (!m ? 'none' : m.flag === 'amber' && !m.reviewed ? 'amber' : m.flag);
  const FLAG_TEXT = { green: 'Correct', red: 'Incorrect', amber: 'Being checked', none: 'Not marked' };
  return (
    <div className="assess acc acc-finished">
      <TopBar />
      <div className="acc-card acc-done">
        <CircleCheck size={44} className="acc-ok" />
        <h1>{state.return_status==='ready'?'Your results are ready':'Your answers have been submitted'}</h1>
        <p><b>{assessment.title}</b></p>
        <p className="acc-muted">Submitted by {submission.student_name} on {formatDateTime(submission.submitted_at)}.</p>
        {submission.status === 'auto_submitted' && <Notice tone="info">The time ran out, so your saved answers were submitted automatically.</Notice>}
        <ReturnCredentials id={submission.id} token={token} hasPersonalSecret={submission.has_personal_secret}/>
      </div>
      {result ? (
        <>
        <div className="acc-card">
          <h2>Your results</h2>
          <div className="acc-summary acc-summary-left">
            <div><b>{fmt(result.total)} / {fmt(result.available)}</b><span>Marks</span></div>
            <div><b>{result.percentage == null ? '–' : `${fmt(result.percentage)}%`}</b><span>Score</span></div>
            <div><b>{result.provisional?'Pending':result.grade||'–'}</b><span>{result.provisional?'Awaiting final grade':'Grade'}</span></div>
          </div>
          {['pending','processing'].includes(submission.auto_mark_status)&&<Notice>AI marking is in progress. Results update automatically as marking finishes.</Notice>}
          {submission.auto_mark_status==='failed'&&<Notice tone="warn">AI marking could not finish. Automatic checks are saved; your teacher can review the remaining answers.</Notice>}
          {result.provisional && <Notice tone="warn">Some of your answers are still being checked by your teacher, so these results may change.</Notice>}
          <div className="acc-table-wrap">
            <table className="acc-table">
              <thead><tr><th>Question</th><th>Mark</th><th>Result</th></tr></thead>
              <tbody>
                {questions.map(q => {
                  const m = marks[q.id];
                  const flag = learnerFlag(m);
                  return (
                    <tr key={q.id}>
                      <td>Q{q.question_number}</td>
                      <td>{m ? `${m.mark == null ? 'Pending' : fmt(m.mark)} / ${fmt(q.marks_available)}` : `– / ${fmt(q.marks_available)}`}</td>
                      <td><span className={`acc-flag acc-flag-${flag}`}><i aria-hidden="true" />{m?.reviewed ? 'Reviewed' : flag === 'green' && Number(m?.mark) < Number(q.marks_available) ? 'Part credit' : FLAG_TEXT[flag] || FLAG_TEXT.none}</span>{m?.note && <div className="acc-small">Feedback: {m.note}</div>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <button type="button" onClick={onRefresh} disabled={refreshing}><RefreshCw size={15}/>{refreshing?'Checking…':'Refresh results and feedback'}</button>
        </div>
        <DevelopmentFeedback summary={result.developmental_feedback} studentName={submission.student_name}/>
        <ReleasedPaper state={state} token={token}/>
        <section className="acc-card">
          <h2>Review your answers and marks</h2>
          {questions.map(q=>{
            const m=marks[q.id], flag=learnerFlag(m);
            return <article className="acc-review" key={q.id}>
              <div className="acc-review-head"><b>Question {q.question_number}</b><span className="acc-score">{m?.mark==null?'Pending':fmt(m.mark)} / {fmt(q.marks_available)}</span><span className={'acc-flag acc-flag-'+flag}>{m?.reviewed?'Reviewed':flag==='green'&&Number(m?.mark)<Number(q.marks_available)?'Part credit':FLAG_TEXT[flag]||FLAG_TEXT.none}</span></div>
              <OwnAnswer question={q} value={state.answers[q.id]} scanned={state.scanned}/>
              {m?.note&&<p><b>Feedback:</b> {m.note}</p>}
            </article>;
          })}
        </section>
        </>
      ) : (
        <div className="acc-card">
          <h2>Results</h2>
          <p>{results_message}</p>
          <Link className="acc-button primary" to="/assessment-centre/return">Enter teacher’s result code</Link>
          <button onClick={onRefresh} disabled={refreshing}><RefreshCw size={15} />{refreshing ? 'Checking…' : 'Refresh status'}</button>
        </div>
      )}
    </div>
  );
}

export function Sit({ id }) {
  const [token,setToken]=useState(()=>learnerToken(id));
  const locallySaved=savedLearnerToken(id),legacySaved=legacyLearnerToken(id);
  const [verificationName,setVerificationName]=useState(''),[verifyBusy,setVerifyBusy]=useState(false);
  const draftKey = `jdAcDraft:${id}`;
  const [state, setState] = useState(null);
  const [error, setError] = useState(token ? '' : 'Enter your personal results code or ask your teacher to replace it.');
  const [answers, setAnswers] = useState({});
  const [saveInfo, setSaveInfo] = useState({ status: 'idle' });
  const [paper, setPaper] = useState(null);
  const [fullPaper,setFullPaper]=useState(false);
  const pdfSource=useSourcePdf(state?.submission.status==='in_progress'&&/\.pdf$/i.test(paper?.name||'')?paper.url:null,state?.questions||[]);
  const [now, setNow] = useState(Date.now());
  const [phase, setPhase] = useState(null); // null | 'manual' | 'auto'
  const [submitError, setSubmitError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [selected,setSelected]=useState('');
  const [openDrawings,setOpenDrawings]=useState({});
  const cardRefs=useRef(new Map());
  const scrollFrame=useRef(0);
  const offset = useRef(0);
  const dirty = useRef(false);
  const saving = useRef(false);
  const saveTask=useRef(null);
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
      const data = await call('sit', { learner:token,query: { s: id } });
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
  const loadPaper = () => call('paper', { learner:token,query: { s: id } }).then(setPaper)
    .catch(e => setPaper({ error: e.status === 404 ? 'The question paper could not be found.' : e.message }));

  useEffect(() => {
    if (!token) return;
    load().then(data => { if (data?.submission.status === 'in_progress' && data.assessment.paper_name) loadPaper(); });
  }, [id,token]);

  async function verifySaved(e){
    e.preventDefault();setVerifyBusy(true);setError('');
    try{
      const stored=locallySaved||legacySaved;
      const out=await call('resume-learner',{method:'POST',body:{s:id,t:stored,name:verificationName.trim(),...(locallySaved?{}:{legacy_active_only:true})}});
      rememberLearner(id,stored,out.access_code,!!locallySaved);setVerificationName('');setToken(stored);
    }catch(e){setError(e.status===401?'The name or personal access does not match. Use your private results code or ask your teacher.':e.message)}
    finally{setVerifyBusy(false)}
  }

  function setAnswer(questionId, value) {
    if (value.length>20000) return setWarning('This answer is full. Shorten the text or undo a drawing.');
    latest.current = { ...latest.current, [questionId]: value };
    setAnswers(latest.current);
    dirty.current = true;
    writeDraft(latest.current);
  }

  function save(){
    if(saveTask.current)return saveTask.current;
    if(!dirty.current||submitting.current)return Promise.resolve();
    const task=saveNow().finally(()=>{if(saveTask.current===task)saveTask.current=null});saveTask.current=task;return task;
  }
  async function saveNow() {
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
    // Never race a stale autosave against the final submission snapshot.
    if(saveTask.current)await saveTask.current;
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

  // Submit when the time runs out, retrying every 15 seconds until the server confirms.
  const timeUpStep = remaining <= 0 ? Math.floor(-remaining / 15_000) : -1;
  useEffect(() => { if (inProgress && timeUpStep >= 0) submitRef.current(true); }, [inProgress, timeUpStep]);

  useEffect(()=>{
    if(!['pending','processing'].includes(state?.submission.auto_mark_status)||state?.submission.status==='in_progress')return;
    let active=true,timer;
    async function poll(){
      if(!active)return;
      const data=await load();
      if(active&&(!data||['pending','processing'].includes(data.submission.auto_mark_status)))timer=setTimeout(poll,3000);
    }
    timer=setTimeout(poll,3000);
    return()=>{active=false;clearTimeout(timer);};
  },[id,state?.submission.status,state?.submission.auto_mark_status]);

  if(!token && (locallySaved||legacySaved))return <div className="assess acc acc-join"><TopBar/>
    <form className="acc-card" onSubmit={verifySaved}><h1>Confirm your learner name</h1>
      <p>For privacy, enter the same name used on this assessment.</p>
      <label>Full name<input value={verificationName} onChange={e=>setVerificationName(e.target.value)} required autoComplete="off" maxLength={120}/></label>
      <Notice tone="error">{error.startsWith('Enter your')?'':error}</Notice>
      <button className="primary" disabled={verifyBusy||!verificationName.trim()}>{verifyBusy?'Checking…':'Continue securely'}</button>
      <Link to="/assessment-centre/return">Use my personal results code instead</Link>
    </form></div>;
  if (error && !state) {
    return (
      <div className="assess acc acc-join">
        <TopBar />
        <div className="acc-card">
          <h1>Assessment</h1>
          <Notice tone="error">{error}</Notice>
          <Link to="/assessment-centre/return" className="acc-button primary">Enter my personal results code</Link>
          <Link to="/assessment-centre/join">Join an assessment</Link>
        </div>
      </div>
    );
  }
  if (!state) return <div className="assess acc"><TopBar /><p className="acc-muted">Loading your assessment…</p></div>;
  if(state.assessment.type==='assignment')return <AssignmentUpload state={state} token={token} paper={paper} refresh={load} apply={apply}/>;
  if (!inProgress) return <Finished state={state} token={token} refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />;

  const { assessment, questions, submission } = state;
  function blockTransfer(event) {
    if (!assessment.exam_mode) return;
    event.preventDefault();
    setWarning('Paste and drag-and-drop are disabled. Type your own answer.');
  }
  const answered = questions.filter(q => hasWork(answers[q.id])).length;
  const activeIndex=Math.max(0,questions.findIndex(q=>q.id===selected));
  const activeQuestion=questions[activeIndex];
  const inlinePdf=!!assessment.paper_name&&/\.pdf$/i.test(assessment.paper_name);
  const inlineWord=!!assessment.paper_name&&/\.docx$/i.test(assessment.paper_name);
  const inlineImage=!!assessment.paper_name&&/\.(png|jpe?g|gif|webp)$/i.test(assessment.paper_name);
  const inline=inlinePdf||inlineWord||inlineImage;
  const showFull=!!assessment.paper_name&&(!inline||fullPaper);
  function navigate(i) {
    const target=questions[i];if(!target)return;
    setSelected(target.id);
    saveRef.current();
    cancelAnimationFrame(scrollFrame.current);
    scrollFrame.current=requestAnimationFrame(()=>{
      const card=cardRefs.current.get(target.id);
      card?.scrollIntoView({block:'start',behavior:'auto'});
      card?.querySelector('.acc-answer-label')?.focus({preventScroll:true});
    });
  }
  function nextFrom(i){if(i<questions.length-1)navigate(i+1);else submit(false);}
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
        <button className="primary" onClick={() => submit(false)} disabled={!!phase}><Send size={16} />{phase ? (assessment.auto_ai_marking?'Submitting and marking…':'Submitting…') : 'Submit'}</button>
      </div>
      {!untimed && remaining <= 300_000 && remaining > 0 && (
        <Notice tone="warn"><TriangleAlert size={15} /> {remaining <= 60_000 ? 'Less than one minute left.' : 'Five minutes left.'} Your answers will be submitted automatically when the time runs out.</Notice>
      )}
      {phase === 'auto' && <Notice tone="info">The time is up. Submitting your answers…</Notice>}
      <Notice tone="error">{submitError || error}</Notice>
      <ReturnCredentials id={submission.id} token={token} hideSignOut hasPersonalSecret={submission.has_personal_secret}/>
      <nav className="acc-exam-nav" aria-label="Question navigation">
        <button type="button" disabled={!!phase||activeIndex===0} onClick={()=>navigate(activeIndex-1)}><ArrowLeft size={17}/>Previous</button>
        <label className="acc-question-select"><span>Question {activeIndex+1} of {questions.length}</span>
          <select aria-label="Go to question" value={activeQuestion?.id||''} onChange={e=>navigate(questions.findIndex(q=>q.id===e.target.value))}>
            {questions.map(q=><option key={q.id} value={q.id}>Q{q.question_number}{hasWork(answers[q.id])?' ✓ Answered':' · Not answered'}</option>)}
          </select>
        </label>
        <button type="button" disabled={!!phase||activeIndex===questions.length-1} onClick={()=>navigate(activeIndex+1)}>Next<ArrowRight size={17}/></button>
      </nav>
      {showFull && <div className="acc-pane-tabs acc-paper-jumps">
        <button type="button" onClick={()=>document.getElementById('acc-original-paper')?.scrollIntoView({block:'start'})}>Original question paper</button>
        <button type="button" onClick={()=>document.getElementById('acc-question-answer')?.scrollIntoView({block:'start'})}>Answer question</button>
      </div>}
      <div className={`acc-sit-panes ${showFull?'acc-with-original':'acc-booklet'}`}>
        {showFull && <div id="acc-original-paper" className="acc-paper" role="region" aria-label="Original question paper" onBlur={()=>saveRef.current()} onPaste={blockTransfer} onDrop={blockTransfer}>
          <PaperViewer assessment={assessment} paper={paper} onReload={loadPaper} {...{questions,answers,selected:activeQuestion?.id,onSelect:qid=>navigate(questions.findIndex(q=>q.id===qid)),change:setAnswer,disabled:!!phase}} />
        </div>}
        <form id="acc-question-answer" onPaste={blockTransfer} onDrop={blockTransfer} className="acc-answers acc-continuous-booklet" onSubmit={e=>{e.preventDefault();}} onBlur={()=>saveRef.current()}>
          {warning&&<Notice tone="warn">{warning}<button type="button" onClick={()=>setWarning('')}>Dismiss</button></Notice>}
          {questions.length>0 ? <>
            {inline&&<button type="button" onClick={()=>{setFullPaper(v=>!v);if(!fullPaper)setTimeout(()=>document.getElementById('acc-original-paper')?.scrollIntoView({block:'start'}),100)}}>{fullPaper?'Close full paper':'Open full paper / write on paper'}</button>}
            {questions.map((question,i)=>{
              const response=unpack(answers[question.id]);const drawOpen=!!openDrawings[question.id];
              const original=paper?.error?<Notice tone="error">{paper.error}<button type="button" onClick={loadPaper}>Reload question paper</button></Notice>:inlinePdf?<LazyOriginal active={question.id===activeQuestion?.id}><QuestionSource pdf={pdfSource} question={question}/></LazyOriginal>:inlineWord&&paper?.url?<LazyOriginal active={question.id===activeQuestion?.id}><div className="acc-inline-word"><WordPaper url={paper.url} questions={questions} selected={question.id}/></div></LazyOriginal>:inlineImage&&paper?.url?<img loading="lazy" className="acc-inline-paper-image" src={paper.url} alt="Original question paper"/>:null;
              return <section key={question.id} ref={el=>{if(el)cardRefs.current.set(question.id,el);else cardRefs.current.delete(question.id)}} className="acc-question-card" aria-label={`Question ${question.question_number}`} tabIndex={-1} onFocusCapture={()=>{setSelected(question.id);}}>
                <AnswerBox question={question} original={original} value={response.text} disabled={!!phase} onChange={v=>setAnswer(question.id,pack(v,response.items))}/>
                {question.question_type!=='mcq'&&<div className="acc-drawing-section">
                  <button type="button" aria-expanded={drawOpen} onClick={()=>setOpenDrawings(v=>({...v,[question.id]:!drawOpen}))}>{drawOpen?'Hide drawing space':'Draw / show working'}</button>
                  {drawOpen?<SketchPad question={question} text={response.text} items={response.items} disabled={!!phase} change={v=>setAnswer(question.id,v)}/>:<SketchImage items={response.items}/>}
                </div>}
                <div className="acc-answers-end">
                  {i>0&&<button type="button" onClick={()=>navigate(i-1)} disabled={!!phase}>Previous question</button>}
                  <button type="button" className="primary" disabled={!!phase} onClick={()=>nextFrom(i)}>{i===questions.length-1?<><Send size={17}/>Submit assessment</>:<>Next question <ArrowRight size={17}/></>}</button>
                </div>
              </section>;
            })}
          </>:<Notice tone="warn">No answer questions were configured. Please tell your teacher before submitting.</Notice>}
        </form>
      </div>
    </div>
  );
}


