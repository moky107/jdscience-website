import { BrandImage } from '../SiteBrand.jsx';
import QuestionSource,{useSourcePdf} from './QuestionSource.jsx';
import DevelopmentFeedback from './DevelopmentFeedback.jsx';
import QuestionFeedback from './QuestionFeedback.jsx';
import {AssignmentUpload} from './Assignment.jsx';
import {choiceOptions} from './questionParts.js';
import SketchPad,{SketchImage} from './SketchPad.jsx';
import WordPaper from './WordPaper.jsx';
import Paper from './Paper.jsx';
import {hasWork,pack,unpack} from './response.js';
import {pendingAnswers,mergePending,applyAcknowledgement,answerBatches,learnerDraftStorage,recoveryFile} from './learnerDraft.js';
import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, ArrowLeft, CircleCheck, Clock, ExternalLink, FileText, KeyRound, RefreshCw, Save, Send, Timer, TriangleAlert } from 'lucide-react';
import { Link, Notice, TopBar, useCentre } from './AssessmentCentre.jsx';
import { call, formatDateTime, formatTime, learnerToken, savedLearnerToken, legacyLearnerToken, rememberLearner, forgetLearner } from './api.js';
import { normaliseCode, typeLabel } from './marking.js';
import { ReturnCredentials } from './LearnerReturn.jsx';
import { parseResultsCode, LEARNER_PASSWORD_MIN, learnerStartError, isResultGrant } from './learnerAccess.js';

const fmt = n => (n == null ? '–' : Number.isInteger(Number(n)) ? String(n) : Number(n).toFixed(1));
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const SAVE_EVERY_MS = 5_000;
const SAVE_DEBOUNCE_MS = 1_200;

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
  const [surname,setSurname]=useState(''),[givenName,setGivenName]=useState(''),[identifier,setIdentifier]=useState('');
  const [password,setPassword]=useState(''),[passwordConfirmation,setPasswordConfirmation]=useState(''),[showPassword,setShowPassword]=useState(false);
  const [agreed, setAgreed] = useState(false),[strictAck,setStrictAck]=useState(false);
  const [remember,setRemember]=useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [returnName,setReturnName]=useState(''),[returnCode,setReturnCode]=useState(''),[returnRemember,setReturnRemember]=useState(false);
  const [returnStatus,setReturnStatus]=useState(null),[returnError,setReturnError]=useState(''),[returnBusy,setReturnBusy]=useState(false);
  const verified=useRef(null),returnRequest=useRef(0);
  function resetReturn(){
    returnRequest.current++;verified.current=null;
    setReturnStatus(null);setReturnError('');setReturnBusy(false);setReturnName('');setReturnCode('');setReturnRemember(false);
  }
  async function find(value = code) {
    setBusy(true); setError(''); setInfo(null);setStrictAck(false);setIdentifier('');resetReturn();
    try { setInfo(await call('lookup', { query: { code: value } })); }
    catch (e) { setError(e.message); }
    setBusy(false);
  }
  useEffect(() => { if (code.length === 6) find(code); }, []);

  async function start(e) {
    e.preventDefault();
    if(busy||!open)return;
    if(startProblem){document.getElementById('acc-start-problem')?.focus();return;}
    setBusy(true); setError('');
    try {
      const out = await call('join', { method: 'POST', body: {code:info.code,surname:surname.trim(),given_name:givenName.trim(),...(info.assessment.audience_mode==='identifiers'?{identifier:identifier.trim()}:{}),agreed:true,strict_ack:strictAck,password} });
      rememberLearner(out.submission_id, out.token, info.code,remember);
      go(`/assessment-centre/sit/${out.submission_id}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
      // Keep the server's explanation visible, including a closed assessment.
    }
  }

  const a = info?.assessment;
  const open = info?.availability === 'open';
  const startProblem=learnerStartError({surname,givenName,identifier,audienceMode:a?.audience_mode,password,passwordConfirmation,agreed,strictExam:a?.strict_exam_mode,strictAck});
  async function checkReturn(e){
    e?.preventDefault();
    const name=returnName.trim(),secret=returnCode;
    if(!name||!secret.trim()){setReturnError('Enter your surname (full name for older assessments) and private password.');return;}
    const thisRequest=++returnRequest.current;
    setReturnBusy(true);setReturnError('');
    try{
      const legacy=parseResultsCode(secret);
      const out=await call('recover-learner',{method:'POST',body:{access_code:info.code,name,personal_secret:legacy?legacy.s+'.'+legacy.t:secret}});
      if(thisRequest!==returnRequest.current)return;
      verified.current=out;
      // Results grants only live in the current browser session. An active
      // assessment may still be remembered on a learner's own device.
      if(out.token)rememberLearner(out.submission_id,out.token,out.access_code,out.return_status==='in_progress'&&returnRemember);
      setReturnStatus(out.return_status);
      if(out.return_status==='ready'&&out.token)go('/assessment-centre/sit/'+out.submission_id);
    }catch(e){
      if(thisRequest!==returnRequest.current)return;
      verified.current=null;setReturnStatus(null);setReturnError(e.status===401?'The details do not match. Check your surname or original name and private password, or ask your teacher.':e.message);
    }finally{if(thisRequest===returnRequest.current)setReturnBusy(false)}
  }
  const RETURN_LABEL={in_progress:'Continue assessment',ready:'View results',awaiting_marking:'Awaiting marking',awaiting_release:'Awaiting release',awaiting_code:'Results released – sign in to view',integrity_locked:'Assessment locked'};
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
            <label>Surname (or full name for older assessments)<input required disabled={returnBusy} value={returnName} onChange={e=>{setReturnName(e.target.value);setReturnStatus(null);verified.current=null;}} maxLength={120} autoComplete="off"/></label>
            <label>Private password (or previously issued private secret)<input required disabled={returnBusy} type="password" value={returnCode} onChange={e=>{setReturnCode(e.target.value);setReturnStatus(null);verified.current=null;}} autoComplete="off" spellCheck="false"/></label>
            <label className="acc-check"><input type="checkbox" checked={returnRemember} onChange={e=>setReturnRemember(e.target.checked)}/> Remember active assessment access on this personal device (not on a shared college device)</label>
            <button type="submit" className="primary" disabled={returnBusy||!returnName.trim()||!returnCode.trim()}>{returnBusy?'Checking…':'Continue / view results'}</button>
            {returnStatus&&<>
              <h3>{RETURN_LABEL[returnStatus]}</h3>
              {returnStatus==='in_progress'&&verified.current?.token&&<button type="button" className="primary" disabled={returnBusy} onClick={()=>go('/assessment-centre/sit/'+verified.current.submission_id)}>Continue assessment <ArrowRight size={16}/></button>}
              {returnStatus==='integrity_locked'&&<p>Your assessment was locked. Speak to your examiner before continuing.</p>}
              {returnStatus==='awaiting_marking'&&<p>Your submitted work is being marked.</p>}
              {returnStatus==='awaiting_release'&&<p>Your examiner will release your results. Return here with the same sign-in details.</p>}
              {returnStatus==='awaiting_code'&&<p>Sign in with the same name and private password to view your results.</p>}
            </>}
            <Notice tone="error">{returnError}</Notice>
          </form>
          {open&&<form noValidate onSubmit={start} onChangeCapture={()=>{if(error)setError('');}}>
            <h2>New assessment attempt</h2>
            <label>Surname<input required maxLength={100} autoComplete="family-name" value={surname} onChange={e=>setSurname(e.target.value)}/></label>
            <label>First name {a.audience_mode==='names'?'':'(optional)'}<input required={a.audience_mode==='names'} maxLength={100} autoComplete="given-name" value={givenName} onChange={e=>setGivenName(e.target.value)}/></label>
            {a.audience_mode==='identifiers'&&<label>Student ID / identifier<input required maxLength={120} value={identifier} autoComplete="off" onChange={e=>setIdentifier(e.target.value)}/></label>}
            <label>Choose a private password<input required minLength={LEARNER_PASSWORD_MIN} maxLength={128} type={showPassword?'text':'password'} autoComplete="new-password" spellCheck="false" value={password} onChange={e=>setPassword(e.target.value)}/></label>
            <p className="acc-muted acc-small">At least {LEARNER_PASSWORD_MIN} characters. Ordinary words are fine; no uppercase letters, numbers or symbols are required. Keep it private for your results.</p>
            <label>Confirm password<input required minLength={LEARNER_PASSWORD_MIN} maxLength={128} type={showPassword?'text':'password'} autoComplete="new-password" spellCheck="false" value={passwordConfirmation} onChange={e=>setPasswordConfirmation(e.target.value)}/></label>
            <label className="acc-check"><input type="checkbox" checked={showPassword} onChange={e=>setShowPassword(e.target.checked)}/> Show passwords</label>
            <p>Use this surname and password with your original assessment code to check your results.</p>
            {a.strict_exam_mode ? <div className="acc-strict-warning" role="alert"><b>STRICT EXAM WARNING</b><p>Do not leave this assessment, switch tabs or browsers, paste answers, or search Google, ChatGPT or other websites. If the system detects that you leave the assessment or exit full screen, your attempt will be locked. Your saved answers are retained for examiner review. Only the examiner can authorise you to resume.</p><label className="acc-check"><input type="checkbox" checked={strictAck} onChange={e=>setStrictAck(e.target.checked)}/>I have read and understand the strict exam warning.</label></div> : a.type==='exam' ? <div className="acc-strict-warning" role="alert"><b>EXAM WARNING</b><p>Complete this exam independently. Do not use Google, AI or other websites unless your examiner permits them.{a.exam_mode?' Leaving the assessment tab is recorded. Pasting and dragging answers are restricted.':''}</p></div> : a.exam_mode && <Notice>Supervised assessment. Paste and drop are disabled. Leaving the tab is recorded.</Notice>}
            <div className="acc-terms">
              <h2>Assessment terms</h2>
              <ul>{(a.type==='assignment'?[TERMS[0],'I will follow the brief and submit my own PDF or DOCX. My teacher may use AI to review my work and will approve feedback before release.']:TERMS).map(t => <li key={t}>{t}</li>)}</ul>
              <label className="acc-check"><input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} /> I have read and accept these terms</label>
              <label className="acc-check"><input type="checkbox" checked={remember} onChange={e=>setRemember(e.target.checked)}/> Remember active assessment access on this personal device (leave unticked on shared computers)</label>
            </div>
            <Notice tone="error">{error}</Notice>
            {startProblem&&<div id="acc-start-problem" className="acc-notice acc-error" role="status" aria-live="polite" tabIndex={-1}>{startProblem}</div>}
            <button type="submit" className="primary acc-big" disabled={busy} aria-describedby={startProblem?'acc-start-problem':undefined}>{busy ? 'Starting…' : <>Start assessment <ArrowRight size={18} /></>}</button>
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

const isTransferInput=value=>['insertFromPaste','insertFromPasteAsQuotation','insertFromDrop','insertFromYank'].includes(value);
function AnswerBox({ question, value, onChange, disabled, original, onBlockedTransfer }) {
  const id = `acc-q-${question.id}`;
  const [extraOptions,setExtraOptions]=useState(false);
  const choices=choiceOptions(question.prompt);
  const isMCQ=question.question_type==='mcq';
  const multiple=/\b(?:choose|select|tick|identify)\s+(?:any\s+)?(?:two|three|four|2|3|4|all)\b/i.test(question.prompt||'');
  const prompt=isMCQ&&choices.length?String(question.prompt).split(/\r?\n/).filter(l=>!choices.some(c=>{const m=l.trim().match(/^([A-H])(?:[.):]|\s)\s*(\S.*)$/);return m?.[1]===c.letter&&m?.[2]===c.text;})).join('\n'):question.prompt;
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
  const common = { id, value, disabled, onChange: e => {if(onBlockedTransfer&&isTransferInput(e.nativeEvent?.inputType)){e.target.value=value;onBlockedTransfer(e);return;}onChange(e.target.value);}, autoComplete: 'off', spellCheck: question.question_type !== 'numerical' };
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
      {ext==='pdf'?<Paper url={file.url} questions={scanned?[]:questions} answers={scanned?{}:answers} disabled canDownload={!scanned}/>:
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
    {show&&original&&<><p><a href={original.url} target="_blank" rel="noreferrer">Open blank question paper in new tab</a></p>{render(original,false)}</>}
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
                      <td><span className={`acc-flag acc-flag-${flag}`}><i aria-hidden="true" />{m?.reviewed ? 'Reviewed' : flag === 'green' && Number(m?.mark) < Number(q.marks_available) ? 'Part credit' : FLAG_TEXT[flag] || FLAG_TEXT.none}</span>{(m?.guidance?.feedback||m?.note) && <div className="acc-small">Feedback: {m.guidance?.feedback||m.note}</div>}</td>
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
              {m?.guidance?<QuestionFeedback guidance={m.guidance}/>:m?.note&&<p><b>Feedback:</b> {m.note}</p>}
            </article>;
          })}
        </section>
        </>
      ) : (
        <div className="acc-card">
          <h2>Results</h2>
          <p>{results_message}</p>
          <Link className="acc-button primary" to="/assessment-centre/return">View my results</Link>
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
  const [error, setError] = useState(token ? '' : 'Sign in using your original assessment code and private password, or ask your teacher for help.');
  const [answers, setAnswers] = useState({});
  const [saveInfo, setSaveInfo] = useState({ status: 'idle' });
  const [draftSafe,setDraftSafe]=useState(true);
  const [recovery,setRecovery]=useState({});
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
  const acknowledged = useRef({});
  const uncertain=useRef({});
  const savedHidden = useRef(0);
  const closed = useRef(false);
  const saveTimer = useRef(null);
  const saveTask=useRef(null);
  const submitting = useRef(false);
  const hiddenCount = useRef(0),pasteCount=useRef(0),savedPaste=useRef(0),lastPaste=useRef(0),transferSnapshots=useRef(new WeakMap());
  const [warning, setWarning] = useState('');
  const latest = useRef({});
  const strictKey='jdAcIntegrity:'+id;
  const [lockPending,setLockPending]=useState(()=>{try{return sessionStorage.getItem(strictKey)||''}catch{return ''}});
  const lockReason=useRef(lockPending),lockTask=useRef(null),lockedRef=useRef(false),fullscreenWasActive=useRef(false);
  const lockRef=useRef(null);
  const clearLockPending=()=>{lockReason.current='';setLockPending('');try{sessionStorage.removeItem(strictKey)}catch{}};

  const drafts=()=>learnerDraftStorage(localStorage,sessionStorage,draftKey,!!locallySaved);
  const readDraft=()=>{try{return drafts().read();}catch{return {};}};
  const writeDraft=value=>{try{setDraftSafe(drafts().write(value));}catch{setDraftSafe(false);}};
  const pending=()=>pendingAnswers(latest.current,acknowledged.current,uncertain.current);
  function syncDraft(){
    const unsaved=pending();
    dirty.current=Object.keys(unsaved).length>0||hiddenCount.current>savedHidden.current||pasteCount.current>savedPaste.current;
    writeDraft(unsaved);
    return dirty.current;
  }
  function acceptFinal(data){
    // A delayed response may report already-finalised work, not an acknowledgement
    // of this device's last edits. Keep any responses that didn't reach the server.
    const local={...readDraft(),...pending()},server=data.answers||{};
    const unsent=pendingAnswers(local,server);
    setRecovery(unsent);writeDraft(unsent);
    dirty.current=false;uncertain.current={};acknowledged.current=server;latest.current=server;
    setAnswers(server);apply(data);
  }
  function downloadBackup(values){
    if(!Object.keys(values).length)return;
    const file=new Blob([recoveryFile(state?.assessment,state?.submission.student_name,state?.questions,values)],{type:'application/json'});
    const url=URL.createObjectURL(file);
    const a=document.createElement('a');a.href=url;a.download='jdscience-private-unsent-answers.json';a.click();
    setTimeout(()=>URL.revokeObjectURL(url),3000);
  }

  function apply(data) {
    offset.current = Date.parse(data.server_time) - Date.now();
    setNow(Date.now());
    hiddenCount.current = Math.max(hiddenCount.current, data.submission.tab_exits || 0);
    savedHidden.current=data.submission.tab_exits||0;
    pasteCount.current=Math.max(pasteCount.current,data.submission.paste_attempts||0);savedPaste.current=data.submission.paste_attempts||0;
    closed.current=data.submission.status!=='in_progress';
    lockedRef.current=!!data.submission.integrity_locked_at&&data.submission.status==='in_progress';
    if(lockedRef.current||closed.current)clearLockPending();
    setState(data);
  }

  async function load() {
    try {
      const data = await call('sit', { learner:token,query: { s: id } });
      if(data.submission.status==='in_progress'&&data.submission.integrity_locked_at){
        // The server deliberately withholds the paper during a lock. Retain
        // private unsent work instead of clearing it against the empty response.
        const unsent={...readDraft(),...pending()};writeDraft(unsent);setRecovery(unsent);setPaper(null);setAnswers({});apply(data);
      }else if(data.submission.status==='in_progress'){
        const server=data.answers||{},local={...readDraft(),...pending()};
        acknowledged.current=server;uncertain.current={};
        latest.current=mergePending(server,local,new Set(data.questions.map(q=>q.id)));
        setAnswers(latest.current);apply(data);
        const unsaved=syncDraft();
        setSaveInfo({status:unsaved?'pending':data.submission.last_saved_at?'saved':'idle',at:data.submission.last_saved_at});
      }else acceptFinal(data);
      setError('');
      return data;
    } catch (e) {
      if(isResultGrant(token)&&[401,403,404].includes(e.status)){
        // Never leave a previously rendered grade or paper on screen after
        // a teacher withdraws the release or reissues private credentials.
        const unsent=readDraft();forgetLearner(id);if(Object.keys(unsent).length)writeDraft(unsent);setToken(null);setState(null);setPaper(null);setAnswers({});
        setError('This results access has expired or been withdrawn. Sign in again with your original assessment code and private password.');
      }else setError(e.message);
      return null;
    }
  }
  const loadPaper = () => call('paper', { learner:token,query: { s: id } }).then(setPaper)
    .catch(e => setPaper({ error: e.status === 404 ? 'The question paper could not be found.' : e.message }));

  useEffect(() => {
    if (!token) return;
    load().then(data => { if (data?.submission.status === 'in_progress' && data.assessment.paper_name&&!data.submission.integrity_locked_at&&!lockReason.current) loadPaper(); });
  }, [id,token]);

  async function verifySaved(e){
    e.preventDefault();setVerifyBusy(true);setError('');
    try{
      const stored=locallySaved||legacySaved;
      const out=await call('resume-learner',{method:'POST',body:{s:id,t:stored,name:verificationName.trim(),...(locallySaved?{}:{legacy_active_only:true})}});
      rememberLearner(id,stored,out.access_code,!!locallySaved);setVerificationName('');setToken(stored);
    }catch(e){setError(e.status===401?'The name or private sign-in details do not match. Sign in again or ask your teacher.':e.message)}
    finally{setVerifyBusy(false)}
  }

  const deadlineReached=()=>state?.submission.deadline&&Date.now()+offset.current>=Date.parse(state.submission.deadline);
  function setAnswer(questionId,value){
    // Timer throttling in a background tab must not allow late edits.
    if(closed.current||lockedRef.current||lockReason.current||submitting.current||deadlineReached())return;
    if(value.length>20000)return setWarning('This answer is full. Shorten the text or undo a drawing.');
    latest.current={...latest.current,[questionId]:value};
    setAnswers(latest.current);syncDraft();
    setSaveInfo(s=>({...s,status:dirty.current?'pending':'saved'}));
    clearTimeout(saveTimer.current);
    saveTimer.current=setTimeout(()=>saveRef.current(),SAVE_DEBOUNCE_MS);
  }
  async function saveBatch(snapshot){
    const exits=hiddenCount.current,pastes=pasteCount.current;
    // A failed HTTP response doesn't prove the server did not write the batch.
    // Keep its keys pending, including a learner reverting to an older value.
    uncertain.current={...uncertain.current,...snapshot};
    syncDraft();
    const out=await call('save',{method:'POST',body:{s:id,t:token,tab_exits:exits,paste_attempts:pastes,answers:snapshot}});
    if(out.status!=='in_progress'){
      // Compare actual server-saved answers before discarding a recovery draft.
      const data=await load();
      if(!data)throw new Error('Could not confirm the assessment status. Please retry.');
      return false;
    }
    acknowledged.current=applyAcknowledgement(acknowledged.current,snapshot);
    for(const key of Object.keys(snapshot))delete uncertain.current[key];
    savedHidden.current=Math.max(savedHidden.current,exits);savedPaste.current=Math.max(savedPaste.current,pastes);
    const unsaved=syncDraft();
    setSaveInfo({status:unsaved?'pending':'saved',at:out.saved_at});
    return true;
  }
  function save(){
    if(saveTask.current)return saveTask.current;
    if(!dirty.current||submitting.current||closed.current||lockedRef.current||lockReason.current)return Promise.resolve();
    const task=saveNow().finally(()=>{if(saveTask.current===task)saveTask.current=null});saveTask.current=task;return task;
  }
  async function saveNow(){
    // Serialize network writes. An edit made during a request is still pending
    // after the older value is acknowledged.
    setSaveInfo(s=>({...s,status:'saving'}));
    const slow=setTimeout(()=>setSaveInfo(s=>s.status==='saving'?{...s,status:'slow'}:s),8000);
    try{
      const batches=answerBatches(pending());
      for(const snapshot of batches.length?batches:[{}]){
        if(!await saveBatch(snapshot))break;
      }
    }catch(e){
      syncDraft();
      if(e.status===401||e.status===404)setError(e.message);
      setSaveInfo(s=>({...s,status:e.status===0?'offline':'error',message:e.message}));
    }finally{clearTimeout(slow);}
  }
  const saveRef = useRef(save);
  saveRef.current = save;

  async function submit(auto = false) {
    if(submitting.current||closed.current||lockedRef.current||lockReason.current)return;
    auto=auto||!!deadlineReached();
    if (!auto) {
      const blank = state.questions.filter(q => !hasWork(latest.current[q.id])).length;
      const warning = blank ? `You have not answered ${plural(blank, 'question')}. ` : '';
      if (!confirm(`${warning}Submit your answers now? You will not be able to change them afterwards.`)) return;
    }
    submitting.current = true;
    setPhase(auto ? 'auto' : 'manual');
    setSubmitError('');
    clearTimeout(saveTimer.current);
    // Never race a stale autosave against the final submission snapshot.
    const slow=setTimeout(()=>setSubmitError('Still sending your saved answers. Keep this page open; if needed, download a private backup below.'),8000);
    try{
      if(saveTask.current)await saveTask.current;
      if(closed.current)return;
      for(let attempt=0;attempt<(auto?6:1);attempt++){
        try{
          // Finalise only after preceding batches of a large draft have
          // been acknowledged. The server merges partial responses.
          const batches=answerBatches(pending());
          for(const snapshot of batches.slice(0,-1)){
            if(!await saveBatch(snapshot))throw new Error('The assessment has closed.');
          }
          if(closed.current)return;
          const data=await call('submit',{method:'POST',body:{s:id,t:token,tab_exits:hiddenCount.current,paste_attempts:pasteCount.current,answers:batches.at(-1)||{},auto}});
          if(data.submission.status==='in_progress'&&data.submission.integrity_locked_at){await load();return;}
          acceptFinal(data);setSubmitError('');return;
        }catch(e){
          if(closed.current)return;
          syncDraft();
          if(e.status===401||e.status===404){setError(e.message);break;}
          setSubmitError(auto?'The time is up, but some answers may not have reached the server. Keep this page open while we retry. You can download a private backup.':`Your answers could not be submitted: ${e.message} Please try again.`);
          if(auto)await new Promise(r=>setTimeout(r,5000));
        }
      }
    }finally{
      clearTimeout(slow);submitting.current=false;setPhase(null);
      // Don't fetch sit just because a retry failed: that may finalise an
      // overdue assessment before recovering connectivity sends pending work.
    }
  }
  function recordTransfer(event){
    if(!state?.assessment.exam_mode)return;
    event?.preventDefault?.();event?.stopPropagation?.();
    const type=event?.type,nativeType=event?.nativeEvent?.inputType||event?.inputType;
    if(type==='paste'||type==='drop'||isTransferInput(nativeType)){
      const now=Date.now();if(now-lastPaste.current>250){pasteCount.current++;lastPaste.current=now;syncDraft();clearTimeout(saveTimer.current);saveTimer.current=setTimeout(()=>saveRef.current(),SAVE_DEBOUNCE_MS);}
      setWarning('Pasted or dragged answers are not accepted or saved. Type your own answer.');
    }else setWarning('Copying or cutting assessment content is disabled in strict exam mode.');
  }
  const recordTransferRef=useRef(recordTransfer);recordTransferRef.current=recordTransfer;
  const submitRef = useRef(submit);
  submitRef.current = submit;

  function requestIntegrityLock(reason){
    if(!state?.assessment.strict_exam_mode||closed.current||lockedRef.current||submitting.current)return Promise.resolve();
    if(!lockReason.current){lockReason.current=reason;setLockPending(reason);try{sessionStorage.setItem(strictKey,reason)}catch{};syncDraft();}
    if(lockTask.current)return lockTask.current;
    clearTimeout(saveTimer.current);
    const task=(async()=>{
      try{
        if(saveTask.current)await saveTask.current;
        if(closed.current||lockedRef.current)return;
        const batches=answerBatches(pending());
        for(const snapshot of batches.slice(0,-1))if(!await saveBatch(snapshot))return;
        const snapshot=batches.at(-1)||{};
        uncertain.current={...uncertain.current,...snapshot};syncDraft();
        const out=await call('lock-exam',{method:'POST',body:{s:id,t:token,reason:lockReason.current,tab_exits:hiddenCount.current,paste_attempts:pasteCount.current,answers:snapshot}});
        if(out.applied){acknowledged.current=applyAcknowledgement(acknowledged.current,snapshot);for(const key of Object.keys(snapshot))delete uncertain.current[key];syncDraft();}
        await load();
      }catch(e){syncDraft();setSubmitError('Exam locked locally. Waiting for the server to save the incident. Keep this page open or tell your examiner.');}
    })().finally(()=>{if(lockTask.current===task)lockTask.current=null});lockTask.current=task;return task;
  }
  lockRef.current=requestIntegrityLock;

  const inProgress = state?.assessment.type!=='assignment' && state?.submission.status === 'in_progress';
  const deadline = state ? Date.parse(state.submission.deadline) : 0;
  const remaining = deadline - (now + offset.current);

  useEffect(() => {
    if (!inProgress) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const autosave = setInterval(() => saveRef.current(), SAVE_EVERY_MS);
    let blurTimer;
    const strict=!!state.assessment.strict_exam_mode;
    const onHide = () => {
      if (!document.hidden) {wake();return;}
      if(strict){if(!closed.current&&!submitting.current&&!lockedRef.current&&!lockReason.current){hiddenCount.current++;dirty.current=true;lockRef.current('tab-hidden');}return;}
      if (state.assessment.exam_mode) {
        hiddenCount.current++;
        dirty.current = true;
        setWarning('The assessment page was hidden. This count is shared with your teacher.');
      }
      if(deadlineReached())submitRef.current(true);else saveRef.current();
    };
    const wake=()=>{setNow(Date.now());if(strict&&lockReason.current)lockRef.current(lockReason.current);else if(deadlineReached())submitRef.current(true);else saveRef.current();};
    const onBlur=()=>{if(!strict||closed.current||lockedRef.current)return;setWarning('Return to the assessment window. Leaving it may lock the exam.');clearTimeout(blurTimer);blurTimer=setTimeout(()=>{if(!document.hasFocus()&&!closed.current&&!lockedRef.current)lockRef.current('window-unfocused');},5000);};
    const onFocus=()=>{clearTimeout(blurTimer);wake();};
    const onFullscreen=()=>{if(document.fullscreenElement){fullscreenWasActive.current=true;}else if(strict&&fullscreenWasActive.current&&!closed.current&&!submitting.current&&!lockedRef.current){lockRef.current('fullscreen-exit');}};
    const onPageHide=()=>{if(strict&&!closed.current&&!submitting.current&&!lockedRef.current)lockRef.current('tab-hidden');};
    const retry=setInterval(()=>{if(strict&&lockReason.current&&!lockedRef.current)lockRef.current(lockReason.current)},15000);
    // Mobile/desktop input methods may use beforeinput instead of ordinary
    // clipboard events. Prevent transfer before mutation, and reject an input
    // that still arrived with an explicit paste/drop inputType. Never inspect
    // clipboard contents or block ordinary typing/dictation/autocorrect.
    const transferTarget=e=>e.target instanceof Element&&!!e.target.closest('.acc-sit')&&(e.target instanceof HTMLTextAreaElement||e.target instanceof HTMLInputElement||e.target.isContentEditable);
    const beforeInput=e=>{if(!transferTarget(e))return;const field=e.target;if('value' in field)transferSnapshots.current.set(field,field.value);if(isTransferInput(e.inputType))recordTransferRef.current(e);};
    const rejectInput=e=>{if(!transferTarget(e)||!isTransferInput(e.inputType))return;const field=e.target;const prior=transferSnapshots.current.get(field);if('value' in field){if(typeof prior==='string')field.value=prior;else if(field.id?.startsWith('acc-q-'))field.value=unpack(latest.current[field.id.slice(6)]||'').text;}recordTransferRef.current(e);e.stopImmediatePropagation();};
    if(state.assessment.exam_mode){document.addEventListener('beforeinput',beforeInput,true);document.addEventListener('input',rejectInput,true);}
    if(strict&&lockReason.current)lockRef.current(lockReason.current);
    const onLeave = e => { if (dirty.current||saveTask.current||submitting.current) { saveRef.current(); e.preventDefault(); e.returnValue = ''; } };
    const onOnline = wake;
    document.addEventListener('visibilitychange', onHide);
    addEventListener('beforeunload', onLeave);
    addEventListener('online', onOnline);
    addEventListener('pageshow',wake);
    if(strict){addEventListener('blur',onBlur);addEventListener('focus',onFocus);addEventListener('pagehide',onPageHide);document.addEventListener('fullscreenchange',onFullscreen);}
    return () => {
      clearInterval(tick); clearInterval(autosave);clearTimeout(saveTimer.current);
      document.removeEventListener('visibilitychange', onHide);
      removeEventListener('beforeunload', onLeave);
      removeEventListener('online', onOnline);removeEventListener('pageshow',wake);clearTimeout(blurTimer);clearInterval(retry);
      if(state.assessment.exam_mode){document.removeEventListener('beforeinput',beforeInput,true);document.removeEventListener('input',rejectInput,true);}
      if(strict){removeEventListener('blur',onBlur);removeEventListener('focus',onFocus);removeEventListener('pagehide',onPageHide);document.removeEventListener('fullscreenchange',onFullscreen);}
    };
  }, [inProgress]);

  // Submit when the time runs out, retrying every 15 seconds until the server confirms.
  const timeUpStep = remaining <= 0 ? Math.floor(-remaining / 15_000) : -1;
  useEffect(() => { if (inProgress && timeUpStep >= 0){if(lockedRef.current)load();else if(lockReason.current)lockRef.current(lockReason.current);else submitRef.current(true);} }, [inProgress, timeUpStep]);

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
      <label>Surname (or original full name)<input value={verificationName} onChange={e=>setVerificationName(e.target.value)} required autoComplete="off" maxLength={120}/></label>
      <Notice tone="error">{error.startsWith('Enter your')?'':error}</Notice>
      <button className="primary" disabled={verifyBusy||!verificationName.trim()}>{verifyBusy?'Checking…':'Continue securely'}</button>
      <Link to="/assessment-centre/return">View my results</Link>
    </form></div>;
  if (error && !state) {
    return (
      <div className="assess acc acc-join">
        <TopBar />
        <div className="acc-card">
          <h1>Assessment</h1>
          <Notice tone="error">{error}</Notice>
          <Link to="/assessment-centre/return" className="acc-button primary">View my results</Link>
          <Link to="/assessment-centre/join">Join an assessment</Link>
        </div>
      </div>
    );
  }
  if (!state) return <div className="assess acc"><TopBar /><p className="acc-muted">Loading your assessment…</p></div>;
  if(state.assessment.type==='assignment')return <AssignmentUpload state={state} token={token} paper={paper} refresh={load} apply={apply}/>;
  if(inProgress&&state.assessment.strict_exam_mode&&(state.submission.integrity_locked_at||lockPending))return <div className="assess acc"><TopBar/><div className="acc-card"><div className="acc-strict-warning" role="alert"><h1>Assessment locked</h1><p>{state.submission.integrity_locked_at?'Your saved work is retained. The examiner must authorise you to resume.':'Your attempt is locked on this device while the incident is being saved. Keep this page open.'}</p><p>Time remaining: {remainingLabel(Math.max(0,remaining))}</p></div><Notice tone="error">{submitError||error}</Notice><button type="button" className="primary" onClick={async()=>{if(lockReason.current)await lockRef.current(lockReason.current);const data=await load();if(data?.submission.status==='in_progress'&&!data.submission.integrity_locked_at&&!lockReason.current&&data.assessment.paper_name)loadPaper();}}>Check status</button>{Object.keys(readDraft()).length>0&&<button type="button" onClick={()=>downloadBackup(readDraft())}>Download private unsent answers backup</button>}</div></div>;
  if (!inProgress) return <>
    {Object.keys(recovery).length>0&&<div className="assess acc"><div className="acc-card"><Notice tone="warn">Some responses on this device differ from the server's saved script. The assessment is closed, so these cannot change your submitted answers automatically. Download your private backup and speak to your teacher.</Notice><button type="button" onClick={()=>downloadBackup(recovery)}><Save size={15}/>Download unsent answers backup</button></div></div>}
    <Finished state={state} token={token} refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }}/>
  </>;

  const { assessment, questions, submission } = state;
  function blockTransfer(event){if(!assessment.exam_mode)return;const field=event.target;if(field&&'value' in field)transferSnapshots.current.set(field,field.value);recordTransfer(event);}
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
  const locked=!!phase||remaining<=0;
  const saveText = {
    idle: dirty.current ? 'Not saved yet' : 'Answers save automatically',
    pending: 'Unsaved changes',
    saving: 'Saving…',
    slow: 'Still saving…',
    saved: saveInfo.at?`Saved at ${formatTime(saveInfo.at)}`:'No unsaved answers',
    offline: draftSafe?'Offline: unsent answers kept on this device':'Offline: not saved — keep this page open',
    error: 'Not saved: retrying',
  }[saveInfo.status];

  return (
    <div className="assess acc acc-sit" onPasteCapture={assessment.exam_mode?blockTransfer:undefined} onDropCapture={assessment.exam_mode?blockTransfer:undefined} onCopyCapture={assessment.strict_exam_mode?blockTransfer:undefined} onCutCapture={assessment.strict_exam_mode?blockTransfer:undefined}>
      <div className="acc-sit-bar">
        <div className="acc-sit-identity">
          <BrandImage className="jds-exam-logo" />
          <div className="acc-sit-title">
            <b>{assessment.title}</b>
            <span>{submission.student_name} · {answered} of {plural(questions.length, 'question')} answered</span>
          </div>
        </div>
        <div className={`acc-timer${timerTone}`} role="timer" aria-label="Time remaining">
          <Timer size={18} />
          {untimed ? <span>Due {formatDateTime(submission.deadline)}</span> : <><span className="acc-sr">Time remaining </span>{remainingLabel(remaining)}</>}
        </div>
        <span className={`acc-save acc-save-${saveInfo.status}`} aria-live="polite"><Save size={14} />{saveText}</span>
        <button type="button" onClick={()=>saveRef.current()} disabled={locked||!dirty.current||!!saveTask.current}><Save size={16}/>Save answers</button>
        <button className="primary" onClick={() => submit(remaining<=0)} disabled={!!phase}><Send size={16} />{phase ? (assessment.auto_ai_marking?'Submitting and marking…':'Submitting…') : remaining<=0?'Retry submission':'Submit'}</button>
      </div>
      {assessment.strict_exam_mode&&<div className="acc-strict-inline"><b>Strict exam mode</b> Stay on this assessment page.{document.fullscreenEnabled&&!document.fullscreenElement&&<button type="button" onClick={()=>document.documentElement.requestFullscreen?.().catch(()=>setWarning('Full screen is unavailable on this device. Stay on the assessment page.'))}>Full screen</button>}</div>}
      {!untimed && remaining <= 300_000 && remaining > 0 && (
        <Notice tone="warn"><TriangleAlert size={15} /> {remaining <= 60_000 ? 'Less than one minute left.' : 'Five minutes left.'} Your answers will be submitted automatically when the time runs out.</Notice>
      )}
      {remaining<=0&&<Notice tone="info">The time is up. Answers are locked while we send your saved work.</Notice>}
      {!draftSafe&&dirty.current&&<Notice tone="warn">This browser could not keep a local backup. Keep this page open until the server confirms saving.</Notice>}
      {(submitError||saveInfo.status==='offline'||saveInfo.status==='error'||!draftSafe||saveInfo.status==='slow')&&Object.keys(pending()).length>0&&<div className="acc-actions"><button type="button" onClick={()=>downloadBackup(pending())}><Save size={15}/>Download private unsent answers backup</button></div>}
      <Notice tone="error">{submitError || error}</Notice>
      <ReturnCredentials id={submission.id} token={token} hideSignOut hasPersonalSecret={submission.has_personal_secret}/>
      <nav className="acc-exam-nav" aria-label="Question navigation">
        <button type="button" disabled={locked||activeIndex===0} onClick={()=>navigate(activeIndex-1)}><ArrowLeft size={17}/>Previous</button>
        <label className="acc-question-select"><span>Question {activeIndex+1} of {questions.length}</span>
          <select aria-label="Go to question" value={activeQuestion?.id||''} disabled={locked} onChange={e=>navigate(questions.findIndex(q=>q.id===e.target.value))}>
            {questions.map(q=><option key={q.id} value={q.id}>Q{q.question_number}{hasWork(answers[q.id])?' ✓ Answered':' · Not answered'}</option>)}
          </select>
        </label>
        <button type="button" disabled={locked||activeIndex===questions.length-1} onClick={()=>navigate(activeIndex+1)}>Next<ArrowRight size={17}/></button>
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
                <AnswerBox question={question} original={original} value={response.text} disabled={locked} onBlockedTransfer={assessment.exam_mode?recordTransfer:undefined} onChange={v=>setAnswer(question.id,pack(v,response.items))}/>
                {question.question_type!=='mcq'&&<div className="acc-drawing-section">
                  <button type="button" aria-expanded={drawOpen} onClick={()=>setOpenDrawings(v=>({...v,[question.id]:!drawOpen}))}>{drawOpen?'Hide drawing space':'Draw / show working'}</button>
                  {drawOpen?<SketchPad question={question} text={response.text} items={response.items} disabled={locked} change={v=>setAnswer(question.id,v)}/>:<SketchImage items={response.items}/>}
                </div>}
                <div className="acc-answers-end">
                  {i>0&&<button type="button" onClick={()=>navigate(i-1)} disabled={locked}>Previous question</button>}
                  <button type="button" className="primary" disabled={locked} onClick={()=>nextFrom(i)}>{i===questions.length-1?<><Send size={17}/>Submit assessment</>:<>Next question <ArrowRight size={17}/></>}</button>
                </div>
              </section>;
            })}
          </>:<Notice tone="warn">No answer questions were configured. Please tell your teacher before submitting.</Notice>}
        </form>
      </div>
    </div>
  );
}


