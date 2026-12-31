import React,{useState,useEffect} from 'react';
import {Download,Printer,Share2} from 'lucide-react';
import {call} from './api.js';

export default function ResultsPdfButton({data,submission,disabled=false,compact=false,exports=false,full=false}){
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[shareFile,setShareFile]=useState(null);
  const version=JSON.stringify((submission?[submission]:(data.submissions||[])).map(s=>[s.id,s.total_mark,s.grade,s.answers?.map(a=>a.updated_at)]));
  useEffect(()=>setShareFile(null),[version]);
  async function nativeShare(file){
    try{await navigator.share({files:[file],title:'Assessment results'});setShareFile(null);}
    catch(e){if(e.name!=='AbortError')throw e;}
  }
  async function run(action){
    if(busy||disabled)return;
    const win=action==='print'?window.open('','_blank'):null;
    if(action==='print'&&!win){setError('Allow pop-ups to print the PDF.');return;}
    setError('');setBusy(true);setShareFile(null);
    try{
      const saved=await call('results',{teacher:true,query:{id:data.assessment.id}});
      const learner=submission?saved.submissions.find(s=>s.id===submission.id):undefined;
      if(submission&&!learner)throw Error('This submission is no longer available.');
      const {createTeacherResultsPdf,resultsFilename}=await import('./resultsPdf.js');
      const pdf=await createTeacherResultsPdf(saved,learner,compact);
      const name=resultsFilename(saved,learner);
      if(action==='print')await pdf.print(win);
      else if(action==='share'){
        const file=new File([await pdf.getBlob()],name,{type:'application/pdf'});
        if(navigator.canShare?.({files:[file]})){setShareFile(file);}
        else{await pdf.download(name);setError('PDF downloaded. Share it from your downloads.');}
      }else await pdf.download(name);
    }catch(e){win?.close();setError(e.message||'Unable to prepare the PDF. Try again.');}
    finally{setBusy(false);}
  }
  return <span className="acc-export-buttons">
    <button type="button" disabled={disabled||busy} aria-label={compact?'Download PDF':undefined} onClick={()=>run('download')}><Download size={15}/>{busy?'Preparing…':full?'Full report':compact?'Download':submission?'Download learner PDF':'Download class PDF'}</button>
    {exports&&<><button type="button" disabled={disabled||busy} onClick={()=>run('print')}><Printer size={15}/>Print</button><button type="button" disabled={disabled||busy} onClick={()=>shareFile?nativeShare(shareFile).catch(e=>setError(e.message)):run('share')}><Share2 size={15}/>{shareFile?'Share now':'Share'}</button></>}
    {error&&<span role="status" className="acc-small">{error}</span>}
  </span>;
}
