import DevelopmentFeedback from './DevelopmentFeedback.jsx';
import ResultsPdfButton from './ResultsPdfButton.jsx';
import AnnotatedWorkButton from './AnnotatedWorkButton.jsx';
import ScannedScriptUpload from './ScannedScriptUpload.jsx';
import {IssueResultsAccess} from './LearnerReturn.jsx';
import {AssignmentResults} from './Assignment.jsx';
import {SketchImage} from './SketchPad.jsx';
import Paper from './Paper.jsx';
import {unpack} from './response.js';
import {newReviewDraft,synchroniseReviewDraft,editReviewDraft,reviewSavePayload,acknowledgeReviewSave} from './reviewDraft.js';
import React, { useEffect, useMemo, useState, useRef, lazy, Suspense } from 'react';
import {
  ArrowLeft, ChevronLeft, ChevronRight, Download, ExternalLink, Lock, LockOpen, Pencil, Printer, QrCode, RefreshCw, Send, TriangleAlert, Users, X,
} from 'lucide-react';
import { call, formatDateTime } from './api.js';
import { Link, Notice, SharePanel, StatusBadge, TopBar, useCentre } from './AssessmentCentre.jsx';
import { markOf, needsReview, releaseLabel, typeLabel, aiMarkDetails, developmentSummary } from './marking.js';

const BatchScannedScripts=lazy(()=>import('./BatchScannedScripts.jsx'));
const FLAG_LABEL = { green: 'Marked', amber: 'Needs review', red: 'No marks' };
export const Flag = ({ value, reviewed }) => (
  <span className={`acc-flag acc-flag-${value || 'none'}`} title={FLAG_LABEL[value] || 'Not marked'}>
    <i aria-hidden="true" />{reviewed && value === 'amber' ? 'Checked' : FLAG_LABEL[value] || 'Not marked'}
  </span>
);
const STATUS = { in_progress: 'In progress', submitted: 'Submitted', auto_submitted: 'Submitted (time up)' };
const fmt = n => (n == null ? '–' : Number.isInteger(Number(n)) ? String(n) : Number(n).toFixed(1));

function AnswerReview({ question, answer, onSaved, scanned=false }) {
  const [unlocked, setUnlocked] = useState(false);
  const [draft,setDraft]=useState(()=>newReviewDraft(answer,scanned));
  const [busy, setBusy] = useState(false);
  const busyRef=useRef(false);
  const [error, setError] = useState('');
  useEffect(()=>{setDraft(previous=>synchroniseReviewDraft(previous,answer,scanned));},[answer?.id,answer?.final_mark,answer?.suggested_mark,answer?.teacher_note,answer?.teacher_reviewed,scanned]);
  useEffect(()=>{setUnlocked(false);setError('');},[answer?.id]);
  const {mark,note,noteDirty,markDirty}=draft;
  if (!answer) return <div className="acc-review acc-muted">No answer recorded yet.</div>;
  const {text,items}=unpack(answer.student_answer);
  const locked = answer.flag_status !== 'amber' && !answer.teacher_reviewed && !unlocked;
  const awaiting = needsReview(answer);
  const ai = aiMarkDetails(answer);
  async function send(decision) {
    const payload=reviewSavePayload(draft,decision,unlocked);
    if(busyRef.current||!payload)return;
    busyRef.current=true;setBusy(true);setError('');
    try {
      const result=await call('mark',{method:'POST',teacher:true,body:{answer_id:answer.id,...payload}});
      setDraft(previous=>acknowledgeReviewSave(previous,result.answer,payload,scanned));
      if(payload.decision)setUnlocked(false);
      // Wait for the authoritative result refresh before permitting another
      // request from this card, so a slow feedback save cannot race a mark save.
      await onSaved(result);
    }catch(e){setError(e.message);}
    finally{busyRef.current=false;setBusy(false);}
  }
  return (
    <div className={`acc-review acc-review-${answer.flag_status}${awaiting ? ' acc-awaiting' : ''}`} aria-busy={busy}>
      <div className="acc-review-head">
        <b>Question {question.question_number}</b>
        <Flag value={answer.flag_status} reviewed={answer.teacher_reviewed} />
        <span className="acc-score">{answer.suggested_mark == null && !answer.teacher_reviewed ? 'Pending' : fmt(markOf(answer))} / {fmt(question.marks_available)}</span>
      </div>
      {question.prompt && <p className="acc-stem">{question.prompt}</p>}
      <div className="acc-review-cols">
        <div><small className="acc-eyebrow">{scanned?'AI-transcribed response':'Learner’s answer'}</small><blockquote>{[text,...items.filter(a=>!a.s).map(a=>'Page '+a.p+': '+(a.d?'Drawing':a.t))].filter(Boolean).filter((t,i,l)=>l.indexOf(t)===i).join('\n') || (!items.some(a=>a.s)&&<i className="acc-muted">{scanned?'No transcription available; check original scan.':'No answer'}</i>)}</blockquote><SketchImage items={items}/></div>
        <div><small className="acc-eyebrow">Mark scheme</small><blockquote className="acc-scheme">{question.expected_answer || <i className="acc-muted">No expected answer entered</i>}</blockquote></div>
      </div>
      {ai ? <div className="acc-card acc-ai-evidence">
        <b>AI marking · {ai.confidence} confidence</b>
        {ai.reason && <p>{ai.reason}</p>}
        <p>{ai.evidence}</p>
        {!!ai.sources?.length&&<details><summary>Online reference sources (not an official scheme)</summary><ul>{ai.sources.filter(url=>typeof url==='string'&&url.startsWith('https://')).map(url=><li key={url}><a href={url} target="_blank" rel="noreferrer">{url}</a></li>)}</ul></details>}
        <p>Feedback · {ai.feedback}</p>
        {ai.strength&&<p><b>Strength:</b> {ai.strength}</p>}
        {ai.improvement&&<p><b>Improve:</b> {ai.improvement}</p>}
        {ai.next_step&&<p><b>Next step:</b> {ai.next_step}</p>}
      </div> : answer.ai_reasoning && <p className="acc-reason">{answer.ai_reasoning}</p>}
      <div className="acc-review-actions no-print">
        {locked ? (
          <>
            <span className="acc-muted"><Lock size={14} /> Marked automatically: {fmt(answer.suggested_mark)} / {fmt(question.marks_available)}</span>
            <button type="button" disabled={busy} onClick={() => setUnlocked(true)}><LockOpen size={15} />Unlock to change</button>
          </>
        ) : (
          <>
            {awaiting && answer.suggested_mark != null && <button type="button" className="primary" disabled={busy} onClick={()=>send('accept')}>Accept suggested mark ({fmt(answer.suggested_mark)})</button>}
            <label className="acc-inline-label">Mark
              <input type="number" min={0} max={question.marks_available} step="0.5" value={mark} disabled={busy} onChange={e=>{const value=e.target.value;setDraft(previous=>editReviewDraft(previous,'mark',value));}} />
              <span>/ {fmt(question.marks_available)}</span>
            </label>
            <button type="button" disabled={busy || mark === ''} onClick={()=>send('set')}>Save mark</button>
            {answer.teacher_reviewed && <button type="button" className="acc-link-btn" disabled={busy} onClick={()=>send('reset')}>Reset to suggested</button>}
          </>
        )}
      </div>
      <label className="acc-note no-print">Feedback for this answer <span className="acc-muted">(optional)</span>
        <textarea rows={1} value={note} disabled={busy} onChange={e=>{const value=e.target.value;setDraft(previous=>editReviewDraft(previous,'note',value));}} maxLength={2000} />
      </label>
      <div className="acc-review-actions no-print">
        <button type="button" disabled={busy||!noteDirty} onClick={()=>send('feedback')}>Save feedback</button>
        {(noteDirty||markDirty)&&<span className="acc-muted" role="status">{noteDirty?'Unsaved feedback. Save feedback separately or save/accept the mark to save both.':'Unsaved mark. Select Save mark to apply it.'}</span>}
      </div>
      {answer.teacher_note && <p className="acc-print-note">Feedback: {answer.teacher_note}</p>}
      <Notice tone="error">{error}</Notice>
    </div>
  );
}

function LearnerReport({ data, submission, onSaved, onClose, onStep, refresh }) {
  const [paper,setPaper]=useState('');
  const [scan,setScan]=useState(null);
  const scanned=typeof submission.work_key==='string'&&submission.work_key.startsWith('assessments/scans/');
  async function viewScan(){
    if(scan){setScan(null);return;}
    try{setScan(await call('scanned-file',{teacher:true,query:{id:data.assessment.id,submission_id:submission.id}}));}
    catch(e){setError(e.message);}
  }
  const [working,setWorking]=useState(false);
  const [error,setError]=useState('');
  const id=data.assessment.id;
  async function suggest(){
    const online=!data.assessment.mark_scheme_name;
    if(!window.confirm(online?'No official scheme is uploaded. Allow the AI to research the teacher-entered question text online, then mark this learner against the cited draft criteria? All marks require teacher review. Student answers are not sent to the web search step.':(scanned?'Send the scanned script, original paper and scheme to OpenAI':'Send the paper, scheme and this learner’s answers to OpenAI') + (data.markingGateway ? ' via Vercel AI Gateway' : '') + ' for marking? Confirm that you have permission. Remove unnecessary identifying information from scanned scripts where possible. Clear marks will be saved automatically; uncertain marks will be flagged amber for review.'+(scanned?' Two independent models will check the marks. Multiple-choice and zero-mark suggestions always require teacher review.':'')+''))return;
    setWorking(true); setError('');
    try {
      // One request per batch. Earlier successful marks remain saved even if a later batch fails.
      for(let batch=0;batch<40;batch++){
        const out=await call('suggest-marks',{method:'POST',teacher:true,body:{id,submission_id:submission.id,consent:true,online_reference:online}});
        await refresh();
        if(!out.remaining)break;
        if(batch===39)throw Error('Marking is not complete. Select Mark with AI to continue.');
      }
    } catch(e){setError(e.message)}
    finally {setWorking(false)}
  }
  const byQuestion = new Map(submission.answers.map(a => [a.question_id, a]));
  const flagged = submission.answers.filter(needsReview).length;
  return (
    <div className="acc-card acc-report">
      <div className="acc-report-head">
        <div>
          <small className="acc-eyebrow">Learner report</small>
          <h2>{submission.student_name}</h2>
          {!!submission.tab_exits && <p>Page hidden {submission.tab_exits} time(s). This browser signal alone does not establish misconduct.</p>}
          <p className="acc-muted">{data.assessment.title}{scanned?' · Handwritten script':''} · {STATUS[submission.status]}{submission.submitted_at ? ` ${formatDateTime(submission.submitted_at)}` : ''}</p>
        </div>
        <div className="acc-summary">
          <div><b>{fmt(submission.total_mark)} / {fmt(data.assessment.total_marks)}</b><span>Marks</span></div>
          <div><b>{submission.percentage == null ? '–' : `${fmt(submission.percentage)}%`}</b><span>Score</span></div>
          <div><b>{['pending','processing'].includes(submission.auto_mark_status)?'Pending':submission.grade || '–'}</b><span>{flagged||['pending','processing','failed'].includes(submission.auto_mark_status)?'Provisional grade':'Grade'}</span></div>
        </div>
      </div>
      <div className="acc-actions no-print">
        <button onClick={() => onStep(-1)}><ChevronLeft size={16} />Previous</button>
        <button onClick={() => onStep(1)}>Next<ChevronRight size={16} /></button>
        <button onClick={() => window.print()}><Printer size={16} />Print report</button>
        <ResultsPdfButton data={data} submission={submission} disabled={working}/>
        {scanned&&<AnnotatedWorkButton data={data} submission={submission} disabled={working}/>}
        <button onClick={onClose}><ArrowLeft size={16}/>Back to student results</button>
      </div>
      <div className="acc-actions no-print">
        {scanned&&<button onClick={viewScan}>{scan?'Hide scanned script':'View scanned script'}</button>}
        {!scanned&&/\.pdf$/i.test(data.assessment.paper_name) && <button onClick={async()=>{
          if(paper)return setPaper('');
          try {setPaper((await call('file',{teacher:true,query:{id}})).url)} catch(e){setError(e.message)}
        }}>{paper?'Hide':'View'} annotated paper</button>}
        {submission.status!=='in_progress' &&
          (data.markingKeyConfigured && (data.assessment.mark_scheme_name||!data.markingGateway) ?
          <button disabled={working} onClick={suggest}>{working?'Checking against scheme…':data.assessment.mark_scheme_name?'Mark with AI using uploaded scheme':'Mark using online references (review required)'}</button> :
          <Notice tone="warn">AI marking needs a configured provider and either an uploaded mark scheme or direct online reference support. You can still mark manually.</Notice>)}
      </div>
      <IssueResultsAccess assessmentId={id} submission={submission}/>
      <Notice tone="error">{error}</Notice>
      {submission.auto_mark_status==='failed'&&<Notice tone="warn">AI marking was interrupted. Select Mark with AI to continue from the saved marks.</Notice>}
      {scan&&<section className="acc-card">
        <h3>Original scanned script</h3>
        <a href={scan.url} target="_blank" rel="noreferrer">Open original in new tab</a>
        {scan.ext==='pdf'?<iframe title="Original scanned script" src={scan.url} style={{width:'100%',height:'65vh',border:0}}/>:<img alt="Original scanned script" src={scan.url} style={{maxWidth:'100%',maxHeight:'75vh',objectFit:'contain'}}/>}
        <Notice tone="info">Compare the original handwriting with the AI transcription and proposed marks.</Notice>
      </section>}
      {paper && <div className="acc-paper" style={{height:'75vh'}}><Paper url={paper} questions={data.questions}
        answers={Object.fromEntries(submission.answers.map(a=>[a.question_id,a.student_answer]))}/></div>}
      {flagged > 0 && <Notice tone="warn"><TriangleAlert size={15} /> {flagged} answer{flagged === 1 ? '' : 's'} flagged amber need{flagged === 1 ? 's' : ''} your decision. {scanned?'The final grade and class analysis exclude this paper until all uncertain marks are reviewed.':'The total includes the suggested marks until you decide.'}</Notice>}
      {submission.status === 'in_progress' && <Notice>This learner has not submitted yet.</Notice>}
      {submission.status!=='in_progress'&&<DevelopmentFeedback summary={developmentSummary(data.questions,submission.answers)} studentName={submission.student_name} teacher/>}
      {submission.status!=='in_progress' && data.questions.map(q => (
        <AnswerReview key={q.id} question={q} answer={byQuestion.get(q.id)} onSaved={onSaved} scanned={scanned}/>
      ))}
    </div>
  );
}

function toCsv(data) {
  const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['Name', 'Status', 'Submitted', 'Total', 'Available', 'Percentage', 'Grade', 'Grade status', 'AI marking status', 'Awaiting review', ...data.questions.map(q => `Q${q.question_number}`)];
  const rows = data.submissions.map(s => {
    const by = new Map(s.answers.map(a => [a.question_id, a]));
    return [s.student_name, STATUS[s.status], s.submitted_at ? new Date(s.submitted_at).toLocaleString('en-GB') : '', s.total_mark, data.assessment.total_marks, s.percentage, s.grade, s.status==='in_progress'?'Not submitted':s.flagged_count||['pending','processing','failed'].includes(s.auto_mark_status)?'Provisional':'Assessment grade', s.auto_mark_status||'', s.flagged_count,
      ...data.questions.map(q => {const answer=by.get(q.id);return answer&&(answer.teacher_reviewed||answer.suggested_mark!=null)&&!(s.work_key?.startsWith('assessments/scans/')&&needsReview(answer))?markOf(answer):'';})];
  });
  return [head, ...rows].map(r => r.map(esc).join(',')).join('\r\n');
}

export default function Results({ id }) {
  const { go } = useCentre();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState(null);
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [bulkMarking,setBulkMarking]=useState('');
  const [batchBusy,setBatchBusy]=useState(false);
  const unmarked=(data?.submissions||[]).filter(s=>s.status!=='in_progress'&&s.answers.some(a=>!a.teacher_reviewed&&!aiMarkDetails(a)));
  async function markClass(){
    const containsScans=unmarked.some(s=>s.work_key?.startsWith('assessments/scans/'));
    if(!window.confirm('Mark '+unmarked.length+' submitted paper(s) with the uploaded scheme? Confirm you have permission to process these learner answers.'+(containsScans?' Scanned papers may contain identifying information; remove unnecessary details where possible.':' Learner names are not sent separately.')))return;
    setError('');
    let errors=0;
    for(let i=0;i<unmarked.length;i++){
      setBulkMarking('Marking paper '+(i+1)+' of '+unmarked.length+'…');
      try{
        for(let batch=0;batch<40;batch++){
          const out=await call('suggest-marks',{method:'POST',teacher:true,body:{id,submission_id:unmarked[i].id,consent:true}});
          if(!out.remaining)break;
          if(batch===39)throw Error('Incomplete marking');
        }
      }catch(e){errors++;}
      await load();
    }
    setBulkMarking('');
    if(errors)setError(errors+' paper(s) could not be completed. Previously saved marks are retained. Select Mark submitted papers again to resume.');
  }
  const refreshSequence=useRef(0);
  const load=()=>{
    const requested=++refreshSequence.current;
    return call('results',{teacher:true,query:{id}}).then(d=>{if(requested===refreshSequence.current){setData(d);setError('');}}).catch(e=>{if(requested===refreshSequence.current)setError(e.message);});
  };
  useEffect(() => { load(); }, [id]);

  const submissions = useMemo(() => (data?.submissions || []).filter(s => !onlyFlagged || s.flagged_count > 0), [data, onlyFlagged]);
  const current = data?.submissions.find(s => s.id === selected);

  function saved({ answer, submission }) {
    setData(d => ({
      ...d,
      submissions: d.submissions.map(s => (s.id !== submission.id ? s : { ...s, ...submission, answers: s.answers.map(a => (a.id === answer.id ? answer : a)) })),
    }));
    return load();
  }
  const step = dir => {
    const list = data.submissions;
    const i = list.findIndex(s => s.id === selected);
    setSelected(list[(i + dir + list.length) % list.length].id);
    scrollTo({ top: document.querySelector('.acc-report')?.offsetTop - 12 || 0 });
  };
  async function openFile(kind) {
    const tab = window.open('', '_blank');
    try { const { url } = await call('file', { teacher: true, query: { id, kind } }); tab.location = url; }
    catch (e) { tab?.close(); setError(e.message); }
  }
  async function release(released) {
    try { await call('release', { method: 'POST', teacher: true, body: { id, released } }); load(); } catch (e) { setError(e.message); }
  }
  function download() {
    const blob = new Blob(['\ufeff' + toCsv(data)], { type: 'text/csv;charset=utf-8' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${data.assessment.title.replace(/[^\w-]+/g, '_')}_results.csv` });
    a.click();
    URL.revokeObjectURL(a.href);
  }

  if (!data) return <div className="assess acc"><TopBar /><Link to="/assessment-centre" className="acc-back"><ArrowLeft size={16} />My Assessments</Link><Notice tone="error">{error}</Notice>{!error && <p className="acc-muted">Loading results…</p>}</div>;
  const { assessment: a, stats } = data;
  if(a.type==='assignment')return <AssignmentResults data={data} refresh={load} openFile={openFile} select={setSelected} current={current} error={error}/>;
  const releasedNow = a.results_release === 'immediately' || (a.results_release === 'after_deadline' && a.availability === 'closed') || a.results_released;

  if(current)return <div className="assess acc acc-results acc-printing-report">
    <TopBar/><LearnerReport key={current.id} data={data} submission={current} onSaved={saved} refresh={load} onClose={()=>{setSelected(null);scrollTo(0,0)}} onStep={step}/>
  </div>;
  return (
    <div className="assess acc acc-results">
      <TopBar/>
      <Link to="/assessment-centre" className="acc-back"><ArrowLeft size={16}/>My assessments</Link>
      <div className="acc-card">
        <h1>{a.title}</h1>
        <p className="acc-muted">{stats.submitted} submitted · {data.submissions.length} students · {fmt(a.total_marks)} marks{stats.pending_scans>0?' · '+stats.pending_scans+' scanned paper(s) awaiting final marks':''}</p>
        <div className="acc-actions"><button onClick={load} disabled={!!bulkMarking}><RefreshCw size={15}/>Refresh</button><button onClick={download} disabled={!data.submissions.length}><Download size={15}/>Download results</button>
          <ResultsPdfButton data={data} disabled={!data.submissions.length||!!bulkMarking||batchBusy}/>
          {data.markingKeyConfigured&&a.mark_scheme_url&&unmarked.length>0&&<button className="primary" disabled={!!bulkMarking||batchBusy} onClick={markClass}>{bulkMarking||'Mark submitted papers ('+unmarked.length+')'}</button>}
          {a.results_release!=='immediately'&&(a.results_released?<button onClick={()=>release(false)}>Withdraw results</button>:<button className="primary" onClick={()=>release(true)}><Send size={15}/>Release results</button>)}
        </div>
        <details className="acc-extra-actions"><summary>Assessment settings</summary><div className="acc-actions">
          <button onClick={()=>setSharing(true)}><QrCode size={15}/>{a.access_code}</button>
          {a.paper_url&&<button onClick={()=>openFile('paper')}>Question paper</button>}
          {a.mark_scheme_url&&<button onClick={()=>openFile('mark_scheme')}>Mark scheme</button>}
          <button onClick={()=>go(`/assessment-centre/edit/${id}`)}><Pencil size={15}/>Edit assessment</button>
        </div></details>
      </div>
      <Notice tone="error">{error}</Notice>
      <ScannedScriptUpload assessment={a} refresh={load} disabled={!!bulkMarking||batchBusy} markingAvailable={data.markingKeyConfigured} onSelect={setSelected}/>
      <Suspense fallback={<p className="acc-muted">Loading QR paper batch tools…</p>}><BatchScannedScripts assessment={a} submissions={data.submissions} refresh={load} disabled={!!bulkMarking} markingAvailable={data.markingKeyConfigured} onBusyChange={setBatchBusy}/></Suspense>
      <div className="acc-card">
        <div className="acc-line"><h2>Student results</h2><label className="acc-check"><input type="checkbox" checked={onlyFlagged} onChange={e=>setOnlyFlagged(e.target.checked)}/>Needs review only</label></div>
        {!submissions.length?<p className="acc-muted">{onlyFlagged?'No students awaiting review.':'No students have joined yet.'}</p>:
          <div className="acc-student-list">{submissions.map(s=><div className="acc-student-row" key={s.id}>
            <div><strong>{s.student_name}</strong>{s.work_key?.startsWith('assessments/scans/')&&<small>Scanned paper</small>}{s.status==='in_progress'?<small>In progress</small>:s.flagged_count>0?<small className="acc-flag-note"><TriangleAlert size={13}/>{s.flagged_count} to review · provisional</small>:null}</div>
            <div className="acc-student-score"><strong>{s.status==='in_progress'?'—':`${fmt(s.total_mark)} / ${fmt(a.total_marks)}`}</strong>{s.status!=='in_progress'&&<small>{s.percentage==null?'Score pending':fmt(s.percentage)+'%'} · {['pending','processing'].includes(s.auto_mark_status)?'Marking in progress':(s.grade?'Grade '+s.grade+(s.flagged_count||s.auto_mark_status==='failed'?' (provisional)':''):'Grade pending')}</small>}</div>
            <button disabled={!!bulkMarking||batchBusy} onClick={()=>{setSelected(s.id);scrollTo(0,0)}}>Detailed results</button>
          </div>)}</div>}
      </div>
      {sharing&&<div className="acc-modal" onClick={e=>e.target===e.currentTarget&&setSharing(false)}><div className="acc-modal-body"><h2>{a.title}</h2><SharePanel assessment={a} onClose={()=>setSharing(false)}/></div></div>}
    </div>
  );
}


