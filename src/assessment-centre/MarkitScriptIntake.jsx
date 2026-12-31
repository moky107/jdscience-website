import React,{useEffect,useRef,useState} from 'react';
import {ArrowDown,ArrowUp,Camera,FileScan,RotateCw,Trash2,Upload} from 'lucide-react';
import {captureFile,imageToJpeg,MAX_SCAN_PAGES,normaliseUpload,PHOTO_ACCEPT,scanPdf,SCRIPT_ACCEPT} from './markitCapture.js';

function ScanPreview({blob,index}){
  const [url,setUrl]=useState('');
  useEffect(()=>{const next=URL.createObjectURL(blob);setUrl(next);return()=>URL.revokeObjectURL(next)},[blob]);
  return url?<img src={url} alt={'Scanned page '+(index+1)}/>:null;
}

export default function MarkitScriptIntake({remaining,disabled,batch,onAdd,onPending}){
  const uploadRef=useRef(null),captureRef=useRef(null),pagesRef=useRef(null),videoRef=useRef(null),streamRef=useRef(null),aliveRef=useRef(true),workingRef=useRef(false),cameraRequest=useRef(0);
  const [scan,setScan]=useState(false),[pages,setPages]=useState([]),[working,setWorking]=useState(false),[error,setError]=useState(''),[camera,setCamera]=useState(null);
  const captureMode=useRef('photo');
  const enabled=!disabled&&!working&&remaining>0;
  function closeCamera(){cameraRequest.current++;const stream=streamRef.current;streamRef.current=null;stream?.getTracks().forEach(t=>t.stop());if(aliveRef.current)setCamera(null)}
  useEffect(()=>{aliveRef.current=true;return()=>{aliveRef.current=false;streamRef.current?.getTracks().forEach(t=>t.stop())}},[]);
  useEffect(()=>{onPending(scan||working||!!camera)},[scan,working,camera,onPending]);
  useEffect(()=>{if(camera==='ready'&&videoRef.current&&streamRef.current)videoRef.current.srcObject=streamRef.current},[camera]);
  async function run(fn){
    if(workingRef.current)return;
    workingRef.current=true;setWorking(true);setError('');
    try{await fn()}catch(e){if(aliveRef.current)setError(e.message||'Could not prepare the script.')}
    finally{workingRef.current=false;if(aliveRef.current)setWorking(false)}
  }
  async function acceptPhoto(file,mode){
    if(mode==='scan'){
      if(pages.length>=MAX_SCAN_PAGES)throw Error('This scan already contains '+MAX_SCAN_PAGES+' pages.');
      const blob=await imageToJpeg(file);
      if(aliveRef.current)setPages(prev=>[...prev,{id:crypto.randomUUID(),blob}]);
    }else{
      const blob=await imageToJpeg(file);
      if(aliveRef.current)onAdd([captureFile(blob)]);
    }
  }
  async function openCamera(mode){
    captureMode.current=mode;setError('');
    // Native mobile capture uses the rear camera and works with iOS/Android camera permissions.
    const mobile=/iPad|iPhone|iPod|Android/i.test(navigator.userAgent)||(navigator.maxTouchPoints>1&&/Mac/i.test(navigator.platform));
    if(mobile||!navigator.mediaDevices?.getUserMedia){captureRef.current?.click();return}
    const request=++cameraRequest.current;setCamera('opening');
    try{
      const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:2560},height:{ideal:1920}},audio:false});
      if(!aliveRef.current||request!==cameraRequest.current){stream.getTracks().forEach(t=>t.stop());return}
      streamRef.current=stream;setCamera('ready');
    }catch{if(aliveRef.current&&request===cameraRequest.current){setCamera('fallback');setError('Camera unavailable. Choose an existing photo instead, or check camera permission.');}}
  }
  function takePicture(){
    run(async()=>{
      const v=videoRef.current;
      if(!v?.videoWidth||!v.videoHeight)throw Error('Wait for the camera preview.');
      const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;
      c.getContext('2d').drawImage(v,0,0);
      const blob=await new Promise(resolve=>c.toBlob(resolve,'image/jpeg',0.98));
      if(!blob)throw Error('Could not capture the photo.');
      const mode=captureMode.current;closeCamera();await acceptPhoto(blob,mode);
    })
  }
  function move(index,delta){setPages(previous=>{const copy=[...previous],next=index+delta;if(next<0||next>=copy.length)return previous;[copy[index],copy[next]]=[copy[next],copy[index]];return copy})}
  return <section className="markit-intake" aria-label="Add completed scripts">
    <h3>Completed {batch?'scripts':'script'}</h3>
    <div className="markit-intake-options">
      <button type="button" disabled={!enabled||scan||!!camera} onClick={()=>uploadRef.current?.click()}><Upload size={22}/><strong>Upload</strong><small>PDF or photo</small></button>
      <button type="button" disabled={!enabled||scan||!!camera} onClick={()=>openCamera('photo')}><Camera size={22}/><strong>Take a photo</strong><small>Single page</small></button>
      <button type="button" disabled={!enabled||scan||!!camera} onClick={()=>{setError('');setPages([]);setScan(true)}}><FileScan size={22}/><strong>Scan</strong><small>One or more pages</small></button>
    </div>
    <input hidden ref={uploadRef} aria-label="Upload a PDF or photo" type="file" accept={SCRIPT_ACCEPT} multiple={batch&&remaining>1} disabled={!enabled} onChange={e=>{const files=Array.from(e.target.files||[]);e.target.value='';if(files.length)run(async()=>{if(files.length>remaining)throw Error('Too many scripts for your current allowance.');const ready=[];for(const file of files)ready.push(await normaliseUpload(file));if(aliveRef.current)onAdd(ready)})}}/>
    <input hidden ref={captureRef} aria-label="Capture photo" type="file" accept={PHOTO_ACCEPT} capture="environment" disabled={disabled} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)run(()=>acceptPhoto(file,captureMode.current))}}/>
    <input hidden ref={pagesRef} aria-label="Choose scan page photos" type="file" accept={PHOTO_ACCEPT} multiple={scan} disabled={disabled} onChange={e=>{const files=Array.from(e.target.files||[]);e.target.value='';if(!files.length)return;run(async()=>{if(captureMode.current==='photo'){await acceptPhoto(files[0],'photo');return}if(pages.length+files.length>MAX_SCAN_PAGES)throw Error('A scan can contain up to '+MAX_SCAN_PAGES+' pages.');const ready=[];for(const file of files)ready.push({id:crypto.randomUUID(),blob:await imageToJpeg(file)});if(aliveRef.current)setPages(prev=>[...prev,...ready])})}}/>
    {scan&&<div className="markit-scan-panel">
      <h3>Scan learner work</h3>
      <p className="acc-muted">Capture each page, check its orientation and order, then save as one script.</p>
      {!!pages.length&&<ol className="markit-pages">{pages.map((p,i)=><li key={p.id}><ScanPreview blob={p.blob} index={i}/><strong>Page {i+1}</strong><div className="markit-page-tools">
        <button type="button" aria-label={'Rotate page '+(i+1)} disabled={working||!!camera} onClick={()=>run(async()=>{const blob=await imageToJpeg(p.blob,1);setPages(prev=>prev.map(x=>x.id===p.id?{...x,blob}:x))})}><RotateCw size={16}/></button>
        <button type="button" aria-label={'Move page '+(i+1)+' up'} disabled={working||!!camera||i===0} onClick={()=>move(i,-1)}><ArrowUp size={16}/></button>
        <button type="button" aria-label={'Move page '+(i+1)+' down'} disabled={working||!!camera||i===pages.length-1} onClick={()=>move(i,1)}><ArrowDown size={16}/></button>
        <button type="button" aria-label={'Remove page '+(i+1)} disabled={working||!!camera} onClick={()=>setPages(prev=>prev.filter(x=>x.id!==p.id))}><Trash2 size={16}/></button>
      </div></li>)}</ol>}
      <div className="acc-actions">
        <button type="button" disabled={!enabled||!!camera||pages.length>=MAX_SCAN_PAGES} onClick={()=>openCamera('scan')}><Camera size={17}/>Capture page</button>
        <button type="button" disabled={!enabled||!!camera||pages.length>=MAX_SCAN_PAGES} onClick={()=>{captureMode.current='scan';pagesRef.current?.click()}}>Choose page photos</button>
        <button type="button" className="primary" disabled={!enabled||!!camera||!pages.length} onClick={()=>run(async()=>{const file=await scanPdf(pages);if(aliveRef.current&&onAdd([file])){setPages([]);setScan(false)}})}>Save scan ({pages.length} {pages.length===1?'page':'pages'})</button>
        <button type="button" disabled={working||!!camera} onClick={()=>{setPages([]);setScan(false);setError('')}}>Cancel scan</button>
      </div>
    </div>}
    {!!camera&&<div className="markit-scan-panel">
      {camera==='opening'&&<p role="status">Opening camera…</p>}
      {camera==='ready'&&<><video ref={videoRef} autoPlay muted playsInline aria-label="Camera preview"/><button type="button" className="primary" disabled={working} onClick={takePicture}><Camera size={17}/>Capture</button></>}
      {camera==='fallback'&&<button type="button" disabled={working} onClick={()=>{closeCamera();pagesRef.current?.click()}}>Choose photo</button>}
      <button type="button" disabled={working} onClick={closeCamera}>Close camera</button>
    </div>}
    {working&&<p role="status">Preparing script…</p>}
    {error&&<p role="alert" className="markit-intake-error">{error}</p>}
  </section>
}
