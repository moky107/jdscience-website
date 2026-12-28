import {AssignmentResults} from './Assignment.jsx';
import Paper from './Paper.jsx';
import {unpack} from './response.js';
import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft, ChevronLeft, ChevronRight, Download, ExternalLink, Lock, LockOpen, Pencil, Printer, QrCode, RefreshCw, Send, TriangleAlert, Users, X,
} from 'lucide-react';
import { call, formatDateTime, teacherToken } from './api.js';
import { Link, Notice, SharePanel, StatusBadge, TopBar, useCentre } from './AssessmentCentre.jsx';
import { markOf, needsReview, releaseLabel, typeLabel } from './marking.js';

const FLAG_LABEL = { green: 'Correct', amber: 'Check', red: 'Incorrect' };
export const Flag = ({ value, reviewed }) => (
  <span className={`acc-flag acc-flag-${value || 'none'}`} title={FLAG_LABEL[value] || 'Not marked'}>
    <i aria-hidden="true" />{reviewed && value === 'amber' ? 'Checked' : FLAG_LABEL[value] || 'Not marked'}
  </span>
);
const STATUS = { in_progress: 'In progress', submitted: 'Submitted', auto_submitted: 'Submitted (time up)' };
const fmt = n => (n == null ? '–' : Number.isInteger(Number(n)) ? String(n) : Number(n).toFixed(1));

function AnswerReview({ question, answer, onSaved, suggestion, imported }) {
  const [unlocked, setUnlocked] = useState(false);
  const [mark, setMark] = useState(answer ? String(markOf(answer)) : '0');
  const [note, setNote] = useState(answer?.teacher_note || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { setMark(answer ? String(markOf(answer)) : '0'); setNote(answer?.teacher_note || ''); setUnlocked(false); setError(''); }, [answer?.id, answer?.final_mark, answer?.suggested_mark, answer?.teacher_note]);
  if (!answer) return <div className="acc-review acc-muted">No answer recorded yet.</div>;
  const {text,items}=unpack(answer.student_answer);
  const locked = answer.flag_status !== 'amber' && !answer.teacher_reviewed && !unlocked;
  const awaiting = needsReview(answer);
  async function send(body) {
    setBusy(true); setError('');
    try { onSaved(await call('mark', { method: 'POST', teacher: true, body: { answer_id: answer.id, unlocked, ...body } })); }
    catch (e) { setError(e.message); }
    setBusy(false);
  }
  return (
    <div className={`acc-review acc-review-${answer.flag_status}${awaiting ? ' acc-awaiting' : ''}`}>
      <div className="acc-review-head">
        <b>Question {question.question_number}</b>
        <Flag value={answer.flag_status} reviewed={answer.teacher_reviewed} />
        <span className="acc-score">{fmt(markOf(answer))} / {fmt(question.marks_available)}</span>
      </div>
      {question.prompt && <p className="acc-stem">{question.prompt}</p>}
      <div className="acc-review-cols">
        <div><small className="acc-eyebrow">Learner’s answer</small><blockquote>{imported ? (suggestion?.transcription || 'Open the original script to review the learner’s response.') : [text,...items.map(a=>'Page '+a.p+': '+(a.d?'Drawing':a.t))].filter(Boolean).filter((t,i,l)=>l.indexOf(t)===i).join('\n') || <i className="acc-muted">No answer</i>}</blockquote></div>
        <div><small className="acc-eyebrow">Mark scheme</small><blockquote className="acc-scheme">{question.expected_answer || <i className="acc-muted">No expected answer entered</i>}</blockquote></div>
      </div>
      {suggestion && <div className="acc-card">
        <b>AI suggestion · {suggestion.mark ?? 'Manual review'} / {question.marks_available}</b>
        <p>{suggestion.evidence}</p>
        {!!suggestion.criteria?.length && <table className="acc-table"><thead><tr><th>Scheme criterion</th><th>Evidence</th><th>Marks</th></tr></thead><tbody>{suggestion.criteria.map((c,i)=><tr key={i}><td>{c.criterion}</td><td>{c.evidence}</td><td>{c.awarded}</td></tr>)}</tbody></table>}
        <p>Suggested feedback · {suggestion.feedback}</p>
        {suggestion.mark!==null && !answer.teacher_reviewed &&
          <button disabled={busy} onClick={()=>send({decision:'set',unlocked:true,mark:suggestion.mark,note:note || suggestion.feedback})}>
            {note ? 'Apply AI mark and keep my feedback' : 'Apply AI mark and feedback'}
          </button>}
      </div>}
      {answer.ai_reasoning && <p className="acc-reason">{answer.ai_reasoning}</p>}
      <div className="acc-review-actions no-print">
        {locked ? (
          <>
            <span className="acc-muted"><Lock size={14} /> Marked automatically: {fmt(answer.suggested_mark)} / {fmt(question.marks_available)}</span>
            <button type="button" onClick={() => setUnlocked(true)}><LockOpen size={15} />Unlock to change</button>
          </>
        ) : (
          <>
            {awaiting && !imported && <button type="button" className="primary" disabled={busy} onClick={() => send({ decision: 'accept' })}>Accept suggested mark ({fmt(answer.suggested_mark)})</button>}
            <label className="acc-inline-label">Mark
              <input type="number" min={0} max={question.marks_available} step="0.5" value={mark} onChange={e => setMark(e.target.value)} />
              <span>/ {fmt(question.marks_available)}</span>
            </label>
            <button type="button" disabled={busy || mark === ''} onClick={() => send({ decision: 'set', mark: Number(mark) })}>Save mark</button>
            {answer.teacher_reviewed && <button type="button" className="acc-link-btn" disabled={busy} onClick={() => send({ decision: 'reset' })}>Reset to suggested</button>}
          </>
        )}
      </div>
      <label className="acc-note no-print">Feedback for this answer <span className="acc-muted">(optional)</span>
        <textarea rows={1} value={note} onChange={e => setNote(e.target.value)} onBlur={() => note !== (answer.teacher_note || '') && send({ note })} maxLength={2000} />
      </label>
      {answer.teacher_note && <p className="acc-print-note">Feedback: {answer.teacher_note}</p>}
      <Notice tone="error">{error}</Notice>
    </div>
  );
}

function LearnerReport({ data, submission, onSaved, onClose, onStep, refresh }) {
  const [paper,setPaper]=useState('');
  const [suggestions,setSuggestions]=useState(submission.script_suggestions || []);
  const [working,setWorking]=useState(false);
  const [error,setError]=useState('');
  const id=data.assessment.id;
  async function suggest(){
    if(!window.confirm('Send the paper, scheme and this learner’s answers to OpenAI' + (data.markingGateway ? ' via Vercel AI Gateway' : '') + ' for marking? Confirm that you have permission. Review suggestions before applying them.'))return;
    setWorking(true); setError('');
    try {
      const out=await call('suggest-marks',{method:'POST',teacher:true,body:{id,submission_id:submission.id,consent:true}});
      setSuggestions(out.suggestions);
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
          <p className="acc-muted">{data.assessment.title} · {STATUS[submission.status]}{submission.submitted_at ? ` ${formatDateTime(submission.submitted_at)}` : ''}</p>
        </div>
        <div className="acc-summary">
          <div><b>{submission.work_key && submission.flagged_count ? 'Provisional · ' : ''}{fmt(submission.total_mark)} / {fmt(data.assessment.total_marks)}</b><span>Marks</span></div>
          <div><b>{submission.percentage == null ? '–' : `${fmt(submission.percentage)}%`}</b><span>Score</span></div>
          <div><b>{submission.grade || '–'}</b><span>Grade</span></div>
        </div>
      </div>
      <div className="acc-actions no-print">
        <button onClick={() => onStep(-1)}><ChevronLeft size={16} />Previous</button>
        <button onClick={() => onStep(1)}>Next<ChevronRight size={16} /></button>
        <button onClick={() => window.print()}><Printer size={16} />Print report</button>
        <button className="acc-icon" onClick={onClose} aria-label="Close learner report"><X size={16} /></button>
      </div>
      <div className="acc-actions no-print">
        {submission.work_key && <button onClick={async()=>{
          const tab=window.open('','_blank');
          try{const out=await call('script-file',{teacher:true,query:{id,submission_id:submission.id}});if(tab)tab.location=out.url;else location.assign(out.url)}
          catch(e){tab?.close();setError(e.message)}
        }}>Open original candidate script</button>}
        {!submission.work_key && /\.pdf$/i.test(data.assessment.paper_name) && <button onClick={async()=>{
          if(paper)return setPaper('');
          try {setPaper((await call('file',{teacher:true,query:{id}})).url)} catch(e){setError(e.message)}
        }}>{paper?'Hide':'View'} annotated paper</button>}
        {submission.status!=='in_progress' && data.assessment.mark_scheme_name &&
          (data.markingKeyConfigured ?
          <button disabled={working} onClick={suggest}>{working?'Checking against scheme…':'Mark with AI using uploaded scheme'}</button> :
          <Notice tone="warn">AI marking is unavailable. The server needs an AI credential. You can still review and mark answers manually.</Notice>)}
      </div>
      {submission.auto_ai_state==='pending'&&<button disabled={working} onClick={async()=>{setWorking(true);try{await call('teacher-auto-ai-mark',{method:'POST',teacher:true,body:{id,submission_id:submission.id}});await refresh()}catch(e){setError(e.message)}finally{setWorking(false)}}}>Run pending automatic marking</button>}
      {submission.auto_ai_state&&<p className="acc-muted">Automatic AI marking: {submission.auto_ai_state.replaceAll('_',' ')}</p>}
      <Notice tone="error">{error}</Notice>
      {paper && <div className="acc-paper" style={{height:'75vh'}}><Paper url={paper} questions={data.questions}
        answers={Object.fromEntries(submission.answers.map(a=>[a.question_id,a.student_answer]))}/></div>}
      {flagged > 0 && <Notice tone="warn"><TriangleAlert size={15} /> {flagged} answer{flagged === 1 ? '' : 's'} flagged amber need{flagged === 1 ? 's' : ''} your decision. {submission.work_key ? 'The total is incomplete until you save all marks.' : 'The total includes the suggested marks until you decide.'}</Notice>}
      {submission.status === 'in_progress' && <Notice>This learner has not submitted yet.</Notice>}
      {data.questions.map(q => (
        <AnswerReview imported={!!submission.work_key} suggestion={suggestions.find(r=>r.id===q.id)||byQuestion.get(q.id)?.auto_ai_suggestion} key={q.id} question={q} answer={byQuestion.get(q.id)} onSaved={onSaved} />
      ))}
    </div>
  );
}

function ScriptImports({data,refresh}){
  const [files,setFiles]=useState([]),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const [permission,setPermission]=useState(false);
  const imported=data.submissions.filter(s=>s.work_key);
  async function upload(){
    setBusy(true);setMessage('');
    const failed=[];
    try{
      const token=await teacherToken();
      if(!token)throw Error('Please sign in again.');
      for(let i=0;i<files.length;i++){
        const item=files[i];
        setMessage('Uploading '+(i+1)+' of '+files.length+'…');
        try{
          const query=new URLSearchParams({action:'import-script',id:data.assessment.id,candidate:item.reference,ext:item.file.name.split('.').pop().toLowerCase(),permission:'1'});
          const response=await fetch('/api/assessment-centre?'+query,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/octet-stream'},body:item.file});
          const result=await response.json();
          if(!response.ok)throw Error(result.error||'Upload failed.');
        }catch(e){failed.push({...item,error:e.message})}
      }
      setFiles(failed);
      setMessage(failed.length?failed.length+' script(s) could not be imported. Check the errors and retry.':'All selected scripts imported. Open each learner to review, or prepare AI suggestions for the class.');
      await refresh();
    }catch(e){setMessage(e.message)}
    finally{setBusy(false)}
  }
  async function markBatch(){
    const pending=imported.filter(s=>!s.script_suggestions?.length);
    if(!pending.length || !confirm('Send the selected candidate scripts, paper and mark scheme to OpenAI'+(data.markingGateway?' via Vercel AI Gateway':'')+'? Confirm authorisation. Every mark must be reviewed by a teacher.'))return;
    setBusy(true);let failed=[];
    try{
      for(let i=0;i<pending.length;i++){
        const s=pending[i];setMessage('Preparing suggestions '+(i+1)+' of '+pending.length+'…');
        try{await call('suggest-marks',{method:'POST',teacher:true,body:{id:data.assessment.id,submission_id:s.id,consent:true}})}
        catch(e){failed.push(s.student_name+': '+e.message)}
      }
      setMessage(failed.length?'Some scripts could not be marked: '+failed.join('; '):'Draft marks ready. Review every question before reporting the results.');
      await refresh();
    }finally{setBusy(false)}
  }
  return <section className="acc-card no-print">
    <h2>Mark completed papers</h2>
    <p>Upload one PDF per candidate (or a single PNG, JPEG or WebP image). Use candidate references instead of names and remove identifying details from scripts. Maximum 4 MB per file.</p>
    <label>Select completed scripts<input type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.webp" disabled={busy} onChange={e=>setFiles(Array.from(e.target.files).map((file,i)=>({file,reference:'Candidate '+(imported.length+i+1)})))}/></label>
    {files.map((f,i)=><div key={i} className="acc-line"><label>{f.file.name}<input value={f.reference} maxLength={120} disabled={busy} onChange={e=>setFiles(a=>a.map((x,j)=>i===j?{...x,reference:e.target.value}:x))}/></label>{f.error&&<Notice tone="error">{f.error}</Notice>}</div>)}
    <label className="acc-check"><input type="checkbox" checked={permission} disabled={busy} onChange={e=>setPermission(e.target.checked)}/> I am authorised to upload and process these scripts.</label>
    <div className="acc-actions">
      <button className="primary" disabled={busy||!permission||!files.length||files.some(f=>!f.reference.trim()||f.file.size>4000000||!f.file.size)} onClick={upload}>Import scripts</button>
      <button disabled={busy||!data.markingKeyConfigured||!imported.some(s=>!s.script_suggestions?.length)} onClick={markBatch}>Prepare AI suggestions for unmarked scripts</button>
    </div>
    <p role="status" aria-live="polite">{message}</p>
    {!!imported.length&&<p className="acc-muted">Imported papers have private teacher reports, not learner login codes. Results are provisional until every mark has been checked.</p>}
  </section>
}
function toCsv(data) {
  const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['Name', 'Status', 'Submitted', 'Total', 'Available', 'Percentage', 'Grade', 'Awaiting review', ...data.questions.map(q => `Q${q.question_number}`)];
  const rows = data.submissions.map(s => {
    const by = new Map(s.answers.map(a => [a.question_id, a]));
    return [s.student_name, s.work_key ? (s.flagged_count ? 'Imported - provisional' : 'Imported - reviewed') : STATUS[s.status], s.submitted_at ? new Date(s.submitted_at).toLocaleString('en-GB') : '', s.total_mark, data.assessment.total_marks, s.percentage, s.grade, s.flagged_count,
      ...data.questions.map(q => (by.get(q.id) ? markOf(by.get(q.id)) : ''))];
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
  const load = () => call('results', { teacher: true, query: { id } }).then(d => { setData(d); setError(''); }).catch(e => setError(e.message));
  useEffect(() => { load(); }, [id]);

  const submissions = useMemo(() => (data?.submissions || []).filter(s => !onlyFlagged || s.flagged_count > 0), [data, onlyFlagged]);
  const current = data?.submissions.find(s => s.id === selected);

  function saved({ answer, submission }) {
    setData(d => ({
      ...d,
      submissions: d.submissions.map(s => (s.id !== submission.id ? s : { ...s, ...submission, answers: s.answers.map(a => (a.id === answer.id ? answer : a)) })),
    }));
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

  return (
    <div className={`assess acc acc-results${current ? ' acc-printing-report' : ''}`}>
      <TopBar />
      <Link to="/assessment-centre" className="acc-back no-print"><ArrowLeft size={16} />My Assessments</Link>
      <div className="acc-card acc-results-head no-print">
        <div>
          <small className="acc-eyebrow">{typeLabel(a.type)}{a.subject ? ` · ${a.subject}` : ''}{a.qualification ? ` · ${a.qualification}` : ''}{a.exam_board ? ` · ${a.exam_board}` : ''}</small>
          <h1>{a.title} <StatusBadge value={a.availability} /></h1>
          <p className="acc-muted">{formatDateTime(a.start_time)} – {formatDateTime(a.end_time)}{a.duration_minutes ? ` · ${a.duration_minutes}-minute time limit` : ''} · {a.question_count} questions · {fmt(a.total_marks)} marks</p>
          <p className="acc-muted">Results: {releaseLabel(a.results_release)}{a.results_release !== 'immediately' && (releasedNow ? ' (released to learners)' : ' (not yet released)')}</p>
        </div>
        <div className="acc-actions">
          <button className="acc-code-chip" onClick={() => setSharing(true)}><QrCode size={15} />{a.access_code}</button>
          {a.paper_url && <button onClick={() => openFile('paper')}><ExternalLink size={15} />Question paper</button>}
          {a.mark_scheme_url && <button onClick={() => openFile('mark_scheme')}><ExternalLink size={15} />Mark scheme</button>}
          <button onClick={() => go(`/assessment-centre/edit/${id}`)}><Pencil size={15} />Edit</button>
          {a.results_release !== 'immediately' && (a.results_released
            ? <button onClick={() => release(false)}>Withdraw results</button>
            : <button className="primary" onClick={() => release(true)}><Send size={15} />Release results now</button>)}
          <button onClick={download} disabled={!data.submissions.length}><Download size={15} />Download CSV</button>
          <button className="acc-icon" onClick={load} aria-label="Refresh"><RefreshCw size={15} /></button>
        </div>
      </div>
      <Notice tone="error">{error}</Notice>

      {a.paper_url && a.mark_scheme_url && !current && <ScriptImports data={data} refresh={load}/>}
      <div className="acc-stats no-print">
        <div><b>{stats.submitted}</b><span>Submitted</span></div>
        <div><b>{stats.in_progress}</b><span>In progress</span></div>
        <div><b>{stats.average_percentage == null ? '–' : `${fmt(stats.average_percentage)}%`}</b><span>Class average</span></div>
        <div><b>{stats.highest == null ? '–' : `${fmt(stats.highest)}% / ${fmt(stats.lowest)}%`}</b><span>Highest / lowest</span></div>
        <div className={stats.awaiting_review ? 'acc-stat-warn' : ''}><b>{stats.awaiting_review}</b><span>Answers to review</span></div>
      </div>

      {current && <LearnerReport refresh={load} key={current.id} data={data} submission={current} onSaved={saved} onClose={() => setSelected(null)} onStep={step} />}

      <div className="acc-card no-print">
        <div className="acc-line"><h2><Users size={18} /> Learners</h2>
          <label className="acc-check"><input type="checkbox" checked={onlyFlagged} onChange={e => setOnlyFlagged(e.target.checked)} /> Only show learners with answers to review</label>
        </div>
        {!data.submissions.length ? <p className="acc-muted">No learners have joined yet. Share the access code <b>{a.access_code}</b> with your class.</p> : (
          <div className="acc-table-wrap">
            <table className="acc-table">
              <thead><tr><th>Name</th><th>Status</th><th>Mark</th><th>Score</th><th>Grade</th><th>To review</th><th><span className="acc-sr">Open</span></th></tr></thead>
              <tbody>
                {submissions.map(s => (
                  <tr key={s.id} className={s.id === selected ? 'acc-current-row' : ''}>
                    <td><button className="acc-link-btn acc-title" onClick={() => setSelected(s.id)}>{s.student_name}</button></td>
                    <td>{s.work_key ? (s.flagged_count ? 'Imported · review required' : 'Imported · reviewed') : STATUS[s.status]}<div className="acc-muted acc-small">{s.submitted_at ? formatDateTime(s.submitted_at) : `Started ${formatDateTime(s.started_at)}`}</div></td>
                    <td>{s.status === 'in_progress' ? '–' : `${fmt(s.total_mark)} / ${fmt(a.total_marks)}`}</td>
                    <td>{s.percentage == null || s.status === 'in_progress' ? '–' : `${fmt(s.percentage)}%`}</td>
                    <td>{s.status === 'in_progress' ? '–' : s.grade || '–'}</td>
                    <td>{s.flagged_count ? <span className="acc-flag-note"><TriangleAlert size={13} />{s.flagged_count}</span> : <span className="acc-muted">None</span>}</td>
                    <td><button onClick={() => setSelected(s.id)}>{s.flagged_count ? 'Review' : 'View'}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="acc-card no-print">
        <h2>Question-by-question breakdown</h2>
        <div className="acc-table-wrap">
          <table className="acc-table">
            <thead><tr><th>Question</th><th>Marks</th><th>Class average</th><th>Traffic lights</th><th>Awaiting review</th></tr></thead>
            <tbody>
              {stats.breakdown.map(b => {
                const n = b.green + b.amber + b.red;
                return (
                  <tr key={b.question_id}>
                    <td>Q{b.question_number}</td>
                    <td>{fmt(b.marks_available)}</td>
                    <td>{b.average == null ? '–' : <><b>{fmt(b.average)}</b> <span className="acc-muted">({fmt(b.percentage)}%)</span><div className="acc-bar"><i style={{ width: `${b.percentage || 0}%` }} /></div></>}</td>
                    <td>{n ? <div className="acc-lights" title={`${b.green} green, ${b.amber} amber, ${b.red} red`}>
                      {b.green > 0 && <i className="acc-l-green" style={{ flex: b.green }}>{b.green}</i>}
                      {b.amber > 0 && <i className="acc-l-amber" style={{ flex: b.amber }}>{b.amber}</i>}
                      {b.red > 0 && <i className="acc-l-red" style={{ flex: b.red }}>{b.red}</i>}
                    </div> : '–'}</td>
                    <td>{b.awaiting || <span className="acc-muted">0</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="acc-muted acc-small">Grades use these boundaries: {a.boundaries.map(b => `${b.grade} ${b.min}%`).join(', ')}.</p>
      </div>
      {sharing && <div className="acc-modal" onClick={e => e.target === e.currentTarget && setSharing(false)}><div className="acc-modal-body"><h2>{a.title}</h2><SharePanel assessment={a} onClose={() => setSharing(false)} /></div></div>}
    </div>
  );
}
