import React,{useState} from 'react';
import {call,formatDateTime} from './api.js';
import {Link,Notice,SharePanel,TopBar} from './AssessmentCentre.jsx';

export function AssignmentUpload({state,token,paper,refresh,apply}){
  const {assessment:a,submission:s,questions,feedback}=state;
  const [file,setFile]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function submit(){
    if(!file?.size || file.size>4000000 || !/\.(pdf|docx)$/i.test(file.name))return setError('Choose a PDF or DOCX up to 4 MB.');
    if(!confirm('Submit '+file.name+' as your final assignment? You cannot replace it afterwards.'))return;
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
      <small>General assignment</small><h1>{a.title}</h1>
      {s.status==='submitted'?<>
        <p>Submitted {formatDateTime(s.submitted_at)}. Return on this device to see your feedback.</p>
        <h2>Developmental feedback</h2>
        <p style={{whiteSpace:'pre-wrap'}}>{feedback || 'Your teacher has not released feedback yet.'}</p>
        <button onClick={refresh}>Refresh feedback</button>
      </>:<>
        <p>Due {formatDateTime(a.end_time)}</p>
        <p style={{whiteSpace:'pre-wrap'}}>{questions[0].prompt}</p>
        <div className="acc-actions">
          {paper?.url && <a href={paper.url} target="_blank" rel="noreferrer">Assignment brief ↗</a>}
          <button onClick={async()=>{try{const doc=await call('paper',{query:{s:s.id,t:token,criteria:1}});location.assign(doc.url)}catch(e){setError(e.message)}}}>Assessment criteria</button>
        </div>
        {paper?.error && <Notice tone="error">{paper.error}</Notice>}
        <label>Upload your completed work<input type="file" accept=".pdf,.docx" disabled={busy} onChange={e=>setFile(e.target.files[0])}/></label>
        <p className="acc-muted">One PDF or DOCX up to 4 MB. Include all evidence in one file. Use PDF for diagrams. Leave out personal details.</p>
        <button className="primary" onClick={submit} disabled={!file||busy}>{busy?'Uploading…':'Submit assignment'}</button>
      </>}
      <Notice tone="error">{error}</Notice>
    </section>
  </main>;
}

function Feedback({data,submission:s,refresh}){
  const [draft,setDraft]=useState(s.feedback_draft || ''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  async function run(operation){
    const generate=operation==='generate';
    if(generate && !confirm('Send the brief, instructions, criteria and submitted work to OpenAI'+(data.markingGateway?' via Vercel AI Gateway':'')+'? Confirm permission. This replaces your draft and leaves released feedback unchanged.'))return;
    if(operation==='publish' && !confirm('Release this feedback to '+s.student_name+'?'))return;
    const tab=operation==='open'?window.open('','_blank'):null;
    setBusy(true);setMessage('');
    try{
      const result=await call(generate?'suggest-marks':'assignment-review',{method:'POST',teacher:true,
        body:{id:data.assessment.id,submission_id:s.id,operation,consent:generate,feedback:draft}});
      if(result.url){if(tab)tab.location=result.url;else location.assign(result.url);return}
      if(result.feedback_draft)setDraft(result.feedback_draft);
      setMessage(({generate:'Draft ready. Check the evidence and edit before release.',save:'Draft saved.',publish:'Feedback released.',withdraw:'Feedback withdrawn.'})[operation]);
      await refresh();
    }catch(e){tab?.close();setMessage(e.message)}
    finally{setBusy(false)}
  }
  return <section className="acc-card">
    <h2>{s.student_name}</h2>
    <p>{s.submitted_at?formatDateTime(s.submitted_at):'Awaiting upload'} · {s.released_feedback?'Feedback released':'Private review'}</p>
    {s.work_key && <>
      <div className="acc-actions"><button disabled={busy} onClick={()=>run('open')}>Open submitted work</button>
        <button className="primary" disabled={busy||!data.markingKeyConfigured} onClick={()=>run('generate')}>Generate developmental feedback</button>
      </div>
      <p className="acc-muted">{data.markingKeyConfigured?'Review one or two paragraphs against the criteria. Only explicitly released feedback reaches the learner.':'AI is unavailable. You can write feedback manually.'}</p>
      <label>Feedback draft<textarea rows={10} maxLength={3000} value={draft} disabled={busy} onChange={e=>setDraft(e.target.value)}/></label>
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
    <section className="acc-card"><small>General assignment · Due {formatDateTime(a.end_time)}</small>
      <h1>{a.title}</h1><p style={{whiteSpace:'pre-wrap'}}>{data.questions[0]?.prompt}</p>
      <div className="acc-actions">
        <button onClick={()=>openFile('paper')}>Brief</button>
        <button onClick={()=>openFile('mark_scheme')}>Criteria</button>
        <Link to={'/assessment-centre/edit/'+a.id}>Edit assignment</Link>
      </div>
      <SharePanel assessment={a}/>
    </section>
    <Notice tone="error">{error}</Notice>
    <div className="acc-grid2"><section className="acc-card">
      <div className="acc-line"><h2>Submissions</h2><button onClick={refresh}>Refresh</button></div>
      {!data.submissions.length && <p>Share the code above to invite learners.</p>}
      {data.submissions.map(s=><p key={s.id}><button onClick={()=>select(s.id)}>{s.student_name}</button> {s.released_feedback?'Released':s.feedback_draft?'Draft saved':s.work_key?'Ready for review':'Awaiting upload'}</p>)}
    </section>
    {current && <Feedback key={current.id} data={data} submission={current} refresh={refresh}/>}</div>
  </main>;
}
