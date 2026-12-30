import React, {useEffect,useRef,useState} from 'react';
import {getDocument,GlobalWorkerOptions} from 'pdfjs-dist';
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {pack,unpack} from './response.js';
import {beginStroke,extendStroke,completeStroke,strokePoint} from './drawPointer.js';
import {pdfPageText} from './readPaper.js';
import {questionPageHints} from './questionParts.js';
GlobalWorkerOptions.workerSrc = worker;

export default function PaperWriter({url,questions,answers,change,disabled,selected,onSelect,reload,canDownload=true}) {
  const [pdf,setPdf]=useState(null), [page,setPage]=useState(1), [zoom,setZoom]=useState(1);
  const [mode,setMode]=useState('Scroll'), [error,setError]=useState(''), [ready,setReady]=useState(false);
  const [draft,setDraft]=useState(null);
  const [exporting,setExporting]=useState(false),[exportNotice,setExportNotice]=useState('');
  const [pageHints,setPageHints]=useState({});
  const canvas=useRef(), stroke=useRef(), focusText=useRef(null);
  const id=selected || questions[0]?.id;
  const editable=change && !disabled;
  useEffect(()=>{const q=questions.find(q=>q.id===id);const target=q?.area?.source_pages?.[0]||q?.area?.page||pageHints[id];if(pdf&&target&&target<=pdf.numPages)setPage(target)},[id,pdf,pageHints]);
  useEffect(()=>{
    if(!pdf)return;
    let live=true;
    (async()=>{
      const pages=[];
      for(let i=1;i<=pdf.numPages&&live;i++){
        try{pages.push(await pdfPageText(await pdf.getPage(i)))}catch{pages.push('')}
      }
      if(live)setPageHints(questionPageHints(pages,questions));
    })();
    return ()=>{live=false};
  },[pdf,questions]);
  useEffect(()=>{
    const task=getDocument({url,isEvalSupported:false});
    let live=true;
    setError(''); setPdf(null); setPage(1); setPageHints({});
    task.promise.then(doc=>{if(live)setPdf(doc)}).catch(()=>{if(live)setError('Unable to open this PDF.')});
    return ()=>{live=false; task.destroy()};
  },[url]);
  useEffect(()=>{
    setReady(false);
    if(!pdf)return;
    let live=true, render;
    pdf.getPage(page).then(sheet=>{
      if(!live)return;
      const view=sheet.getViewport({scale:1600/sheet.getViewport({scale:1}).width});
      const c=canvas.current;
      c.width=view.width; c.height=view.height;
      render=sheet.render({canvasContext:c.getContext('2d'),viewport:view});
      return render.promise;
    }).then(()=>{if(live)setReady(true)}).catch(()=>{if(live)setError('Unable to display this page.')});
    return ()=>{ live=false; render?.cancel() };
  },[pdf,page]);
  const {text,items}=unpack(answers[id]);
  function save(next) {
    if(!editable)return;
    const value=pack(text,next);
    if(value.length>20000 || next.length>500) return setError('Answer space full. Undo a stroke or shorten your answer.');
    setError('');
    change(id,value);
  }
  function finishStroke(e,includePoint=true){
    const current=stroke.current;
    if(!current||(e&&current.id!==e.pointerId))return;
    if(e&&includePoint)extendStroke(current,e,e.currentTarget.getBoundingClientRect());
    const d=completeStroke(current);
    stroke.current=null;setDraft(null);
    save([...items,{p:page,d}]);
  }
  function start(e) {
    if(!editable||mode==='Scroll'||e.isPrimary===false||e.button!==0)return;
    const rect=e.currentTarget.getBoundingClientRect();
    if(mode==='Type'){
      const [x,y]=strokePoint(e,rect);
      focusText.current={id,index:items.length};
      return save([...items,{p:page,x:Math.min(x,690),y:Math.min(y,970),t:''}]);
    }
    e.preventDefault();
    if(stroke.current){
      if(stroke.current.style==='latched')finishStroke(e);
      return;
    }
    stroke.current=beginStroke(e,rect,mode==='Trackpad');
    if(!stroke.current)return;
    if(stroke.current.style!=='latched')e.currentTarget.setPointerCapture(e.pointerId);
    setDraft([...stroke.current.d]);
  }
  function move(e){
    if(extendStroke(stroke.current,e,e.currentTarget.getBoundingClientRect()))setDraft([...stroke.current.d]);
  }
  function end(e){
    if(stroke.current?.style==='latched'&&e.type==='pointerup')return;
    finishStroke(e,e.type==='pointerup');
  }
  function leave(e){if(stroke.current?.style==='latched')finishStroke(e,false);}
  function modeFor(next){if(stroke.current)finishStroke();setMode(next);}
  async function exportPaper(){
    if(exporting||editable)return;
    setExporting(true);setExportNotice('');setError('');
    try{
      const {downloadCompletedPaper}=await import('./completedPaper.js');
      const extra=await downloadCompletedPaper(url,questions,answers);
      setExportNotice(extra?'Downloaded completed paper, including additional saved responses.':'Completed paper downloaded.');
    }catch(e){setError(e.message||'Unable to download the completed paper.');}
    finally{setExporting(false);}
  }
  const scroll=useRef();
  useEffect(()=>{if(scroll.current)scroll.current.scrollTop=0},[page]);
  const undo=items.findLastIndex(a=>!a.s&&a.p===page);
  return <>
    <div className="paper-tools">
      <button disabled={page===1} onClick={()=>setPage(page-1)}>Previous</button>
      <label className="acc-page-select">Page <select aria-label="Go to page" value={page} onChange={e=>setPage(Number(e.target.value))}>{Array.from({length:pdf?.numPages||1},(_,i)=><option key={i} value={i+1}>{i+1}</option>)}</select> of {pdf?.numPages || '…'}</label>
      <button disabled={!pdf || page>=pdf.numPages} onClick={()=>setPage(page+1)}>Next</button>
      <button onClick={()=>setZoom(zoom===2?1:zoom+0.5)}>{zoom*100}%</button>
      {!change&&canDownload&&<button type="button" disabled={!pdf||exporting} onClick={exportPaper}>{exporting?'Preparing PDF…':'Download completed paper (PDF)'}</button>}
      {change && <>
        <select aria-label="Answer for" value={id} onChange={e=>onSelect(e.target.value)}>
          {questions.map(q=><option key={q.id} value={q.id}>Q{q.question_number}</option>)}
        </select>
        {['Scroll','Type','Draw','Trackpad'].map(m=><button key={m} aria-pressed={mode===m} onClick={()=>modeFor(m)}>{m}</button>)}
        <button disabled={undo<0 || disabled} onClick={()=>save(items.filter((_,i)=>i!==undo))}>Undo last item</button>
      </>}
    </div>
    {mode==='Trackpad'&&editable&&<small role="status">{draft?'Drawing: tap again to finish.':'Tap to start, move your finger on the trackpad, then tap to finish.'}</small>}
    {exportNotice&&<span role="status">{exportNotice}</span>}
    {error && <div role="alert">{error} {reload && <button onClick={reload}>Reload paper</button>}</div>}
    {!ready && !error && <span>Opening paper…</span>}
    <div ref={scroll} style={{overflow:'auto',flex:1,minHeight:0}}>
      <div className="paper-page" style={{width:zoom*100+'%',visibility:ready?'visible':'hidden'}}>
        <canvas ref={canvas} role="img" aria-label={`Original question paper, page ${page}`} style={{width:'100%',display:'block'}}/>
        <svg style={{position:'absolute',inset:0,width:'100%',height:'100%',touchAction:mode==='Scroll'?'auto':'none',cursor:mode==='Scroll'?'auto':'crosshair'}}
          viewBox="0 0 1000 1000" preserveAspectRatio="none" onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end} onPointerLeave={leave}>
          {questions.map(q=>unpack(answers[q.id]).items.map((a,i)=>!a.s && a.p===page && a.d &&
            <polyline key={q.id+i} points={a.d.join(' ')} fill="none" stroke={q.id===id?'#0047b3':'#183658'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>))}
          {draft && <polyline points={draft.join(' ')} fill="none" stroke="#0047b3" strokeWidth="2"/>}
        </svg>
        {questions.filter(q=>q.area?.page===page&&(mode!=='Scroll'||unpack(answers[q.id]).text.trim())).map(q=>{
          const {x,y,w,h}=q.area;
          const response=unpack(answers[q.id]);
          return <textarea key={q.id} aria-label={'Answer '+q.question_number} placeholder={'Q'+q.question_number}
            style={{left:x*100+'%',top:y*100+'%',width:w*100+'%',height:h*100+'%',pointerEvents:mode!=='Type'||!editable?'none':'auto'}}
            value={response.text} readOnly={!editable} maxLength={20000}
            onFocus={()=>onSelect?.(q.id)} onChange={e=>change(q.id,pack(e.target.value,response.items))}/>;
        })}
        {questions.map(q=>unpack(answers[q.id]).items.map((a,i)=>a.p===page && !a.d &&
          <textarea key={q.id+i} ref={node=>{if(node&&focusText.current?.id===q.id&&focusText.current.index===i){focusText.current=null;requestAnimationFrame(()=>node.focus());}}} aria-label={'Q'+q.question_number+' on paper'} placeholder={'Q'+q.question_number}
            style={{left:a.x/10+'%',top:a.y/10+'%',width:Math.min(31,100-a.x/10)+'%',minHeight:'3%',height:'auto',maxHeight:(100-a.y/10)+'%',fieldSizing:'content',pointerEvents:mode!=='Type'||!editable?'none':'auto'}}
            readOnly={!editable} value={a.t} onFocus={()=>{if(editable&&q.id!==id)onSelect?.(q.id)}}
            onChange={e=>{if(!editable)return;const response=unpack(answers[q.id]);const value=pack(response.text,response.items.map((b,j)=>j===i?{...b,t:e.target.value}:b));if(value.length>20000){setError('Answer space full. Shorten your answer.');return;}change(q.id,value);}}/>))}
      </div>
    </div>
  </>;
}

