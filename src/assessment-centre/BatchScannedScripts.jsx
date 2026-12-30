import React,{useEffect,useRef,useState} from 'react';
import {PDFDocument} from 'pdf-lib';
import {Printer,ScanLine,FileCheck,Download} from 'lucide-react';
import {call,uploadFile} from './api.js';
import {Notice} from './AssessmentCentre.jsx';
import {makePrintableBatch,validateManifest,sha256Pdf,readBatchPages,splitCompleteScript,QR_BATCH_LIMITS} from './qrBatch.js';

const save=(bytes,type,name)=>{
  const url=URL.createObjectURL(new Blob([bytes],{type}));
  const link=Object.assign(document.createElement('a'),{href:url,download:name});
  link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
export default function BatchScannedScripts({assessment,submissions,refresh,disabled,markingAvailable,onBusyChange}){
  const [open,setOpen]=useState(false),[roster,setRoster]=useState(''),[busy,setBusy]=useState(false),[progress,setProgress]=useState(''),[error,setError]=useState('');
  const [manifest,setManifest]=useState(null),[printable,setPrintable]=useState(null),[scan,setScan]=useState(null),[mapping,setMapping]=useState(null),[selected,setSelected]=useState(new Set()),[confirmed,setConfirmed]=useState(false);
  const [saved,setSaved]=useState({}),[failures,setFailures]=useState({}),[preview,setPreview]=useState(null);
  const docRef=useRef(null),uploadKeys=useRef(new Map()),busyRef=useRef(false);
  const ready=assessment.paper_url&&assessment.mark_scheme_url&&/\.pdf$/i.test(assessment.paper_name||'')&&assessment.status!=='archived';
  const existing=new Set((submissions||[]).map(s=>s.id));
  const already=id=>Boolean(saved[id]||existing.has(id));
  const allComplete=(mapping?.groups||[]).filter(g=>g.status==='complete'&&!already(g.candidate.id));
  const selectedGroups=allComplete.filter(g=>selected.has(g.candidate.id));
  const heldCount=(mapping?.groups||[]).filter(g=>g.status!=='complete').length;
  useEffect(()=>()=>{if(preview?.url)URL.revokeObjectURL(preview.url);},[preview]);
  const disabledNow=busy||disabled;
  async function paperBytes(){
    const f=await call('file',{teacher:true,query:{id:assessment.id,kind:'paper'}});
    const r=await fetch(f.url,{credentials:'same-origin'});
    if(!r.ok)throw Error('Could not read the uploaded question paper.');
    const len=Number(r.headers.get('content-length'));
    if(len>QR_BATCH_LIMITS.sourceBytes)throw Error('Use an original PDF no larger than 30 MB.');
    const b=new Uint8Array(await r.arrayBuffer());
    if(!b.length||b.length>QR_BATCH_LIMITS.sourceBytes)throw Error('Use an original PDF no larger than 30 MB.');
    return b;
  }
  function resetMapping(){setMapping(null);setSelected(new Set());setConfirmed(false);setScan(null);setPreview(null);setFailures({});docRef.current=null;uploadKeys.current.clear();}
  async function run(task){
    if(busyRef.current||disabled)return;
    busyRef.current=true;setBusy(true);onBusyChange?.(true);setError('');
    try{await task();}
    catch(e){setError(e.message||'The batch operation failed. Try again.');setProgress('');}
    finally{busyRef.current=false;setBusy(false);onBusyChange?.(false);}
  }
  async function generate(){
    await run(async()=>{
      setProgress('Reading original paper…');
      const original=await paperBytes();
      const out=await makePrintableBatch(original,{assessmentId:assessment.id,roster,onProgress:(done,total)=>setProgress('Building candidate pages '+done+' / '+total+'…')});
      resetMapping();setManifest(out.manifest);setPrintable(out.bytes);setSaved({});
      setProgress('Batch ready. Download both files and keep the private manifest securely.');
    });
  }
  async function loadManifest(file){
    if(!file)return;
    await run(async()=>{
      resetMapping();setManifest(null);setPrintable(null);setSaved({});
      if(!file.size||file.size>1000000)throw Error('Choose a saved JD Science roster manifest JSON (under 1 MB).');
      let raw;try{raw=JSON.parse(await file.text());}catch{throw Error('This is not a valid roster manifest JSON.');}
      const original=await paperBytes();
      const validated=validateManifest(raw,{assessmentId:assessment.id,paperHash:await sha256Pdf(original)});
      setManifest(validated);setProgress('Saved roster loaded. Choose the combined scanned PDF.');
    });
  }
  async function analyse(){
    if(!manifest||!scan)return;
    await run(async()=>{
      setMapping(null);setSelected(new Set());setConfirmed(false);setPreview(null);
      if(!scan.size||scan.size>QR_BATCH_LIMITS.batchBytes||!/\.pdf$/i.test(scan.name))throw Error('Choose a combined scan PDF no larger than 80 MB.');
      const original=await paperBytes();
      validateManifest(manifest,{assessmentId:assessment.id,paperHash:await sha256Pdf(original)});
      const bytes=new Uint8Array(await scan.arrayBuffer());
      const pdf=await import('pdfjs-dist/build/pdf.mjs');
      pdf.GlobalWorkerOptions.workerSrc=(await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
      setProgress('Reading QR codes on your device…');
      const groups=await readBatchPages(bytes,manifest,{getDocument:pdf.getDocument,createCanvas:(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h}),
        onProgress:(n,total)=>setProgress('Checking scan page '+n+' / '+total+'…')});
      docRef.current=await PDFDocument.load(bytes);
      setMapping(groups);setProgress('Check the candidate references and grouped page order before import. Unmatched and incomplete scripts will not be imported.');
    });
  }
  function toggle(id,checked){setSelected(prev=>{const next=new Set(prev);if(checked)next.add(id);else next.delete(id);return next;});setConfirmed(false);}
  async function openPreview(group){
    if(!docRef.current||!manifest)return;
    await run(async()=>{
      setProgress('Preparing preview…');
      const bytes=await splitCompleteScript(docRef.current,group,manifest);
      setPreview({url:URL.createObjectURL(new Blob([bytes],{type:'application/pdf'})),reference:group.candidate.reference});
      setProgress('Review the combined candidate pages in the preview.');
    });
  }
  async function importSelected(){
    if(!confirmed||!selectedGroups.length||!docRef.current||!manifest)return;
    await run(async()=>{
      const original=await paperBytes();
      validateManifest(manifest,{assessmentId:assessment.id,paperHash:await sha256Pdf(original)});
      const current=await call('results',{teacher:true,query:{id:assessment.id}});
      const prior=new Set(current.submissions.map(s=>s.id)),localSaved={...saved},errors={...failures};
      const doc=docRef.current;
      for(const [i,group] of selectedGroups.entries()){
        const candidate=group.candidate,id=candidate.id;
        if(localSaved[id]||prior.has(id)){localSaved[id]=id;delete errors[id];setSaved({...localSaved});setFailures({...errors});continue;}
        try{
          setProgress('Importing script '+(i+1)+' / '+selectedGroups.length+'…');
          let key=uploadKeys.current.get(id);
          if(!key){
            const bytes=await splitCompleteScript(doc,group,manifest);
            const uploaded=await uploadFile(new File([bytes],'candidate-'+id.slice(0,8)+'.pdf',{type:'application/pdf'}),p=>setProgress('Uploading script '+(i+1)+' / '+selectedGroups.length+' ('+Math.round(p*100)+'%)…'),'scan');
            key=uploaded.key;uploadKeys.current.set(id,key);
          }
          const result=await call('create-scanned-submission',{method:'POST',teacher:true,body:{id:assessment.id,student_name:candidate.reference,key,consent:true,batch_candidate_id:id}});
          localSaved[id]=result.submission_id;delete errors[id];uploadKeys.current.delete(id);
          setSaved({...localSaved});setFailures({...errors});
        }catch(e){
          // The previous successful scripts stay saved. A retry can reuse this
          // candidate's uploaded key and server idempotency UUID.
          errors[id]=e.message||'Import failed. Retry this candidate.';
          if(e.status===409||e.status===400)uploadKeys.current.delete(id);
          setFailures({...errors});
        }
      }
      await refresh();setConfirmed(false);
      const imported=selectedGroups.filter(g=>localSaved[g.candidate.id]).length;
      setProgress(imported+' / '+selectedGroups.length+' selected scripts saved. '+(markingAvailable?'Use “Mark submitted papers” above, then review the flagged marks.':'Open each saved learner report for manual marking.')+(imported!==selectedGroups.length?' Retry only failed candidates.':''));
    });
  }
  return <section className="acc-card">
    <div className="acc-line"><div><h2>QR-coded paper batches</h2><p className="acc-muted">Print a separate coded copy for each learner; scan the completed pages together and sort them locally.</p></div>
      <button type="button" className="primary" disabled={!ready||disabledNow} onClick={()=>setOpen(v=>!v)}><ScanLine size={16}/>{open?'Close batch tools':'Print and import a batch'}</button></div>
    {!ready&&<Notice tone="info">QR printing needs an upright PDF question paper and its mark scheme. Individual scanned uploads remain available for other supported paper formats.</Notice>}
    {open&&<>
      <h3>1. Prepare printable papers</h3>
      <label>Unique learner references (one per line; use candidate numbers or pseudonyms if possible)
        <textarea rows={5} value={roster} disabled={disabledNow} onChange={e=>setRoster(e.target.value)} placeholder={'Candidate 001\nCandidate 002\nCandidate 003'}/>
      </label>
      <p className="acc-muted">Maximum 60 candidates and 300 printed pages per batch. Each copy has a coded footer outside the exam content. No names are encoded in QR codes.</p>
      <button type="button" className="primary" disabled={disabledNow||!roster.trim()} onClick={generate}><Printer size={16}/>Generate printable batch</button>
      {manifest&&printable&&<div className="acc-actions">
        <button type="button" disabled={disabledNow} onClick={()=>save(printable,'application/pdf','jd-science-batch-'+manifest.batchId.slice(0,8)+'.pdf')}><Download size={16}/>Download printable PDF</button>
        <button type="button" disabled={disabledNow} onClick={()=>save(JSON.stringify(manifest,null,2),'application/json','jd-science-roster-'+manifest.batchId.slice(0,8)+'.json')}><Download size={16}/>Download private roster manifest</button>
      </div>}
      {manifest&&printable&&<div className="acc-table-wrap"><table className="acc-table"><thead><tr><th>Printed copy</th><th>Candidate reference</th><th>Code on paper</th></tr></thead><tbody>{manifest.candidates.map((c,i)=><tr key={c.id}><td>{i+1}</td><td>{c.reference}</td><td>{c.id.slice(0,8).toUpperCase()}</td></tr>)}</tbody></table></div>}
      <p className="acc-muted">Print with “fit to page” enabled, keeping the full QR footer visible. Distribute copies using the number/code above. Save the roster manifest securely: it contains the candidate mapping and is required to regroup later scans. Do not share it with learners.</p>
      <h3>2. Match a combined scan</h3>
      <label>Load the saved roster manifest if returning later<input type="file" accept=".json,application/json" disabled={disabledNow} onChange={e=>loadManifest(e.target.files?.[0])}/></label>
      {manifest&&<p className="acc-muted">Roster loaded: {manifest.candidates.length} candidates, {manifest.pageCount} expected pages each.</p>}
      <label>Combined completed scan (PDF, maximum 80 MB and 300 scanned pages)
        <input type="file" accept=".pdf,application/pdf" disabled={!manifest||disabledNow} onChange={e=>{setScan(e.target.files?.[0]||null);setMapping(null);setSelected(new Set());setConfirmed(false);setPreview(null);}}/>
      </label>
      <p className="acc-muted">Scan one printed page per PDF page. Files are decoded and grouped in this browser; the mixed-candidate PDF is not uploaded or sent to AI.</p>
      <button type="button" disabled={disabledNow||!manifest||!scan} onClick={analyse}><ScanLine size={16}/>Analyse pages and match candidates</button>
      {mapping&&<>
        <h3>3. Review and import complete scripts</h3>
        <Notice tone={heldCount||mapping.held.length?'warn':'success'}>{allComplete.length} complete and not yet imported. {heldCount} candidates held because pages are missing or duplicated. {mapping.held.length} unmatched/duplicate page records. Held scripts and unmatched pages are never uploaded.</Notice>
        <div className="acc-actions"><button type="button" disabled={disabledNow||!allComplete.length} onClick={()=>{setSelected(new Set(allComplete.map(g=>g.candidate.id)));setConfirmed(false);}}>Select all complete scripts</button></div>
        <div className="acc-table-wrap"><table className="acc-table"><thead><tr><th>Import</th><th>Candidate</th><th>Scan pages, in paper order</th><th>Status</th></tr></thead><tbody>
          {mapping.groups.map(g=>{const id=g.candidate.id,done=already(id);return <tr key={id}>
            <td><input type="checkbox" aria-label={'Select '+g.candidate.reference} checked={selected.has(id)&&!done} disabled={disabledNow||done||g.status!=='complete'} onChange={e=>toggle(id,e.target.checked)}/></td>
            <td>{g.candidate.reference}<div className="acc-muted acc-small">{id.slice(0,8).toUpperCase()}</div></td>
            <td>{g.sourcePages.join(', ')||'None'}</td>
            <td>{done?'Already imported':g.status==='complete'?'Ready':g.status==='duplicate'?'Duplicate pages '+g.duplicates.join(', '):'Missing pages '+g.missing.join(', ')}
            {g.status==='complete'&&<div><button type="button" disabled={disabledNow} onClick={()=>openPreview(g)}>Preview grouped script</button></div>}
            {failures[id]&&<p role="alert">{failures[id]}</p>}</td>
          </tr>;})}
        </tbody></table></div>
        {!!mapping.held.length&&<details><summary>Held scan pages ({mapping.held.length})</summary><ul>{mapping.held.map((h,i)=><li key={i}>Scan page {h.sourcePage}: {h.reason}</li>)}</ul>
          <p>Check the original paper and scan again, or use individual-script upload after checking identity and page order. Unreadable or conflicting QR codes cannot be assigned automatically.</p></details>}
        {preview&&<div className="acc-card"><div className="acc-line"><h4>Preview: {preview.reference}</h4><button type="button" onClick={()=>setPreview(null)}>Close preview</button></div>
          <iframe title={'Grouped script '+preview.reference} src={preview.url} style={{width:'100%',height:'55vh',border:0}}/>
          <a href={preview.url} download="grouped-script.pdf">Download preview for checking</a></div>}
        <label className="acc-check"><input type="checkbox" checked={confirmed} disabled={disabledNow||!selectedGroups.length} onChange={e=>setConfirmed(e.target.checked)}/>
          I checked that the selected scripts belong to the correct learners and their pages are complete and in order. I have permission to store these scripts; any unresolved pages are excluded.</label>
        <button type="button" className="primary" disabled={disabledNow||!confirmed||!selectedGroups.length} onClick={importSelected}><FileCheck size={16}/>Import {selectedGroups.length} selected complete scripts</button>
        <p>{markingAvailable?'After import, use “Mark submitted papers” above. Existing independent AI checks and mandatory teacher review continue to apply.':'AI marking is unavailable. The imported scripts can still be reviewed and marked manually.'}</p>
      </>}
      <p role="status" aria-live="polite">{progress}</p><Notice tone="error">{error}</Notice>
    </>}
  </section>;
}
