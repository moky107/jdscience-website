import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft, ChevronLeft, ChevronRight, Download, ExternalLink, Lock, LockOpen, Pencil, Printer, QrCode, RefreshCw, Send, TriangleAlert, Users, X,
} from 'lucide-react';
import { call, formatDateTime } from './api.js';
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

function AnswerReview({ question, answer, onSaved, submitted }) {
  const [draft, setDraft] = useState(null);
  const [topic, setTopic] = useState('');
  async function review() {
    setBusy(true); setError(''); setDraft(null);
    try {
      const result = await call('review', { teacher: true, method: 'POST', body: { answer_id: answer.id, topic } });
      setDraft(result);
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  const [unlocked, setUnlocked] = useState(false);
  const [mark, setMark] = useState(answer ? String(markOf(answer)) : '0');
  const [note, setNote] = useState(answer?.teacher_note || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { setMark(answer ? String(markOf(answer)) : '0'); setNote(answer?.teacher_note || ''); setUnlocked(false); setError(''); }, [answer?.id, answer?.final_mark, answer?.suggested_mark, answer?.teacher_note]);
  if (!answer) return <div className="acc-review acc-muted">No answer recorded yet.</div>;
  const locked = answer.flag_status !== 'amber' && !answer.teacher_reviewed && !unlocked;
  const awaiting = needsReview(answer);
  const revision = draft?.source ? [draft.revision, draft.source].filter(Boolean).join(' ') : '';
  async function send(body) {
    setBusy(true); setError('');
    try { onSaved(await call('mark', { method: 'POST', teacher: true, body: { answer_id: answer.id, unlocked, ...body } })); setDraft(null); }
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
      <div className="acc-review-cols">
        <div><small className="acc-eyebrow">Learner’s answer</small><blockquote>{answer.student_answer || <i className="acc-muted">No answer</i>}</blockquote></div>
        <div><small className="acc-eyebrow">Mark scheme</small><blockquote className="acc-scheme">{question.expected_answer || <i className="acc-muted">No expected answer entered</i>}</blockquote></div>
      </div>
      {answer.ai_reasoning && <p className="acc-reason">{answer.ai_reasoning}</p>}
      {submitted && answer.student_answer?.trim() && <details className="no-print acc-ai">
        <summary>Review against the mark scheme with AI</summary>
        <p>Only use with authorised, anonymised work. OpenAI receives this answer, the question paper, marking criteria and scheme. Check the draft before saving. Usage charges may apply.</p>
        <label>Optional curriculum search
          <input value={topic} disabled={busy} maxLength={120} placeholder="Topic only, e.g. GCSE Biology osmosis" onChange={e => setTopic(e.target.value)} />
        </label>
        <p className="acc-small">Use a public topic only. Search results support revision and do not affect the mark.</p>
        <button type="button" disabled={busy} onClick={review}>{busy ? 'Working…' : 'Draft mark and feedback'}</button>
        {draft && <>
          <p><b>Scheme evidence · {draft.reference}</b></p><p>{draft.evidence}</p>
          {draft.source ? <p>{draft.revision} <a href={draft.source} target="_blank" rel="noreferrer">Check official curriculum source</a>
            <button type="button" onClick={() => setDraft({ ...draft, note: draft.note + '\nRevision: ' + revision })} disabled={draft.note.includes(draft.source) || draft.note.length + revision.length + 12 > 2000}>Include revision advice and link</button></p>
            : <p>No curriculum link added.</p>}
          <label>Proposed mark out of {question.marks_available}
            <input type="number" min="0" max={question.marks_available} step="0.5" value={draft.mark} onChange={e => setDraft({ ...draft, mark: e.target.value })} />
          </label>
          <label>Draft feedback<textarea rows={5} maxLength={2000} value={draft.note} onChange={e => setDraft({ ...draft, note: e.target.value })} /></label>
          <p>Approving replaces the current mark and feedback. Released results update immediately.</p>
          <button type="button" className="primary" disabled={busy || draft.mark === '' || Number(draft.mark) < 0 || Number(draft.mark) > question.marks_available || !Number.isInteger(Number(draft.mark)*2)}
            onClick={() => send({ decision: 'set', unlocked: true, mark: Number(draft.mark), note: draft.note })}>Approve mark and feedback</button>
          <button type="button" disabled={busy} onClick={() => setDraft(null)}>Discard draft</button>
        </>}
      </details>}
      <div className="acc-review-actions no-print">
        {locked ? (
          <>
            <span className="acc-muted"><Lock size={14} /> Marked automatically: {fmt(answer.suggested_mark)} / {fmt(question.marks_available)}</span>
            <button type="button" onClick={() => setUnlocked(true)}><LockOpen size={15} />Unlock to change</button>
          </>
        ) : (
          <>
            {awaiting && <button type="button" className="primary" disabled={busy} onClick={() => send({ decision: 'accept' })}>Accept suggested mark ({fmt(answer.suggested_mark)})</button>}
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

function LearnerReport({ data, submission, onSaved, onClose, onStep }) {
  const byQuestion = new Map(submission.answers.map(a => [a.question_id, a]));
  const flagged = submission.answers.filter(needsReview).length;
  return (
    <div className="acc-card acc-report">
      <div className="acc-report-head">
        <div>
          <small className="acc-eyebrow">Learner report</small>
          <h2>{submission.student_name}</h2>
          <p className="acc-muted">{data.assessment.title} · {STATUS[submission.status]}{submission.submitted_at ? ` ${formatDateTime(submission.submitted_at)}` : ''}</p>
        </div>
        <div className="acc-summary">
          <div><b>{fmt(submission.total_mark)} / {fmt(data.assessment.total_marks)}</b><span>Marks</span></div>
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
      {flagged > 0 && <Notice tone="warn"><TriangleAlert size={15} /> {flagged} answer{flagged === 1 ? '' : 's'} flagged amber need{flagged === 1 ? 's' : ''} your decision. The total includes the suggested marks until you decide.</Notice>}
      {submission.status === 'in_progress' && <Notice>This learner has not submitted yet.</Notice>}
      {data.questions.map(q => (
        <AnswerReview key={submission.id + q.id} submitted={submission.status !== 'in_progress'} question={q} answer={byQuestion.get(q.id)} onSaved={onSaved} />
      ))}
    </div>
  );
}

function toCsv(data) {
  const esc = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const head = ['Name', 'Status', 'Submitted', 'Total', 'Available', 'Percentage', 'Grade', 'Awaiting review', ...data.questions.map(q => `Q${q.question_number}`)];
  const rows = data.submissions.map(s => {
    const by = new Map(s.answers.map(a => [a.question_id, a]));
    return [s.student_name, STATUS[s.status], s.submitted_at ? new Date(s.submitted_at).toLocaleString('en-GB') : '', s.total_mark, data.assessment.total_marks, s.percentage, s.grade, s.flagged_count,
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
    try { const { url } = await call('file', { teacher: true, query: { id, document: kind } }); tab.location = url; }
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

      <div className="acc-stats no-print">
        <div><b>{stats.submitted}</b><span>Submitted</span></div>
        <div><b>{stats.in_progress}</b><span>In progress</span></div>
        <div><b>{stats.average_percentage == null ? '–' : `${fmt(stats.average_percentage)}%`}</b><span>Class average</span></div>
        <div><b>{stats.highest == null ? '–' : `${fmt(stats.highest)}% / ${fmt(stats.lowest)}%`}</b><span>Highest / lowest</span></div>
        <div className={stats.awaiting_review ? 'acc-stat-warn' : ''}><b>{stats.awaiting_review}</b><span>Answers to review</span></div>
      </div>

      {current && <LearnerReport data={data} submission={current} onSaved={saved} onClose={() => setSelected(null)} onStep={step} />}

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
                    <td>{STATUS[s.status]}<div className="acc-muted acc-small">{s.submitted_at ? formatDateTime(s.submitted_at) : `Started ${formatDateTime(s.started_at)}`}</div></td>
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
