import {candidateIdentity} from './candidateIdentity.js';
import MarkitAppendScripts from './MarkitAppendScripts.jsx';
import GradeBoundarySelector,{gradePolicyForSubmit,restoredGradePolicy} from './GradeBoundarySelector.jsx';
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
  ArrowLeft, Plus, ChevronLeft, ChevronRight, Download, ExternalLink, Lock, LockOpen, Pencil, Printer, QrCode, RefreshCw, Send, TriangleAlert, Users, X,
} from 'lucide-react';
import { call, formatDateTime } from './api.js';
import { Link, Notice, SharePanel, StatusBadge, TopBar, useCentre } from './AssessmentCentre.jsx';
import { markOf, needsReview, typeLabel, aiMarkDetails, developmentSummary, feedbackNarrative, questionGuidance, teacherPerspective, provisionalMarks, reviewableSuggestions, validRecordedMark } from './marking.js';
import {markitEntitlement} from './markitUi.js';

const BatchScannedScripts=lazy(()=>import('./BatchScannedScripts.jsx'));
const FLAG_LABEL = { green: 'Marked', amber: 'Needs review', red: 'No marks' };
export const Flag = ({ value, reviewed }) => (
  <span className={`acc-flag acc-flag-${reviewed?'green':value || 'none'}`} title={reviewed?'Checked':FLAG_LABEL[value] || 'Not marked'}>
    <i aria-hidden="true" />{reviewed ? 'Checked' : FLAG_LABEL[value] || 'Not marked'}
  </span>
);
const STATUS = { in_progress: 'In progress', submitted: 'Submitted', auto_submitted: 'Submitted (time up)' };
const fmt = n => (n == null ? '–' : Number.isInteger(Number(n)) ? String(n) : Number(n).toFixed(1));

function AnswerReview({ question, answer, onSaved, scanned=false, criterionMode=false, disabled=false }) {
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
    if(disabled||busyRef.current||!payload)return;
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
    <details className={`acc-review acc-review-${answer.flag_status}${awaiting ? ' acc-awaiting' : ''}`} aria-busy={busy}>
      <summary className="acc-review-head">
        <b>Question {question.question_number}</b>
        <Flag value={answer.flag_status} reviewed={answer.teacher_reviewed} />
        <span className="acc-score">{answer.suggested_mark == null && !answer.teacher_reviewed ? '—' : fmt(markOf(answer))} / {fmt(question.marks_available)}{awaiting&&answer.suggested_mark!=null?' (suggested)':''}</span>
      </summary>
      {question.prompt && <p className="acc-stem">{question.prompt}</p>}
      <div className="acc-review-cols">
        <div><small className="acc-eyebrow">{scanned?'Transcribed response':'Learner’s answer'}</small><blockquote>{[text,...items.filter(a=>!a.s).map(a=>'Page '+a.p+': '+(a.d?'Drawing':a.t))].filter(Boolean).filter((t,i,l)=>l.indexOf(t)===i).join('\n') || (!items.some(a=>a.s)&&<i className="acc-muted">{scanned?'No transcription available; check original scan.':'No answer'}</i>)}</blockquote><SketchImage items={items}/></div>
        {awaiting&&<div><small className="acc-eyebrow">Mark scheme</small><blockquote className="acc-scheme">{question.expected_answer || <i className="acc-muted">No expected answer entered</i>}</blockquote></div>}
      </div>
      {ai ? <details className="acc-ai-evidence"><summary>Marking details</summary>
        {!awaiting&&question.expected_answer&&<p><b>Mark scheme:</b> {question.expected_answer}</p>}
        <b>AI marking · {ai.confidence} confidence{answer.teacher_reviewed&&Number(answer.final_mark)!==Number(answer.suggested_mark)?' (superseded mark suggestion)':''}</b>
        {ai.reason && <p>{teacherPerspective(ai.reason)}</p>}
        <p>{ai.evidence}</p>
        {!!ai.sources?.length&&<details><summary>Online reference sources (not an official scheme)</summary><ul>{ai.sources.filter(url=>typeof url==='string'&&url.startsWith('https://')).map(url=><li key={url}><a href={url} target="_blank" rel="noreferrer">{url}</a></li>)}</ul></details>}
        {!guidance&&<><p><b>Draft feedback for review:</b> {teacherPerspective(ai.feedback)}</p>
        {ai.strength&&<p><b>Suggested strength:</b> {teacherPerspective(ai.strength)}</p>}
        {ai.improvement&&<p><b>Suggested missing criterion:</b> {teacherPerspective(ai.improvement,{action:true})}</p>}
        {ai.next_step&&<p><b>Suggested next step:</b> {teacherPerspective(ai.next_step,{action:true})}</p>}</>}
      </details> : answer.ai_reasoning && <details><summary>Marking details</summary>{!awaiting&&question.expected_answer&&<p><b>Mark scheme:</b> {question.expected_answer}</p>}<p className="acc-reason">{answer.ai_reasoning}</p></details>}
      {awaiting&&ai?.reason&&<p className="acc-muted">{ai.reason.length<120?ai.reason:"Check the original response."}</p>}
      <QuestionFeedback guidance={guidance} criterionMode={criterionMode}/>
      <div className="acc-review-actions no-print">
        {locked ? (
          <>
            <span className="acc-muted"><Lock size={14} /> Marked automatically: {fmt(answer.suggested_mark)} / {fmt(question.marks_available)}</span>
            <button type="button" disabled={disabled||busy} onClick={() => setUnlocked(true)}><LockOpen size={15} />Change mark</button>
          </>
        ) : (
          <>
            {awaiting && answer.suggested_mark != null && <button type="button" className="primary" disabled={disabled||busy} onClick={()=>send('accept')}>Approve {fmt(answer.suggested_mark)}</button>}
            <label className="acc-inline-label">Mark
              <input type="number" min={0} max={question.marks_available} step="0.5" value={mark} disabled={disabled||busy} onChange={e=>{const value=e.target.value;setDraft(previous=>editReviewDraft(previous,'mark',value));}} />
              <span>/ {fmt(question.marks_available)}</span>
            </label>
            <button type="button" disabled={disabled||busy || mark === ''} onClick={()=>send('set')}>Save</button>
            {answer.teacher_reviewed && <button type="button" className="acc-link-btn" disabled={disabled||busy} onClick={()=>send('reset')}>Reset to suggested</button>}
          </>
        )}
      </div>
      <details className="acc-extra-actions no-print"><summary>Comment</summary><label className="acc-note">Feedback (optional)
        <textarea rows={1} value={note} disabled={disabled||busy} onChange={e=>{const value=e.target.value;setDraft(previous=>editReviewDraft(previous,'note',value));}} maxLength={2000} />
      </label>
      <div className="acc-review-actions no-print">
        <button type="button" disabled={disabled||busy||!noteDirty} onClick={()=>send('feedback')}>Save feedback</button>
        {(noteDirty||markDirty)&&<span className="acc-muted" role="status">{noteDirty?'Unsaved feedback.':'Unsaved mark.'}</span>}
      </div></details>
      {answer.teacher_note && <p className="acc-print-note">Saved learner-facing comment: {teacherPerspective(answer.teacher_note)}</p>}
      <Notice tone="error">{error}</Notice>
    </details>
  );
}

const INTEGRITY_REASON={'tab-hidden':'Assessment tab hidden','window-unfocused':'Assessment window unfocused','fullscreen-exit':'Full screen ended','browser-session-change':'Different browser session attempted'};
function ExamIntegrity({assessment,submission,refresh}){
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  if(!assessment.exam_mode&&!assessment.strict_exam_mode)return null;
  const count=Number(submission.integrity_incidents)||0,exits=Number(submission.tab_exits)||0,pastes=Number(submission.paste_attempts)||0;
  const locked=submission.status==='in_progress'&&!!submission.integrity_locked_at;
  async function unlock(){
    if(!confirm('Authorise this learner to resume? The existing time limit and recorded incidents remain. Only one browser session can continue.'))return;
    setBusy(true);setError('');try{await call('unlock-exam',{method:'POST',teacher:true,body:{id:assessment.id,submission_id:submission.id,expected_lock:submission.integrity_locked_at}});await refresh()}catch(e){setError(e.message)}finally{setBusy(false)}
  }
  return <div className={locked?'acc-strict-warning':'acc-card acc-exam-integrity'}>
    <b>{locked?'Assessment locked':'Exam integrity'}</b>
    <p>{assessment.strict_exam_mode?count+' recorded '+(count===1?'incident':'incidents'):exits+' tab '+(exits===1?'switch':'switches')+' recorded'}{count&&submission.integrity_reason?' · '+(INTEGRITY_REASON[submission.integrity_reason]||'Integrity incident'):''}.</p>
    {pastes>0&&<p>{pastes} blocked paste/drop {pastes===1?'attempt':'attempts'}.</p>}
    {locked&&<><p>Saved answers remain available to the examiner. The assessment clock continues.</p><button type="button" disabled={busy} onClick={unlock}>{busy?'Authorising…':'Allow resume'}</button></>}
    <Notice tone="error">{error}</Notice>
  </div>;
}
function MarkitLearnerName({assessment,submission,refresh,disabled,canRead}){
  const [name,setName]=useState(submission.student_name||''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  useEffect(()=>{setName(submission.student_name||'');setNotice('');},[submission.id,submission.student_name]);
  async function read(){
    if(!confirm('Allow AI to read the name and candidate ID from this existing script? No marks will change.'))return;
    setBusy(true);setError('');setNotice('');
    try{
      const out=await call('markit-read-identity',{method:'POST',teacher:true,body:{id:assessment.id,submission_id:submission.id,consent:true}});
      const found=candidateIdentity(out);
      if(!found.candidate_reference){setNotice('No legible learner name or ID found. Enter it manually.');return;}
      setName(found.candidate_reference);setNotice('Check the extracted name and ID before saving.');
    }catch(e){setError(e.message);}finally{setBusy(false)}
  }
  async function save(){
    setBusy(true);setError('');setNotice('');
    try{await call('markit-rename-learner',{method:'POST',teacher:true,body:{id:assessment.id,submission_id:submission.id,student_name:name.trim(),expected_name:submission.student_name,confirm:true}});await refresh();}
    catch(e){setError(e.message);}finally{setBusy(false)}
  }
  return <details className="acc-extra-actions no-print"><summary>Change learner name / ID</summary>
    <label>Learner name / ID<input maxLength={120} value={name} onChange={e=>setName(e.target.value)} disabled={disabled||busy}/></label>
    <div className="acc-actions">
      {canRead&&<button type="button" onClick={read} disabled={disabled||busy}>{busy?'Reading…':'Read name from script'}</button>}
      <button type="button" className="primary" onClick={save} disabled={disabled||busy||!name.trim()||name.trim()===submission.student_name}>Save name</button>
    </div>
    <Notice tone="info">{notice}</Notice><Notice tone="error">{error}</Notice>
  </details>;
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
  const confirmed=data.questions.every(q=>submission.answers.some(a=>a.question_id===q.id&&(a.teacher_reviewed?a.final_mark!=null:a.suggested_mark!=null&&!needsReview(a))));
  const gradeBasis=data.markitGradeBasis;
  const automatic=m.grade_mode==='marks'&&((['verified','teacher'].includes(gradeBasis?.status)&&gradeBasis.thresholds?.length)||(Array.isArray(data.assessment.grade_boundaries)&&data.assessment.grade_boundaries.length>0));
  const [grade,setGrade]=useState(submission.grade||''),[saving,setSaving]=useState(false),[error,setError]=useState('');
  const [policy,setPolicy]=useState(()=>restoredGradePolicy(m.grade_policy,data.assessment));
  const [editingPolicy,setEditingPolicy]=useState(false);
  async function savePolicy(){
    setSaving(true);setError('');
    try{const grade_policy=gradePolicyForSubmit(policy,data.assessment);if(grade_policy.mode==='none')throw Error('Select a grade scale.');await call('markit-grade-policy',{method:'POST',teacher:true,body:{id:data.assessment.id,grade_policy}});await refresh();setEditingPolicy(false);}
    catch(e){setError(e.message)}finally{setSaving(false)}
  }
  useEffect(()=>setGrade(submission.grade||''),[submission.id,submission.grade]);
  async function save(){
    if(!confirmed||!grade.trim())return;
    if(!confirm('Record the teacher-approved final grade for '+submission.student_name+'? This is the outcome you have checked against the applicable criteria or grade boundaries.'))return;
    setSaving(true);setError('');
    try{await call('markit-grade',{method:'POST',teacher:true,body:{id:data.assessment.id,submission_id:submission.id,grade:grade.trim(),confirm:true}});await refresh();}
    catch(e){setError(e.message)}finally{setSaving(false)}
  }
  return <details className="acc-extra-actions no-print"><summary>Grade settings</summary>
    {!confirmed?<p className="acc-muted">Final grade pending mark review.</p>:automatic?<p>Grade calculated from approved boundaries. {gradeBasis?.label&&<>{gradeBasis.label}. {gradeBasis.source_url&&<a href={gradeBasis.source_url} target="_blank" rel="noreferrer">{gradeBasis.source_label||'Grade boundary source'}</a>}</>}</p>:<>
      <label>Final grade or outcome<input maxLength={30} value={grade} onChange={e=>setGrade(e.target.value)} placeholder="e.g. Merit, Pass, Grade 6" disabled={saving}/></label>
      <button type="button" className="primary" disabled={saving||!grade.trim()} onClick={save}>{saving?'Saving…':'Record teacher-approved grade'}</button>
    </>}
    {m.grade_mode==='marks'&&<><button type="button" disabled={saving} onClick={()=>setEditingPolicy(!editingPolicy)}>{editingPolicy?'Close boundaries':automatic?'Change grade boundaries':'Set grade boundaries'}</button>
      {editingPolicy&&<><GradeBoundarySelector value={policy} onChange={setPolicy} assessment={data.assessment}/><button type="button" className="primary" disabled={saving} onClick={savePolicy}>Apply to all learners</button></>}</>}
    <Notice tone="error">{error}</Notice>
  </details>;
}
function markitAllowance(data){return markitEntitlement(data?.markitEntitlement||data?.markit_entitlement||data?.entitlement);}
function canMarkitAi(data,submission){
  const allowance=markitAllowance(data);
  return !!allowance&&(allowance.plan==='premium'||allowance.remaining==null||allowance.remaining>0||['used','reserved'].includes(submission.markit_usage)||submission.answers.some(aiMarkDetails));
}

function LearnerReport({ data, submission, onSaved, onClose, onStep, refresh, onAddScripts }) {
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
  const pendingSuggestions=reviewableSuggestions(data.questions,submission.answers);
  const uncertain=submission.answers.filter(needsReview);
  const oldReview=markit&&uncertain.some(a=>aiMarkDetails(a)&&aiMarkDetails(a)?.review_version!==3);
  const preview=provisionalMarks(data.questions,submission.answers);
  async function approveSuggested(){
    if(!pendingSuggestions.length||!confirm('Approve '+pendingSuggestions.length+' saved suggested marks for this learner, including low-confidence marks? Check the script first and save any corrections. '+(preview.missing?preview.missing+' questions without a mark will still need review. ':'')+'This does not release results.'))return;
    setWorking(true);setError('');
    try{await call('approve-suggestions',{method:'POST',teacher:true,body:{id,submission_id:submission.id,confirm:true,answers:pendingSuggestions.map(a=>({id:a.id,mark:a.suggested_mark,updated_at:a.updated_at}))}});await refresh();}
    catch(e){setError(e.message);await refresh();}finally{setWorking(false)}
  }
  async function viewMarkitSource(kind){
    const tab=window.open('','_blank');
    try{const {url}=await call('file',{teacher:true,query:{id,kind}});if(tab)tab.location=url;else location.assign(url);}
    catch(e){tab?.close();setError(e.message)}
  }
  async function suggest(retryReview=false){
    const online=source==='online';
    const markitConsent='Allow AI to process this script and marking criteria?';
    if(!window.confirm(markit?markitConsent:online?'No official scheme is uploaded. Allow the AI to research the teacher-entered question text online, then mark this learner against the cited draft criteria? All marks require teacher review. Student answers are not sent to the web search step.':(scanned?'Send the scanned script, original paper and scheme to OpenAI':'Send the paper, scheme and this learner’s answers to OpenAI') + (data.markingGateway ? ' via Vercel AI Gateway' : '') + ' for marking? Confirm that you have permission. Remove unnecessary identifying information from scanned scripts where possible. Clear marks will be saved automatically; uncertain marks will be flagged amber for review.'+(scanned?' Two independent models will check the marks. Multiple-choice and zero-mark suggestions always require teacher review.':'')+''))return;
    setWorking(true); setError('');setInitialInterrupted(false);
    try {
      // One request per batch. Earlier successful marks remain saved even if a later batch fails.
      for(let batch=0;batch<40;batch++){
        const out=await call('suggest-marks',{method:'POST',teacher:true,body:{id,submission_id:submission.id,consent:true,online_reference:!markit&&online,retry_review:retryReview}});
        await refresh();
        if(!out.remaining)break;
        if(batch===39)throw Error('Marking is not complete. Select Mark with AI to continue.');
      }
    } catch(e){setError(e.message)}
    finally {setWorking(false)}
  }
  const byQuestion = new Map(submission.answers.map(a => [a.question_id, a]));
  const flagged = submission.answers.filter(needsReview).length;
  const draft=submission.markit_draft;
  const running=['pending','processing','failed'].includes(submission.auto_mark_status);
  const provisional=flagged>0||running||preview.missing>0;
  const shownTotal=provisional?preview.total:submission.total_mark??preview.total;
  const shownScore=provisional?preview.percentage:submission.percentage??preview.percentage;
  const shownGrade=preview.complete?(submission.grade??draft?.grade):null;
  const sorted=[...data.questions].sort((a,b)=>Number(needsReview(byQuestion.get(b.id)))-Number(needsReview(byQuestion.get(a.id))));
  return (
    <div className="acc-card acc-report">
      <div className="acc-actions no-print acc-report-nav">
        <button onClick={onClose}><ArrowLeft size={16}/>Results</button>{markit&&data.assessment.status==='active'&&<button onClick={onAddScripts} disabled={working||!markitAllowance(data)?.maxScripts}><Plus size={16}/>Add more scripts</button>}
        <button onClick={() => onStep(-1)} aria-label="Previous learner"><ChevronLeft size={16}/></button>
        <button onClick={() => onStep(1)} aria-label="Next learner"><ChevronRight size={16}/></button>
      </div>
      <div className="acc-report-head">
        <div><h2>{submission.student_name}</h2><p className="acc-muted">{data.assessment.title}</p></div>
        <div className="acc-summary">
          <div><b>{submission.status==='in_progress'?'—':fmt(shownTotal)} / {fmt(data.assessment.total_marks)}</b><span>{provisional?(preview.missing?'Provisional subtotal':'Provisional marks'):criterionMode?'Criterion points':'Marks'}</span></div>
          {!criterionMode&&<div><b>{submission.status==='in_progress'||shownScore==null?'—':fmt(shownScore)+'%'}</b><span>{preview.missing?'Score so far':provisional?'Provisional score':'Score'}</span></div>}
          <div><b>{shownGrade||'—'}</b><span>{preview.missing?'Grade pending':provisional?'Provisional grade':'Grade'}</span></div>
        </div>
      </div>
      {!markit&&<ExamIntegrity assessment={data.assessment} submission={submission} refresh={refresh}/>}
      <div className="acc-actions no-print">
        <ResultsPdfButton data={data} submission={submission} disabled={working} compact exports/>
        {scanned&&<button onClick={viewScan}>{scan?'Hide script':'View script'}</button>}
        {data.markingKeyConfigured&&source&&submission.status!=='in_progress'&&(running||submission.answers.some(a=>!a.teacher_reviewed&&!aiMarkDetails(a)))&&<button className="primary" disabled={working||!aiAllowed||markingInProgress(submission)} onClick={()=>suggest(false)}>{working?'Marking…':'Mark / resume'}</button>}
        {oldReview&&data.markingKeyConfigured&&source&&<button disabled={working||!aiAllowed||markingInProgress(submission)} onClick={()=>suggest(true)}>{working?'Marking…':'Recheck flagged'}</button>}
      </div>
      {submission.status!=='in_progress'&&pendingSuggestions.length>0&&<div className="acc-actions no-print"><button className="primary" disabled={working||markingInProgress(submission)} onClick={approveSuggested}>Approve {pendingSuggestions.length} suggested marks</button></div>}
      {submission.status!=='in_progress'&&(flagged>0||preview.missing>0)&&<p className="acc-flag-note"><TriangleAlert size={15}/> {Math.max(flagged,preview.reviewed)} to review{preview.missing>0?' · '+preview.missing+' without marks':''}</p>}
      <details className="acc-extra-actions no-print"><summary>More options</summary>
        <div className="acc-actions">
          <ResultsPdfButton data={data} submission={submission} disabled={working} full/>
          {scanned&&<AnnotatedWorkButton data={data} submission={submission} disabled={working}/>}
          {markit&&data.assessment.paper_url&&<button onClick={()=>viewMarkitSource('paper')}>Question paper</button>}
          {markit&&data.assessment.mark_scheme_url&&<button onClick={()=>viewMarkitSource('mark_scheme')}>Mark scheme</button>}
          {!scanned&&/\.pdf$/i.test(data.assessment.paper_name)&&<button onClick={async()=>{if(paper)return setPaper('');try{setPaper((await call('file',{teacher:true,query:{id}})).url)}catch(e){setError(e.message)}}}>{paper?'Hide paper':'View paper'}</button>}
        </div>
        {!markit&&<IssueResultsAccess assessmentId={id} submission={submission}/>}
        {markit&&<><MarkitLearnerName assessment={data.assessment} submission={submission} refresh={refresh} disabled={working||markingInProgress(submission)} canRead={data.markingKeyConfigured&&scanned}/><MarkitUsage entitlement={markitAllowance(data)}/><MarkitCriteria assessment={data.assessment}/><MarkitGrade data={data} submission={submission} refresh={refresh}/></>}
      </details>
      {markit&&submission.total_mark!=null&&!shownGrade&&<p className="acc-muted">Grade needed · More options → Grade settings</p>}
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
      {submission.status==='in_progress'&&submission.integrity_locked_at&&data.assessment.strict_exam_mode?<section className="acc-card">
        <h3>Saved answers at lock</h3>
        {data.questions.map(q=>{const row=byQuestion.get(q.id),answer=unpack(row?.student_answer||'');return <details key={q.id} className="acc-review"><summary><b>Question {q.question_number}</b></summary>{q.prompt&&<p>{q.prompt}</p>}<blockquote>{[answer.text,...answer.items.filter(x=>!x.s).map(x=>x.d?'Drawing':x.t)].filter(Boolean).join('\n')||(!answer.items.length?'Not answered':'')}</blockquote><SketchImage items={answer.items}/></details>})}
      </section>:submission.status==='in_progress'&&<Notice>This learner has not submitted yet.</Notice>}
      {submission.status!=='in_progress'&&<h3>Question marks</h3>}
      {submission.status!=='in_progress' && sorted.map(q => (
        <AnswerReview key={q.id} question={q} answer={byQuestion.get(q.id)} onSaved={onSaved} scanned={scanned} criterionMode={criterionMode} disabled={working}/>
      ))}
      {submission.status!=='in_progress'&&<DevelopmentFeedback summary={developmentSummary(data.questions,submission.answers,{scanned})} studentName={submission.student_name} teacher={false}/>}
    </div>
  );
}

function toCsv(data) {
  const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['Name', 'Status', 'Submitted', 'Total', 'Available', 'Percentage', 'Grade', 'Grade status', 'AI marking status', 'Awaiting review', 'Questions without marks', ...(data.assessment.exam_mode?['Tab switches','Integrity incidents','Blocked paste/drop attempts','Last integrity incident','Locked']:[]), ...data.questions.map(q => `Q${q.question_number}`)];
  const rows = data.submissions.map(s => {
    const by = new Map(s.answers.map(a => [a.question_id, a]));
    const preview=provisionalMarks(data.questions,s.answers),submitted=s.status!=='in_progress';
    const provisional=s.flagged_count>0||preview.missing>0||['pending','processing','failed'].includes(s.auto_mark_status);
    const criterion=data.assessment.workflow==='markit'&&data.assessment.markit_metadata?.grade_mode==='criteria';
    return [s.student_name, STATUS[s.status], s.submitted_at ? new Date(s.submitted_at).toLocaleString('en-GB') : '',submitted?(provisional?preview.total:s.total_mark??preview.total):null,data.assessment.total_marks,
      submitted&&!criterion?(provisional?preview.percentage:s.percentage??preview.percentage):null,submitted&&preview.complete?(s.grade??s.markit_draft?.grade):null,
      !submitted?'Not submitted':provisional?'Provisional':'Assessment grade',s.auto_mark_status||'',s.flagged_count,submitted?preview.missing:null,...(data.assessment.exam_mode?[s.tab_exits||0,s.integrity_incidents||0,s.paste_attempts||0,INTEGRITY_REASON[s.integrity_reason]||'',s.status==='in_progress'&&s.integrity_locked_at?'Yes':'No']:[]),
      ...data.questions.map(q=>{const answer=by.get(q.id),mark=validRecordedMark(q,answer);return !submitted||mark===null?'':needsReview(answer)?mark+' (suggested)':mark;})];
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
  const [addingScripts,setAddingScripts]=useState(false);
  function openAppend(){setSelected(null);setOnlyFlagged(false);setAddingScripts(true);scrollTo(0,0);}
  function closeAppend(){setAddingScripts(false);setBatchBusy(false);}
  const markit=data?.assessment.workflow==='markit';
  const criterionMode=markit&&data.assessment.markit_metadata?.grade_mode==='criteria';
  const needsAi=(data?.submissions||[]).filter(s=>s.status!=='in_progress'&&s.answers.some(a=>!a.teacher_reviewed&&!aiMarkDetails(a)));
  const sourceFor=s=>markingSource(data?.assessment,data?.questions,{gateway:data?.markingGateway,scanned:s.work_key?.startsWith('assessments/scans/')});
  const unmarked=needsAi.filter(s=>sourceFor(s)&&!markingInProgress(s)&&(!markit||canMarkitAi(data,s)));
  const oldFlagged=markit?(data.submissions||[]).filter(s=>!markingInProgress(s)&&canMarkitAi(data,s)&&s.answers.some(a=>needsReview(a)&&aiMarkDetails(a)&&aiMarkDetails(a)?.review_version!==3)):[];
  const [bulkOutcome,setBulkOutcome]=useState(null),bulkLock=useRef(false);
  async function markClass(recheck=false){
    const selected=recheck?oldFlagged:unmarked;
    if(bulkLock.current||!selected.length)return;
    const containsScans=selected.some(s=>s.work_key?.startsWith('assessments/scans/')),online=selected.some(s=>sourceFor(s)==='online');
    if(!window.confirm((recheck?'Recheck flags for ':'Mark all ')+selected.length+' submitted learner scripts using the available marking criteria? Confirm permission to process these responses.'+(online?' Some papers require online reference research based only on teacher-entered question text; all such suggestions need teacher review.':'')+(containsScans?' Scanned papers may contain identifying information; remove unnecessary details where possible.':' Learner names are not sent separately.')))return;
    bulkLock.current=true;setError('');setInterrupted(false);setBulkOutcome(null);
    try{
      const result=await markLearnerBatch({
        submissions:selected.map(s=>({id:s.id,name:s.student_name,source:sourceFor(s)})),
        mark:s=>call('suggest-marks',{method:'POST',teacher:true,body:{id,submission_id:s.id,consent:true,online_reference:s.source==='online',retry_review:recheck}}),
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

  const submissions = useMemo(() => (data?.submissions || []).filter(s => !onlyFlagged || s.flagged_count > 0 || s.integrity_locked_at || s.integrity_incidents > 0 || s.paste_attempts>0), [data, onlyFlagged]);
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
    <TopBar/><LearnerReport key={current.id} data={data} submission={current} onSaved={saved} refresh={load} onClose={()=>{setSelected(null);scrollTo(0,0)}} onStep={step} onAddScripts={openAppend}/>
  </div>;
  return (
    <div className="assess acc acc-results">
      <TopBar/>
      <Link to={markit?"/assessment-centre/markit":"/assessment-centre"} className="acc-back"><ArrowLeft size={16}/>{markit?'My marking jobs':'My assessments'}</Link>
      <div className="acc-card">
        {markit&&<small className="acc-eyebrow">Markit · Private marking job</small>}<h1>{a.title}</h1>
        <p className="acc-muted">{stats.submitted} submitted · {data.submissions.length} students · {fmt(a.total_marks)} marks{stats.pending_scans>0?' · '+stats.pending_scans+' scanned paper(s) awaiting final marks':''}</p>
        <div className="acc-actions"><button onClick={load} disabled={!!bulkMarking}><RefreshCw size={15}/>Refresh</button><button onClick={download} disabled={!data.submissions.length||!!bulkMarking}><Download size={15}/>Download results</button>
          <ResultsPdfButton data={data} disabled={!data.submissions.length||!!bulkMarking||batchBusy} compact exports/>
          {markit&&a.status==='active'&&<button className="primary" disabled={!!bulkMarking||batchBusy||addingScripts||!markitAllowance(data)?.maxScripts} onClick={openAppend}><Plus size={16}/>Add more scripts</button>}
          {data.markingKeyConfigured&&(unmarked.length>0||bulkMarking)&&<button className="primary" disabled={!!bulkMarking||batchBusy||addingScripts} onClick={()=>markClass(false)}>{bulkMarking||'Mark all submitted work ('+unmarked.length+')'}</button>}
          {data.markingKeyConfigured&&oldFlagged.length>0&&<button disabled={!!bulkMarking||batchBusy||addingScripts} onClick={()=>markClass(true)}>Recheck flagged ({oldFlagged.length})</button>}
          {!markit&&(releasedNow?<button disabled={!!bulkMarking} onClick={()=>release(false)}>Withdraw results</button>:<button className="primary" disabled={!!bulkMarking} onClick={()=>release(true)}><Send size={15}/>Release results</button>)}
        </div>
        {markit&&interrupted&&<Notice tone="warn">Your scripts are saved. Some marking was interrupted; select Mark with AI to resume.</Notice>}{!markit&&releasedNow&&<section className="acc-card">
          <h3>Results released</h3><p>Learners can use the original assessment code or QR code with their surname and private password.</p>
        </section>}
        <details className="acc-extra-actions"><summary>{markit?'Source documents':'Assessment settings'}</summary><div className="acc-actions">
          {!markit&&<button onClick={()=>setSharing(true)}><QrCode size={15}/>{a.access_code}</button>}
          {!markit&&a.access_roster&&<small>{a.access_roster.group||'Selected group'} · {a.access_roster.entries.length} eligible learners</small>}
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
      {markit&&addingScripts&&<MarkitAppendScripts key={a.id} data={data} refresh={load} onClose={closeAppend} onBusy={setBatchBusy} onOutcome={setBulkOutcome}/>}
      {!markit&&<details className="acc-card no-print"><summary>Import paper scripts</summary>
        <ScannedScriptUpload assessment={a} refresh={load} disabled={!!bulkMarking||batchBusy} markingAvailable={data.markingKeyConfigured} onSelect={setSelected}/>
        <Suspense fallback={<p className="acc-muted">Loading QR paper batch tools…</p>}><BatchScannedScripts assessment={a} submissions={data.submissions} refresh={load} disabled={!!bulkMarking} markingAvailable={data.markingKeyConfigured} onBusyChange={setBatchBusy}/></Suspense>
      </details>}
      {markit&&markitAllowance(data)?.remaining===0&&<Notice tone="warn">Free marking allowance used. Manual review remains available.</Notice>}
      <div className="acc-card">
        <div className="acc-line"><h2>Student results</h2><label className="acc-check"><input type="checkbox" checked={onlyFlagged} onChange={e=>setOnlyFlagged(e.target.checked)}/>Needs review only</label></div>
        {!submissions.length?<p className="acc-muted">{onlyFlagged?'No students awaiting review.':'No students have joined yet.'}</p>:
          <div className="acc-student-list">{submissions.map(s=>{
            const preview=provisionalMarks(data.questions,s.answers),pending=s.flagged_count>0||preview.missing>0||['pending','processing','failed'].includes(s.auto_mark_status);
            const total=pending?preview.total:s.total_mark??preview.total,score=pending?preview.percentage:s.percentage??preview.percentage,grade=preview.complete?(s.grade??s.markit_draft?.grade):null;
            return <div className="acc-student-row" key={s.id}>
            <div><strong>{s.student_name}</strong>{s.roster_identifier&&<small>ID: {s.roster_identifier}</small>}{s.work_key?.startsWith('assessments/scans/')&&<small>Scanned paper</small>}{s.integrity_locked_at&&s.status==='in_progress'?<small className="acc-flag-note"><TriangleAlert size={13}/>Assessment locked</small>:s.status==='in_progress'?<small>In progress</small>:pending?<small className="acc-flag-note"><TriangleAlert size={13}/>{Math.max(s.flagged_count||0,preview.reviewed)} to review{preview.missing?' · '+preview.missing+' without marks':''}</small>:null}{a.exam_mode&&!markit&&(s.integrity_incidents>0||s.tab_exits>0)&&<small className="acc-flag-note">{s.integrity_incidents||s.tab_exits} integrity {(s.integrity_incidents||s.tab_exits)===1?'incident':'incidents'}</small>}{a.exam_mode&&!markit&&s.paste_attempts>0&&<small className="acc-flag-note">{s.paste_attempts} blocked paste/drop {s.paste_attempts===1?'attempt':'attempts'}</small>}</div>
            <div className="acc-student-score"><strong>{s.status==='in_progress'?'—':`${fmt(total)} / ${fmt(a.total_marks)}`}</strong>
              {s.status!=='in_progress'&&<small>{[!criterionMode&&score!=null?fmt(score)+'%':null,grade?'Grade '+grade:preview.missing?'Grade pending':'No grade',pending?'Provisional':null].filter(Boolean).join(' · ')}</small>}
            </div>
            <button disabled={!!bulkMarking||batchBusy||addingScripts} onClick={()=>{setSelected(s.id);scrollTo(0,0)}}>View results</button>
          </div>})}</div>}
      </div>
      {!markit&&sharing&&<div className="acc-modal" onClick={e=>e.target===e.currentTarget&&setSharing(false)}><div className="acc-modal-body"><h2>{a.title}</h2><SharePanel assessment={a} onClose={()=>setSharing(false)}/></div></div>}
    </div>
  );
}


