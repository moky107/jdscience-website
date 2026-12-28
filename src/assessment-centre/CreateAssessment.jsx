import WorksheetGenerator from './WorksheetGenerator.jsx';
import PaperFields from './PaperFields.jsx';
import PartImport from './PartImport.jsx';
import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, CircleCheck, FileText, Trash2, Upload, Wand2 } from 'lucide-react';
import { call, uploadFile } from './api.js';
import { Link, Notice, SharePanel, TopBar, useCentre } from './AssessmentCentre.jsx';
import {
  ACCEPTED_FILES, ASSESSMENT_TYPES, EXAM_BOARDS, QUALIFICATIONS, QUESTION_TYPES, RELEASE_OPTIONS,
  defaultBoundaries, formatBoundaries, parseAnswerList, parseBoundaries,
} from './marking.js';

const TYPE_HINTS = {
  assignment: 'Learners upload work for written feedback against your criteria',
  exam: 'Timed, formal conditions', homework: 'Completed at home by a deadline', end_of_topic: 'Check learning at the end of a unit',
  plenary: 'Quick check at the end of a lesson', afl: 'Assessment for learning during teaching', worksheet: 'Practice questions and tasks',
};
const ANSWER_HINTS = {
  mcq: 'Correct letter, e.g. B (or A, C if more than one is correct)',
  numerical: 'The number, e.g. 9.8. Add a tolerance if needed',
  short: 'Key points separated by semicolons; use / for alternatives, e.g. chlorophyll; light/sunlight',
  extended: 'Key points separated by semicolons. Always flagged amber for you to check',
};
const pad = n => String(n).padStart(2, '0');
const toLocalInput = ms => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const draftSignature=rows=>JSON.stringify(rows.map(q=>[q.question_number,q.question_type,q.prompt||'',Number(q.marks_available),q.expected_answer||'',Number(q.tolerance)||0]));
const blankQuestion = i => ({ question_number: String(i + 1), question_type: 'short', marks_available: 1, expected_answer: '', tolerance: 0 });

function DropZone({ label, hint, required, value, onChange }) {
  const [state, setState] = useState({ busy: false, progress: 0, error: '' });
  const [over, setOver] = useState(false);
  const input = useRef(null);
  async function take(file) {
    if (!file) return;
    setState({ busy: true, progress: 0, error: '' });
    try {
      const uploaded = await uploadFile(file, p => setState(s => ({ ...s, progress: p })));
      onChange(uploaded, file);
      setState({ busy: false, progress: 1, error: '' });
    } catch (error) { setState({ busy: false, progress: 0, error: error.message }); }
  }
  return (
    <div className="acc-field">
      <span className="acc-label">{label}{required && <span className="acc-req"> *</span>}</span>
      <div
        className={`acc-drop${over ? ' acc-over' : ''}${value ? ' acc-has' : ''}`}
        role="button" tabIndex={0}
        onClick={() => !state.busy && input.current?.click()}
        onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), input.current?.click())}
        onDragOver={e => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={e => { e.preventDefault(); setOver(false); take(e.dataTransfer.files?.[0]); }}
      >
        <input ref={input} type="file" accept={ACCEPTED_FILES} hidden onChange={e => { take(e.target.files?.[0]); e.target.value = ''; }} />
        {state.busy ? <><Upload size={22} /><b>Uploading… {Math.round(state.progress * 100)}%</b><progress value={state.progress} max={1} /></>
          : value ? <><CircleCheck size={22} className="acc-ok" /><b>{value.name}</b><span>Click or drop a file to replace it</span></>
          : <><Upload size={22} /><b>Drag and drop, or click to choose a file</b><span>{hint}</span></>}
      </div>
      {value && !state.busy && !required && <button type="button" className="acc-link-btn" onClick={() => onChange(null)}><Trash2 size={14} />Remove</button>}
      <Notice tone="error">{state.error}</Notice>
    </div>
  );
}

export default function CreateAssessment({ id }) {
  const { go } = useCentre();
  const start = Math.ceil(Date.now() / 300000) * 300000;
  const [form, setForm] = useState({
    type: 'end_of_topic', title: '', subject: '', qualification: 'GCSE', exam_board: 'AQA', board_other: '',
    start: toLocalInput(start), end: toLocalInput(start + 3600000), duration: '', results_release: 'teacher', auto_ai_marking:false, auto_ai_limit:40,
  });
  const [mapping, setMapping] = useState(false);
  const [sourceFile, setSourceFile] = useState(null);
  const [generatedSignature,setGeneratedSignature]=useState('');
  const [pending, setPending] = useState(false);
  const [started, setStarted] = useState(false);
  const [paper, setPaper] = useState(null);
  const [scheme, setScheme] = useState(null);
  const [questions, setQuestions] = useState(() => Array.from({ length: 5 }, (_, i) => blankQuestion(i)));
  const [count, setCount] = useState(5);
  const [paste, setPaste] = useState('');
  const [boundaries, setBoundaries] = useState(formatBoundaries(defaultBoundaries('GCSE')));
  const [boundariesEdited, setBoundariesEdited] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState(null);
  const [loading, setLoading] = useState(!!id);
  const assignment=form.type==='assignment';
  const [instructions,setInstructions]=useState('');
  const set = key => e => setForm(f => ({ ...f, [key]: e.target.value }));

  useEffect(() => {
    if (!id) return;
    call('get', { teacher: true, query: { id } }).then(({ assessment: a, questions: qs, started }) => {
      setStarted(!!started);
      if(a.type==='assignment')setInstructions(qs[0]?.prompt || '');
      const known = EXAM_BOARDS.includes(a.exam_board || '');
      setForm({
        exam_mode: !!a.exam_mode, type: a.type, title: a.title, subject: a.subject || '', qualification: a.qualification || '', exam_board: known ? a.exam_board : (a.exam_board ? 'Other' : ''),
        board_other: known ? '' : a.exam_board || '', start: toLocalInput(Date.parse(a.start_time)), end: toLocalInput(Date.parse(a.end_time)),
        duration: a.duration_minutes || '', results_release: a.results_release, auto_ai_marking:!!a.auto_ai_marking, auto_ai_limit:a.auto_ai_limit||40,
      });
      setPaper(a.paper_url ? { name: a.paper_name, existing: true } : null);
      setScheme(a.mark_scheme_url ? { name: a.mark_scheme_name, existing: true } : null);
      setQuestions(qs.map(({ id: qid, area, prompt, question_number, question_type, marks_available, expected_answer, tolerance }) => ({ id: qid, area, prompt, question_number, question_type, marks_available, expected_answer: expected_answer || '', tolerance })));
      setCount(qs.length);
      if (a.grade_boundaries?.length) { setBoundaries(formatBoundaries(a.grade_boundaries)); setBoundariesEdited(true); }
      else setBoundaries(formatBoundaries(defaultBoundaries(a.qualification || '')));
      setLoading(false);
    }).catch(e => { setError(e.message); setLoading(false); });
  }, [id]);

  useEffect(() => { if (!boundariesEdited) setBoundaries(formatBoundaries(defaultBoundaries(form.qualification))); }, [form.qualification]);

  const updateQuestion = (i, patch) => setQuestions(qs => qs.map((q, j) => (j === i ? { ...q, ...patch } : q)));
  const resize = n => {
    const size = Math.max(1, Math.min(300, Number(n) || 1));
    setQuestions(qs => (size <= qs.length ? qs.slice(0, size) : [...qs, ...Array.from({ length: size - qs.length }, (_, k) => blankQuestion(qs.length + k))]));
    setCount(size);
  };
  const fillFromList = () => {
    const rows = parseAnswerList(paste);
    if (!rows.length) return;
    if (questions.some(q => q.prompt || q.area)) {
      if (rows.length !== questions.length) return setError('Provide one answer per part, in booklet order.');
      setQuestions(qs => qs.map((q,i) => ({ ...q, expected_answer: rows[i].expected_answer })));
    } else setQuestions(qs => rows.map((r, i) => ({ ...r, id: qs[i]?.id })));
    setCount(rows.length);
    setPaste('');
  };
  const totalMarks = questions.reduce((s, q) => s + (Number(q.marks_available) || 0), 0);

  async function submit(e) {
    e.preventDefault();
    setError('');
    if(assignment && (![paper,scheme].every(f=>/\.(pdf|docx)$/i.test(f?.name)) || !instructions.trim()))return setError('Enter instructions and upload both the brief and criteria as PDF or DOCX.');
    if(!assignment && generatedSignature && draftSignature(questions)!==generatedSignature)return setError('The online questions differ from the generated PDF and scheme. Edit the worksheet draft and use it as an online assessment again to keep them aligned.');
    if (!assignment && pending) return setError('Review the answer booklet draft in section 3 first.');
    if (!id && !paper) return setError('Please upload the question paper.');
    const startMs = Date.parse(form.start), endMs = Date.parse(form.end);
    if (!(endMs > startMs)) return setError('The finish time must be after the start time.');
    const parsedBoundaries = parseBoundaries(boundaries);
    const body = {
      exam_mode: !!form.exam_mode, title: form.title, type: form.type, subject: form.subject, qualification: form.qualification,
      exam_board: form.exam_board === 'Other' ? form.board_other : form.exam_board,
      start_time: new Date(startMs).toISOString(), end_time: new Date(endMs).toISOString(),
      duration_minutes: form.duration === '' ? null : Number(form.duration), results_release: form.results_release,
      auto_ai_marking:!assignment&&!!form.auto_ai_marking, auto_ai_limit:Number(form.auto_ai_limit),
      grade_boundaries: parsedBoundaries, questions: questions.map(q => ({ ...q, marks_available: Number(q.marks_available), tolerance: Number(q.tolerance) || 0 })),
    };
    if(assignment)Object.assign(body,{duration_minutes:null,results_release:'teacher',grade_boundaries:null,exam_mode:false,
      questions:[{id:questions[0]?.id,question_number:'1',question_type:'extended',marks_available:0,prompt:instructions}]});
    if (paper && !paper.existing) body.paper = paper;
    if (scheme === null && id) body.mark_scheme = null;
    else if (scheme && !scheme.existing) body.mark_scheme = scheme;
    setBusy(true);
    try {
      if (id) { await call('update', { method: 'POST', teacher: true, body: { id, ...body } }); go(`/assessment-centre/results/${id}`); }
      else { const out = await call('create', { method: 'POST', teacher: true, body }); setCreated(out.assessment); scrollTo(0, 0); }
    } catch (err) { setError(err.message); }
    setBusy(false);
  }

  if (created) {
    return (
      <div className="assess acc">
        <TopBar />
        <div className="acc-card acc-created">
          <h1><CircleCheck className="acc-ok" size={28} /> Assessment created</h1>
          <p><b>{created.title}</b> is ready. Share the code or QR code with your learners.</p>
          <SharePanel assessment={created} />
          <div className="acc-actions">
            <button className="primary" onClick={() => go('/assessment-centre')}>Go to My Assessments</button>
            <button onClick={() => go(`/assessment-centre/results/${created.id}`)}>View results page</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="assess acc">
      <TopBar />
      <Link to="/assessment-centre" className="acc-back"><ArrowLeft size={16} />My Assessments</Link>
      <h1>{id ? 'Edit assessment' : 'Create an assessment'}</h1>
      {loading ? <p className="acc-muted">Loading…</p> : (
        <form onSubmit={submit} className="acc-form">
          <div className="acc-card">
            <h2>1. Type of assessment</h2>
            <div className="acc-types" role="radiogroup" aria-label="Type of assessment">
              {ASSESSMENT_TYPES.map(([value, label]) => (
                <label key={value} className={`acc-type${form.type === value ? ' acc-selected' : ''}`}>
                  <input type="radio" name="type" disabled={!!id && (assignment || value==="assignment")} value={value} checked={form.type === value} onChange={set('type')} />
                  <b>{label}</b><span>{TYPE_HINTS[value]}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="acc-card">
            <h2>2. Details</h2>
            <label>Title <span className="acc-req">*</span><input required maxLength={200} value={form.title} onChange={set('title')} placeholder="e.g. Year 10 Bioenergetics end-of-topic test" /></label>
            <div className="acc-grid3">
              <label>Subject<input list="acc-subjects" maxLength={120} value={form.subject} onChange={set('subject')} placeholder="e.g. Biology" /></label>
              <label>Qualification
                <select value={form.qualification} onChange={set('qualification')}>{QUALIFICATIONS.map(q => <option key={q}>{q}</option>)}</select>
              </label>
              <label>Exam board
                <select value={form.exam_board} onChange={set('exam_board')}>{EXAM_BOARDS.map(b => <option key={b}>{b}</option>)}</select>
              </label>
            </div>
            {form.exam_board === 'Other' && <label>Exam board name<input maxLength={120} value={form.board_other} onChange={set('board_other')} /></label>}
            <datalist id="acc-subjects">{['Biology', 'Chemistry', 'Physics', 'Combined Science', 'Applied Science', 'Mathematics', 'English Language', 'English Literature', 'History', 'Geography', 'Psychology', 'Sociology', 'Computer Science', 'Business', 'Health and Social Care', 'Religious Studies', 'Modern Foreign Languages'].map(s => <option key={s} value={s} />)}</datalist>
          </div>

          {!id&&!assignment&&<WorksheetGenerator subject={form.subject} qualification={form.qualification} onApply={({paper,scheme,questions,title,type})=>{
            setPaper(paper);setScheme(scheme);setGeneratedSignature(draftSignature(questions));setQuestions(questions);setCount(questions.length);setSourceFile(null);setPending(false);setMapping(false);
            setForm(f=>({...f,title,type,results_release:'immediately'}));
            document.getElementById('edit-parts')?.scrollIntoView({behavior:'smooth'});
          }}/>}
          {assignment ? <section className="acc-card">
            <h2>3. Assignment and assessment criteria</h2>
            <p>Both documents are visible to students. Use PDF or DOCX. Keep confidential marking notes out of these files.</p>
            {started?<p>Brief and criteria locked after the first learner joined.</p>:<div className="acc-grid2">
              <DropZone label="Assignment brief" required hint="What students must produce" value={paper} onChange={setPaper}/>
              <DropZone label="Assessment criteria" required hint="Include criterion codes and descriptors" value={scheme} onChange={setScheme}/>
            </div>}
            <label>Teacher instructions (visible to learners)<textarea required disabled={started} rows={5} value={instructions} maxLength={5000} onChange={e=>setInstructions(e.target.value)} placeholder="Describe the task, evidence required and any particular focus for feedback."/></label>
            <div className="acc-grid2">
              <label>Available from<input required type="datetime-local" value={form.start} onChange={set('start')}/></label>
              <label>Submission deadline<input required type="datetime-local" value={form.end} onChange={set('end')}/></label>
            </div>
            <p>Each learner submits a single PDF or DOCX up to 4 MB. In Results, select the learner to generate, edit and release developmental feedback.</p>
          </section> : <>
          <div className="acc-card">
            <h2>3. Question paper and mark scheme</h2>
            {generatedSignature&&<Notice>Generated worksheet and mark scheme are attached. To change the questions or marking criteria, edit the worksheet draft above and apply it again so both PDFs match.</Notice>}
            <p className="acc-muted">PDF works best. Word documents (DOC, DOCX) and images (PNG, JPG) are also accepted, up to 30 MB.</p>
            <div className="acc-grid2">
              {started ? <p>Original paper · {paper?.name}</p> : <DropZone label="Question paper" hint="Learners see this beside their answer boxes" required={!id} value={paper} onChange={(value, file) => { setPaper(value); setSourceFile(file || null); setMapping(false); setQuestions(rows => rows.map(q => ({ ...q, area: null }))); }} />}
              <DropZone label="Mark scheme" hint="Only you can see this" value={scheme} onChange={value => setScheme(value)} />
            </div>
            {started ? <Notice>Learners have started. Create a new assessment to change the question layout.</Notice> :
              <PartImport file={sourceFile} paper={paper} id={id} onPending={setPending} onApply={rows => {
                setQuestions(rows); setCount(rows.length);
                document.getElementById('edit-parts')?.scrollIntoView();
              }} />}
          </div>

          <div className="acc-card">
            <h2>4. When learners can take it</h2>
            <label className="acc-check"><input type="checkbox" disabled={started} checked={!!form.exam_mode} onChange={e => setForm({ ...form, exam_mode: e.target.checked })} />Supervised exam mode</label>
            <p className="acc-muted acc-small">Blocks paste and drag-in answers and reports how often the tab is hidden. Other sites and devices remain accessible. Allow for assistive technology.</p>
            <div className="acc-grid3">
              <label>Start time <span className="acc-req">*</span><input required type="datetime-local" value={form.start} onChange={set('start')} /></label>
              <label>Finish time <span className="acc-req">*</span><input required type="datetime-local" value={form.end} onChange={set('end')} /></label>
              <label>Time limit in minutes <span className="acc-muted">(optional)</span><input type="number" min={1} max={10080} value={form.duration} onChange={set('duration')} placeholder="No limit" /></label>
            </div>
            <p className="acc-muted acc-small">Learners can only join between the start and finish times. With a time limit, each learner’s timer starts when they begin, and their work is submitted automatically when the time is up (or at the finish time, whichever comes first).</p>
          </div>

          <div className="acc-card">
            <h2>5. Marking and releasing results</h2>
            <label className="acc-check"><input type="checkbox" disabled={started} checked={!!form.auto_ai_marking} onChange={e=>setForm(f=>({...f,auto_ai_marking:e.target.checked}))}/> Automatically assess written responses with AI after submission</label>
            <p className="acc-muted acc-small">The initial result is available instantly according to your release setting. AI then checks written work against the uploaded scheme and updates provisional marks. Only enable this if your institution authorises sending anonymised work and materials to the configured AI provider. Each submission can make one paid AI request.</p>
            {form.auto_ai_marking&&<label>Maximum AI-marked submissions (1–100)<input type="number" min={1} max={100} required disabled={started} value={form.auto_ai_limit} onChange={set('auto_ai_limit')}/></label>}
            <div className="acc-radios">
              {RELEASE_OPTIONS.map(([value, label]) => (
                <label key={value} className={form.results_release === value ? 'acc-selected' : ''}>
                  <input type="radio" name="release" value={value} checked={form.results_release === value} onChange={set('results_release')} />{label}
                </label>
              ))}
            </div>
          </div>

          <div className="acc-card">
            <h2 id="edit-parts">6. Edit questions and marking criteria</h2>
            <p className="acc-muted">Learners see the question text and marks. Expected answers stay private. Give every part a unique label. For AI marking, attach a mark scheme. Choose immediate provisional results for practice or teacher release for formal assessments.</p>
            <div className="acc-inline">
              <label>Number of answer boxes<input disabled={started} type="number" min={1} max={300} value={count} onChange={e => setCount(e.target.value)} onBlur={e => resize(e.target.value)} /></label>
              <button type="button" disabled={started} onClick={() => resize(count)}>Update</button>
              <span className="acc-total">{questions.length} questions · {totalMarks} marks</span>
            </div>
            <details className="acc-paste">
              <summary><Wand2 size={15} /> Quick fill: paste a list of answers</summary>
              <p className="acc-muted acc-small">One question per line. Multiple-choice letters and numbers are detected automatically, and you can add marks in square brackets.</p>
              <textarea value={paste} onChange={e => setPaste(e.target.value)} rows={5} placeholder={'1 B\n2 9.8 ± 0.1\n3 chlorophyll; light/sunlight [2]\n4a mitochondria'} />
              <button type="button" onClick={fillFromList} disabled={started || !paste.trim()}>Fill questions</button>
            </details>
            {!started && /\.pdf$/i.test(paper?.name || '') && <>
              <button type="button" disabled={pending} onClick={() => setMapping(!mapping)}>{mapping ? 'Close PDF layout' : 'Place answer boxes on PDF'}</button>
              {mapping && <PaperFields source={sourceFile} id={id} questions={questions} place={(i,area) => updateQuestion(i, { area })} />}
            </>}
            <div className="acc-questions">
              {questions.map((q, i) => (
                <div className="acc-question-row" key={q.id || i}>
                  <label className="acc-qnum">Question<input required disabled={started} value={q.question_number} maxLength={20} onChange={e => updateQuestion(i, { question_number: e.target.value })} aria-label={`Question ${i + 1} number`} /></label>
                  <label>Type<select disabled={started} value={q.question_type} onChange={e => updateQuestion(i, { question_type: e.target.value })}>{QUESTION_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
                  <label className="acc-marks">Marks<input type="number" min={0} max={100} step="0.5" required value={q.marks_available} onChange={e => updateQuestion(i, { marks_available: e.target.value })} /></label>
                  <label className="acc-expected">Expected answer
                    {q.question_type === 'extended'
                      ? <textarea rows={2} value={q.expected_answer} onChange={e => updateQuestion(i, { expected_answer: e.target.value })} placeholder={ANSWER_HINTS.extended} />
                      : <input value={q.expected_answer} onChange={e => updateQuestion(i, { expected_answer: e.target.value })} placeholder={ANSWER_HINTS[q.question_type]} />}
                  </label>
                  {q.question_type === 'numerical' && <label className="acc-marks">± tolerance<input type="number" min={0} step="any" value={q.tolerance} onChange={e => updateQuestion(i, { tolerance: e.target.value })} /></label>}
                  <label className="acc-prompt">Question text shown to learners
                    <textarea disabled={started} rows={3} maxLength={5000} value={q.prompt || ''} placeholder="Leave blank to refer to the original paper" onChange={e => updateQuestion(i, { prompt: e.target.value })} />
                  </label>
                  {!started && <div className="acc-actions acc-prompt">
                    <button type="button" disabled={questions.length >= 300} onClick={() => {
                      const next = [...questions];
                      next.splice(i + 1, 0, { ...blankQuestion(i+1), question_number: '' });
                      setQuestions(next); setCount(next.length);
                    }}>Insert part below</button>
                    <button type="button" disabled={questions.length === 1} onClick={() => {
                      setQuestions(questions.filter((_, j) => j !== i)); setCount(questions.length - 1);
                    }}>Remove part</button>
                  </div>}
                </div>
              ))}
            </div>
          </div>

          <details className="acc-card">
            <summary>Grade boundaries (optional)</summary>
            <p className="acc-muted acc-small">Indicative boundaries based on the qualification. Change them to match your own, as “grade: minimum percentage”.</p>
            <textarea rows={2} value={boundaries} onChange={e => { setBoundaries(e.target.value); setBoundariesEdited(true); }} />
          </details>

          </>}
          <Notice tone="error">{error}</Notice>
          <div className="acc-submit">
            <button className="primary acc-big" disabled={busy || (!assignment && pending)}><FileText size={18} />{busy ? 'Saving…' : id ? 'Save changes' : 'Create assessment'}</button>
            <span className="acc-muted acc-small">{id ? 'Unreviewed answers are re-marked with your changes.' : 'A six-character access code and QR code will be created.'}</span>
          </div>
        </form>
      )}
    </div>
  );
}
