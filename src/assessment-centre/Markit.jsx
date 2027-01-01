import {markLearnerBatch} from './bulkMarking.js';
import React,{useEffect,useRef,useState} from 'react';
import {ArrowLeft,ArrowRight,ClipboardCheck,FileText,Plus,RefreshCw,Trash2,Upload} from 'lucide-react';
import MarkitUsage from './MarkitUsage.jsx';
import HowItWorks from './HowItWorks.jsx';
import MarkitScriptIntake from './MarkitScriptIntake.jsx';
import {appendScriptFiles} from './markitCapture.js';
import {mergeCandidateReference,needsCandidateName} from './candidateIdentity.js';
import GradeBoundarySelector,{gradePolicyForSubmit} from './GradeBoundarySelector.jsx';
import {blankGradePolicy,gradeLookup} from './gradeBoundaries.js';
import {Link,Notice,TopBar,useCentre} from './AssessmentCentre.jsx';
import {call,uploadFile,formatDateTime} from './api.js';
import {QUALIFICATIONS,EXAM_BOARDS,QUESTION_TYPES} from './marking.js';
import {blankMarkitQuestion,markitEntitlement,reviewedMarkitQuestions,reviewedMarkitScripts,markitResearchPayload} from './markitUi.js';

const POST=(action,body)=>call(action,{method:'POST',teacher:true,body});
const FILE_TYPES='.pdf,.docx,.png,.jpg,.jpeg,.webp';
const blankForm={title:'',subject:'',qualification:'',exam_board:'',task_context:'',source_mode:'teacher',grade_mode:'marks',boundaries:''};
function fileDescription(file){return file?file.name+' · '+Math.max(1,Math.round(file.size/1024))+' KB':'No file selected';}
export default function Markit(){
  const {go,config}=useCentre();
  const [jobs,setJobs]=useState(null),[entitlement,setEntitlement]=useState(null),[error,setError]=useState('');
  const [creating,setCreating]=useState(false),[step,setStep]=useState('files'),[form,setForm]=useState(blankForm),[scripts,setScripts]=useState([]);
  const [paper,setPaper]=useState(null),[scheme,setScheme]=useState(null),[consent,setConsent]=useState(false);
  const [questions,setQuestions]=useState([]),[criteria,setCriteria]=useState(''),[sources,setSources]=useState([]),[reference,setReference]=useState(null),[confirmedText,setConfirmedText]=useState(false),[reviewed,setReviewed]=useState(false);
  const [busy,setBusy]=useState(false),[progress,setProgress]=useState(''),[formError,setFormError]=useState('');
  const [uncertainCreate,setUncertainCreate]=useState(false),[intakePending,setIntakePending]=useState(false);
  const [gradePolicy,setGradePolicy]=useState(blankGradePolicy),[paperTotal,setPaperTotal]=useState(null),[paperTotalOverride,setPaperTotalOverride]=useState(false),[manualDraft,setManualDraft]=useState(false);
  const uploads=useRef(new Map()),busyRef=useRef(false),paperInput=useRef(null),schemeInput=useRef(null);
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
  const resetDraft=()=>{setQuestions([]);setCriteria('');setSources([]);setReference(null);setConfirmedText(false);setReviewed(false);setPaperTotal(null);setPaperTotalOverride(false);setGradePolicy(blankGradePolicy());};
  function begin(){setIntakePending(false);setForm({...blankForm});setScripts([]);setPaper(null);setScheme(null);setConsent(false);resetDraft();uploads.current=new Map();setStep('files');setFormError('');setUncertainCreate(false);setCreating(true);}
  function update(key,value){setForm(previous=>({...previous,[key]:value}));setReviewed(false);}
  function withAddedFiles(files,refs=[]){
    const added=appendScriptFiles(scripts,files,entitlement?.maxScripts||0);
    return added.map((row,i)=>i<scripts.length?row:{...row,student_name:refs[i-scripts.length]||''});
  }
  function addFiles(files,refs=[]){
    if(busy)return false;
    setFormError('');
    try{setScripts(withAddedFiles(files,refs));return true;}
    catch(e){setFormError(e.message);return false;}
  }
  async function uploadCollection(files,refs=[]){
    // Validate the existing form before committing the collection. If anything
    // is missing, the intake keeps every photographed page available.
    if(busyRef.current)return false;
    if(!form.title.trim()||!form.subject.trim()||!form.qualification)throw Error('Enter the task title, subject and level above, then press Upload again.');
    if(!consent)throw Error('Confirm permission to upload and process the work above.');
    if(form.source_mode==='uploaded'&&!scheme)throw Error('Choose the marking scheme below, or choose AI-drafted criteria.');
    const next=withAddedFiles(files,refs);
    setScripts(next);
    await prepare(config.markingAvailable!==false,next);
    // If AI preparation was interrupted, the script remains in the form with
    // its files cached for retry or manual criteria; no photos are lost.
    return true;
  }
  async function identifyPages(pdf){
    if(!consent)throw Error('Confirm permission to process candidate names or IDs.');
    const temp=await uploadFile(pdf,undefined,'scan-group');
    const out=await POST('markit-identify',{key:temp.key,consent:true});
    if(!out.draft||!Array.isArray(out.pages))throw Error('No reliable grouping suggestion. Group the pages manually.');
    return out.pages;
  }
  function editScript(i,value){setScripts(rows=>rows.map((r,j)=>i===j?{...r,student_name:value}:r))}
  function invalidateReference(){setReference(null);setSources([]);setConfirmedText(false);setReviewed(false);}
  function editQuestion(i,key,value){
    setQuestions(rows=>rows.map((q,j)=>j===i?{...q,[key]:value}:q));
    if(key!=='expected_answer')invalidateReference();else setReviewed(false);
    setPaperTotalOverride(false);
  }
  async function upload(file,purpose,label){
    if(!file)return undefined;
    const cached=uploads.current.get(file);
    if(cached&&cached.purpose===purpose)return cached.value;
    setProgress('Uploading '+label+'…');
    const value=await uploadFile(file,p=>setProgress('Uploading '+label+' · '+Math.round(p*100)+'%'),purpose);
    uploads.current.set(file,{purpose,value});return value;
  }
  async function baseFiles(all=true,draft=false,sourceRows=scripts){
    if(!form.title.trim()||!form.subject.trim()||!form.qualification)throw Error('Enter the task title, subject and level.');
    const checked=reviewedMarkitScripts(draft?sourceRows.map((r,i)=>({...r,student_name:r.student_name.trim()||'Temporary reference '+(i+1)})):sourceRows,entitlement);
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
  function prepare(ai,sourceRows=scripts){
    return run(async()=>{
      const {scripts:submitted,...common}=await baseFiles(true,true,sourceRows);
      resetDraft();setManualDraft(!ai);
      if(ai){
        setProgress('Reading the sample work and drafting question criteria…');
        const out=await POST('markit-prepare',{...common,scan:submitted[0].scan});
        setScripts(prev=>prev.map((r,i)=>i===0?{...r,student_name:mergeCandidateReference(r.student_name,out)}:r));
        if(!Array.isArray(out.questions)||!out.questions.length)throw Error('No reliable question labels were detected. Enter them yourself instead.');
        const extracted=out.questions.map(q=>({...blankMarkitQuestion(),...q}));
        setQuestions(extracted);setPaperTotal(out.paper_total??null);

        const identity=out.paper_identity,board=identity?.board;
        if(identity&&EXAM_BOARDS.includes(board)&&(!form.exam_board||form.exam_board===board)){
          const next={...blankGradePolicy(),...identity,coverHint:true},total=extracted.reduce((n,q)=>n+(Number(q.marks_available)||0),0);
          if(!form.exam_board)setForm(prev=>({...prev,exam_board:board}));
          if(gradeLookup({...form,exam_board:board,total_marks:total},next).row)next.mode='published';
          setGradePolicy(next);
        }
      }else setQuestions([{...blankMarkitQuestion(),question_number:'1'}]);
      // The criteria extraction reads the first script only. Read each other
      // unidentified individual file separately, not a whole batch's names.
      // Grouped or teacher-entered names remain untouched.
      if(config.markingAvailable!==false){
        const indexes=submitted.map((r,i)=>i).filter(i=>(!ai||i>0)&&needsCandidateName(sourceRows[i].student_name));
        for(let start=0;start<indexes.length;start+=3){
          const part=indexes.slice(start,start+3);
          setProgress('Reading learner names · '+Math.min(start+part.length,indexes.length)+' of '+indexes.length+'…');
          const found=await Promise.allSettled(part.map(i=>POST('markit-read-identity',{scan:submitted[i].scan,consent:true})));
          const conflict=found.find(r=>r.status==='rejected'&&/More than one learner/i.test(r.reason?.message||''));
          if(conflict)throw conflict.reason;
          setScripts(prev=>prev.map((r,i)=>{
            const j=part.indexOf(i),item=found[j];
            return item?.status==='fulfilled'?{...r,student_name:mergeCandidateReference(r.student_name,item.value)}:r;
          }));
        }
      }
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
  function saveJob(markNow=true){
    run(async()=>{
      if(uncertainCreate)throw Error('The previous save may already have succeeded. Return to the job list and check before starting another.');
      if(!reviewed)throw Error('Check and approve the questions, criteria and grading method first.');
      const rows=reviewedMarkitQuestions(questions,{criteriaRequired:form.source_mode==='teacher'&&!criteria.trim(),online:form.source_mode==='online'});
      if(form.source_mode==='online'&&!reference)throw Error('Research and review verified sources for this question wording first.');
      if(form.source_mode==='teacher'&&!criteria.trim()&&rows.some(q=>!q.expected_answer))throw Error('Enter teacher marking criteria.');
      const total=rows.reduce((n,q)=>n+q.marks_available,0);
      if(paperTotal!==null&&total!==paperTotal&&!paperTotalOverride)throw Error('The question marks do not add up to the printed paper total. Correct the questions or confirm this is an intentionally shortened assessment.');
      const grade_policy=form.grade_mode==='marks'?gradePolicyForSubmit(gradePolicy,{...form,type:'exam',total_marks:total}):undefined;
      const {scripts:submitted,...common}=await baseFiles(true);
      setProgress('Saving your private marking job…');
      let out;
      try{
        out=await POST('markit-create',{...common,...(submitted.length===1?submitted[0]:{scripts:submitted}),questions:rows,criteria_text:criteria.trim()||undefined,reference_token:reference||undefined,grade_mode:form.grade_mode,grade_policy,criteria_reviewed:true});
      }catch(e){
        // A network/5xx error could occur after the server saves; never duplicate a batch blindly.
        if(!e.status||e.status>=500||e.status===409){setUncertainCreate(true);await refresh();throw Error(e.message+' Check your marking jobs before attempting another save.');}
        await refresh();throw e;
      }
      if(!out.assessment?.id){setUncertainCreate(true);await refresh();throw Error('The server did not return the job reference. Check your marking jobs before starting again.');}
      let interrupted=false;
      if(markNow){
        const ids=out.submission_ids||[out.submission_id];
        const result=await markLearnerBatch({submissions:ids.map(id=>({id})),mark:s=>POST('suggest-marks',{id:out.assessment.id,submission_id:s.id,consent:true}),onProgress:p=>setProgress('Marking script '+p.index+' of '+p.total+' · question batch '+p.batch+'…')});
        interrupted=result.failed.length>0;
      }
      const only=submitted.length===1&&out.submission_id;
      const query=new URLSearchParams();if(only)query.set('learner',out.submission_id);if(interrupted)query.set('marking','interrupted');
      go('/assessment-centre/markit/results/'+out.assessment.id+(query.size?'?'+query:''));
    });
  }
  async function remove(job){
    if(!confirm('Delete this Markit job and all its uploaded learner scripts and marks? This cannot be undone.'))return;
    try{await POST('delete',{id:job.id});await refresh()}catch(e){setError(e.message)}
  }
  const canCreate=!!entitlement&&entitlement.maxScripts>0;
  const openForm=creating&&canCreate;
  const available=questions.reduce((n,q)=>n+(Number(q.marks_available)||0),0);
  const incomplete=questions.some(q=>!q.prompt?.trim()||!(Number(q.marks_available)>0)||(form.source_mode==='teacher'&&!criteria.trim()&&!q.expected_answer?.trim()));
  const mismatch=paperTotal!==null&&available!==paperTotal;
  const references=scripts.map(r=>r.student_name.trim().toLowerCase()),missingReferences=references.some(r=>!r)||new Set(references).size!==references.length;
  const sourceOptions=[['uploaded','Use uploaded marking scheme'],['online','Research online sources for this task'],['teacher','AI-drafted criteria from the question paper (review before marking)']];
  return <main className="assess acc">
    <TopBar><Link to="/assessment-centre">My Assessments</Link></TopBar>
    <Link to="/assessment-centre" className="acc-back"><ArrowLeft size={16}/>My Assessments</Link>
    <div className="acc-head"><h1>Markit</h1><div className="acc-actions">
      <HowItWorks markit/>
      {!creating&&<button type="button" className="primary acc-big" onClick={begin} disabled={!canCreate}><Plus size={18}/>Add scripts</button>}
      <MarkitUsage entitlement={entitlement}/></div>
    </div>
    <Notice tone="error">{error}</Notice>
    {entitlement?.plan==='basic'&&!canCreate&&<Notice tone="warn">Free marking allowance used. Saved results remain available.</Notice>}
    {openForm&&<div className="acc-form">
      {step==='files'&&<section className="acc-card">
        <div className="acc-card-head"><i><Upload size={22}/></i><div><h2>1. Add completed work</h2><span>Use learner references rather than personal details where possible.</span></div></div>
        <div className="acc-grid2">
          <label>Task or assessment title<input required value={form.title} maxLength={200} onChange={e=>update('title',e.target.value)} placeholder="e.g. GCSE Chemistry revision work" disabled={busy}/></label>
          <label>Subject<input required value={form.subject} maxLength={120} onChange={e=>update('subject',e.target.value)} placeholder="e.g. English, Chemistry, Health and Social Care" disabled={busy}/></label>
          <label>Level or qualification<select value={form.qualification} onChange={e=>update('qualification',e.target.value)} disabled={busy}><option value="">Select level</option>{QUALIFICATIONS.map(q=><option key={q}>{q}</option>)}</select></label>
          <label>Exam board (optional)<select value={form.exam_board} onChange={e=>update('exam_board',e.target.value)} disabled={busy}><option value="">Select if known</option>{EXAM_BOARDS.map(q=><option key={q}>{q}</option>)}</select></label>
        </div>
        <label>Task description or topic (optional)<textarea rows={3} maxLength={3000} value={form.task_context} onChange={e=>update('task_context',e.target.value)} disabled={busy} placeholder="Optional task description"/></label>
        <section className="acc-card markit-documents">
          <h3>Question paper and marking scheme</h3>
          <div className="acc-grid2">
            <div><button type="button" disabled={busy} onClick={()=>paperInput.current?.click()}><FileText size={17}/>Upload question paper</button>
              <input hidden ref={paperInput} aria-label="Question paper file" type="file" accept={FILE_TYPES} disabled={busy} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file){setPaper(file);resetDraft()}}}/>
              {paper?<div className="acc-actions"><small>{fileDescription(paper)}</small><button type="button" className="acc-icon" aria-label="Remove question paper" disabled={busy} onClick={()=>{setPaper(null);resetDraft()}}><Trash2 size={15}/></button></div>:<small>Optional if all questions and marks appear on the completed work.</small>}</div>
            <div><button type="button" className="primary" disabled={busy} onClick={()=>schemeInput.current?.click()}><Upload size={17}/>Upload marking scheme</button>
              <input hidden ref={schemeInput} aria-label="Marking scheme file" type="file" accept={FILE_TYPES} disabled={busy} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file){setScheme(file);update('source_mode','uploaded');resetDraft()}}}/>
              {scheme?<div className="acc-actions"><small>{fileDescription(scheme)}</small><button type="button" className="acc-icon" aria-label="Remove marking scheme" disabled={busy} onClick={()=>{setScheme(null);update('source_mode','teacher');resetDraft()}}><Trash2 size={15}/></button></div>:<small>Recommended for precise marks and consistent feedback.</small>}</div>
          </div>
          <fieldset><legend><b>Marking criteria</b></legend>{sourceOptions.map(([value,label])=><label className="acc-check" key={value}><input type="radio" name="markit-source" checked={form.source_mode===value} onChange={()=>{update('source_mode',value);resetDraft()}} disabled={busy}/>{label}</label>)}</fieldset>
        </section>
        <label className="acc-check"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)} disabled={busy}/> I have permission to upload and process this completed work. AI may read the files to identify candidate names or IDs for grouping, suggest criteria and mark the answers. Remove unnecessary personal details.</label>
        <MarkitScriptIntake remaining={Math.max(0,entitlement.maxScripts-scripts.length)} disabled={busy} batch={entitlement.batchEnabled} onAdd={addFiles} onUpload={uploadCollection} onPending={setIntakePending} onIdentify={identifyPages} consent={consent}/>
        {scripts.map((r,i)=><div className="acc-student-row" key={i}><div><FileText size={15}/> {fileDescription(r.file)}</div><label>Learner name / ID {i+1}<input value={r.student_name} maxLength={120} onChange={e=>editScript(i,e.target.value)} disabled={busy||intakePending} placeholder="Learner name or candidate ID"/></label><button type="button" aria-label={'Remove script '+(i+1)} disabled={busy||intakePending} onClick={()=>setScripts(rows=>rows.filter((_,j)=>j!==i))}><Trash2 size={15}/></button></div>)}
        {scripts.length>1&&<Notice>Confirm each learner reference and use the same task and criteria for every script.</Notice>}
        {form.source_mode==='online'&&<Notice>Only task text is sent for web research. Online criteria require teacher approval.</Notice>}

        <div className="acc-actions">
          <button type="button" className="primary" disabled={busy||intakePending||!consent||!scripts.length||config.markingAvailable===false} onClick={()=>prepare(true)}>Upload work <ArrowRight size={16}/></button>
          <button type="button" disabled={busy||intakePending||!consent||!scripts.length} onClick={()=>prepare(false)}>Upload and enter criteria manually</button>
          <button type="button" disabled={busy||intakePending} onClick={()=>setCreating(false)}>Cancel</button>
        </div>
      </section>}
      {step==='review'&&<section className="acc-card">
        <div className="acc-card-head"><i><ClipboardCheck size={22}/></i><div><h2>2. Ready to mark</h2><span>{form.title} · {scripts.length} completed {scripts.length===1?'script':'scripts'}</span></div></div>
        <p className="acc-muted">Check the paper total and marking criteria.</p>
        <div className="acc-line"><b>{questions.length} questions / criteria · {available} available {form.grade_mode==='criteria'?'points':'marks'}</b><span>{scripts.length} {scripts.length===1?'script uploaded':'scripts uploaded'}</span></div>
        <div className="acc-card"><h3>Check learner names and IDs</h3>{scripts.map((r,i)=><label key={i}>Learner name / ID {i+1}<input value={r.student_name} maxLength={120} onChange={e=>{editScript(i,e.target.value);setReviewed(false)}} disabled={busy} placeholder="Candidate name or ID"/></label>)}{missingReferences&&<small>Enter a unique reference for each learner before marking.</small>}</div>
        {paperTotal!==null&&<p>Printed paper maximum: <b>{paperTotal} marks</b></p>}
        {mismatch&&<Notice tone="warn">The extracted marks do not match the printed maximum. Check for missing questions or confirm an intentionally shortened assessment.</Notice>}
        {mismatch&&<label className="acc-check"><input type="checkbox" checked={paperTotalOverride} onChange={e=>{setPaperTotalOverride(e.target.checked);setReviewed(false)}} disabled={busy}/> This is intentionally a shortened assessment. Use the {available}-mark maximum.</label>}
        {incomplete&&<Notice tone="warn">Some question details or maxima need checking before marking.</Notice>}
        <details className="acc-card" open={manualDraft||incomplete||mismatch||form.source_mode==='online'?true:undefined}><summary><b>Review or edit extracted questions and criteria</b></summary>
        {questions.map((q,i)=><div className="acc-review" key={i}>
          <div className="acc-grid3"><label>Question / criterion label<input value={q.question_number} maxLength={30} onChange={e=>editQuestion(i,'question_number',e.target.value)} disabled={busy}/></label>
            <label>Question type<select value={q.question_type} onChange={e=>editQuestion(i,'question_type',e.target.value)} disabled={busy}>{QUESTION_TYPES.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
            <label>Available marks or criterion points<input type="number" min="1" max="100" step={form.source_mode==='online'?'1':'0.5'} value={q.marks_available} onChange={e=>editQuestion(i,'marks_available',e.target.value)} disabled={busy}/></label></div>
          <label>Task or question wording<textarea rows={2} value={q.prompt} maxLength={4000} onChange={e=>editQuestion(i,'prompt',e.target.value)} disabled={busy}/></label>
          <label>Expected answer / question-specific criteria<textarea rows={3} value={q.expected_answer} maxLength={4000} onChange={e=>editQuestion(i,'expected_answer',e.target.value)} disabled={busy} placeholder="Enter marking points or criteria, not the learner's answer."/></label>
          <button type="button" disabled={busy||questions.length===1} onClick={()=>{setQuestions(rows=>rows.filter((_,j)=>j!==i));invalidateReference()}}>Remove question / criterion</button>
        </div>)}
        <button type="button" disabled={busy||questions.length>=(form.source_mode==='online'?20:100)} onClick={()=>{setQuestions(rows=>[...rows,{...blankMarkitQuestion(),question_number:String(rows.length+1)}]);invalidateReference()}}><Plus size={15}/>Add question / criterion</button></details>
        {form.source_mode==='online'&&<section className="acc-card">
          <h3>Online criteria</h3>
          <label className="acc-check"><input type="checkbox" checked={confirmedText} onChange={e=>setConfirmedText(e.target.checked)} disabled={busy}/> The task text above is correct and contains no learner answers, names or identifiers.</label>
          <button type="button" disabled={busy||!confirmedText} onClick={research}>Research verified sources</button>
          {!!sources.length&&<ul>{sources.map((source,i)=>{const url=typeof source==='string'?source:source.url;return <li key={i}>{typeof url==='string'&&url.startsWith('https://')?<a href={url} target="_blank" rel="noreferrer">{source.title||url}</a>:String(source.title||'Reference')}</li>})}</ul>}
          {!reference&&<p className="acc-muted">Research required before saving.</p>}
        </section>}
        <details className="acc-card" open={form.source_mode==='online'?true:undefined}><summary><b>Overall marking guidance</b></summary><label>{form.source_mode==='online'?'Reviewed online criteria':'Overall teacher criteria / extra marking guidance (optional if question-specific criteria are provided)'}<textarea rows={5} value={criteria} maxLength={40000} onChange={e=>{setCriteria(e.target.value);setReviewed(false)}} disabled={busy} placeholder="Any overall criteria that the marker must follow."/></label></details>
        <h3>Grade method</h3>
        <label className="acc-check"><input type="radio" name="markit-grade" value="marks" checked={form.grade_mode==='marks'} onChange={()=>update('grade_mode','marks')} disabled={busy}/> Marks and percentage using reviewed grade boundaries if supplied</label>
        <label className="acc-check"><input type="radio" name="markit-grade" value="criteria" checked={form.grade_mode==='criteria'} onChange={()=>update('grade_mode','criteria')} disabled={busy}/> Criterion-based assessment (teacher records the final outcome; no automatic percentage grade)</label>
        {form.grade_mode==='marks'&&<fieldset disabled={busy}><GradeBoundarySelector value={gradePolicy} onChange={value=>{setGradePolicy(value);setReviewed(false)}} assessment={{...form,type:'exam',total_marks:available}}/></fieldset>}
        <label className="acc-check"><input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)} disabled={busy}/> I have reviewed the task wording, criteria, available marks or criterion points and grading method for every script in this job.</label>
        <div className="acc-actions"><button type="button" disabled={busy||uncertainCreate} onClick={()=>{resetDraft();setStep('files');scrollTo(0,0)}}><ArrowLeft size={16}/>Back to files (reset criteria)</button>
          <button type="button" className="primary" disabled={busy||!reviewed||uncertainCreate||missingReferences||incomplete||(mismatch&&!paperTotalOverride)||(form.source_mode==='online'&&!reference)||config.markingAvailable===false} onClick={()=>saveJob(true)}>Mark <ArrowRight size={16}/></button>
          <button type="button" disabled={busy||!reviewed||uncertainCreate||missingReferences||incomplete||(mismatch&&!paperTotalOverride)||(form.source_mode==='online'&&!reference)} onClick={()=>saveJob(false)}>Save for manual marking</button>
          <button type="button" disabled={busy} onClick={()=>{setCreating(false);refresh()}}>Return to marking jobs</button></div>
      </section>}
      {busy&&<Notice>{progress||'Working…'}</Notice>}<Notice tone="error">{formError}</Notice>
      {uncertainCreate&&<Notice tone="warn">Check the jobs below for your saved task before attempting another upload. Previously imported scripts should not be submitted twice.</Notice>}
    </div>}
    <section className="acc-card">
      <div className="acc-line"><h2>Marking jobs</h2><button type="button" onClick={refresh} disabled={busy}><RefreshCw size={15}/>Refresh</button></div>
      {jobs===null?<p className="acc-muted">Loading marking jobs…</p>:jobs.length===0?<p className="acc-muted">No marking jobs yet.</p>:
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
