import React,{useState} from 'react';
import ResultsPdfButton from './ResultsPdfButton.jsx';
import {teacherPerspective} from './marking.js';
import {call,formatDateTime} from './api.js';
import {Link,Notice,SharePanel,TopBar} from './AssessmentCentre.jsx';
import {ReturnCredentials,IssueResultsAccess} from './LearnerReturn.jsx';

async function exportAssignmentAnnotations(url,report,title,draft=false){
  const response=await fetch(url);
  if(!response.ok)throw Error('Unable to retrieve the original submitted PDF.');
  const {downloadAssignmentAnnotatedWork}=await import('./annotatedWork.js');
  await downloadAssignmentAnnotatedWork({originalBytes:new Uint8Array(await response.arrayBuffer()),report,title,draft});
}

export function AssignmentUpload({state,token,paper,refresh,apply}){
  const {assessment:a,submission:s,questions,feedback}=state;
  const [file,setFile]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function submit(){
    if(!file?.size || file.size>4000000 || !/\.(pdf|docx)$/i.test(file.name))return setError('Choose a PDF or DOCX up to 4 MB.');
    if(!confirm('Submit '+file.name+' as your final assignment? Do not include unnecessary personal details. You cannot replace it afterwards.'))return;
    setBusy(true);setError('');
    try {
      const query=new URLSearchParams({action:'submit-work',s:s.id,ext:file.name.split('.').pop().toLowerCase()});
      const r=await fetch('/api/assessment-centre?'+query,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/octet-stream'},body:file});
      const out=await r.json();
      if(!r.ok)throw Error(out.error);
      apply(out);
    }catch(e){setError(e.message || 'Check your connection and refresh before retrying.')}
    finally{setBusy(false)}
  }
  return <main className="assess acc acc-join"><TopBar/>
    <section className="acc-card">
      <small>Unit assignment</small><h1>{a.title}</h1>
      <ReturnCredentials id={s.id} token={token} hideSignOut={s.status==='in_progress'} hasPersonalSecret={s.has_personal_secret}/>
      {s.status==='submitted'?<>
        <p>Submitted {formatDateTime(s.submitted_at)}.</p>
        <h2>Developmental feedback</h2>
        <p style={{whiteSpace:'pre-wrap'}}>{feedback || 'Use your original assessment code, surname and private password to view released feedback.'}</p>
        {!feedback&&<Link className="acc-button primary" to="/assessment-centre/return">View my results</Link>}
        <button onClick={refresh}>Refresh feedback</button>
        {feedback&&a.paper_name&&<button type="button" onClick={async()=>{try{const doc=await call('paper',{learner:token,query:{s:s.id}});location.assign(doc.url)}catch(e){setError(e.message)}}}>View assignment brief</button>}
        {feedback&&a.assignment_criteria_available&&<button type="button" onClick={async()=>{try{const doc=await call('paper',{learner:token,query:{s:s.id,criteria:1}});location.assign(doc.url)}catch(e){setError(e.message)}}}>View rubric</button>}
        {feedback&&state.original_work_ext==='pdf'&&feedback.includes('Annotation: ')&&<button type="button" disabled={busy} onClick={async()=>{setBusy(true);setError('');try{const doc=await call('learner-original-work',{learner:token,query:{s:s.id}});await exportAssignmentAnnotations(doc.url,feedback,a.title)}catch(e){setError(e.message)}finally{setBusy(false)}}}>Download annotated work</button>}
        {feedback&&state.original_work_available&&<button type="button" onClick={async()=>{try{const doc=await call('learner-original-work',{learner:token,query:{s:s.id}});location.assign(doc.url)}catch(e){setError(e.message)}}}>View my submitted work</button>}
      </>:<>
        <p>Due {formatDateTime(a.end_time)}</p>
        <p style={{whiteSpace:'pre-wrap'}}>{questions[0].prompt}</p>
        <div className="acc-actions">
          {paper?.url && <a href={paper.url} target="_blank" rel="noreferrer">Assignment brief ↗</a>}
          {a.assignment_criteria_available&&<button onClick={async()=>{try{const doc=await call('paper',{learner:token,query:{s:s.id,criteria:1}});location.assign(doc.url)}catch(e){setError(e.message)}}}>Rubric / assessment criteria</button>}
        </div>
        {paper?.error && <Notice tone="error">{paper.error}</Notice>}
        <label>Completed work (PDF/DOCX, max 4 MB)<input type="file" accept=".pdf,.docx" disabled={busy} onChange={e=>setFile(e.target.files[0])}/></label>
        <button className="primary" onClick={submit} disabled={!file||busy}>{busy?'Uploading…':'Submit assignment'}</button>
      </>}
      <Notice tone="error">{error}</Notice>
    </section>
  </main>;
}

function Feedback({data,submission:s,refresh}){
  const [stage,setStage]=useState('formal');
  const [draft,setDraft]=useState(s.feedback_draft || ''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  async function run(operation){
    const generate=operation==='generate';
    if(generate && !confirm('Send the available brief, task instructions, rubric and submitted work to OpenAI'+(data.markingGateway?' via Vercel AI Gateway':'')+'? Confirm permission. This replaces your draft and leaves released feedback unchanged.'))return;
    if(operation==='publish' && !confirm('Release this feedback to '+s.student_name+'?'))return;
    const tab=operation==='open'?window.open('','_blank'):null;
    setBusy(true);setMessage('');
    try{
      const result=await call(generate?'suggest-marks':'assignment-review',{method:'POST',teacher:true,
        body:{id:data.assessment.id,submission_id:s.id,operation:operation==='annotations'?'open':operation,consent:generate,feedback:draft,assignment_stage:stage}});
      if(result.url){if(operation==='annotations'){await exportAssignmentAnnotations(result.url,draft,data.assessment.title,true);setMessage('Annotated draft downloaded. Check the reported page links.');return}if(tab)tab.location=result.url;else location.assign(result.url);return}
      if(result.feedback_draft)setDraft(result.feedback_draft);
      setMessage(({generate:'Draft ready. Check the evidence and edit before release.',save:'Draft saved.',publish:'Feedback released.',withdraw:'Feedback withdrawn.'})[operation]);
      await refresh();
    }catch(e){tab?.close();setMessage(e.message)}
    finally{setBusy(false)}
  }
  return <section className="acc-card">
    <h2>{s.student_name}</h2>
    <IssueResultsAccess assessmentId={data.assessment.id} submission={s}/>
    <p>{s.submitted_at?formatDateTime(s.submitted_at):'Awaiting upload'} · {s.released_feedback?'Feedback released':'Private review'}</p>
    <ResultsPdfButton data={data} submission={s} disabled={busy}/>
    {s.work_key && <>
      <div className="acc-actions"><button disabled={busy} onClick={()=>run('open')}>Open submitted work</button>
        {s.work_key.endsWith('.pdf')&&draft.includes('Annotation: ')&&<button disabled={busy} onClick={()=>run('annotations')}>Download annotated draft</button>}
        <button className="primary" disabled={busy||!data.markingKeyConfigured} onClick={()=>run('generate')}>Mark assignment</button>
      </div>
      <label>Assessment stage<select value={stage} disabled={busy} onChange={e=>setStage(e.target.value)}><option value="formal">Formal assessment / resubmission</option><option value="formative">Formative practice</option></select></label>
      {!data.markingKeyConfigured&&<Notice tone="warn">AI marking unavailable.</Notice>}
      {draft.trim()&&<div className="acc-card"><b>Teacher feedback overview</b><p style={{whiteSpace:'pre-wrap'}}>{teacherPerspective(draft)}</p></div>}
      <label>Learner-facing criterion report<textarea rows={20} maxLength={30000} value={draft} disabled={busy} onChange={e=>setDraft(e.target.value)}/></label>
      <div className="acc-actions">
        <button disabled={busy||!draft.trim()} onClick={()=>run('save')}>Save draft</button>
        <button className="primary" disabled={busy||!draft.trim()} onClick={()=>run('publish')}>Release feedback</button>
        {s.released_feedback && <button disabled={busy} onClick={()=>run('withdraw')}>Withdraw feedback</button>}
      </div>
      <p role="status">{busy?'Working…':message}</p>
    </>}
  </section>
}

export function AssignmentResults({data,refresh,openFile,select,current,error}){
  const a=data.assessment;
  return <main className="assess acc"><TopBar/>
    <Link to="/assessment-centre">← My assessments</Link>
    <section className="acc-card"><small>Unit assignment · Due {formatDateTime(a.end_time)}</small>
      <h1>{a.title}</h1><p style={{whiteSpace:'pre-wrap'}}>{data.questions[0]?.prompt}</p>
      <div className="acc-actions">
        {a.paper_url&&<button onClick={()=>openFile('paper')}>Assignment brief</button>}
        {a.mark_scheme_url&&<button onClick={()=>openFile('mark_scheme')}>Rubric / criteria</button>}
        <Link to={'/assessment-centre/edit/'+a.id}>Edit assignment</Link>
      </div>
      <SharePanel assessment={a}/>
      {a.results_released&&<p>Released feedback is available using the original assessment code and each learner’s private password.</p>}
    </section>
    <Notice tone="error">{error}</Notice>
    <div className="acc-grid2"><section className="acc-card">
      <div className="acc-line"><h2>Submissions</h2><button onClick={refresh}>Refresh</button></div>
      <ResultsPdfButton data={data} disabled={!data.submissions.length}/>
      {!data.submissions.length && <p>No submissions yet.</p>}
      {data.submissions.map(s=><p key={s.id}><button onClick={()=>select(s.id)}>{s.student_name}</button> {s.released_feedback?'Released':s.feedback_draft?'Draft saved':s.work_key?'Ready for review':'Awaiting upload'}</p>)}
    </section>
    {current && <Feedback key={current.id} data={data} submission={current} refresh={refresh}/>}</div>
  </main>;
}
