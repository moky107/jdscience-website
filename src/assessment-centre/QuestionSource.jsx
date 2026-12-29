import React,{useEffect,useRef,useState,useMemo} from 'react';
import {pdfPageText} from './readPaper.js';
import {questionSourceRanges,sourceRangeFor} from './questionParts.js';

// All question cards use the original PDF bytes. No duplicate image uploads or text reconstruction.
export function useSourcePdf(source,questions=[]){
  const [state,setState]=useState({doc:null,pages:null,error:''});
  useEffect(()=>{
    let live=true,task;setState({doc:null,pages:null,error:''});if(!source)return;
    (async()=>{
      const {getDocument,GlobalWorkerOptions}=await import('pdfjs-dist/build/pdf.mjs');
      GlobalWorkerOptions.workerSrc=(await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
      const input=source instanceof File?{data:new Uint8Array(await source.arrayBuffer())}:{url:source};
      if(!live)return;
      task=getDocument({...input,isEvalSupported:false});const doc=await task.promise;if(!live)return;
      setState({doc,pages:null,error:''});const pages=[];
      for(let i=1;live&&i<=doc.numPages;i++){try{pages.push(await pdfPageText(await doc.getPage(i)))}catch{pages.push('')}}
      if(live)setState({doc,pages,error:''});
    })().catch(()=>{if(live)setState({doc:null,pages:null,error:'Could not display the original PDF.'})});
    return()=>{live=false;task?.destroy()};
  },[source]);
  const hints=useMemo(()=>state.pages?questionSourceRanges(state.pages,questions):{},[state.pages,questions]);
  return {...state,hints};
}
function SourceCanvas({doc,page}){
  const canvas=useRef();const [ready,setReady]=useState(false),[error,setError]=useState(false);
  useEffect(()=>{let live=true,task;setReady(false);setError(false);
    (async()=>{const sheet=await doc.getPage(page);if(!live)return;
      const view0=sheet.getViewport({scale:1});const view=sheet.getViewport({scale:Math.min(1800/view0.width,2000/view0.height)});
      const c=canvas.current;c.width=Math.ceil(view.width);c.height=Math.ceil(view.height);
      task=sheet.render({canvasContext:c.getContext('2d'),viewport:view});await task.promise;if(live)setReady(true);
    })().catch(()=>{if(live)setError(true)});
    return()=>{live=false;task?.cancel()};
  },[doc,page]);
  return <figure className="acc-source-page"><figcaption>Original page {page}</figcaption>
    {error?<p role="alert">Page could not be displayed. Open the full paper and try again.</p>:!ready&&<p role="status">Loading page…</p>}
    <canvas ref={canvas} role="img" aria-label={`Original question source page ${page}`} style={{display:ready?'block':'none'}}/>
  </figure>;
}
export default function QuestionSource({pdf,question,range,onRange}){
  const {doc,hints,error}=pdf;const linked=range||sourceRangeFor(question,hints);
  const valid=linked&&doc&&linked[0]>=1&&linked[1]<=doc.numPages&&linked[0]<=linked[1];
  const from=valid?linked[0]:1,to=valid?linked[1]:(doc?.numPages||1);
  const [page,setPage]=useState(from),[zoom,setZoom]=useState(false);
  const [manualStart,setManualStart]=useState(''),[manualEnd,setManualEnd]=useState('');
  useEffect(()=>{setPage(from);setZoom(false);setManualStart(String(from));setManualEnd(String(to))},[question?.id,question?.question_number,from,to]);
  if(error)return <p role="alert">{error}</p>;
  if(!doc)return <p role="status">Loading original question…</p>;
  const all=valid&&to-from<4;
  const pages=all?Array.from({length:to-from+1},(_,i)=>from+i):[Math.min(to,Math.max(from,page))];
  return <section className="acc-question-source" aria-label={`Original material for question ${question?.question_number||''}`}>
    <div className="acc-source-toolbar"><strong>{valid?`Original ${from===to?'page '+from:'pages '+from+'–'+to}`:'Original paper · choose page'}</strong>
      {!all&&<label>Page <select aria-label="Original source page" value={pages[0]} onChange={e=>setPage(Number(e.target.value))}>{Array.from({length:to-from+1},(_,i)=><option key={from+i} value={from+i}>{from+i}</option>)}</select></label>}
      <button type="button" onClick={()=>setZoom(v=>!v)} aria-pressed={zoom}>{zoom?'Fit page':'Zoom'}</button>
    </div>
    {onRange&&<div className="acc-source-toolbar"><label>First source page<input aria-label="First source page" type="number" min="1" max={doc.numPages} value={manualStart} onChange={e=>setManualStart(e.target.value)}/></label><label>Last source page<input aria-label="Last source page" type="number" min="1" max={doc.numPages} value={manualEnd} onChange={e=>setManualEnd(e.target.value)}/></label><button type="button" disabled={!(+manualStart>=1&&+manualEnd>=+manualStart&&+manualEnd<=doc.numPages&&Number.isInteger(+manualStart)&&Number.isInteger(+manualEnd))} onClick={()=>onRange([+manualStart,+manualEnd])}>Link pages</button></div>}
    <div className={`acc-source-pages${zoom?' acc-source-zoom':''}`}>{pages.map(p=><SourceCanvas key={p} doc={doc} page={p}/>)}</div>
  </section>;
}
