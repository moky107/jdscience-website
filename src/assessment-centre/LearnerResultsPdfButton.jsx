import React,{useState} from 'react';
import {Download} from 'lucide-react';
import {call} from './api.js';
export default function LearnerResultsPdfButton({state,token,onAccessChanged}){
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const available=state?.assessment?.type==='assignment'?!!state.feedback:!!state?.result&&!state.result.provisional;
  if(!available)return null;
  async function download(detail){
    setBusy(true);setError('');
    try{
      // Recheck the current release with the learner's own credential. A
      // cached display cannot be used to export a withdrawn result.
      const fresh=await call('sit',{learner:token,query:{s:state.submission.id}});
      const {releasedLearnerReport,downloadTeacherResultsPdf}=await import('./resultsPdf.js');
      const {data,submission}=releasedLearnerReport(fresh);
      await downloadTeacherResultsPdf(data,submission,{audience:'learner',detail});
    }catch(e){
      setError(e.message||'Unable to download your report. Try again.');
      if([401,403,404].includes(e.status)||/not been released/i.test(e.message||''))onAccessChanged?.();
    }finally{setBusy(false);}
  }
  return <span className="acc-actions"><button type="button" className="primary" disabled={busy} onClick={()=>download('summary')}><Download size={15}/>{busy?'Preparing PDF…':'Download my results (PDF)'}</button>
    {state.assessment.type!=='assignment'&&<button type="button" disabled={busy} onClick={()=>download('detailed')}>Download detailed feedback</button>}
    {error&&<span role="alert" className="acc-small acc-danger">{error}</span>}</span>;
}
