import React,{useState,useRef} from 'react';
import {Download} from 'lucide-react';
import {call} from './api.js';

export default function AnnotatedWorkButton({data,submission,disabled=false}){
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const active=useRef(false);
  async function download(){
    if(active.current||!submission)return;
    active.current=true;setError('');setBusy(true);
    try{
      // Only saved, teacher-owned work and marks, never local unsaved edits.
      const latest=await call('results',{teacher:true,query:{id:data.assessment.id}});
      const saved=latest.submissions.find(s=>s.id===submission.id);
      if(!saved||!saved.work_key?.startsWith('assessments/scans/'))throw Error('The original scan is no longer available.');
      if(saved.status==='in_progress')throw Error('Submit the scanned work before exporting commentary.');
      const file=await call('scanned-file',{teacher:true,query:{id:latest.assessment.id,submission_id:saved.id}});
      const response=await fetch(file.url,{credentials:'same-origin'});
      if(!response.ok)throw Error('Could not retrieve the original scanned paper. Try again.');
      const {downloadAnnotatedWork,ANNOTATION_MAX_SCAN_BYTES}=await import('./annotatedWork.js');
      if(Number(response.headers.get('content-length'))>ANNOTATION_MAX_SCAN_BYTES)throw Error('The original scan is larger than 30 MB.');
      await downloadAnnotatedWork({originalBytes:new Uint8Array(await response.arrayBuffer()),kind:file.ext,data:latest,submission:saved});
    }catch(e){setError(e.message||'The annotated work could not be downloaded. Try again.');}
    finally{active.current=false;setBusy(false);}
  }
  return <span><button type="button" disabled={disabled||busy||submission?.status==='in_progress'} onClick={download}>
    <Download size={15}/>{busy?'Preparing annotated work…':'Download annotated work (PDF)'}
  </button>{error&&<span role="alert" className="acc-small acc-danger"> {error}</span>}</span>;
}
