import React,{useRef,useState} from 'react';
import { Upload, FileCheck } from 'lucide-react';
import { call, uploadFile } from './api.js';
import { Notice } from './AssessmentCentre.jsx';

export default function ScannedScriptUpload({assessment,refresh,disabled,markingAvailable,onSelect}){
  const [open,setOpen]=useState(false),[name,setName]=useState(''),[file,setFile]=useState(null),[consent,setConsent]=useState(false);
  const [busy,setBusy]=useState(false),[progress,setProgress]=useState(''),[error,setError]=useState(''),[saved,setSaved]=useState('');
  const input=useRef(null);
  const ready=assessment.paper_url&&assessment.mark_scheme_url;
  async function submit(e){
    e.preventDefault();
    if(!name.trim()||!file||!consent||busy)return;
    setBusy(true);setError('');setSaved('');let submissionId;
    try{
      setProgress('Uploading scanned script…');
      const f=await uploadFile(file,p=>setProgress('Uploading… '+Math.round(p*100)+'%'),'scan');
      const created=await call('create-scanned-submission',{method:'POST',teacher:true,body:{id:assessment.id,student_name:name.trim(),key:f.key,consent:true}});
      submissionId=created.submission_id;
      setSaved(submissionId);
      setName('');setFile(null);setConsent(false);if(input.current)input.current.value='';
      await refresh();
      if(!markingAvailable){setProgress('Script saved. Open the learner report to mark it manually.');return;}
      for(let batch=0;batch<40;batch++){
        setProgress('Reading handwriting and marking…');
        const out=await call('suggest-marks',{method:'POST',teacher:true,body:{id:assessment.id,submission_id:submissionId,consent:true}});
        await refresh();
        if(!out.remaining){setProgress('Independent AI marking complete. Check flagged responses, including all multiple-choice and zero-mark suggestions.');break;}
        if(batch===39)throw Error('Marking is incomplete.');
      }
    }catch(e){
      setError(submissionId?'The scan is saved. '+e.message+' Open the learner report to resume marking.':e.message);
      if(submissionId)await refresh();
      setProgress('');
    }finally{setBusy(false);}
  }
  return <section className="acc-card">
    <div className="acc-line">
      <div><h2>Handwritten examination scripts</h2><p className="acc-muted">Upload one learner’s completed paper as a PDF or image.</p></div>
      <button type="button" className="primary" onClick={()=>setOpen(v=>!v)} disabled={disabled||!ready||busy}><Upload size={16}/>{open?'Close upload':'Upload scanned script'}</button>
    </div>
    {!markingAvailable&&<Notice tone="warn">AI marking is unavailable. You can still upload a script and award marks manually.</Notice>}
    {!ready&&<Notice tone="warn">Upload the original question paper and marking scheme before marking scans.</Notice>}
    {open&&<form onSubmit={submit}>
      <div className="acc-grid2">
        <label>Learner name<input required value={name} maxLength={120} disabled={busy} onChange={e=>setName(e.target.value)} placeholder="Enter learner name"/></label>
        <label>Completed script<input ref={input} required type="file" disabled={busy} accept=".pdf,.png,.jpg,.jpeg,.webp" onChange={e=>setFile(e.target.files?.[0]||null)}/></label>
      </div>
      <label className="acc-check"><input type="checkbox" required checked={consent} disabled={busy} onChange={e=>setConsent(e.target.checked)}/>I have permission to store this script{markingAvailable?' and process it with AI':''}. I have removed unnecessary identifying information from the scan where possible.</label>
      <button className="primary" disabled={busy||!name.trim()||!file||!consent||disabled}><FileCheck size={16}/>{busy?'Working…':markingAvailable?'Upload and mark':'Upload for manual review'}</button>
      <p role="status" aria-live="polite">{progress}</p>
      <Notice tone="error">{error}</Notice>
      {saved&&<button type="button" disabled={busy} onClick={()=>onSelect(saved)}>View learner report</button>}
    </form>}
  </section>;
}
