import React,{useState} from 'react';
import {Download} from 'lucide-react';
import {call} from './api.js';

export default function ResultsPdfButton({data,submission,disabled=false}){
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  async function download(){
    setError('');setBusy(true);
    try{
      // Use the latest saved marks and comments, not an outdated view or
      // unsaved marking draft. The server never generates or stores this PDF.
      const saved=await call('results',{teacher:true,query:{id:data.assessment.id}});
      const learner=submission?saved.submissions.find(s=>s.id===submission.id):undefined;
      if(submission&&!learner)throw Error('This submission is no longer available.');
      const {downloadTeacherResultsPdf}=await import('./resultsPdf.js');
      await downloadTeacherResultsPdf(saved,learner);
    }catch(e){setError(e.message||'The results PDF could not be downloaded. Try again.');}
    finally{setBusy(false);}
  }
  return <span><button type="button" disabled={disabled||busy} onClick={download}><Download size={15}/>{busy?'Preparing PDF…':submission?'Download learner PDF':'Download class PDF'}</button>{error&&<span role="alert" className="acc-small acc-danger"> {error}</span>}</span>;
}
