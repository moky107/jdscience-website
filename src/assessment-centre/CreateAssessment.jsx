import {parseAudience} from './assessmentAudience.js';
import {teacherCriteriaReady} from './bulkMarking.js';
import {uploadedExamReviewReady} from './examUpload.js';
import WordPaper from './WordPaper.jsx';
import WorksheetGenerator from './WorksheetGenerator.jsx';
import QuestionSource,{useSourcePdf} from './QuestionSource.jsx';
import PaperFields from './PaperFields.jsx';
import PartImport from './PartImport.jsx';
import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, CircleCheck, FileText, Trash2, Upload, Wand2 } from 'lucide-react';
import { call, uploadFile, getConfig } from './api.js';
import { Link, Notice, SharePanel, TopBar, useCentre } from './AssessmentCentre.jsx';
import {
  ACCEPTED_FILES, ASSESSMENT_TYPES, EXAM_BOARDS, QUALIFICATIONS, QUESTION_TYPES,
  defaultBoundaries, formatBoundaries, parseAnswerList, parseBoundaries,
} from './marking.js';

const pad = n => String(n).padStart(2, '0');
const toLocalInput = ms => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const AI_TYPES=new Set(['homework','end_of_topic','afl','plenary']);
const TOPIC_SUGGESTIONS={
  biology:['Cell biology','Biological molecules','Organisation','Infection and response','Photosynthesis','Respiration','Genetics','Ecology'],
  chemistry:['Atomic structure','Bonding','Quantitative chemistry','Acids and bases','Electrolysis','Energy changes','Rates of reaction','Organic chemistry','Chemical analysis'],
  physics:['Energy','Electricity','Particle model','Atomic structure','Forces','Waves','Magnetism and electromagnetism','Space physics'],
  mathematics:['Number','Fractions and percentages','Algebra','Geometry and measures','Ratio and proportion','Probability','Statistics'],
  maths:['Number','Fractions and percentages','Algebra','Geometry and measures','Ratio and proportion','Probability','Statistics'],
  'combined science':['Cell biology','Atomic structure','Bonding','Energy','Electricity','Forces','Waves','Ecology'],
  'applied science':['Structure and function of cells','Chemical bonding','Laboratory techniques','Practical scientific procedures','Waves','Data analysis'],
  'english language':['Reading comprehension','Language analysis','Structure','Evaluation','Creative writing','Transactional writing','Grammar'],
  'english literature':['Poetry','Drama','Prose','Character and theme','Textual evidence','Comparison'],
  'health and social care':['Human lifespan development','Communication','Person-centred care','Safeguarding','Health and wellbeing','Equality and diversity'],
  history:['Chronology','Historical evidence','Cause and consequence','Change and continuity','Historical interpretation'],
  geography:['Physical landscapes','Weather and climate','Ecosystems','Urbanisation','Resources','Geographical skills'],
  'computer science':['Algorithms','Programming','Data representation','Computer systems','Networks','Cyber security'],
  business:['Enterprise','Marketing','Finance','Operations','Human resources']
};

const blankQuestion = i => ({ question_number: String(i + 1), question_type: 'short', marks_available: 1, expected_answer: '', tolerance: 0 });

function DropZone({ label, required, value, onChange, onBusy }) {
  const [state, setState] = useState({ busy: false, progress: 0, error: '' });
  const [over, setOver] = useState(false);
  const input = useRef(null);
  async function take(file) {
    if (!file||state.busy) return;
    onBusy?.(true);
    setState({ busy: true, progress: 0, error: '' });
    try {
      const uploaded = await uploadFile(file, p => setState(s => ({ ...s, progress: p })));
      onChange(uploaded, file);
      setState({ busy: false, progress: 1, error: '' });
    } catch (error) { setState({ busy: false, progress: 0, error: error.message }); }
    finally{onBusy?.(false);}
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
          : value ? <><CircleCheck size={22} className="acc-ok" /><b>{value.name}</b><span>Replace file</span></>
          : <><Upload size={22} /><b>Choose file</b></>}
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
    start: toLocalInput(start), end: toLocalInput(start + 3600000), duration: '', results_release: 'teacher', auto_ai_marking:false,
  });
  const [audience,setAudience]=useState('open'),[roster,setRoster]=useState(''),[group,setGroup]=useState('');
  const [audienceAvailable,setAudienceAvailable]=useState(false);
  const [mapping, setMapping] = useState(false);
  const [sourceFile, setSourceFile] = useState(null);
  const [sourceMode,setSourceMode]=useState('upload');
  const [topic,setTopic]=useState(''),[generationCount,setGenerationCount]=useState(10),[questionStyle,setQuestionStyle]=useState('mixed'),[difficulty,setDifficulty]=useState('standard');
  const [generating,setGenerating]=useState(false),[generation,setGeneration]=useState(null),[generationError,setGenerationError]=useState('');

  const [schemeFile,setSchemeFile]=useState(null);
  const [paperUploading,setPaperUploading]=useState(false),[schemeUploading,setSchemeUploading]=useState(false);
  const [extraction,setExtraction]=useState(null),[declaredTotal,setDeclaredTotal]=useState(''),[confirmedParts,setConfirmedParts]=useState(false);
  const [examTerms,setExamTerms]=useState(false);
  const [pending, setPending] = useState(false);
  const [started, setStarted] = useState(false);
  const [paper, setPaper] = useState(null);
  const [scheme, setScheme] = useState(null);
  const uploadedPdf=(!!sourceFile&&/\.pdf$/i.test(sourceFile.name))|| (!!extraction&&/\.pdf$/i.test(paper?.name||''));
  const quickExam=!id&&form.type==='exam'&&sourceMode==='upload'&&(!sourceFile||uploadedPdf);
  const [markingAvailable,setMarkingAvailable]=useState(null),[strictAvailable,setStrictAvailable]=useState(false);
  const examAutoMark=quickExam&&markingAvailable===true&&!!paper&&!!scheme;
  useEffect(()=>setExamTerms(false),[sourceFile,schemeFile,form.type,sourceMode,markingAvailable]);

  useEffect(()=>{getConfig().then(c=>{setMarkingAvailable(!!c.markingAvailable);setStrictAvailable(!!c.strictExamAvailable);setAudienceAvailable(!!c.audienceAvailable)})},[]);
  const [questions, setQuestions] = useState(() => [blankQuestion(0)]);
  const [visualIndex,setVisualIndex]=useState(null),[savedPaperUrl,setSavedPaperUrl]=useState(null);
  const sourcePdf=useSourcePdf(visualIndex!=null&&/\.pdf$/i.test(paper?.name||'')?(sourceFile||savedPaperUrl):null,questions);
  useEffect(()=>{if(visualIndex==null||!paper?.existing||!id||savedPaperUrl)return;let live=true;call('file',{teacher:true,query:{id}}).then(r=>{if(live)setSavedPaperUrl(r.url)}).catch(e=>{if(live)setError(e.message)});return()=>{live=false}},[visualIndex,paper,id,savedPaperUrl]);
  const [count, setCount] = useState(1);
  const [paste, setPaste] = useState('');
  const [boundaries, setBoundaries] = useState(formatBoundaries(defaultBoundaries('GCSE')));
  const [boundariesEdited, setBoundariesEdited] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState(null);
  const [loading, setLoading] = useState(!!id);
  const assignment=form.type==='assignment';
  const canGenerate=!id&&AI_TYPES.has(form.type);
  const generationInput={assessment_type:form.type,subject:form.subject.trim(),topic:topic.trim(),qualification:form.qualification,exam_board:form.exam_board==='Other'?form.board_other.trim():form.exam_board,count:Number(generationCount),question_style:questionStyle,difficulty};
  const generationKey=JSON.stringify(generationInput);
  const generationCurrent=!!generation&&generation.key===generationKey;
  const generationReady=canGenerate&&!!generationInput.subject&&!!generationInput.topic&&!!generationInput.qualification&&!!generationInput.exam_board&&Number.isInteger(generationInput.count)&&generationInput.count>=1&&generationInput.count<=20;

  const [instructions,setInstructions]=useState('');
  const set = key => e => setForm(f => ({ ...f, [key]: e.target.value }));

  useEffect(() => {
    if (!id) return;
    call('get', { teacher: true, query: { id } }).then(({ assessment: a, questions: qs, started }) => {
      setStarted(!!started);
      setAudience(a.access_roster?.mode||'open');setRoster(a.access_roster?.entries?.join('\n')||'');setGroup(a.access_roster?.group||'');
      if(a.type==='assignment')setInstructions(qs[0]?.prompt || '');
      const known = EXAM_BOARDS.includes(a.exam_board || '');
      setForm({
        exam_mode: !!a.exam_mode, strict_exam_mode:!!a.strict_exam_mode, type: a.type, title: a.title, subject: a.subject || '', qualification: a.qualification || '', exam_board: known ? a.exam_board : (a.exam_board ? 'Other' : ''),
        board_other: known ? '' : a.exam_board || '', start: toLocalInput(Date.parse(a.start_time)), end: toLocalInput(Date.parse(a.end_time)),
        duration: a.duration_minutes || '', results_release: a.results_release, auto_ai_marking:!!a.auto_ai_marking,
      });
      setPaper(a.paper_url ? { name: a.paper_name, existing: true } : null);
      setSourceMode(a.paper_url?'upload':'manual');
      setScheme(a.mark_scheme_url ? { name: a.mark_scheme_name, existing: true } : null);
      setQuestions(qs.map(({ id: qid, area, prompt, question_number, question_type, marks_available, expected_answer, tolerance }) => ({ id: qid, area, prompt, question_number, question_type, marks_available, expected_answer: expected_answer || '', tolerance })));
      setCount(qs.length);
      if (a.grade_boundaries?.length) { setBoundaries(formatBoundaries(a.grade_boundaries)); setBoundariesEdited(true); }
      else setBoundaries(formatBoundaries(defaultBoundaries(a.qualification || '')));
      setLoading(false);
    }).catch(e => { setError(e.message); setLoading(false); });
  }, [id]);

  useEffect(() => { if (!boundariesEdited) setBoundaries(formatBoundaries(defaultBoundaries(form.qualification))); }, [form.qualification]);

  const updateQuestion = (i, patch) => {if(uploadedPdf&&('question_number' in patch||'marks_available' in patch||'prompt' in patch||'question_type' in patch)){setConfirmedParts(false);setExamTerms(false);}setQuestions(qs => qs.map((q, j) => (j === i ? { ...q, ...patch } : q)));};
  const resize = n => {
    if(uploadedPdf){setConfirmedParts(false);setExamTerms(false);}
    const size = Math.max(1, Math.min(300, Number(n) || 1));
    setQuestions(qs => (size <= qs.length ? qs.slice(0, size) : [...qs, ...Array.from({ length: size - qs.length }, (_, k) => blankQuestion(qs.length + k))]));
    setCount(size);
  };
  const fillFromList = () => {
    if(uploadedPdf){setConfirmedParts(false);setExamTerms(false);}
    const rows = parseAnswerList(paste);
    if (!rows.length) return;
    if (questions.some(q => q.prompt || q.area)) {
      if (rows.length !== questions.length) return setError('Provide one answer per part, in booklet order.');
      setQuestions(qs => qs.map((q,i) => ({ ...q, expected_answer: rows[i].expected_answer })));
    } else setQuestions(qs => rows.map((r, i) => ({ ...r, id: qs[i]?.id })));
    setCount(rows.length);
    setPaste('');
  };
  function changeSourceMode(mode){
    if(mode===sourceMode||started||id||generating||(mode==='generate'&&!canGenerate))return;
    if((paper||questions.some(q=>q.prompt||q.expected_answer))&&!window.confirm('Change how you create questions? The current question draft will be cleared.'))return;
    setSourceMode(mode);setPaper(null);setScheme(null);setSourceFile(null);setSchemeFile(null);setPending(false);setExtraction(null);setDeclaredTotal('');setConfirmedParts(false);setMapping(false);setVisualIndex(null);setGeneration(null);setGenerationError('');setQuestions(mode==='generate'?[]:[blankQuestion(0)]);setCount(mode==='generate'?0:1);setForm(f=>({...f,auto_ai_marking:false}));
  }
  function changeType(e){
    const type=e.target.value;
    if(generating)return;
    if(!id&&sourceMode==='generate'&&!AI_TYPES.has(type)){
      if(questions.length&&!window.confirm('Change assessment type and clear the generated question draft?'))return;
      setSourceMode('upload');setQuestions([blankQuestion(0)]);setCount(1);setGeneration(null);setGenerationError('');
      setForm(f=>({...f,type,...(type!=='exam'?{strict_exam_mode:false}:{}),auto_ai_marking:false}));
    }else setForm(f=>({...f,type,...(type!=='exam'?{strict_exam_mode:false}:{})}));
  }
  async function generateQuestions(){
    if(generating||!generationReady||sourceMode!=='generate')return;
    if(generation&&questions.length&&!window.confirm('Replace the current question draft with newly generated questions?'))return;
    setGenerating(true);setGenerationError('');setError('');
    try{
      const out=await call('generate-assessment',{method:'POST',teacher:true,body:generationInput});
      if(!Array.isArray(out.questions)||out.questions.length!==generationInput.count)throw Error('The draft was incomplete. Generate again.');
      setQuestions(out.questions);setCount(out.questions.length);
      setGeneration({...out,key:generationKey});
      setForm(f=>({...f,title:f.title.trim()?f.title:out.title||topic,auto_ai_marking:markingAvailable===true}));
    }catch(e){setGenerationError(e.message);}
    finally{setGenerating(false);}
  }
  const totalMarks = questions.reduce((s, q) => s + (Number(q.marks_available) || 0), 0);

  const validRows=rows=>{const labels=rows.map(q=>String(q.question_number||'').trim().toLowerCase().replace(/\s+/g,''));return rows.length>0&&rows.length<=300&&labels.every(Boolean)&&new Set(labels).size===labels.length&&rows.every(q=>String(q.marks_available??'').trim()!==''&&Number.isFinite(Number(q.marks_available))&&Number(q.marks_available)>0&&Number(q.marks_available)<=100);};
  const validParts=validRows(questions);
  const targetTotal=Number(declaredTotal);
  const totalsMatch=Number.isFinite(targetTotal)&&targetTotal>0&&Math.abs(totalMarks-targetTotal)<1e-6;
  const automaticExamReview=quickExam&&uploadedPdf&&uploadedExamReviewReady({extraction,questions,validParts,totalsMatch,pending});
  const examReviewReady=automaticExamReview||confirmedParts;
  const canAcceptExamTerms=quickExam&&!!paper&&!!scheme&&uploadedPdf&&!!extraction&&validParts&&totalsMatch
    &&examReviewReady&&!pending&&!paperUploading&&!schemeUploading&&markingAvailable!==null;
  const finalPaperConfirmed=confirmedParts||(quickExam&&automaticExamReview&&examTerms);
  const paperReady=!uploadedPdf||(!!extraction&&validParts&&totalsMatch&&finalPaperConfirmed&&!pending);
  function acceptExtraction(detected){
    setExamTerms(false);
    const rows=Array.isArray(detected.rows)?detected.rows:[];
    setExtraction(detected);setQuestions(rows);setCount(rows.length||'');
    const total=Number(detected.declaredTotal);
    setDeclaredTotal(Number.isFinite(total)&&total>0?String(total):'');
    const marks=rows.reduce((n,q)=>n+(Number(q.marks_available)||0),0);
    setConfirmedParts(!detected.uncertain&&validRows(rows)&&total>0&&Math.abs(marks-total)<1e-6);
  }

  async function submit(e) {
    e.preventDefault();
    if (!id && form.type === 'worksheet') return;
    setError('');
    if(assignment&&(!paper&&!scheme||[paper,scheme].some(f=>f&&!/\.(pdf|docx)$/i.test(f.name))))return setError('Upload an assignment brief or rubric as PDF or DOCX.');
    if(assignment&&!paper&&!instructions.trim())return setError('Enter the assignment task instructions when uploading only a rubric.');
    if(paperUploading||schemeUploading||generating)return setError('Wait for the current operation to finish.');
    if(quickExam&&(!paper||!scheme||!uploadedPdf))return setError('Upload the question paper PDF and mark scheme.');
    if(quickExam&&(!canAcceptExamTerms||!examTerms))return setError('Complete the paper check and accept the terms before submitting.');
    if(sourceMode==='generate'&&(!generationCurrent||!canGenerate||!validParts||!teacherCriteriaReady(questions)))return setError('Generate the assessment and review each question and marking criterion before publishing.');
    if (!assignment && pending) return setError('Review the question paper draft first.');
    if(!assignment&&!paperReady)return setError('Review every labelled part and mark allocation and confirm the original paper total before publishing.');
    if (!id && !assignment&&!paper&&sourceMode==='upload') return setError('Please upload the question paper.');
    if(!assignment&&sourceMode==='manual'&&(!validParts||questions.some(q=>!String(q.prompt||'').trim())))return setError('Enter each manually created question and its marks.');
    if (!assignment && !started && !uploadedPdf && sourceMode==='upload' && !confirm(`Publish ${questions.length} question parts worth ${totalMarks} marks? Confirm every part of the original paper has a matching answer box.`)) return;
    const startMs = Date.parse(form.start), endMs = Date.parse(form.end);
    if (!(endMs > startMs)) return setError('The finish time must be after the start time.');
    try{parseAudience(audience,roster,group);}catch(e){return setError(e.message);}
    const parsedBoundaries = parseBoundaries(boundaries);
    const body = {
      exam_mode: !!form.exam_mode, ...(strictAvailable||form.strict_exam_mode?{strict_exam_mode:form.type==='exam'&&!!form.strict_exam_mode}:{}), title: form.title, type: form.type, subject: form.subject, qualification: form.qualification,
      exam_board: form.exam_board === 'Other' ? form.board_other : form.exam_board,
      start_time: new Date(startMs).toISOString(), end_time: new Date(endMs).toISOString(),
      duration_minutes: form.duration === '' ? null : Number(form.duration), results_release: 'teacher',
      ...(audienceAvailable&&!started?{audience:{mode:audience,entries:roster,group}}:{}),
      grade_boundaries: parsedBoundaries, questions: questions.map(q => ({ ...q, marks_available: Number(q.marks_available), tolerance: Number(q.tolerance) || 0 })),
    };
    if(assignment)Object.assign(body,{duration_minutes:null,results_release:'teacher',grade_boundaries:null,exam_mode:false,
      questions:[{id:questions[0]?.id,question_number:'1',question_type:'extended',marks_available:0,prompt:instructions.trim()||'Complete the unit assignment using the attached assignment brief and any rubric or assessment criteria provided.'}]});
    if(uploadedPdf&&!assignment)body.paper_review={confirmed:finalPaperConfirmed,total_marks:targetTotal,part_count:questions.length};
    if(!assignment&&(quickExam?examAutoMark:form.auto_ai_marking)){
      if(!(paper&&scheme)&&!teacherCriteriaReady(questions))return setError('Upload the paper and marking scheme or enter criteria for every question before enabling automatic AI marking.');
      if(!id&&!quickExam&&!window.confirm('Allow automatic AI marking of learner responses against the uploaded scheme or teacher-entered criteria? Confirm permission to process learner answers without learner names.'))return;
      body.auto_ai_marking=true;body.ai_consent=true;
    }
    else if(id&&!assignment)body.auto_ai_marking=false;
    if (paper && !paper.existing) body.paper = paper;
    else if(assignment&&id&&!paper)body.paper=null;
    if (scheme === null && id) body.mark_scheme = null;
    else if (scheme && !scheme.existing) body.mark_scheme = scheme;
    setBusy(true);
    try {
      if (id) { await call('update', { method: 'POST', teacher: true, body: { id, ...body } }); go(`/assessment-centre/results/${id}`); }
      else { const out = await call('create', { method: 'POST', teacher: true, body }); setCreated(out.assessment); scrollTo(0, 0); }
    } catch (err) { setError(err.message); }
    setBusy(false);
  }

  const timingCard=(
<div className="acc-card">
            <h2>{quickExam?'3. Exam settings':'4. When learners can take it'}</h2>
            <label className="acc-check"><input type="checkbox" disabled={started} checked={!!form.exam_mode} onChange={e => setForm({ ...form, exam_mode: e.target.checked, ...(!e.target.checked?{strict_exam_mode:false}:{}) })} />Supervised exam mode</label>
            {form.type==='exam'&&(strictAvailable||form.strict_exam_mode)&&<label className="acc-check"><input type="checkbox" disabled={started} checked={!!form.strict_exam_mode} onChange={e=>setForm(f=>({...f,strict_exam_mode:e.target.checked,exam_mode:e.target.checked||f.exam_mode}))}/>Strict exam mode</label>}
            <div className="acc-grid3">
              <label>Start time <span className="acc-req">*</span><input required type="datetime-local" value={form.start} onChange={set('start')} /></label>
              <label>Finish time <span className="acc-req">*</span><input required type="datetime-local" value={form.end} onChange={set('end')} /></label>
              <label>Time limit in minutes <span className="acc-muted">(optional)</span><input type="number" min={1} max={10080} value={form.duration} onChange={set('duration')} placeholder="No limit" /></label>
            </div>
          </div>
  );
  const gradeBoundaryCard=(
<details className="acc-card">
            <summary>Grade boundaries (optional)</summary>
            <textarea rows={2} value={boundaries} onChange={e => { setBoundaries(e.target.value); setBoundariesEdited(true); }} />
          </details>
  );

  const questionEditor=(<>            <div className="acc-inline">
              <label>{sourceMode==='generate'?'Number of questions':'Number of answer boxes'}<input disabled={started} type="number" min={1} max={300} value={count} onChange={e => setCount(e.target.value)} onBlur={e => resize(e.target.value)} /></label>
              <button type="button" disabled={started} onClick={() => resize(count)}>Update</button>
              <span className="acc-total">{questions.length} questions · {totalMarks} marks</span>
            </div>
            {sourceMode!=='generate'&&<details className="acc-paste">
              <summary><Wand2 size={15} /> Quick fill: paste a list of answers</summary>
              <textarea value={paste} onChange={e => setPaste(e.target.value)} rows={5} placeholder={'1 B\n2 9.8 ± 0.1\n3 chlorophyll; light/sunlight [2]\n4a mitochondria'} />
              <button type="button" onClick={fillFromList} disabled={started || !paste.trim()}>Fill questions</button>
            </details>}
            {!started && /\.pdf$/i.test(paper?.name || '') && <>
              <button type="button" disabled={pending} onClick={() => setMapping(!mapping)}>{mapping ? 'Close PDF layout' : 'Place answer boxes on PDF'}</button>
              {mapping && <PaperFields source={sourceFile} id={id} questions={questions} place={(i,area) => updateQuestion(i,{area:area?{...area,...(questions[i].area?.source_pages?{source_pages:questions[i].area.source_pages}:{})}:questions[i].area?.source_pages?{source_pages:questions[i].area.source_pages}:null})} />}
            </>}
            <div className="acc-questions">
              {questions.map((q, i) => (
                <div className="acc-question-row" key={q.id || i}>
                  <label className="acc-qnum">Question<input required disabled={started} value={q.question_number} maxLength={20} onChange={e => updateQuestion(i, { question_number: e.target.value })} aria-label={`Question ${i + 1} number`} /></label>
                  <label>Type<select disabled={started} value={q.question_type} onChange={e => updateQuestion(i, { question_type: e.target.value })}>{QUESTION_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
                  <label className="acc-marks">Marks<input type="number" min={0} max={100} step="0.5" required value={q.marks_available} onChange={e => updateQuestion(i, { marks_available: e.target.value })} /></label>
                  <label className="acc-expected">Expected answer
                    {q.question_type === 'extended'
                      ? <textarea rows={2} value={q.expected_answer} onChange={e => updateQuestion(i, { expected_answer: e.target.value })} />
                      : <input value={q.expected_answer} onChange={e => updateQuestion(i, { expected_answer: e.target.value })} />}
                  </label>
                  {q.question_type === 'numerical' && <label className="acc-marks">± tolerance<input type="number" min={0} step="any" value={q.tolerance} onChange={e => updateQuestion(i, { tolerance: e.target.value })} /></label>}
                  <label className="acc-prompt">Question text shown to learners
                    <textarea disabled={started} rows={3} maxLength={5000} value={q.prompt || ''} onChange={e => updateQuestion(i, { prompt: e.target.value })} />
                  </label>
                  {/\.(pdf|docx)$/i.test(paper?.name||'')&&<div className="acc-prompt"><button type="button" onClick={()=>setVisualIndex(visualIndex===i?null:i)}>{visualIndex===i?'Close source preview':'Preview original question'}{q.area?.source_pages?' · pages '+q.area.source_pages.join('–'):''}</button>
                    {visualIndex===i&&(/\.pdf$/i.test(paper?.name||'')?<QuestionSource pdf={sourcePdf} question={q} onRange={started?undefined:source_pages=>updateQuestion(i,{area:{...q.area,source_pages}})}/>:<div className="acc-inline-word">{sourceFile||savedPaperUrl?<WordPaper source={sourceFile} url={savedPaperUrl} questions={questions.map(x=>({...x,id:x.id||x.question_number}))} selected={q.id||q.question_number}/>:<p>Loading question paper…</p>}</div>)}
                  </div>}
                  {!started && <div className="acc-actions acc-prompt">
                    <button type="button" disabled={questions.length >= 300} onClick={() => {
                      const next = [...questions];
                      next.splice(i + 1, 0, { ...blankQuestion(i+1), question_number: '' });
                      setQuestions(next); setCount(next.length);if(uploadedPdf){setConfirmedParts(false);setExamTerms(false);}
                    }}>Insert part below</button>
                    <button type="button" disabled={questions.length === 1} onClick={() => {
                      setQuestions(questions.filter((_, j) => j !== i)); setCount(questions.length - 1);if(uploadedPdf){setConfirmedParts(false);setExamTerms(false);}
                    }}>Remove part</button>
                  </div>}
                </div>
              ))}
            </div></>);

  if (created) {
    return (
      <div className="assess acc">
        <TopBar />
        <div className="acc-card acc-created">
          <h1><CircleCheck className="acc-ok" size={28} /> Assessment created</h1>
          <p><b>{created.title}</b></p>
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
                  <input type="radio" name="type" disabled={generating||!!id && (assignment || value==="assignment" || (value==="worksheet" && form.type!=="worksheet"))} value={value} checked={form.type === value} onChange={changeType} />
                  <b>{label}</b>
                </label>
              ))}
            </div>
          </div>

          {!id && form.type === 'worksheet' ? <WorksheetGenerator/> : <>
          <div className="acc-card">
            <h2>2. Details</h2>
            <label>Title <span className="acc-req">*</span><input required maxLength={200} value={form.title} onChange={set('title')} placeholder="e.g. Year 10 Bioenergetics end-of-topic test" /></label>
            <div className="acc-grid3">
              <label>Subject<input disabled={generating} list="acc-subjects" maxLength={120} value={form.subject} onChange={set('subject')} placeholder="e.g. Biology" /></label>
              <label>Qualification
                <select disabled={generating} value={form.qualification} onChange={set('qualification')}>{QUALIFICATIONS.map(q => <option key={q}>{q}</option>)}</select>
              </label>
              <label>Exam board
                <select disabled={generating} value={form.exam_board} onChange={set('exam_board')}>{EXAM_BOARDS.map(b => <option key={b}>{b}</option>)}</select>
              </label>
            </div>
            {form.exam_board === 'Other' && <label>Exam board name<input disabled={generating} maxLength={120} value={form.board_other} onChange={set('board_other')} /></label>}
            <datalist id="acc-subjects">{['Biology', 'Chemistry', 'Physics', 'Combined Science', 'Applied Science', 'Mathematics', 'English Language', 'English Literature', 'History', 'Geography', 'Psychology', 'Sociology', 'Computer Science', 'Business', 'Health and Social Care', 'Religious Studies', 'Modern Foreign Languages'].map(s => <option key={s} value={s} />)}</datalist>
          </div>

          {assignment ? <section className="acc-card">
            <h2>3. Unit assignment documents</h2>
            <p className="acc-muted">Upload at least one learner-facing document.</p>
            {started?<p>Brief and criteria locked after the first learner joined.</p>:<div className="acc-grid2">
              <DropZone label="Assignment brief" value={paper} onBusy={setPaperUploading} onChange={setPaper}/>
              <DropZone label="Rubric / assessment criteria" value={scheme} onBusy={setSchemeUploading} onChange={setScheme}/>
            </div>}
            <label>Task instructions {paper?'(optional)':'(required with rubric only)'}<textarea required={!paper} disabled={started} rows={5} value={instructions} maxLength={5000} onChange={e=>setInstructions(e.target.value)}/></label>
            <div className="acc-grid2">
              <label>Available from<input required type="datetime-local" value={form.start} onChange={set('start')}/></label>
              <label>Submission deadline<input required type="datetime-local" value={form.end} onChange={set('end')}/></label>
            </div>
          </section> : <>
          {quickExam&&<>{timingCard}{gradeBoundaryCard}</>}
          <div className="acc-card">
            <h2>{quickExam?'4. Upload exam':'3. Question source'}</h2>
            {!id&&<div className="acc-radios" role="radiogroup" aria-label="Question source">
              {canGenerate&&<label className={sourceMode==='generate'?'acc-selected':''}><input type="radio" disabled={paperUploading||schemeUploading||generating} name="questionSource" checked={sourceMode==='generate'} onChange={()=>changeSourceMode('generate')}/>Generate from topics</label>}
              <label className={sourceMode==='upload'?'acc-selected':''}><input type="radio" disabled={paperUploading||schemeUploading||generating} name="questionSource" checked={sourceMode==='upload'} onChange={()=>changeSourceMode('upload')}/>Upload paper</label>
              <label className={sourceMode==='manual'?'acc-selected':''}><input type="radio" disabled={paperUploading||schemeUploading||generating} name="questionSource" checked={sourceMode==='manual'} onChange={()=>changeSourceMode('manual')}/>Create questions manually</label>
            </div>}
            {sourceMode==='generate'&&canGenerate&&<>
              <label>Topics<input disabled={generating} maxLength={300} value={topic} onChange={e=>setTopic(e.target.value)} placeholder="e.g. Atomic structure, bonding, electrolysis"/></label>
              {!!TOPIC_SUGGESTIONS[form.subject.trim().toLowerCase()]?.length&&<label>Add a topic<select aria-label="Add a topic" disabled={generating} value="" onChange={e=>{const next=e.target.value;if(next&&!topic.split(/[,;]+/).some(t=>t.trim().toLowerCase()===next.toLowerCase()))setTopic(t=>[t.trim(),next].filter(Boolean).join(', ').slice(0,300));}}>
                <option value="">Choose a topic</option>{TOPIC_SUGGESTIONS[form.subject.trim().toLowerCase()].map(t=><option key={t} value={t}>{t}</option>)}
              </select></label>}
              <div className="acc-grid3">
                <label>Question type<select aria-label="Question type" disabled={generating} value={questionStyle} onChange={e=>setQuestionStyle(e.target.value)}>
                  <option value="mixed">Mixed questions</option>{QUESTION_TYPES.map(([v,l])=><option key={v} value={v}>{l}</option>)}
                </select></label>
                <label>Difficulty<select aria-label="Difficulty" disabled={generating} value={difficulty} onChange={e=>setDifficulty(e.target.value)}>
                  <option value="standard">Standard for level</option><option value="foundation">Foundation / introductory</option><option value="higher">Higher / challenging</option><option value="mixed">Mixed difficulty</option>
                </select></label>
                <label>Questions to generate<input aria-label="Questions to generate" disabled={generating} type="number" min={1} max={20} value={generationCount} onChange={e=>setGenerationCount(e.target.value)}/></label>
              </div>
              <button type="button" className="primary" disabled={generating||!generationReady} onClick={generateQuestions}><Wand2 size={16}/>{generating?'Generating questions…':generation?'Generate again':'Generate questions'}</button>
              <Notice tone="error">{generationError}</Notice>
              {generation&&<><p className="acc-total" role="status">{generation.questions.length} questions generated · {generation.total_marks} marks</p>
                {!generationCurrent&&<Notice tone="warn">Settings changed. Generate again to use the new selection.</Notice>}
                {!!generation.sources?.length&&<details><summary>Curriculum sources</summary><ul>{generation.sources.map(url=><li key={url}><a href={url} target="_blank" rel="noreferrer">{url}</a></li>)}</ul></details>}
              </>}
            </>}
            {sourceMode==='upload'&&<><div className="acc-grid2">
              {started ? <p>Original paper · {paper?.name}</p> : <DropZone label="Question paper" required={!id} value={paper} onBusy={setPaperUploading} onChange={(value, file) => { setPaper(value); setSourceFile(file || null); setSavedPaperUrl(null); setVisualIndex(null); setMapping(false); setExtraction(null);setDeclaredTotal('');setConfirmedParts(false);if(file&&/\.pdf$/i.test(file.name)){setQuestions([]);setCount('');setPending(true);}else setQuestions(rows => rows.map(q => ({ ...q, area: null }))); }} />}
              <DropZone label="Mark scheme" required={quickExam} value={scheme} onBusy={setSchemeUploading} onChange={(value,file) => {setScheme(value);setSchemeFile(file||null);if(uploadedPdf&&(file||schemeFile)){setPending(true);setConfirmedParts(false);} if(!id)setForm(f=>({...f,auto_ai_marking:!!value&&markingAvailable===true}));}} />
            </div>
            {started ? <Notice>Question layout locked: learners have started.</Notice> :
              <PartImport file={sourceFile} schemeFile={schemeFile} savedScheme={scheme?.existing?scheme:null} paper={paper} id={id} onPending={setPending} onExtract={acceptExtraction} onApply={rows => {
                setQuestions(rows); setCount(rows.length);
                document.getElementById('edit-parts')?.scrollIntoView();
              }} />}</>}
          </div>

          {!quickExam&&timingCard}

          {!quickExam&&<div className="acc-card">
            <h2>5. Marking and results</h2>
            <label className="acc-check"><input type="checkbox" checked={!!form.auto_ai_marking} disabled={started||markingAvailable!==true||(!(paper&&scheme)&&!teacherCriteriaReady(questions))} onChange={e=>{if(!id||!e.target.checked||window.confirm('Confirm permission to send the marking criteria and learner answers without learner names to the configured AI provider.'))setForm(f=>({...f,auto_ai_marking:e.target.checked}));}}/>Automatically mark with AI using the uploaded scheme or teacher-entered criteria</label>
            {markingAvailable===false&&<Notice tone="warn">AI marking provider unavailable. Automatic answer checks and teacher review remain available.</Notice>}

            <p>Results remain private until you release them.</p>
          </div>}

          {(!quickExam||uploadedPdf)&&(sourceMode!=='generate'||generation&&!generating)&&<div className="acc-card">
            {uploadedPdf?<section aria-label="Detected question parts">
              <h2 id="edit-parts">{quickExam?'Paper check':'6. Question paper'}</h2>
              <p className="acc-total" role="status">{pending?'Reading question paper…':questions.length+' question parts · '+totalMarks+' marks'}{!pending&&(confirmedParts||automaticExamReview)&&totalsMatch?(quickExam?' · Ready':' · Confirmed'):''}</p>
              {!pending&&extraction&&(!quickExam||!automaticExamReview)&&<label>Original paper total <input type="number" min={1} max={30000} step="0.5" value={declaredTotal} readOnly={Number(extraction.declaredTotal)>0} onChange={e=>{setDeclaredTotal(e.target.value);setConfirmedParts(false);setExamTerms(false);}}/></label>}
              {!pending&&extraction&&!totalsMatch&&<p className="acc-small" role="status">{targetTotal>0?Math.abs(Number((targetTotal-totalMarks).toFixed(6)))+' '+(totalMarks<targetTotal?'marks missing':'extra marks'):'Enter the original total.'}</p>}
              {!pending&&extraction&&!validParts&&<p className="acc-small" role="status">Check question labels and marks.</p>}
              {!pending&&<details open={quickExam?!examReviewReady:!paperReady}><summary>{quickExam&&examReviewReady?'Review questions (optional)':'Review or correct detected questions'}</summary>{questionEditor}
                {extraction&&(!quickExam||!automaticExamReview)&&<>{(extraction.issues||[]).map((issue,i)=><p key={i} className="acc-muted">{String(issue)}</p>)}
                <label className="acc-check"><input type="checkbox" checked={confirmedParts} disabled={!validParts||!totalsMatch} onChange={e=>{setConfirmedParts(e.target.checked);setExamTerms(false);}}/>I checked each question label, answer box and marks against the original paper.</label></>}
              </details>}
            </section>:<><h2 id="edit-parts">6. {sourceMode==='generate'?'Review generated questions':'Edit questions and marking criteria'}</h2>{sourceMode==='generate'?<><p>{questions.length} questions · {totalMarks} marks</p><details open><summary>Review or edit questions and marking criteria</summary>{questionEditor}</details></>:questionEditor}</>}
          </div>}

          {!quickExam&&gradeBoundaryCard}

          </>}
          {(audienceAvailable||audience!=='open')&&<div className="acc-card">
            <h2>Who can take this assessment?</h2>
            <div className="acc-radios" role="radiogroup" aria-label="Who can take this assessment?">
              <label><input type="radio" name="audience" disabled={started||busy} checked={audience==='open'} onChange={()=>setAudience('open')}/>Anyone with the code</label>
              <label><input type="radio" name="audience" disabled={started||busy} checked={audience!=='open'} onChange={()=>setAudience('names')}/>Selected group</label>
            </div>
            {audience!=='open'&&<>
              <label>Group name (optional)<input disabled={started||busy} maxLength={120} value={group} onChange={e=>setGroup(e.target.value)} placeholder="e.g. Year 11 Physics"/></label>
              <label>Identify learners by<select disabled={started||busy} value={audience} onChange={e=>{setAudience(e.target.value);setRoster('');}}><option value="names">Full names</option><option value="identifiers">Student IDs / identifiers</option></select></label>
              <label>{audience==='names'?'Full names (one per line)':'Student IDs (one per line)'}<textarea required disabled={started||busy} rows={5} maxLength={60000} value={roster} onChange={e=>setRoster(e.target.value)} placeholder={audience==='names'?'Alex Smith\nJamie Jones':'ST001\nST002'}/></label>
              <p className="acc-muted acc-small">{roster.split(/\r?\n/).filter(x=>x.trim()).length} learners · {audience==='names'?'Unique private IDs offer stronger access control.':'Use identifiers known only to each learner.'}</p>
            </>}
          </div>}
          <Notice tone="error">{error}</Notice>
          {quickExam&&paper&&scheme&&<div className="acc-card">
            {markingAvailable===false&&<Notice tone="warn">AI marking is unavailable. Teacher marking remains available.</Notice>}
            <label className="acc-check"><input type="checkbox" required checked={examTerms} disabled={!canAcceptExamTerms} onChange={e=>setExamTerms(e.target.checked)}/><span>I accept the <a href="/terms/" target="_blank" rel="noreferrer">terms and conditions</a>, confirm the uploaded paper and mark scheme belong together{examAutoMark?', and authorise AI marking of responses without learner names':''}.</span></label>
          </div>}
          <div className="acc-submit">
            <button className="primary acc-big" disabled={busy || generating || paperUploading || schemeUploading || (quickExam&&(!canAcceptExamTerms||!examTerms)) || (sourceMode==='generate'&&(!generationCurrent||!canGenerate||!validParts||!teacherCriteriaReady(questions))) || (!assignment && (pending||!paperReady))}><FileText size={18} />{busy ? 'Saving…' : id ? 'Save changes' : quickExam?'Submit exam':'Create assessment'}</button>
          </div>
          </>}
        </form>
      )}
    </div>
  );
}


