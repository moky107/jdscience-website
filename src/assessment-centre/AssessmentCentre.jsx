import Scanner from './Scanner.jsx';
import React, { createContext, useContext, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowRight, Archive, ArchiveRestore, ChartColumn, ClipboardList, Copy, Download, FileCheck2, GraduationCap,
  KeyRound, LogOut, Maximize2, Pencil, Plus, QrCode, ScanText, Trash2, TriangleAlert, X,
} from 'lucide-react';
import '../assessment/assessment.css';
import './centre.css';
import { call, currentTeacher, getConfig, onTeacherChange, signIn, signOut, signUp, formatDateTime } from './api.js';
import { availability, normaliseCode, typeLabel } from './marking.js';
import CreateAssessment from './CreateAssessment.jsx';
import Results from './Results.jsx';
import { Join, Sit } from './Learner.jsx';

const Centre = createContext(null);
export const useCentre = () => useContext(Centre);

export function Link({ to, children, ...props }) {
  const { go } = useCentre();
  return <a href={to} onClick={e => { if (e.metaKey || e.ctrlKey || e.button) return; e.preventDefault(); go(to); }} {...props}>{children}</a>;
}

export function TopBar({ children }) {
  return (
    <div className="ac-top acc-top">
      <a href="/"><img src="/jdscience-logo.webp" width="44" alt="" />JD Science</a>
      <Link to="/assessment-centre" className="acc-brand">Assessment Centre</Link>
      <div className="acc-top-right">{children}</div>
    </div>
  );
}

export function Notice({ tone = 'info', children }) {
  if (!children) return null;
  return <div className={`acc-notice acc-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>{children}</div>;
}

const STATUS_LABEL = { scheduled: 'Scheduled', open: 'Open', closed: 'Closed', archived: 'Archived' };
export const StatusBadge = ({ value }) => <span className={`acc-badge acc-${value}`}>{STATUS_LABEL[value] || value}</span>;

export function joinLink(code) { return `${location.origin}/assessment-centre/join?code=${code}`; }

export function SharePanel({ assessment, onClose }) {
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState('');
  const [big, setBig] = useState(false);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const status = availability(assessment, now);
  const link = joinLink(assessment.access_code);
  useEffect(() => { QRCode.toDataURL(link, { width: 480, margin: 1, color: { dark: '#0b3d3a', light: '#ffffff' } }).then(setQr); }, [link]);
  const copy = (value, what) => navigator.clipboard?.writeText(value).then(() => { setCopied(what); setTimeout(() => setCopied(''), 1800); });
  return (
    <div className="acc-share">
      {onClose && <button className="acc-icon acc-close" onClick={onClose} aria-label="Close"><X size={18} /></button>}
      <div>
        <p role="status">
          <strong>{STATUS_LABEL[status]}</strong>{' '}
          {status === 'scheduled' && <> · Opens {formatDateTime(assessment.start_time)}</>}
          {status === 'open' && <> · Closes {formatDateTime(assessment.end_time)}</>}
          {status === 'closed' && <> · Closed {formatDateTime(assessment.end_time)}</>}
          {status === 'archived' ? ' · Restore this assessment before sharing.' :
            <> · <Link to={`/assessment-centre/edit/${assessment.id}`}>Edit times</Link></>}
        </p>
        <small className="acc-eyebrow">Access code</small>
        <div className="acc-code" aria-label={`Access code ${assessment.access_code.split('').join(' ')}`}>{assessment.access_code}</div>
        <p>Learners go to <b>{location.host}/assessment-centre/join</b> and enter this code, or scan the QR code.</p>
        <div className="acc-actions">
          <button onClick={() => copy(assessment.access_code, 'code')}><Copy size={16} />{copied === 'code' ? 'Copied' : 'Copy code'}</button>
          <button onClick={() => copy(link, 'link')}><Copy size={16} />{copied === 'link' ? 'Copied' : 'Copy link'}</button>
          {qr && <a className="acc-button" href={qr} download={`${assessment.access_code}-qr.png`}><Download size={16} />Download QR</a>}
          <button onClick={() => setBig(true)}><Maximize2 size={16} />Show on screen</button>
        </div>
      </div>
      {qr ? <img className="acc-qr" src={qr} alt={`QR code linking to ${link}`} /> : <div className="acc-qr" />}
      {big && (
        <div className="acc-projector" role="dialog" aria-modal="true" aria-label="Access code for the class">
          <button className="acc-icon acc-close" onClick={() => setBig(false)} aria-label="Close"><X size={28} /></button>
          <h2>{assessment.title}</h2>
          <p>Go to <b>{location.host}/assessment-centre/join</b></p>
          <div className="acc-code acc-code-xl">{assessment.access_code}</div>
          {qr && <img src={qr} alt="" />}
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ landing page
function TeacherAuth({ onSignedIn, supabaseAuth }) {
  const [mode, setMode] = useState('signin');
  const [form, setForm] = useState({ email: '', password: '', name: '', institution: '' });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const set = key => e => setForm(f => ({ ...f, [key]: e.target.value }));
  async function submit(e) {
    e.preventDefault();
    setBusy(true); setMessage(null);
    try {
      if (mode === 'signin') onSignedIn(await signIn(form.email, form.password));
      else {
        if (form.password.length < 8) throw new Error('Please choose a password of at least 8 characters.');
        const out = await signUp(form);
        if (out.confirmEmail) setMessage({ tone: 'success', text: 'Account created. Please check your email and click the confirmation link, then sign in here.' });
        else onSignedIn(out.teacher);
      }
    } catch (error) { setMessage({ tone: 'error', text: error.message }); }
    setBusy(false);
  }
  return (
    <form className="acc-card" onSubmit={submit}>
      <div className="acc-card-head"><i><GraduationCap size={22} /></i><div><h2>Teachers and lecturers</h2><span>Set and mark assessments</span></div></div>
      <div className="acc-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={mode === 'signin'} onClick={() => { setMode('signin'); setMessage(null); }}>Sign in</button>
        <button type="button" role="tab" aria-selected={mode === 'signup'} onClick={() => { setMode('signup'); setMessage(null); }}>Create an account</button>
      </div>
      {mode === 'signup' && <>
        <label>Full name<input required autoComplete="name" value={form.name} onChange={set('name')} /></label>
        <label>School, college or organisation <span className="acc-muted">(optional)</span><input autoComplete="organization" value={form.institution} onChange={set('institution')} /></label>
      </>}
      <label>Email address<input required type="email" autoComplete="email" value={form.email} onChange={set('email')} /></label>
      <label>Password<input required type="password" minLength={mode === 'signup' ? 8 : undefined} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} value={form.password} onChange={set('password')} /></label>
      <Notice tone={message?.tone}>{message?.text}</Notice>
      <button className="primary acc-wide-btn" disabled={busy}>{busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create my free account'}</button>
      {mode === 'signin' && supabaseAuth && <p className="acc-muted acc-small">Forgotten your password? Use “Forgot password” on the <a href="/">JD Science sign-in</a> page.</p>}
    </form>
  );
}

function LearnerCodeBox() {
  const { go } = useCentre();
  const [code, setCode] = useState('');
  return (
    <form className="acc-card" onSubmit={e => { e.preventDefault(); go(`/assessment-centre/join?code=${normaliseCode(code)}`); }}>
      <div className="acc-card-head"><i className="acc-learner"><KeyRound size={22} /></i><div><h2>Learners</h2><span>Join with the code from your teacher</span></div></div>
      <label>Access code<input className="acc-code-input" value={code} onChange={e => setCode(normaliseCode(e.target.value))} placeholder="e.g. K7Q4PX" autoCapitalize="characters" autoComplete="off" spellCheck="false" /></label>
      <button className="primary acc-wide-btn" disabled={code.length !== 6}>Join assessment <ArrowRight size={16} /></button>
      <Scanner onCode={value => go(`/assessment-centre/join?code=${value}`)} />
      <p className="acc-muted acc-small">No account needed. You will enter your name on the next screen.</p>
    </form>
  );
}

function Home({ onSignedIn }) {
  const { config } = useCentre();
  return (
    <div className="assess acc">
      <TopBar><Link to="/assessment-centre/join">Join an assessment</Link></TopBar>
      <section className="ac-hero acc-hero">
        <small>FOR TEACHERS, LECTURERS AND TUTORS ACROSS THE UK</small>
        <h2>Assessment Centre</h2>
        <p>Upload your question paper and mark scheme, share a six-character code, and let the Assessment Centre mark every answer. Confident marks are flagged green or red; anything uncertain is flagged amber with a suggested mark for you to check.</p>
      </section>
      {!config.available && <Notice tone="error">{config.notice}</Notice>}
      {config.available && config.mode !== 'supabase' && <Notice tone="warn">{config.notice}</Notice>}
      <div className="acc-two">
        <LearnerCodeBox />
        {config.available ? <TeacherAuth onSignedIn={onSignedIn} supabaseAuth={config.auth === 'supabase'} /> : <div className="acc-card"><h2>Teachers and lecturers</h2><p>Teacher sign-in will be available again shortly.</p></div>}
      </div>
      <div className="acc-features">
        <div><ScanText size={20} /><b>Any paper, any subject</b><span>PDF, Word or photos of your paper, from primary to higher education.</span></div>
        <div><FileCheck2 size={20} /><b>Marked for you</b><span>Multiple choice, numerical and short answers are marked automatically.</span></div>
        <div><ChartColumn size={20} /><b>Clear results</b><span>Totals, percentages, grades and a question-by-question breakdown.</span></div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ dashboard
function Dashboard({ teacher, onSignOut }) {
  const { go, config } = useCentre();
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [sharing, setSharing] = useState(null);
  const load = () => call('list', { teacher: true }).then(d => { setItems(d.assessments); setError(''); }).catch(e => { setError(e.message); if (e.status === 401) onSignOut(); });
  useEffect(() => { load(); }, []);
  async function act(action, a) {
    try {
      if (action === 'delete') {
        if (!confirm(`Delete “${a.title}” and all of its submissions? This cannot be undone.`)) return;
        await call('delete', { method: 'POST', teacher: true, body: { id: a.id } });
      } else await call('update', { method: 'POST', teacher: true, body: { id: a.id, status: action === 'archive' ? 'archived' : 'active' } });
      load();
    } catch (e) { setError(e.message); }
  }
  return (
    <div className="assess acc">
      <TopBar>
        <Link className="acc-button" to="/assessment-centre/join"><QrCode size={18} />Learner join page</Link>
        <span className="acc-muted">{teacher.name || teacher.email}</span>
        <button className="acc-link-btn" onClick={onSignOut}><LogOut size={16} />Sign out</button>
      </TopBar>
      {config.mode !== 'supabase' && <Notice tone="warn">{config.notice}</Notice>}
      <div className="acc-head">
        <div><h1>My Assessments</h1><p className="acc-muted">Only you can see these assessments and their results.</p></div>
        <button className="primary acc-big" onClick={() => go('/assessment-centre/new')}><Plus size={18} />Create assessment</button>
      </div>
      <Notice tone="error">{error}</Notice>
      {items === null && !error && <p className="acc-muted">Loading your assessments…</p>}
      {items?.length === 0 && (
        <div className="acc-empty">
          <ClipboardList size={36} />
          <h2>No assessments yet</h2>
          <p>Create your first assessment: upload the paper and mark scheme, set the times, and share the code with your class.</p>
          <button className="primary" onClick={() => go('/assessment-centre/new')}><Plus size={16} />Create assessment</button>
        </div>
      )}
      {items?.length > 0 && (
        <div className="acc-table-wrap">
          <table className="acc-table">
            <thead><tr><th>Assessment</th><th>Type</th><th>Access code</th><th>Submissions</th><th>Status</th><th><span className="acc-sr">Actions</span></th></tr></thead>
            <tbody>
              {items.map(a => (
                <tr key={a.id}>
                  <td><Link to={`/assessment-centre/results/${a.id}`} className="acc-title">{a.title}</Link><div className="acc-muted acc-small">{[a.subject, a.qualification, a.exam_board].filter(Boolean).join(' · ')}</div><div className="acc-muted acc-small">{formatDateTime(a.start_time)} – {formatDateTime(a.end_time)}</div></td>
                  <td>{typeLabel(a.type)}</td>
                  <td><button className="acc-code-chip" onClick={() => setSharing(a)} title="Show code and QR code"><QrCode size={15} />{a.access_code} · Show QR</button></td>
                  <td><b>{a.submitted_count}</b> submitted{a.submission_count > a.submitted_count && <div className="acc-muted acc-small">{a.submission_count - a.submitted_count} in progress</div>}{a.flagged_count > 0 && <div className="acc-flag-note"><TriangleAlert size={13} />{a.flagged_count} to review</div>}</td>
                  <td><StatusBadge value={a.availability} /></td>
                  <td className="acc-row-actions">
                    <button className="primary" onClick={() => go(`/assessment-centre/results/${a.id}`)}>View results</button>
                    <button className="acc-icon" title="Edit" aria-label={`Edit ${a.title}`} onClick={() => go(`/assessment-centre/edit/${a.id}`)}><Pencil size={16} /></button>
                    {a.status === 'archived'
                      ? <button className="acc-icon" title="Restore" aria-label={`Restore ${a.title}`} onClick={() => act('restore', a)}><ArchiveRestore size={16} /></button>
                      : <button className="acc-icon" title="Archive" aria-label={`Archive ${a.title}`} onClick={() => act('archive', a)}><Archive size={16} /></button>}
                    <button className="acc-icon acc-danger" title="Delete" aria-label={`Delete ${a.title}`} onClick={() => act('delete', a)}><Trash2 size={16} /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {sharing && <div className="acc-modal" onClick={e => e.target === e.currentTarget && setSharing(null)}><div className="acc-modal-body"><h2>{sharing.title}</h2><SharePanel assessment={sharing} onClose={() => setSharing(null)} /></div></div>}
      <p className="acc-muted acc-small acc-footnote">Looking for the worksheet generator and the original marking workspace? <a href="/assessment">Open the classic assessment tools</a>.</p>
    </div>
  );
}

// ------------------------------------------------------------------ router
export default function AssessmentCentre() {
  const [location_, setLocation] = useState(() => ({ path: location.pathname, search: location.search }));
  const [config, setConfig] = useState(null);
  const [teacher, setTeacher] = useState(undefined);
  useEffect(() => {
    const onPop = () => setLocation({ path: location.pathname, search: location.search });
    addEventListener('popstate', onPop);
    getConfig().then(cfg => { setConfig(cfg); currentTeacher().then(setTeacher); });
    const stop = onTeacherChange(t => setTeacher(t));
    document.title = 'Assessment Centre | JD Science';
    return () => { removeEventListener('popstate', onPop); stop(); };
  }, []);
  const go = to => {
    history.pushState(null, '', to);
    const url = new URL(to, location.origin);
    setLocation({ path: url.pathname, search: url.search });
    scrollTo(0, 0);
  };
  const leave = async () => { await signOut(); setTeacher(null); go('/assessment-centre'); };
  if (!config || teacher === undefined) return <div className="assess acc"><p className="acc-muted">Loading the Assessment Centre…</p></div>;

  const path = location_.path.replace(/\/+$/, '') || '/assessment-centre';
  const params = new URLSearchParams(location_.search);
  let page;
  let m;
  if (path === '/assessment-centre/join') page = <Join key={location_.search} initialCode={params.get('code') || ''} />;
  else if ((m = path.match(/^\/assessment-centre\/sit\/([0-9a-f-]{36})$/))) page = <Sit id={m[1]} />;
  else if (!teacher) page = <Home onSignedIn={t => { setTeacher(t); go('/assessment-centre'); }} />;
  else if (path === '/assessment-centre/new') page = <CreateAssessment teacher={teacher} />;
  else if ((m = path.match(/^\/assessment-centre\/edit\/([0-9a-f-]{36})$/))) page = <CreateAssessment teacher={teacher} id={m[1]} />;
  else if ((m = path.match(/^\/assessment-centre\/results\/([0-9a-f-]{36})$/))) page = <Results id={m[1]} />;
  else page = <Dashboard teacher={teacher} onSignOut={leave} />;
  return <Centre.Provider value={{ go, config, teacher }}>{page}</Centre.Provider>;
}
