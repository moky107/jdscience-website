import {markingSource,markingInProgress,markLearnerBatch} from './bulkMarking.js';
import MarkitUsage from './MarkitUsage.jsx';
import DevelopmentFeedback from './DevelopmentFeedback.jsx';
import QuestionFeedback from './QuestionFeedback.jsx';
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
import { markOf, needsReview, typeLabel, aiMarkDetails, developmentSummary, feedbackNarrative, questionGuidance, teacherPerspective } from './marking.js';
import {markitEntitlement} from './markitUi.js';

const BatchScannedScripts=lazy(()=>import('./BatchScannedScripts.jsx'));
const FLAG_LABEL = { green: 'Marked', amber: 'Needs review', red: 'No marks' };
export const Flag = ({ value, reviewed }) => (
  <span className={`acc-flag acc-flag-${value || 'none'}`} title={FLAG_LABEL[value] || 'Not marked'}>
    <i aria-hidden="true" />{reviewed && value === 'amber' ? 'Checked' : FLAG_LABEL[value] || 'Not marked'}
  </span>
);
const STATUS = { in_progress: 'In progress', submitted: 'Submitted', auto_submitted: 'Submitted (time up)' };
const fmt = n => (n == null ? '–' : Number.isInteger(Number(n)) ? String(n) : Number(n).toFixed(1));

function AnswerReview({ question, answer, onSaved, scanned=false, criterionMode=false }) {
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
  const guidance = questionGuidance(question,answer,{audience:'teacher',scanned});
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
        <b>AI marking · {ai.confidence} confidence{answer.teacher_reviewed&&Number(answer.final_mark)!==Number(answer.suggested_mark)?' (superseded mark suggestion)':''}</b>
        {ai.reason && <p>{teacherPerspective(ai.reason)}</p>}
        <p>{ai.evidence}</p>
        {!!ai.sources?.length&&<details><summary>Online reference sources (not an official scheme)</summary><ul>{ai.sources.filter(url=>typeof url==='string'&&url.startsWith('https://')).map(url=><li key={url}><a href={url} target="_blank" rel="noreferrer">{url}</a></li>)}</ul></details>}
        {!guidance&&<><p><b>Draft feedback for review:</b> {teacherPerspective(ai.feedback)}</p>
        {ai.strength&&<p><b>Suggested strength:</b> {teacherPerspective(ai.strength)}</p>}
        {ai.improvement&&<p><b>Suggested missing criterion:</b> {teacherPerspective(ai.improvement,{action:true})}</p>}
        {ai.next_step&&<p><b>Suggested next step:</b> {teacherPerspective(ai.next_step,{action:true})}</p>}</>}
      </div> : answer.ai_reasoning && <p className="acc-reason">{answer.ai_reasoning}</p>}
      <QuestionFeedback guidance={guidance} criterionMode={criterionMode}/>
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
      <label className="acc-note no-print">Learner-facing feedback for this answer <span className="acc-muted">(optional; this is what the learner receives)</span>
        <textarea rows={1} value={note} disabled={busy} onChange={e=>{const value=e.target.value;setDraft(previous=>editReviewDraft(previous,'note',value));}} maxLength={2000} />
      </label>
      <div className="acc-review-actions no-print">
        <button type="button" disabled={busy||!noteDirty} onClick={()=>send('feedback')}>Save feedback</button>
        {(noteDirty||markDirty)&&<span className="acc-muted" role="status">{noteDirty?'Unsaved feedback. Save feedback separately or save/accept the mark to save both.':'Unsaved mark. Select Save mark to apply it.'}</span>}
      </div>
      {answer.teacher_note && <p className="acc-print-note">Saved learner-facing comment: {teacherPerspective(answer.teacher_note)}</p>}
      <Notice tone="error">{error}</Notice>
    </div>
  );
}

function MarkitCriteria({assessment}){
  const m=assessment.markit_metadata||{};
  return <details className="acc-card"><summary><b>Marking criteria</b></summary>
    <p>{m.source_mode==='online'?'Reviewed online reference criteria (not assumed to be an official marking scheme).':m.source_mode==='uploaded'?'Uploaded marking scheme and reviewed question criteria.':'Teacher-provided criteria.'}</p>
    {m.task_context&&<p style={{whiteSpace:'pre-wrap'}}>{m.task_context}</p>}
    {m.criteria_text&&<details><summary>Overall marking guidance</summary><p style={{whiteSpace:'pre-wrap'}}>{m.criteria_text}</p></details>}
    {Array.isArray(m.sources)&&m.sources.length>0&&<details><summary>Reference sources</summary><ul>{m.sources.map((source,i)=>{const url=typeof source==='string'?source:source?.url;return <li key={i}>{typeof url==='string'&&url.startsWith('https://')?<a href={url} target="_blank" rel="noreferrer">{source.title||url}</a>:'Reference'}</li>})}</ul></details>}
    <p className="acc-muted">{m.grade_mode==='criteria'?'Criterion-based outcome':'Marks-based outcome'}</p>
  </details>;
}
function MarkitGrade({data,submission,refresh}){
  const m=data.assessment.markit_metadata||{};
  const confirmed=data.questions.every(q=>submission.answers.some(a=>a.question_id===q.id&&a.teacher_reviewed&&a.final_mark!=null));
  const gradeBasis=data.markitGradeBasis;
  const automatic=m.grade_mode==='marks'&&((['verified','teacher'].includes(gradeBasis?.status)&&gradeBasis.thresholds?.length)||(Array.isArray(data.assessment.grade_boundaries)&&data.assessment.grade_boundaries.length>0));
  const [grade,setGrade]=useState(submission.grade||''),[saving,setSaving]=useState(false),[error,setError]=useState('');
  useEffect(()=>setGrade(submission.grade||''),[submission.id,submission.grade]);
  async function save(){
    if(!confirmed||!grade.trim())return;
    if(!confirm('Record the teacher-approved final grade for '+submission.student_name+'? This is the outcome you have checked against the applicable criteria or grade boundaries.'))return;
    setSaving(true);setError('');
    try{await call('markit-grade',{method:'POST',teacher:true,body:{id:data.assessment.id,submission_id:submission.id,grade:grade.trim(),confirm:true}});await refresh();}
    catch(e){setError(e.message)}finally{setSaving(false)}
  }
  return <section className="acc-card no-print"><h3>Teacher-approved grade</h3>
    {!confirmed?<p className="acc-muted">Final grade pending mark review.</p>:automatic?<p>Grade calculated from approved boundaries. {gradeBasis?.label&&<>{gradeBasis.label}. {gradeBasis.source_url&&<a href={gradeBasis.source_url} target="_blank" rel="noreferrer">{gradeBasis.source_label||'Grade boundary source'}</a>}</>}</p>:<>
      <label>Final grade or outcome<input maxLength={30} value={grade} onChange={e=>setGrade(e.target.value)} placeholder="e.g. Merit, Pass, Grade 6" disabled={saving}/></label>
      <button type="button" className="primary" disabled={saving||!grade.trim()} onClick={save}>{saving?'Saving…':'Record teacher-approved grade'}</button>
    </>}<Notice tone="error">{error}</Notice>
  </section>;
}
function markitAllowance(data){return markitEntitlement(data?.markitEntitlement||data?.markit_entitlement||data?.entitlement);}
function canMarkitAi(data,submission){
  const allowance=markitAllowance(data);
  return !!allowance&&(allowance.plan==='premium'||allowance.remaining==null||allowance.remaining>0||['used','reserved'].includes(submission.markit_usage)||submission.answers.some(aiMarkDetails));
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
  const [initialInterrupted,setInitialInterrupted]=useState(new URLSearchParams(location.search).get('marking')==='interrupted');
  const id=data.assessment.id;
  const markit=data.assessment.workflow==='markit',criterionMode=markit&&data.assessment.markit_metadata?.grade_mode==='criteria';
  const aiAllowed=!markit||canMarkitAi(data,submission);
  const source=markingSource(data.assessment,data.questions,{gateway:data.markingGateway,scanned});
  const agreed=markit?submission.answers.filter(a=>!a.teacher_reviewed&&a.suggested_mark!=null&&aiMarkDetails(a)?.confidence==='medium'&&aiMarkDetails(a)?.scan_page_verified===true):[];
  const uncertain=markit?submission.answers.filter(a=>!a.teacher_reviewed&&(a.suggested_mark==null||!agreed.includes(a))):[];
  const draftAnswers=markit?submission.answers.map(a=>agreed.includes(a)?{...a,teacher_reviewed:true,final_mark:a.suggested_mark}:a):submission.answers;
  async function approveAgreed(){
    if(!agreed.length||!confirm('Confirm '+agreed.length+' independently agreed AI marks for this learner after checking the script and suggestions? Uncertain answers will remain for individual review.'))return;
    setWorking(true);setError('');
    try{await call('markit-approve-agreed',{method:'POST',teacher:true,body:{id,submission_id:submission.id,confirm:true,answers:agreed.map(a=>({id:a.id,mark:a.suggested_mark,updated_at:a.updated_at}))}});await refresh();}
    catch(e){setError(e.message)}finally{setWorking(false)}
  }
  async function viewMarkitSource(kind){
    const tab=window.open('','_blank');
    try{const {url}=await call('file',{teacher:true,query:{id,kind}});if(tab)tab.location=url;else location.assign(url);}
    catch(e){tab?.close();setError(e.message)}
  }
  async function suggest(){
    const online=source==='online';
    const markitConsent='Send this completed work and your reviewed criteria to the AI marking provider? Confirm permission to process the work. Every proposed Markit mark requires teacher confirmation.';
    if(!window.confirm(markit?markitConsent:online?'No official scheme is uploaded. Allow the AI to research the teacher-entered question text online, then mark this learner against the cited draft criteria? All marks require teacher review. Student answers are not sent to the web search step.':(scanned?'Send the scanned script, original paper and scheme to OpenAI':'Send the paper, scheme and this learner’s answers to OpenAI') + (data.markingGateway ? ' via Vercel AI Gateway' : '') + ' for marking? Confirm that you have permission. Remove unnecessary identifying information from scanned scripts where possible. Clear marks will be saved automatically; uncertain marks will be flagged amber for review.'+(scanned?' Two independent models will check the marks. Multiple-choice and zero-mark suggestions always require teacher review.':'')+''))return;
    setWorking(true); setError('');setInitialInterrupted(false);
    try {
      // One request per batch. Earlier successful marks remain saved even if a later batch fails.
      for(let batch=0;batch<40;batch++){
        const out=await call('suggest-marks',{method:'POST',teacher:true,body:{id,submission_id:submission.id,consent:true,online_reference:!markit&&online}});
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
          <small className="acc-eyebrow">{markit?'Markit · Learner report':'Learner report'}</small>
          <h2>{submission.student_name}</h2>
          {!!submission.tab_exits && <p>Page hidden {submission.tab_exits} time(s). This browser signal alone does not establish misconduct.</p>}
          <p className="acc-muted">{data.assessment.title}{scanned?' · Handwritten script':''} · {STATUS[submission.status]}{submission.submitted_at ? ` ${formatDateTime(submission.submitted_at)}` : ''}</p>
        </div>
        <div className="acc-summary">
          <div><b>{fmt(submission.total_mark)} / {fmt(data.assessment.total_marks)}</b><span>{criterionMode?'Criterion points':'Marks'}</span></div>
          {!criterionMode&&<div><b>{submission.percentage == null ? '–' : `${fmt(submission.percentage)}%`}</b><span>Score</span></div>}
          <div><b>{['pending','processing'].includes(submission.auto_mark_status)?'Pending':submission.grade || '–'}</b><span>{flagged||['pending','processing','failed'].includes(submission.auto_mark_status)?'Provisional grade':'Grade'}</span></div>
        </div>
      </div>
      <div className="acc-actions no-print">
        <button onClick={() => onStep(-1)}><ChevronLeft size={16} />Previous</button>
        <button onClick={() => onStep(1)}>Next<ChevronRight size={16} /></button>
        <button onClick={() => window.print()}><Printer size={16} />Print report</button>
        <ResultsPdfButton data={data} submission={submission} disabled={working}/>
        {scanned&&<AnnotatedWorkButton data={data} submission={submission} disabled={working}/>}
        <button onClick={onClose}><ArrowLeft size={16}/>{markit?'Back to Markit job':'Back to student results'}</button>
      </div>
      <div className="acc-actions no-print">
        {scanned&&<button onClick={viewScan}>{scan?'Hide scanned script':'View scanned script'}</button>}
        {markit&&data.assessment.paper_url&&<button onClick={()=>viewMarkitSource('paper')}>Original question paper</button>}
        {markit&&data.assessment.mark_scheme_url&&<button onClick={()=>viewMarkitSource('mark_scheme')}>Uploaded marking scheme</button>}
        {!scanned&&/\.pdf$/i.test(data.assessment.paper_name) && <button onClick={async()=>{
          if(paper)return setPaper('');
          try {setPaper((await call('file',{teacher:true,query:{id}})).url)} catch(e){setError(e.message)}
        }}>{paper?'Hide':'View'} annotated paper</button>}
        {submission.status!=='in_progress' &&
          (data.markingKeyConfigured && source ?
          <button className={markit?'primary':undefined} disabled={working||!aiAllowed||markingInProgress(submission)} onClick={suggest}>{working?'Checking against scheme…':markit?'Mark / resume':source==='scheme'?'Mark with AI using uploaded scheme':source==='teacher'?'Mark with AI using teacher criteria':'Mark using online references (review required)'}</button> :
          <Notice tone="warn">{markit?'AI marking is unavailable. You can still review and mark manually.':'AI marking unavailable. Check the mark scheme or mark manually.'}</Notice>)}
      </div>
      {markit&&submission.markit_draft?.status==='provisional'&&<Notice tone="warn"><b>AI draft estimate (not final):</b> {fmt(submission.markit_draft.total)} / {fmt(data.assessment.total_marks)} {criterionMode?'criterion points':'marks'}{submission.markit_draft.percentage!=null&&!criterionMode?' · '+fmt(submission.markit_draft.percentage)+'%':''}{submission.markit_draft.grade?' · estimated grade '+submission.markit_draft.grade:''}. Confirm the proposed marks after checking the original.</Notice>}
      {markit&&submission.markit_draft?.status==='partial'&&<Notice tone="warn">Suggested subtotal: {fmt(submission.markit_draft.total)} / {fmt(submission.markit_draft.marked_available)} marks across {submission.markit_draft.marked_questions} of {submission.markit_draft.total_questions} questions. The full paper is out of {fmt(data.assessment.total_marks)}; final grade awaits unresolved marks.</Notice>}
      {markit&&agreed.length>0&&<div className="acc-card no-print"><h3>Review and confirm</h3><p>{agreed.length} independently agreed marks · {uncertain.length} requiring separate review.</p><button className="primary" type="button" disabled={working||submission.auto_mark_status==='processing'} onClick={approveAgreed}>Confirm {agreed.length} agreed marks</button></div>}
      {markit&&agreed.length>0&&<section className="acc-card"><h3>Draft learner feedback</h3><p>{feedbackNarrative(developmentSummary(data.questions,draftAnswers),submission.student_name,'learner')}</p><small>Provisional feedback based on the agreed suggestions; confirm marks before sharing.</small></section>}
      {!markit&&<IssueResultsAccess assessmentId={id} submission={submission}/>}
      {markit&&<><MarkitUsage entitlement={markitAllowance(data)}/><MarkitCriteria assessment={data.assessment}/>{!aiAllowed&&<Notice tone="warn">{markitAllowance(data)?'Your free AI marking allowance is exhausted. Review existing suggestions or record manual marks.':'Your marking allowance could not be verified. Refresh to check it; manual review remains available.'}</Notice>}<MarkitGrade data={data} submission={submission} refresh={refresh}/></>}
      <Notice tone="error">{error}</Notice>
      {(submission.auto_mark_status==='failed'||(markit&&initialInterrupted))&&<Notice tone="warn">Your work is saved. Marking was interrupted; select Mark / resume to continue from the saved marks.</Notice>}
      {scan&&<section className="acc-card">
        <h3>Original scanned script</h3>
        <a href={scan.url} target="_blank" rel="noreferrer">Open original in new tab</a>
        {scan.ext==='pdf'?<iframe title="Original scanned script" src={scan.url} style={{width:'100%',height:'65vh',border:0}}/>:<img alt="Original scanned script" src={scan.url} style={{maxWidth:'100%',maxHeight:'75vh',objectFit:'contain'}}/>}
        <Notice tone="info">Verify AI transcription against the original.</Notice>
      </section>}
      {paper && <div className="acc-paper" style={{height:'75vh'}}><Paper url={paper} questions={data.questions}
        answers={Object.fromEntries(submission.answers.map(a=>[a.question_id,a.student_answer]))} canDownload={submission.status!=='in_progress'}/></div>}
      {flagged > 0 && <Notice tone="warn"><TriangleAlert size={15} /> {flagged} answer{flagged === 1 ? '' : 's'} flagged amber need{flagged === 1 ? 's' : ''} your decision. {scanned?'The final grade and class analysis exclude this paper until all uncertain marks are reviewed.':'The total includes the suggested marks until you decide.'}</Notice>}
      {submission.status === 'in_progress' && <Notice>This learner has not submitted yet.</Notice>}
      {submission.status!=='in_progress'&&<DevelopmentFeedback summary={developmentSummary(data.questions,submission.answers)} studentName={submission.student_name} teacher={!markit}/>}
      {submission.status!=='in_progress' && (markit?[...data.questions].sort((a,b)=>Number(uncertain.some(x=>x.question_id===b.id))-Number(uncertain.some(x=>x.question_id===a.id))):data.questions).map(q => (
        <AnswerReview key={q.id} question={q} answer={byQuestion.get(q.id)} onSaved={onSaved} scanned={scanned} criterionMode={criterionMode}/>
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

export default function Results({ id, markitRoute=false, initialSubmissionId=null }) {
  const { go } = useCentre();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [interrupted,setInterrupted]=useState(markitRoute&&new URLSearchParams(location.search).get('marking')==='interrupted');
  const [selected, setSelected] = useState(initialSubmissionId);
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [bulkMarking,setBulkMarking]=useState('');
  const [batchBusy,setBatchBusy]=useState(false);
  const markit=data?.assessment.workflow==='markit';
  const criterionMode=markit&&data.assessment.markit_metadata?.grade_mode==='criteria';
  const needsAi=(data?.submissions||[]).filter(s=>s.status!=='in_progress'&&s.answers.some(a=>!a.teacher_reviewed&&!aiMarkDetails(a)));
  const sourceFor=s=>markingSource(data?.assessment,data?.questions,{gateway:data?.markingGateway,scanned:s.work_key?.startsWith('assessments/scans/')});
  const unmarked=needsAi.filter(s=>sourceFor(s)&&!markingInProgress(s)&&(!markit||canMarkitAi(data,s)));
  const [bulkOutcome,setBulkOutcome]=useState(null),bulkLock=useRef(false);
  async function markClass(){
    if(bulkLock.current||!unmarked.length)return;
    const containsScans=unmarked.some(s=>s.work_key?.startsWith('assessments/scans/')),online=unmarked.some(s=>sourceFor(s)==='online');
    if(!window.confirm('Mark all '+unmarked.length+' submitted learner scripts using the available marking criteria? Confirm permission to process these responses.'+(online?' Some papers require online reference research based only on teacher-entered question text; all such suggestions need teacher review.':'')+(containsScans?' Scanned papers may contain identifying information; remove unnecessary details where possible.':' Learner names are not sent separately.')))return;
    bulkLock.current=true;setError('');setInterrupted(false);setBulkOutcome(null);
    try{
      const result=await markLearnerBatch({
        submissions:unmarked.map(s=>({id:s.id,name:s.student_name,source:sourceFor(s)})),
        mark:s=>call('suggest-marks',{method:'POST',teacher:true,body:{id,submission_id:s.id,consent:true,online_reference:s.source==='online'}}),
        onProgress:p=>setBulkMarking('Marking '+p.index+' of '+p.total+' · question batch '+p.batch+'…'),
        onPaper:load,
      });
      setBulkOutcome(result);
      if(result.failed.length)setError(result.failed.length+' script(s) interrupted. Saved marks are retained; select Mark all again to resume.');
    }finally{bulkLock.current=false;setBulkMarking('')}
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
    if(released&&(data.stats.in_progress>0||data.stats.awaiting_review>0)&&!window.confirm('Some learners are still sitting this assessment or some marks need review. Releasing now may expose provisional feedback while others are working. Release anyway?'))return;
    try { await call('release', { method: 'POST', teacher: true, body: { id, released } }); load(); } catch (e) { setError(e.message); }
  }
  function download() {
    const blob = new Blob(['\ufeff' + toCsv(data)], { type: 'text/csv;charset=utf-8' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${data.assessment.title.replace(/[^\w-]+/g, '_')}_results.csv` });
    a.click();
    URL.revokeObjectURL(a.href);
  }

  if (!data) return <div className="assess acc"><TopBar /><Link to={markitRoute?"/assessment-centre/markit":"/assessment-centre"} className="acc-back"><ArrowLeft size={16} />{markitRoute?"My marking jobs":"My Assessments"}</Link><Notice tone="error">{error}</Notice>{!error && <p className="acc-muted">Loading results…</p>}</div>;
  const { assessment: a, stats } = data;
  if(markitRoute&&!markit)return <div className="assess acc"><TopBar/><Notice tone="error">This assessment is not a Markit job.</Notice><Link to="/assessment-centre/markit">Back to Markit</Link></div>;
  if(!markit&&a.type==='assignment')return <AssignmentResults data={data} refresh={load} openFile={openFile} select={setSelected} current={current} error={error}/>;
  const releasedNow = !!(a.results_released&&a.results_code);

  if(current)return <div className="assess acc acc-results acc-printing-report">
    <TopBar/><LearnerReport key={current.id} data={data} submission={current} onSaved={saved} refresh={load} onClose={()=>{setSelected(null);scrollTo(0,0)}} onStep={step}/>
  </div>;
  return (
    <div className="assess acc acc-results">
      <TopBar/>
      <Link to={markit?"/assessment-centre/markit":"/assessment-centre"} className="acc-back"><ArrowLeft size={16}/>{markit?'My marking jobs':'My assessments'}</Link>
      <div className="acc-card">
        {markit&&<small className="acc-eyebrow">Markit · Private marking job</small>}<h1>{a.title}</h1>
        <p className="acc-muted">{stats.submitted} submitted · {data.submissions.length} students · {fmt(a.total_marks)} marks{stats.pending_scans>0?' · '+stats.pending_scans+' scanned paper(s) awaiting final marks':''}</p>
        <div className="acc-actions"><button onClick={load} disabled={!!bulkMarking}><RefreshCw size={15}/>Refresh</button><button onClick={download} disabled={!data.submissions.length||!!bulkMarking}><Download size={15}/>Download results</button>
          <ResultsPdfButton data={data} disabled={!data.submissions.length||!!bulkMarking||batchBusy}/>
          {data.markingKeyConfigured&&(unmarked.length>0||bulkMarking)&&<button className="primary" disabled={!!bulkMarking||batchBusy} onClick={markClass}>{bulkMarking||'Mark all submitted work ('+unmarked.length+')'}</button>}
          {!markit&&(releasedNow?<button disabled={!!bulkMarking} onClick={()=>release(false)}>Withdraw results</button>:<button className="primary" disabled={!!bulkMarking} onClick={()=>release(true)}><Send size={15}/>Release results</button>)}
        </div>
        {markit&&interrupted&&<Notice tone="warn">Your scripts are saved. Some marking was interrupted; select Mark with AI to resume.</Notice>}{!markit&&releasedNow&&<section className="acc-card">
          <h3>Result code</h3><label>Share only with your class after releasing results<input readOnly value={a.results_code} onFocus={e=>e.target.select()}/></label>
          <button type="button" onClick={()=>navigator.clipboard.writeText(a.results_code).catch(()=>{})}>Copy result code</button>
          <p>Each learner also needs their own full name and private secret. The result code alone reveals nothing about any learner.</p>
        </section>}
        <details className="acc-extra-actions"><summary>{markit?'Source documents':'Assessment settings'}</summary><div className="acc-actions">
          {!markit&&<button onClick={()=>setSharing(true)}><QrCode size={15}/>{a.access_code}</button>}
          {a.paper_url&&<button onClick={()=>openFile('paper')}>Question paper</button>}
          {a.mark_scheme_url&&<button onClick={()=>openFile('mark_scheme')}>Mark scheme</button>}
          {!markit&&<button onClick={()=>go(`/assessment-centre/edit/${id}`)}><Pencil size={15}/>Edit assessment</button>}
          {markit&&!a.paper_url&&!a.mark_scheme_url&&<p>No separate source documents.</p>}
        </div></details>
      </div>
      <Notice tone="error">{error}</Notice>
      {!bulkMarking&&bulkOutcome&&<Notice tone={bulkOutcome.failed.length?'warn':'info'}>{bulkOutcome.complete.length} learner script(s) marked. {bulkOutcome.failed.length?bulkOutcome.failed.length+' need retry: '+bulkOutcome.failed.map(s=>s.name).filter(Boolean).join(', '):'Review flagged answers before finalising results.'}</Notice>}
      {bulkMarking&&<Notice>Keep this page open while marking. Each completed script is saved separately, and interrupted scripts can resume.</Notice>}
      {!bulkMarking&&data.markingKeyConfigured&&needsAi.some(s=>!sourceFor(s))&&<Notice tone="warn">Some submitted work has no usable marking scheme or complete teacher criteria. Configure the criteria before bulk AI marking.</Notice>}
      {markit?<MarkitCriteria assessment={a}/>:<>
        <ScannedScriptUpload assessment={a} refresh={load} disabled={!!bulkMarking||batchBusy} markingAvailable={data.markingKeyConfigured} onSelect={setSelected}/>
        <Suspense fallback={<p className="acc-muted">Loading QR paper batch tools…</p>}><BatchScannedScripts assessment={a} submissions={data.submissions} refresh={load} disabled={!!bulkMarking} markingAvailable={data.markingKeyConfigured} onBusyChange={setBatchBusy}/></Suspense>
      </>}
      {markit&&markitAllowance(data)?.remaining===0&&<Notice tone="warn">Free marking allowance used. Manual review remains available.</Notice>}
      <div className="acc-card">
        <div className="acc-line"><h2>Student results</h2><label className="acc-check"><input type="checkbox" checked={onlyFlagged} onChange={e=>setOnlyFlagged(e.target.checked)}/>Needs review only</label></div>
        {!submissions.length?<p className="acc-muted">{onlyFlagged?'No students awaiting review.':'No students have joined yet.'}</p>:
          <div className="acc-student-list">{submissions.map(s=><div className="acc-student-row" key={s.id}>
            <div><strong>{s.student_name}</strong>{s.work_key?.startsWith('assessments/scans/')&&<small>Scanned paper</small>}{s.status==='in_progress'?<small>In progress</small>:s.flagged_count>0?<small className="acc-flag-note"><TriangleAlert size={13}/>{s.flagged_count} to review · provisional</small>:null}</div>
            <div className="acc-student-score"><strong>{s.status==='in_progress'?'—':`${fmt(s.total_mark)} / ${fmt(a.total_marks)}`}</strong>{markit&&s.markit_draft?.status==='provisional'&&<small>Draft: {fmt(s.markit_draft.total)} / {fmt(a.total_marks)}{s.markit_draft.grade?' · estimated '+s.markit_draft.grade:''} (not final)</small>}{s.status!=='in_progress'&&<small>{criterionMode?'Criterion-based':s.percentage==null?'Score pending':fmt(s.percentage)+'%'} · {['pending','processing'].includes(s.auto_mark_status)?'Marking in progress':(s.grade?'Grade '+s.grade+(s.flagged_count||s.auto_mark_status==='failed'?' (provisional)':''):'Grade pending')}</small>}</div>
            <button disabled={!!bulkMarking||batchBusy} onClick={()=>{setSelected(s.id);scrollTo(0,0)}}>Detailed results</button>
          </div>)}</div>}
      </div>
      {!markit&&sharing&&<div className="acc-modal" onClick={e=>e.target===e.currentTarget&&setSharing(false)}><div className="acc-modal-body"><h2>{a.title}</h2><SharePanel assessment={a} onClose={()=>setSharing(false)}/></div></div>}
    </div>
  );
}


