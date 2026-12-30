import React,{useEffect,useRef,useState} from 'react';
import {ArrowLeft,ArrowRight,ClipboardCheck,FileText,Plus,RefreshCw,Trash2,Upload} from 'lucide-react';
import {Link,Notice,TopBar,useCentre} from './AssessmentCentre.jsx';
import {call,uploadFile,formatDateTime} from './api.js';
import {QUALIFICATIONS,EXAM_BOARDS,QUESTION_TYPES} from './marking.js';
import {blankMarkitQuestion,markitEntitlement,parseMarkitBoundaries,reviewedMarkitQuestions,reviewedMarkitScripts,markitResearchPayload} from './markitUi.js';

const POST=(action,body)=>call(action,{method:'POST',teacher:true,body});
const FILE_TYPES='.pdf,.docx,.png,.jpg,.jpeg,.webp';
const SCAN_TYPES='.pdf,.png,.jpg,.jpeg,.webp';
const blankForm={title:'',subject:'',qualification:'',exam_board:'',task_context:'',source_mode:'uploaded',grade_mode:'marks',boundaries:''};
function fileDescription(file){return file?file.name+' · '+Math.max(1,Math.round(file.size/1024))+' KB':'No file selected';}
export default function Markit(){
  const {go,config}=useCentre();
  const [jobs,setJobs]=useState(null),[entitlement,setEntitlement]=useState(null),[error,setError]=useState('');
  const [creating,setCreating]=useState(false),[step,setStep]=useState('files'),[form,setForm]=useState(blankForm),[scripts,setScripts]=useState([]);
  const [paper,setPaper]=useState(null),[scheme,setScheme]=useState(null),[consent,setConsent]=useState(false);
  const [questions,setQuestions]=useState([]),[criteria,setCriteria]=useState(''),[sources,setSources]=useState([]),[reference,setReference]=useState(null),[confirmedText,setConfirmedText]=useState(false),[reviewed,setReviewed]=useState(false);
  const [busy,setBusy]=useState(false),[progress,setProgress]=useState(''),[formError,setFormError]=useState('');
  const [uncertainCreate,setUncertainCreate]=useState(false);
  const uploads=useRef(new Map()),busyRef=useRef(false);
  async function refresh(){
    setError('');
    try{
      const out=await call('markit-list',{teacher:true});
      const plan=markitEntitlement(out.entitlement)||markitEntitlement(await call('markit-config',{teacher:true}));
      setJobs(out.assessments||[]);setEntitlement(plan);
      if(!plan)throw Error('Your marking allowance could not be verified.');
    }catch(e){setError(e.message);setEntitlement(null);}
  }
  useEffect(()=>{refresh()},[]);
  const resetDraft=()=>{setQuestions([]);setCriteria('');setSources([]);setReference(null);setConfirmedText(false);setReviewed(false);};
  function begin(){setForm({...blankForm});setScripts([]);setPaper(null);setScheme(null);setConsent(false);resetDraft();uploads.current=new Map();setStep('files');setFormError('');setUncertainCreate(false);setCreating(true);}
  function update(key,value){setForm(previous=>({...previous,[key]:value}));setReviewed(false);}
  function chooseFiles(list){
    if(busy)return;
    const files=[...list];setFormError('');
    if(files.length>(entitlement?.maxScripts||0)){setFormError('Your plan allows '+(entitlement?.maxScripts||0)+' script(s) in this job.');return;}
    setScripts(files.map(file=>({file,student_name:''})));
  }
  function editScript(i,value){setScripts(rows=>rows.map((r,j)=>i===j?{...r,student_name:value}:r))}
  function invalidateReference(){setReference(null);setSources([]);setConfirmedText(false);setReviewed(false);}
  function editQuestion(i,key,value){
    setQuestions(rows=>rows.map((q,j)=>j===i?{...q,[key]:value}:q));
    if(key!=='expected_answer')invalidateReference();else setReviewed(false);
  }
  async function upload(file,purpose,label){
    if(!file)return undefined;
    const cached=uploads.current.get(file);
    if(cached?.purpose===purpose)return cached.value;
    setProgress('Uploading '+label+'…');
    const value=await uploadFile(file,p=>setProgress('Uploading '+label+' · '+Math.round(p*100)+'%'),purpose);
    uploads.current.set(file,{purpose,value});return value;
  }
  async function baseFiles(all=false){
    if(!form.title.trim()||!form.subject.trim()||!form.qualification)throw Error('Enter the task title, subject and level.');
    const checked=reviewedMarkitScripts(scripts,entitlement);
    if(!consent)throw Error('Confirm that you have permission to process the completed work.');
    if(form.source_mode==='uploaded'&&!scheme)throw Error('Upload the marking scheme, or select online sources / teacher criteria.');
    const common={title:form.title.trim(),subject:form.subject.trim(),qualification:form.qualification,exam_board:form.exam_board||undefined,task_context:form.task_context.trim(),source_mode:form.source_mode,consent:true};
    const paperFile=await upload(paper,undefined,'original question paper');
    const markScheme=form.source_mode==='uploaded'?await upload(scheme,undefined,'marking scheme'):undefined;
    const subset=all?checked:checked.slice(0,1);
    const uploaded=[];
    for(let i=0;i<subset.length;i++)uploaded.push({student_name:subset[i].student_name,scan:await upload(subset[i].file,'scan','script '+(i+1)+' of '+subset.length)});
    return {...common,paper:paperFile,mark_scheme:markScheme,scripts:uploaded};
  }
  async function run(fn){
    if(busyRef.current)return;
    busyRef.current=true;setBusy(true);setFormError('');setProgress('');
    try{await fn()}catch(e){setFormError(e.message||'This step could not be completed.');}
    finally{busyRef.current=false;setBusy(false);setProgress('')}
  }
  function prepare(ai){
    run(async()=>{
      const {scripts:submitted,...common}=await baseFiles(false);
      resetDraft();
      if(ai){
        setProgress('Reading the sample work and drafting question criteria…');
        const out=await POST('markit-prepare',{...common,scan:submitted[0].scan});
        if(!Array.isArray(out.questions)||!out.questions.length)throw Error('No reliable question labels were detected. Enter them yourself instead.');
        setQuestions(out.questions.map(q=>({...blankMarkitQuestion(),...q})));
      }else setQuestions([{...blankMarkitQuestion(),question_number:'1'}]);
      setStep('review');scrollTo(0,0);
    });
  }
  function research(){
    run(async()=>{
      if(!confirmedText)throw Error('Confirm that the text contains only the task and no learner names, answers or identifying details.');
      // Send only reviewed task wording/labels/maximum marks, not uploaded files, student names or transcriptions.
      const payload=markitResearchPayload(form,questions);
      setProgress('Finding verifiable references for the reviewed task…');
      const out=await POST('markit-research',payload);
      if(!out.reference_token||!out.criteria||!Array.isArray(out.sources)||!out.sources.length)throw Error('No verified sources were returned. Enter teacher criteria or retry.');
      setCriteria(out.criteria);setSources(out.sources);setReference(out.reference_token);setReviewed(false);
    });
  }
  function saveJob(){
    run(async()=>{
      if(uncertainCreate)throw Error('The previous save may already have succeeded. Return to the job list and check before starting another.');
      if(!reviewed)throw Error('Check and approve the questions, criteria and grading method first.');
      const rows=reviewedMarkitQuestions(questions,{criteriaRequired:form.source_mode==='teacher'&&!criteria.trim(),online:form.source_mode==='online'});
      if(form.source_mode==='online'&&!reference)throw Error('Research and review verified sources for this question wording first.');
      if(form.source_mode==='teacher'&&!criteria.trim()&&rows.some(q=>!q.expected_answer))throw Error('Enter teacher marking criteria.');
      const grade_boundaries=form.grade_mode==='marks'?parseMarkitBoundaries(form.boundaries):[];
      const {scripts:submitted,...common}=await baseFiles(true);
      setProgress('Saving your private marking job…');
      let out;
      try{
        out=await POST('markit-create',{...common,...(submitted.length===1?submitted[0]:{scripts:submitted}),questions:rows,criteria_text:criteria.trim()||undefined,reference_token:reference||undefined,grade_mode:form.grade_mode,grade_boundaries,criteria_reviewed:true});
      }catch(e){
        // A network/5xx error could occur after the server saves; never duplicate a batch blindly.
        if(!e.status||e.status>=500||e.status===409){setUncertainCreate(true);await refresh();throw Error(e.message+' Check your marking jobs before attempting another save.');}
        await refresh();throw e;
      }
      if(!out.assessment?.id){setUncertainCreate(true);await refresh();throw Error('The server did not return the job reference. Check your marking jobs before starting again.');}
      const only=submitted.length===1&&out.submission_id;
      go('/assessment-centre/markit/results/'+out.assessment.id+(only?'?learner='+encodeURIComponent(out.submission_id):''));
    });
  }
  async function remove(job){
    if(!confirm('Delete this Markit job and all its uploaded learner scripts and marks? This cannot be undone.'))return;
    try{await POST('delete',{id:job.id});await refresh()}catch(e){setError(e.message)}
  }
  const allowance=entitlement&&(entitlement.plan==='basic'?'Basic · '+(entitlement.remaining==null?'Single-script upload':entitlement.remaining+' of '+(entitlement.total||5)+' free scripts remaining'):'Premium · Up to '+entitlement.maxScripts+' scripts per job (administrator provisioned)');
  const canCreate=!!entitlement&&entitlement.maxScripts>0;
  const openForm=creating&&canCreate;
  const sourceOptions=[['uploaded','I have a marking scheme'],['online','Research online sources for this task'],['teacher','I will provide my own marking criteria']];
  return <main className="assess acc">
    <TopBar><Link to="/assessment-centre">My Assessments</Link></TopBar>
    <Link to="/assessment-centre" className="acc-back"><ArrowLeft size={16}/>My Assessments</Link>
    <div className="acc-head"><div><small className="acc-eyebrow">Teacher workspace</small><h1>Markit</h1><p className="acc-muted">Mark completed handwritten or printed work without creating an online exam.</p>{allowance&&<p role="status"><b>{allowance}</b></p>}</div>
      {!creating&&<button type="button" className="primary acc-big" onClick={begin} disabled={!canCreate}><Plus size={18}/>Upload work to mark</button>}
    </div>
    <Notice tone="error">{error}</Notice>
    {entitlement?.plan==='basic'&&<Notice>{canCreate?'Basic accounts can mark one completed script at a time. Premium supports batch upload.':'Your five free scripts have been used. Premium is required to upload and mark more work; your saved results remain available.'}</Notice>}
    {openForm&&<div className="acc-form">
      {step==='files'&&<section className="acc-card">
        <div className="acc-card-head"><i><Upload size={22}/></i><div><h2>1. Upload completed work</h2><span>Use learner references rather than personal details where possible.</span></div></div>
        <div className="acc-grid2">
          <label>Task or assessment title<input required value={form.title} maxLength={200} onChange={e=>update('title',e.target.value)} placeholder="e.g. GCSE Chemistry revision work" disabled={busy}/></label>
          <label>Subject<input required value={form.subject} maxLength={120} onChange={e=>update('subject',e.target.value)} placeholder="e.g. English, Chemistry, Health and Social Care" disabled={busy}/></label>
          <label>Level or qualification<select value={form.qualification} onChange={e=>update('qualification',e.target.value)} disabled={busy}><option value="">Select level</option>{QUALIFICATIONS.map(q=><option key={q}>{q}</option>)}</select></label>
          <label>Exam board (optional)<select value={form.exam_board} onChange={e=>update('exam_board',e.target.value)} disabled={busy}><option value="">Select if known</option>{EXAM_BOARDS.map(q=><option key={q}>{q}</option>)}</select></label>
        </div>
        <label>Task description or topic (optional)<textarea rows={3} maxLength={3000} value={form.task_context} onChange={e=>update('task_context',e.target.value)} disabled={busy} placeholder="Describe what learners were asked to do or any assignment criteria. Do not include learner names or responses."/></label>
        <label>{entitlement.batchEnabled?'Completed scripts (PDF or photos – up to '+entitlement.maxScripts+')':'Completed script (PDF or photo)'}<input type="file" accept={SCAN_TYPES} multiple={entitlement.batchEnabled} onChange={e=>chooseFiles(e.target.files)} disabled={busy}/></label>
        {scripts.map((r,i)=><div className="acc-student-row" key={i}><div><FileText size={15}/> {fileDescription(r.file)}</div><label>Learner reference {i+1}<input required value={r.student_name} maxLength={120} onChange={e=>editScript(i,e.target.value)} disabled={busy} placeholder="e.g. Candidate 001"/></label><button type="button" aria-label={'Remove script '+(i+1)} disabled={busy} onClick={()=>setScripts(rows=>rows.filter((_,j)=>j!==i))}><Trash2 size={15}/></button></div>)}
        {scripts.length>1&&<Notice>All scripts in this batch must be responses to the same task and use the same reviewed marking criteria. Confirm each reference matches its file.</Notice>}
        <label>Original question paper (optional)<input type="file" accept={FILE_TYPES} disabled={busy} onChange={e=>setPaper(e.target.files[0]||null)}/>{paper&&<small>{fileDescription(paper)}</small>}</label>
        <fieldset><legend><b>How should this work be marked?</b></legend>{sourceOptions.map(([value,label])=><label className="acc-check" key={value}><input type="radio" name="markit-source" checked={form.source_mode===value} onChange={()=>{update('source_mode',value);resetDraft()}} disabled={busy}/>{label}</label>)}</fieldset>
        {form.source_mode==='uploaded'&&<label>Marking scheme<input type="file" accept={FILE_TYPES} disabled={busy} onChange={e=>setScheme(e.target.files[0]||null)}/>{scheme&&<small>{fileDescription(scheme)}</small>}</label>}
        {form.source_mode==='online'&&<Notice>Review the task wording first. Only the confirmed task text, not the learner's completed work, is sent for web research. Online criteria are not an official mark scheme unless you have verified that they are.</Notice>}
        <label className="acc-check"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)} disabled={busy}/> I have permission to upload and process this completed work. Remove identifying details where possible; AI may read the uploaded files to suggest marking criteria and marks.</label>
        <div className="acc-actions">
          <button type="button" className="primary" disabled={busy||!consent||!scripts.length||config.markingAvailable===false} onClick={()=>prepare(true)}>Draft questions and criteria with AI <ArrowRight size={16}/></button>
          <button type="button" disabled={busy||!consent||!scripts.length} onClick={()=>prepare(false)}>Enter questions and criteria myself</button>
          <button type="button" disabled={busy} onClick={()=>setCreating(false)}>Cancel</button>
        </div>
      </section>}
      {step==='review'&&<section className="acc-card">
        <div className="acc-card-head"><i><ClipboardCheck size={22}/></i><div><h2>2. Review the marking criteria</h2><span>{form.title} · {scripts.length} completed {scripts.length===1?'script':'scripts'}</span></div></div>
        <Notice tone="warn">Check every question label, wording and maximum mark against the original task. AI drafts may misread handwriting. No Markit AI mark is final until you review it.</Notice>
        {questions.map((q,i)=><div className="acc-review" key={i}>
          <div className="acc-grid3"><label>Question / criterion label<input value={q.question_number} maxLength={30} onChange={e=>editQuestion(i,'question_number',e.target.value)} disabled={busy}/></label>
            <label>Question type<select value={q.question_type} onChange={e=>editQuestion(i,'question_type',e.target.value)} disabled={busy}>{QUESTION_TYPES.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
            <label>Available marks or criterion points<input type="number" min="1" max="100" step={form.source_mode==='online'?'1':'0.5'} value={q.marks_available} onChange={e=>editQuestion(i,'marks_available',e.target.value)} disabled={busy}/></label></div>
          <label>Task or question wording<textarea rows={2} value={q.prompt} maxLength={4000} onChange={e=>editQuestion(i,'prompt',e.target.value)} disabled={busy}/></label>
          <label>Expected answer / question-specific criteria<textarea rows={3} value={q.expected_answer} maxLength={4000} onChange={e=>editQuestion(i,'expected_answer',e.target.value)} disabled={busy} placeholder="Enter marking points or criteria, not the learner's answer."/></label>
          <button type="button" disabled={busy||questions.length===1} onClick={()=>{setQuestions(rows=>rows.filter((_,j)=>j!==i));invalidateReference()}}>Remove question / criterion</button>
        </div>)}
        <button type="button" disabled={busy||questions.length>=(form.source_mode==='online'?20:100)} onClick={()=>{setQuestions(rows=>[...rows,{...blankMarkitQuestion(),question_number:String(rows.length+1)}]);invalidateReference()}}><Plus size={15}/>Add question / criterion</button>
        {form.source_mode==='online'&&<section className="acc-card">
          <h3>Find and review online criteria</h3><p>Only the confirmed question wording and task description are used for research. Do not search student answers or personal information.</p>
          <label className="acc-check"><input type="checkbox" checked={confirmedText} onChange={e=>setConfirmedText(e.target.checked)} disabled={busy}/> The task text above is correct and contains no learner answers, names or identifiers.</label>
          <button type="button" disabled={busy||!confirmedText} onClick={research}>Research verified sources</button>
          {!!sources.length&&<ul>{sources.map((source,i)=>{const url=typeof source==='string'?source:source.url;return <li key={i}>{typeof url==='string'&&url.startsWith('https://')?<a href={url} target="_blank" rel="noreferrer">{source.title||url}</a>:String(source.title||'Reference')}</li>})}</ul>}
          {!reference&&<p className="acc-muted">Research is needed before saving with online criteria. Changes to task wording require research again.</p>}
        </section>}
        <label>{form.source_mode==='online'?'Reviewed online criteria':'Overall teacher criteria / extra marking guidance (optional if question-specific criteria are provided)'}<textarea rows={5} value={criteria} maxLength={16000} onChange={e=>{setCriteria(e.target.value);setReviewed(false)}} disabled={busy} placeholder="Any overall criteria that the marker must follow."/></label>
        <h3>Grade method</h3>
        <label className="acc-check"><input type="radio" name="markit-grade" value="marks" checked={form.grade_mode==='marks'} onChange={()=>update('grade_mode','marks')} disabled={busy}/> Marks and percentage using reviewed grade boundaries if supplied</label>
        <label className="acc-check"><input type="radio" name="markit-grade" value="criteria" checked={form.grade_mode==='criteria'} onChange={()=>update('grade_mode','criteria')} disabled={busy}/> Criterion-based assessment (teacher records the final outcome; no automatic percentage grade)</label>
        {form.grade_mode==='marks'&&<label>Teacher-approved grade boundaries (optional, minimum percentages)<textarea rows={3} value={form.boundaries} onChange={e=>update('boundaries',e.target.value)} disabled={busy} placeholder="e.g. Unclassified: 0, Pass: 40, Merit: 55, Distinction: 70"/><small>Use the actual boundaries for this task and qualification, including an outcome at 0%. Leave blank to record a teacher-approved grade after marking. No invented official boundaries.</small></label>}
        <label className="acc-check"><input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)} disabled={busy}/> I have reviewed the task wording, criteria, available marks or criterion points and grading method for every script in this job.</label>
        <div className="acc-actions"><button type="button" disabled={busy||uncertainCreate} onClick={()=>{resetDraft();setStep('files');scrollTo(0,0)}}><ArrowLeft size={16}/>Back to files (reset criteria)</button>
          <button type="button" className="primary" disabled={busy||!reviewed||uncertainCreate||(form.source_mode==='online'&&!reference)} onClick={saveJob}>Save job and open marking <ArrowRight size={16}/></button>
          <button type="button" disabled={busy} onClick={()=>{setCreating(false);refresh()}}>Return to marking jobs</button></div>
      </section>}
      {busy&&<Notice>{progress||'Working…'}</Notice>}<Notice tone="error">{formError}</Notice>
      {uncertainCreate&&<Notice tone="warn">Check the jobs below for your saved task before attempting another upload. Previously imported scripts should not be submitted twice.</Notice>}
    </div>}
    <section className="acc-card">
      <div className="acc-line"><h2>My marking jobs</h2><button type="button" onClick={refresh} disabled={busy}><RefreshCw size={15}/>Refresh</button></div>
      {jobs===null?<p className="acc-muted">Loading marking jobs…</p>:jobs.length===0?<p className="acc-muted">No external marking jobs yet.</p>:
        <div className="acc-table-wrap"><table className="acc-table"><thead><tr><th>Task</th><th>Level</th><th>Scripts</th><th>Status</th><th>Actions</th></tr></thead><tbody>{jobs.map(job=><tr key={job.id}>
          <td><Link to={'/assessment-centre/markit/results/'+job.id} className="acc-title">{job.title}</Link><small className="acc-muted">{formatDateTime(job.created_at)}</small></td>
          <td>{[job.subject,job.qualification,job.exam_board].filter(Boolean).join(' · ')}</td>
          <td>{job.submission_count??job.submitted_count??'–'}</td>
          <td>{job.flagged_count>0?job.flagged_count+' mark(s) need review':'Open report'}</td>
          <td><button type="button" disabled={busy} onClick={()=>go('/assessment-centre/markit/results/'+job.id)}>Open marking</button> <button type="button" disabled={busy} className="acc-icon acc-danger" aria-label={'Delete '+job.title} onClick={()=>remove(job)}><Trash2 size={15}/></button></td>
        </tr>)}</tbody></table></div>}
    </section>
  </main>;
}
