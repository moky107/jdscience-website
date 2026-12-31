import React,{useEffect,useRef,useState} from 'react';
import {ArrowDown,ArrowUp,Camera,FileScan,RotateCw,Trash2,Upload,Users} from 'lucide-react';
import {combinedPdfPages,imageToJpeg,MAX_SCAN_PAGES,PHOTO_ACCEPT,scanPdf,SCRIPT_ACCEPT,suggestedPageStarts,splitConfirmedPages} from './markitCapture.js';

function ScanPreview({blob,index}){
  const [url,setUrl]=useState('');
  useEffect(()=>{const next=URL.createObjectURL(blob);setUrl(next);return()=>URL.revokeObjectURL(next)},[blob]);
  return url?<img src={url} alt={'Photographed page '+(index+1)}/>:null;
}

export default function MarkitScriptIntake({remaining,disabled,batch,onAdd,onUpload,onPending,onIdentify,consent}){
  const uploadRef=useRef(null),captureRef=useRef(null),pagesRef=useRef(null),combinedRef=useRef(null),videoRef=useRef(null),streamRef=useRef(null),aliveRef=useRef(true),workingRef=useRef(false),cameraRequest=useRef(0);
  const [mode,setMode]=useState(null),[pages,setPages]=useState([]),[working,setWorking]=useState(false),[error,setError]=useState(''),[camera,setCamera]=useState(null);
  const [grouping,setGrouping]=useState(false),[groupConfirmed,setGroupConfirmed]=useState(false);
  const enabled=!disabled&&!working&&remaining>0,canGroup=batch&&remaining>1;
  function closeCamera(){cameraRequest.current++;const stream=streamRef.current;streamRef.current=null;stream?.getTracks().forEach(t=>t.stop());if(aliveRef.current)setCamera(null)}
  useEffect(()=>{aliveRef.current=true;return()=>{aliveRef.current=false;streamRef.current?.getTracks().forEach(t=>t.stop())}},[]);
  useEffect(()=>{onPending(!!mode||working||!!camera)},[mode,working,camera,onPending]);
  useEffect(()=>{if(camera==='ready'&&videoRef.current&&streamRef.current)videoRef.current.srcObject=streamRef.current},[camera]);
  async function run(fn){
    if(workingRef.current)return;
    workingRef.current=true;setWorking(true);setError('');
    try{await fn()}catch(e){if(aliveRef.current)setError(e.message||'Could not prepare the script.')}
    finally{workingRef.current=false;if(aliveRef.current)setWorking(false)}
  }
  const invalidateGroups=()=>{setGrouping(false);setGroupConfirmed(false)};
  async function appendPhotos(files,starting=false){
    if(!files.length)return;
    if((starting?0:pages.length)+files.length>MAX_SCAN_PAGES)throw Error('A photo collection can contain up to '+MAX_SCAN_PAGES+' pages.');
    const ready=[];
    for(const file of files)ready.push({id:crypto.randomUUID(),blob:await imageToJpeg(file)});
    if(aliveRef.current){invalidateGroups();setPages(prev=>starting?ready:[...prev,...ready]);}
  }
  async function openCamera(){
    setError('');
    // Native mobile capture opens the rear camera once per page and returns to the
    // continuing collection, rather than finalising the first photograph.
    const mobile=/iPad|iPhone|iPod|Android/i.test(navigator.userAgent)||(navigator.maxTouchPoints>1&&/Mac/i.test(navigator.platform));
    if(mobile||!navigator.mediaDevices?.getUserMedia){captureRef.current?.click();return}
    const request=++cameraRequest.current;setCamera('opening');
    try{
      const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:2560},height:{ideal:1920}},audio:false});
      if(!aliveRef.current||request!==cameraRequest.current){stream.getTracks().forEach(t=>t.stop());return}
      streamRef.current=stream;setCamera('ready');
    }catch{if(aliveRef.current&&request===cameraRequest.current){setCamera('fallback');setError('Camera unavailable. Choose an existing photo or check camera permission.');}}
  }
  function start(next,open=false){setError('');setPages([]);invalidateGroups();setMode(next);if(open)openCamera()}
  function finish(){setPages([]);setMode(null);invalidateGroups();setError('')}
  function takePicture(){
    run(async()=>{
      const v=videoRef.current;
      if(!v?.videoWidth||!v.videoHeight)throw Error('Wait for the camera preview.');
      const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;
      c.getContext('2d').drawImage(v,0,0);
      const blob=await new Promise(resolve=>c.toBlob(resolve,'image/jpeg',0.98));
      if(!blob)throw Error('Could not capture the photo.');
      closeCamera();await appendPhotos([blob]);
    })
  }
  function move(index,delta){invalidateGroups();setPages(previous=>{const copy=[...previous],next=index+delta;if(next<0||next>=copy.length)return previous;[copy[index],copy[next]]=[copy[next],copy[index]];return copy})}
  function editGroup(index,patch){setGroupConfirmed(false);setPages(previous=>previous.map((p,i)=>i===index?{...p,...patch}:p))}
  function identify(){
    run(async()=>{
      if(!consent)throw Error('Confirm permission to read candidate names or IDs before identifying scripts.');
      const pdf=await scanPdf(pages);
      const observations=await onIdentify(pdf);
      if(aliveRef.current){setPages(suggestedPageStarts(pages,observations));setGrouping(true);setGroupConfirmed(false)}
    })
  }
  function manualGrouping(){setPages(suggestedPageStarts(pages,[]));setGrouping(true);setGroupConfirmed(false)}
  function addPages(uploadNow=true){
    run(async()=>{
      if(grouping&&!groupConfirmed)throw Error('Check and confirm page grouping first.');
      const groups=grouping?splitConfirmedPages(pages,remaining):[{ref:'',pages}];
      const files=[];
      for(const group of groups)files.push(await scanPdf(group.pages));
      if(!aliveRef.current)return;
      const accepted=uploadNow?await onUpload(files,groups.map(g=>g.ref)):onAdd(files,groups.map(g=>g.ref));
      if(aliveRef.current&&accepted)finish();
    })
  }
  return <section className="markit-intake" aria-label="Add completed scripts">
    <h3>Completed {batch?'scripts':'script'}</h3>
    <div className="markit-intake-options">
      <button type="button" disabled={!enabled||!!camera} onClick={()=>mode&&pages.length?addPages(true):mode?pagesRef.current?.click():uploadRef.current?.click()}><Upload size={22}/><strong>Upload</strong><small>{mode&&pages.length?pages.length+' '+(pages.length===1?'page':'pages')+' ready':'PDF or photos'}</small></button>
      <button type="button" disabled={!enabled||!!camera||pages.length>=MAX_SCAN_PAGES} onClick={()=>mode?openCamera():start('photo',true)}><Camera size={22}/><strong>Take a photo</strong><small>Multiple pages</small></button>
      <button type="button" disabled={!enabled||!!camera||pages.length>=MAX_SCAN_PAGES} onClick={()=>{if(mode){setMode('scan');openCamera()}else start('scan')}}><FileScan size={22}/><strong>Scan</strong><small>One or more pages</small></button>
    </div>
    {canGroup&&!mode&&<button type="button" className="acc-link-btn" disabled={!enabled||!!camera} onClick={()=>combinedRef.current?.click()}>Identify learners in a combined PDF</button>}
    <input hidden ref={combinedRef} aria-label="Choose combined PDF" type="file" accept=".pdf,application/pdf" disabled={!enabled} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)run(async()=>{const ready=await combinedPdfPages(file);if(aliveRef.current){start('gallery');setPages(ready)}})}}/>
    <input hidden ref={uploadRef} aria-label="Upload PDF or photos" type="file" accept={SCRIPT_ACCEPT} multiple disabled={!enabled} onChange={e=>{const files=Array.from(e.target.files||[]);e.target.value='';if(!files.length)return;run(async()=>{
      const pdfs=files.filter(f=>/\.pdf$/i.test(f.name));
      if(pdfs.length&&pdfs.length!==files.length)throw Error('Choose PDF scripts separately from page photos.');
      if(pdfs.length){if(pdfs.length>remaining)throw Error('Too many scripts for your current allowance.');if(aliveRef.current)onAdd(pdfs);return}
      await appendPhotos(files,true);if(aliveRef.current)setMode('gallery');
    })}}/>
    <input hidden ref={captureRef} aria-label="Capture photo" type="file" accept={PHOTO_ACCEPT} capture="environment" disabled={disabled} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)run(()=>appendPhotos([file]))}}/>
    <input hidden ref={pagesRef} aria-label="Choose page photos" type="file" accept={PHOTO_ACCEPT} multiple disabled={disabled} onChange={e=>{const files=Array.from(e.target.files||[]);e.target.value='';if(files.length)run(()=>appendPhotos(files))}}/>
    {mode&&<div className="markit-scan-panel">
      <h3>{mode==='scan'?'Scan learner work':'Photos of learner work'} · {pages.length} {pages.length===1?'page':'pages'}</h3>
      <p className="acc-muted">Take as many photos as needed, then press Upload once. Use Choose page photos to add existing pictures.</p>
      {!!pages.length&&<ol className="markit-pages">{pages.map((p,i)=><li key={p.id}>
        <ScanPreview blob={p.blob} index={i}/><strong>Page {i+1}</strong>
        <div className="markit-page-tools">
          <button type="button" aria-label={'Rotate page '+(i+1)} disabled={working||!!camera} onClick={()=>run(async()=>{const blob=await imageToJpeg(p.blob,1);invalidateGroups();setPages(prev=>prev.map(x=>x.id===p.id?{...x,blob,...(p.pdfBytes?{rotation:(p.rotation||0)+1}:{})}:x))})}><RotateCw size={16}/></button>
          <button type="button" aria-label={'Move page '+(i+1)+' up'} disabled={working||!!camera||i===0} onClick={()=>move(i,-1)}><ArrowUp size={16}/></button>
          <button type="button" aria-label={'Move page '+(i+1)+' down'} disabled={working||!!camera||i===pages.length-1} onClick={()=>move(i,1)}><ArrowDown size={16}/></button>
          <button type="button" aria-label={'Remove page '+(i+1)} disabled={working||!!camera} onClick={()=>{invalidateGroups();setPages(prev=>prev.filter(x=>x.id!==p.id))}}><Trash2 size={16}/></button>
        </div>
        {grouping&&<div className="markit-group-field">
          <label className="acc-check"><input type="checkbox" checked={i===0||!!p.start} disabled={working||i===0} onChange={e=>editGroup(i,{start:e.target.checked,ref:e.target.checked?p.ref:''})}/>New script starts here</label>
          {(i===0||p.start)&&<label>Candidate name or ID<input value={p.ref||''} maxLength={120} onChange={e=>editGroup(i,{ref:e.target.value})} disabled={working}/></label>}
          {p.uncertain&&<small className="acc-flag-note">Check this page</small>}
        </div>}
      </li>)}</ol>}
      <div className="acc-actions">
        <button type="button" disabled={!enabled||!!camera||pages.length>=MAX_SCAN_PAGES} onClick={openCamera}><Camera size={17}/>{pages.length?'Take another photo':'Capture page'}</button>
        <button type="button" disabled={!enabled||!!camera||pages.length>=MAX_SCAN_PAGES} onClick={()=>pagesRef.current?.click()}>Choose page photos</button>
      </div>
      {canGroup&&pages.length>1&&<div className="markit-group-field">
        <p><b>More than one learner?</b> Identify script starts from candidate names or IDs, then check each page.</p>
        <div className="acc-actions"><button type="button" disabled={!enabled||!!camera||!consent} onClick={identify}><Users size={17}/>Identify learners</button><button type="button" disabled={!enabled||!!camera} onClick={manualGrouping}>Group manually</button></div>
        {!consent&&<small>Confirm permission below before identifying learners.</small>}
        {grouping&&<label className="acc-check"><input type="checkbox" checked={groupConfirmed} onChange={e=>setGroupConfirmed(e.target.checked)} disabled={working}/> I checked every page and candidate reference. Each script contains only that learner’s work.</label>}
      </div>}
      <div className="acc-actions">
        <button type="button" className="primary" disabled={!enabled||!!camera||!pages.length} onClick={()=>addPages(true)}>Upload {grouping?'grouped scripts':'work'} ({pages.length} {pages.length===1?'page':'pages'})</button>
        {canGroup&&<button type="button" disabled={!enabled||!!camera||!pages.length||(grouping&&!groupConfirmed)} onClick={()=>addPages(false)}>Add to batch without uploading yet</button>}
        <button type="button" disabled={working||!!camera} onClick={finish}>Cancel</button>
      </div>
    </div>}
    {!!camera&&<div className="markit-scan-panel">
      {camera==='opening'&&<p role="status">Opening camera…</p>}
      {camera==='ready'&&<><video ref={videoRef} autoPlay muted playsInline aria-label="Camera preview"/><button type="button" className="primary" disabled={working} onClick={takePicture}><Camera size={17}/>Capture</button></>}
      {camera==='fallback'&&<button type="button" disabled={working} onClick={()=>{closeCamera();pagesRef.current?.click()}}>Choose photos</button>}
      <button type="button" disabled={working} onClick={closeCamera}>Close camera</button>
    </div>}
    {working&&<p role="status">Preparing pages…</p>}
    {error&&<p role="alert" className="markit-intake-error">{error}</p>}
  </section>
}
