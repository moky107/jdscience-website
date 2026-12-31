import React,{useEffect,useRef,useState} from 'react';
import {ArrowRight,Plus,Trash2} from 'lucide-react';
import MarkitScriptIntake from './MarkitScriptIntake.jsx';
import {appendScriptFiles} from './markitCapture.js';
import {mergeCandidateReference,needsCandidateName} from './candidateIdentity.js';
import {markitEntitlement,reviewedMarkitScripts} from './markitUi.js';
import {markLearnerBatch} from './bulkMarking.js';
import {call,uploadFile} from './api.js';
import {Notice} from './AssessmentCentre.jsx';

const post=(action,body)=>call(action,{method:'POST',teacher:true,body});
export default function MarkitAppendScripts({data,refresh,onClose,onBusy,onOutcome}){
 const allowance=markitEntitlement(data.markitEntitlement);
 const [rows,setRows]=useState([]),[consent,setConsent]=useState(false),[busy,setBusy]=useState(false),[intakePending,setIntakePending]=useState(false);
 const [error,setError]=useState(''),[progress,setProgress]=useState('');
 const cache=useRef(new Map()),lock=useRef(false);
 const {assessment}=data;
 useEffect(()=>{onBusy(busy||intakePending);return()=>onBusy(false);},[busy,intakePending,onBusy]);
 async function run(fn){
   if(lock.current)return false;
   lock.current=true;setBusy(true);setError('');
   try{await fn();return true;}catch(e){setError(e.message||'Could not add scripts.');return false;}
   finally{lock.current=false;setBusy(false);setProgress('');}
 }
 function addRows(files,refs=[]){
   if(!consent)throw Error('Confirm permission and that these scripts are for the same assessment.');
   const next=appendScriptFiles(rows,files,allowance?.maxScripts||0).map((r,i)=>i<rows.length?r:{...r,student_name:refs[i-rows.length]||''});
   setRows(next);setError('');return next;
 }
 function onAdd(files,refs=[]){try{addRows(files,refs);return true;}catch(e){setError(e.message);return false;}}
 async function identifyPages(pdf){
   if(!consent)throw Error('Confirm permission to read candidate names and IDs.');
   const temp=await uploadFile(pdf,undefined,'scan-group');
   const out=await post('markit-identify',{key:temp.key,consent:true});
   if(!out.draft||!Array.isArray(out.pages))throw Error('Check and group pages manually.');
   return out.pages;
 }
 async function prepareRows(list){
   if(!consent)throw Error('Confirm the scripts use this assessment and you have permission.');
   for(let i=0;i<list.length;i++){
     const row=list[i];
     setProgress('Uploading script '+(i+1)+' of '+list.length+'…');
     let scan=cache.current.get(row.file);
     if(!scan){scan=await uploadFile(row.file,undefined,'scan');cache.current.set(row.file,scan);}
     let label=row.student_name;
     if(data.markingKeyConfigured&&needsCandidateName(label)&&!row.identityRead){
       try{setProgress('Reading learner name '+(i+1)+' of '+list.length+'…');
         const read=await post('markit-read-identity',{scan,consent:true});
         label=mergeCandidateReference(label,read);
       }catch(e){if(/More than one learner/i.test(e.message))throw e;}
     }
     setRows(prev=>prev.map(r=>r.file===row.file?{...r,scan,student_name:label,identityRead:true}:r));
   }
 }
 async function onUpload(files,refs=[]){
   let next;try{next=addRows(files,refs);}catch(e){setError(e.message);return false;}
   // Keep the files available even if upload or identity reading was interrupted.
   await run(()=>prepareRows(next));return true;
 }
 const existing=new Set(data.submissions.map(s=>String(s.student_name||'').trim().toLowerCase()));
 const names=rows.map(r=>r.student_name.trim().toLowerCase());
 const duplicate=names.some(n=>n&&existing.has(n))||new Set(names.filter(Boolean)).size!==names.filter(Boolean).length;
 const ready=rows.length>0&&rows.every(r=>r.scan)&&!names.some(n=>!n)&&!duplicate;
 async function saveAndMark(mark){
   await run(async()=>{
     if(!consent||!ready)throw Error('Upload the work and confirm a unique learner name or ID for each script.');
     reviewedMarkitScripts(rows,allowance);
     setProgress('Adding scripts to '+assessment.title+'…');
     const out=await post('markit-append',{id:assessment.id,consent:true,same_assessment:true,scripts:rows.map(r=>({student_name:r.student_name.trim(),scan:r.scan}))});
     if(!Array.isArray(out.submission_ids)||out.submission_ids.length!==rows.length)throw Error('Check the job before retrying. The scripts may already be saved.');
     await refresh();
     if(mark){
       const ids=new Set(out.markable_submission_ids||out.new_submission_ids||[]);
       const batch=out.submission_ids.flatMap((id,i)=>ids.has(id)?[{id,name:rows[i].student_name}]:[]);
       if(batch.length){
         const result=await markLearnerBatch({submissions:batch,mark:s=>post('suggest-marks',{id:assessment.id,submission_id:s.id,consent:true}),
            onProgress:p=>setProgress('Marking added script '+p.index+' of '+p.total+'…'),onPaper:refresh});
         onOutcome(result);
       }
     }
     await refresh();onClose();
   });
 }
 if((!allowance||allowance.maxScripts===0)&&!busy)return <div className="acc-card"><Notice tone="warn">No remaining marking allowance for additional scripts. Existing results remain available.</Notice><button onClick={onClose}>Close</button></div>;
 return <section className="acc-card no-print" aria-label="Add more scripts">
   <h2><Plus size={17}/> Add more scripts</h2>
   <p className="acc-muted">{assessment.title} · same questions, marking criteria and grade boundaries</p>
   <label className="acc-check"><input type="checkbox" checked={consent} disabled={busy||rows.length>0} onChange={e=>setConsent(e.target.checked)}/> These are scripts for this assessment. I have permission to process the work.</label>
   <MarkitScriptIntake remaining={Math.max(0,(allowance?.maxScripts||0)-rows.length)} disabled={busy||!consent} batch={!!allowance?.batchEnabled} onAdd={onAdd} onUpload={onUpload} onPending={setIntakePending} onIdentify={identifyPages} consent={consent}/>
   {rows.map((r,i)=><div className="acc-student-row" key={r.file.name+'-'+r.file.lastModified}>
     <div><strong>{r.file.name}</strong><small>{r.scan?'Uploaded':'Ready to upload'}</small></div>
     <label>Learner name / ID {i+1}<input value={r.student_name} maxLength={120} disabled={busy||intakePending} onChange={e=>setRows(prev=>prev.map((x,j)=>i===j?{...x,student_name:e.target.value}:x))}/></label>
     <button aria-label={'Remove script '+(i+1)} disabled={busy||intakePending} onClick={()=>setRows(prev=>prev.filter((_,j)=>i!==j))}><Trash2 size={16}/></button>
   </div>)}
   {duplicate&&<Notice tone="warn">A learner reference is already in this assessment. Use the correct distinct name or ID.</Notice>}
   <div className="acc-actions">
     {rows.some(r=>!r.scan)&&<button className="primary" disabled={busy||intakePending||!consent} onClick={()=>run(()=>prepareRows(rows))}>Upload work</button>}
     {data.markingKeyConfigured&&<button className="primary" disabled={busy||intakePending||!ready||!consent} onClick={()=>saveAndMark(true)}>Mark added scripts <ArrowRight size={16}/></button>}
     <button disabled={busy||intakePending||!ready||!consent} onClick={()=>saveAndMark(false)}>Save to mark later</button>
     <button disabled={busy||intakePending} onClick={onClose}>Cancel</button>
   </div>
   <Notice tone="error">{error}</Notice>{busy&&<Notice>{progress||'Working…'}</Notice>}
 </section>;
}
