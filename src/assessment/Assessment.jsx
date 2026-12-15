import Worksheet from './Worksheet.jsx';
import {blankSheet} from './worksheet.js';
import {Dashboard,Library,sections} from './Centre.jsx';
import React, { useEffect, useState } from 'react';
import { supabase } from '../supabaseClient';
import { blankQuestion, blankCriterion, validateScheme, suggestPoint, totals, reportText, demoScheme } from './engine.js';
import './assessment.css';

const makeId = () => crypto.randomUUID();
const isLocal = ['localhost','127.0.0.1'].includes(window.location.hostname);
function download(name, text, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], {type}));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function token() { const {data} = await supabase.auth.getSession(); return data.session?.access_token; }
async function api(method, payload) {
  const t = await token();
  const res = await fetch('/api/assessment-ai', {method, headers: {'Content-Type':'application/json', ...(t ? {Authorization:'Bearer ' + t} : {})}, ...(payload ? {body:JSON.stringify(payload)} : {})});
  const body = await res.json(); if (!res.ok) throw Error(body.error || 'Request failed'); return body;
}
async function imageData(file) {
  if (!['image/jpeg','image/png','image/webp'].includes(file.type)) throw Error('Choose a JPEG, PNG or WebP image.');
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas'); canvas.width = Math.round(bitmap.width*scale); canvas.height = Math.round(bitmap.height*scale);
  canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height); bitmap.close();
  return canvas.toDataURL('image/jpeg',0.82);
}
export default function Assessment() {
  const [sheet,setSheet]=useState(blankSheet);
  const [classCode,setClassCode]=useState('');
  const [ai,setAI]=useState(false);
  const [access,setAccess] = useState(isLocal ? 'demo' : 'loading');
  const [email,setEmail] = useState(''); const [password,setPassword] = useState('');
  const [scheme,setScheme] = useState(demoScheme); const [answers,setAnswers] = useState({});
  const [decisions,setDecisions] = useState({}); const [candidate,setCandidate] = useState(''); const [paperReference,setPaperReference] = useState('');
  const [tab,selectTab] = useState('dashboard'); const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false); const [consent,setConsent] = useState(false);
  const [pages,setPages] = useState([]); const [schemeFile,setSchemeFile] = useState(null);
  const [records,setRecords] = useState([]); const [recordId,setRecordId] = useState(null);
  const [updatedAt,setUpdatedAt] = useState(null);
  const [approved,setApproved] = useState(false); const [jsonText,setJsonText] = useState('');
  async function checkAccess() {
    try { if(!await token()){setAccess('login');return;} const r = await api('GET'); setAI(!!r.aiConfigured); setAccess(r.authorised ? 'teacher' : 'login'); }
    catch(e) { setAccess('login'); setMessage(e.message); }
  }
  useEffect(() => { if (!isLocal) checkAccess(); }, []);
  useEffect(()=>{document.title='Assessment Centre | JD Science';},[]);
  useEffect(()=>{if(access==='teacher') run(loadRecords);},[access]);
  useEffect(()=>{window.scrollTo(0,0);},[tab]);
  function start(){
    if((recordId || candidate || Object.keys(answers).length || scheme.title!=='Practice assessment' || tab!=='dashboard') &&
      !window.confirm('Start a new assessment? Unsaved work will be lost.')) return;
    resetCandidate();
    setClassCode('');
    setScheme({title:'',questions:[{...blankQuestion(),label:'1',criteria:[blankCriterion()]}]});
    setTab('scheme');
  }
  function go(stage){
    setMessage('');
    setTab(stage);
    if((stage in sections||stage==='dashboard')&&access==='teacher') run(loadRecords);
  }
  async function run(fn) { setBusy(true); setMessage(''); try { await fn(); } catch(e) { setMessage(e.message || 'Something went wrong.'); } finally {setBusy(false);} }
  function changeScheme(s) { setScheme(s); setDecisions({}); setApproved(false); }
  function updateQ(i,patch) { changeScheme({...scheme,questions:scheme.questions.map((q,j)=>j===i?{...q,...patch}:q)}); }
  function updateC(i,k,patch) { updateQ(i,{criteria:scheme.questions[i].criteria.map((c,j)=>j===k?{...c,...patch}:c)}); }
  function setAnswer(id,value) { setAnswers(a=>({...a,[id]:value})); setDecisions(d=>Object.fromEntries(Object.entries(d).filter(([k])=>!k.startsWith(id+':')))); setApproved(false); }
  function decide(q,i,patch) {
    const key=q.id+':'+i, base=decisions[key] || suggestPoint(q.criteria[i],answers[q.id]);
    setDecisions(d=>({...d,[key]:{...base,...patch}})); setApproved(false);
  }
  function clearUploads() {
    setPages([]);
    setSchemeFile(null);
    setConsent(false);
  }
  function setTab(stage) {
    clearUploads();
    selectTab(stage);
  }
  function resetCandidate() {
    clearUploads();
    setJsonText('');
    setRecordId(null);
    setAnswers({});
    setDecisions({});
    setCandidate('');
    setPaperReference('');
    setApproved(false);
    setMessage('');
  }
  const nextCandidateButton = <button disabled={busy} onClick={()=>run(async()=>{
    validateScheme(scheme);
    if(!window.confirm('Keep this scheme and start the next candidate? Unsaved work will be lost.')) return;
    resetCandidate();
    setTab('responses');
  })}>Next candidate with this scheme</button>;
  async function login(e) {e.preventDefault(); await run(async()=>{const {error}=await supabase.auth.signInWithPassword({email,password}); if(error) throw Error('Sign-in failed. Check your details or try again later. Printable worksheets are still available.'); setPassword(''); await checkAccess();});}
  async function loadRecords() {
    const {data,error}=await supabase.from('assessment_records').select('id, title, updated_at, payload').order('updated_at',{ascending:false}).limit(100);
    if(error) throw error; setRecords(data || []);
  }
  async function save() {
    validateScheme(scheme);
    const payload={scheme,answers,decisions,candidate,paperReference,approved,classCode:classCode.trim()};
    if(access==='demo'){
      const id=recordId||makeId();
      setRecords(old=>[{id,title:scheme.title,payload,updated_at:new Date().toISOString()},...old.filter(r=>r.id!==id)]);
      setRecordId(id);
      setMessage('Saved in this demo until you refresh or leave the page.');
      return;
    }
    const result=await api('POST',{action:'record-save',id:recordId,updatedAt,payload});
    setRecordId(result.id);
    setUpdatedAt(result.updatedAt);
    setMessage(result.cleanupPending?'Saved. Previous file cleanup needs administrator attention.':'Assessment saved privately.');
    await loadRecords();
  }
  async function openRecord(r,reuse=false) {
    if(!window.confirm('Open this record and replace the current workspace?')) return;
    const p=r.payload.storage==='r2' ? (await api('POST',{action:'record-open',id:r.id})).payload : r.payload;
    validateScheme(p.scheme);
    resetCandidate();
    setClassCode(reuse?'':p.classCode||'');
    setScheme(p.scheme);
    if(reuse){setTab('scheme');return;}
    setAnswers(p.answers||{});
    setDecisions(p.decisions||{});
    setCandidate(p.candidate||'');
    setPaperReference(p.paperReference||'');
    setApproved(!!p.approved);
    setRecordId(r.id);
    setUpdatedAt(r.updated_at);
    setTab('review');
  }
  async function deleteRecord(r) {
    if(!window.confirm('Permanently delete this saved assessment?')) return;
    if(access==='demo'){
      setRecords(old=>old.filter(item=>item.id!==r.id));
      if(recordId===r.id)setRecordId(null);
      return;
    }
    const result=await api('POST',{action:'record-delete',id:r.id,updatedAt:r.updated_at});
    if(recordId===r.id) setRecordId(null);
    await loadRecords();
    setMessage(result.cleanupPending?'Record removed. Encrypted file cleanup needs administrator attention.':'Record deleted.');
  }
  function applyImport(s) {
    validateScheme(s);
    const next={title:s.title,reference:s.reference||'',questions:s.questions.map(q=>({...q,id:makeId()}))};
    resetCandidate(); setClassCode(''); changeScheme(next); setTab('scheme');
    setMessage('Scheme imported. Check every marking point before use.');
  }
  async function importAI() {
    if(!consent || !schemeFile) throw Error('Choose a scheme and confirm permission to send it.');
    let data;
    if(schemeFile.type==='application/pdf') {
      if(schemeFile.size>2000000) throw Error('PDF must be under 2 MB.');
      data=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(schemeFile);});
    } else data=await imageData(schemeFile);
    const result=await api('POST',{action:'scheme',data,consent:true});
    applyImport(result.scheme); setConsent(false); setSchemeFile(null);
  }
  async function transcribe() {
    if(!consent || !pages.length) throw Error('Choose pages and confirm permission to send them.');
    validateScheme(scheme);
    const images=await Promise.all(pages.map(imageData));
    const result=await api('POST',{action:'transcribe',images,questions:scheme.questions.map(({id,label,prompt})=>({id,label,prompt})),consent:true});
    const ids=new Set(scheme.questions.map(q=>q.id));
    for(const a of result.answers) if(ids.has(a.id)) setAnswer(a.id,a.text);
    setConsent(false); setPages([]); setMessage('Draft transcription ready. Check it against the original pages.');
  }
  async function aiReview() {
    if(!consent) throw Error('Confirm permission to send the anonymised responses.');
    validateScheme(scheme);
    const result=await api('POST',{action:'review',scheme,answers,consent:true});
    const next={};
    for(const p of result.points) {
      const q=scheme.questions.find(q=>q.id===p.id);
      if(q && Number.isInteger(p.index) && q.criteria[p.index]?.mode==='review') next[q.id+':'+p.index]={awarded:p.awarded,reason:p.reason,feedback:p.reason,reviewed:false};
    }
    setDecisions(d=>({...d,...next})); setApproved(false); setConsent(false); setMessage('Suggestions ready. Review every point before approval.');
  }
  const total=totals(scheme,answers,decisions);
  if(access==='loading'||access==='login') return <main className="assess ac-entry">
    <div className="ac-top"><a href="/"><img src="/jdscience-logo.webp" width="50" alt=""/>JD Science</a></div>
    <div className="ac-hero">
      <small>TEACHER TOOLS</small>
      <h2>Assessment Centre</h2>
      <p>Create a worksheet, choose the writing space and print a class set. No account needed.</p>
      <a className="ac-paper" href="/assessment/worksheet">Create a printable worksheet →</a>
    </div>
    <section>
      <h2>Teacher sign-in</h2>
      <p>Authorised teachers can mark responses, save assessments and download feedback.</p>
      {access==='loading'?<p>Checking teacher access…</p>:<form onSubmit={login}>
        <label>Email<input type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} required /></label>
        <label>Password<input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required /></label>
        <button className="primary" disabled={busy}>Sign in</button>
      </form>}
      <p role="status">{message}</p>
    </section>
  </main>;
  return <main className="assess" inert={busy} aria-busy={busy}>
    <div className="ac-top"><a href="/"><img src="/jdscience-logo.webp" width="50" alt=""/>JD Science</a>
      {access==='demo' ? <small>Demo · synthetic data only · clears on refresh</small> :
        <button onClick={()=>run(async()=>{const {error}=await supabase.auth.signOut();if(error)throw error;resetCandidate();setClassCode('');setScheme(demoScheme());setRecords([]);setSheet(blankSheet());setTab('dashboard');setAccess('login');})}>Sign out</button>}
    </div>
    {tab!=='dashboard' && <nav aria-label="Assessment stages">{Object.entries({dashboard:'Dashboard',scheme:'Scheme',responses:'Responses',review:'Review',library:'Library',worksheet:'Worksheet'}).map(([t,label])=><button key={t} aria-current={tab===t?'page':undefined} onClick={()=>go(t)}>{label}</button>)}</nav>}
    {message && <p role="status" className="notice">{message}</p>}
    {tab==='dashboard' && <Dashboard {...{records,go,start,scheme,total,approved,ai}} open={r=>run(()=>openRecord(r))}/>}
    {tab in sections && <Library key={tab} tab={tab} records={records} open={(r,reuse)=>run(()=>openRecord(r,reuse))} remove={r=>run(()=>deleteRecord(r))}/>}
    {tab==='worksheet' && <Worksheet {...{sheet,setSheet,scheme}}/>}
    {tab==='scheme' && <section><h2>1. Marking scheme</h2><label>Scheme paper reference (if available)<input value={scheme.reference||''} onChange={e=>changeScheme({...scheme,reference:e.target.value})} placeholder="e.g. P67521A"/></label><label>Assessment title<input value={scheme.title} onChange={e=>changeScheme({...scheme,title:e.target.value})}/></label>
      {scheme.questions.map((q,i)=><article key={q.id}><label>Question label<input value={q.label} onChange={e=>updateQ(i,{label:e.target.value})}/></label>
        <label>Question text<textarea value={q.prompt} onChange={e=>updateQ(i,{prompt:e.target.value})}/></label>
        {q.criteria.map((c,k)=><fieldset key={k}><legend>Marking point {k+1} · 1 mark</legend>
          <label>Criterion<textarea value={c.text} onChange={e=>updateC(i,k,{text:e.target.value})}/></label>
          <label>Method<select value={c.mode} onChange={e=>updateC(i,k,{mode:e.target.value})}><option value="review">Teacher judgement</option><option value="exact">Exact accepted answer</option><option value="number">Numeric answer</option></select></label>
          {c.mode!=='review' && <label>Accepted answers (one per line)<textarea value={c.answers.join('\n')} onChange={e=>updateC(i,k,{answers:e.target.value.split('\n')})}/></label>}
          {c.mode==='number' && <label>Absolute tolerance<input type="number" min="0" step="any" value={c.tolerance} onChange={e=>updateC(i,k,{tolerance:Number(e.target.value)})}/></label>}
          <button onClick={()=>updateQ(i,{criteria:q.criteria.filter((_,j)=>j!==k)})}>Remove point</button>
        </fieldset>)}
        <button onClick={()=>updateQ(i,{criteria:[...q.criteria,blankCriterion()]})}>Add marking point</button> <button onClick={()=>{changeScheme({...scheme,questions:scheme.questions.filter((_,j)=>j!==i)});}}>Remove question</button>
      </article>)}
      <button onClick={()=>changeScheme({...scheme,questions:[...scheme.questions,blankQuestion()]})}>Add question</button>
      <details><summary>Import or export a scheme</summary><p>Use the JSON format exported by this workspace. Import replaces the current scheme and responses.</p>
        <textarea aria-label="Scheme JSON" value={jsonText} onChange={e=>setJsonText(e.target.value)}/>
        <button onClick={()=>run(async()=>applyImport(JSON.parse(jsonText)))}>Import JSON</button> <button onClick={()=>run(async()=>{validateScheme(scheme);download('marking-scheme.json',JSON.stringify(scheme,null,2),'application/json');})}>Export JSON</button>
      </details>
      {access==='teacher' && ai && <details><summary>Extract a scheme from a PDF or image with AI</summary><input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={e=>{setConsent(false);setSchemeFile(e.target.files[0]);}}/><label><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> I have permission to send this material to the AI provider.</label><button disabled={busy||!consent} onClick={()=>run(importAI)}>Extract and replace scheme</button></details>}
      <button className="primary" onClick={()=>run(async()=>{validateScheme(scheme);setTab('responses');})}>Continue to responses</button>
      <button onClick={()=>go('worksheet')}>Create a printable worksheet</button>
    </section>}
    {tab==='responses' && <section><h2>2. Student responses</h2>
      <label>Student paper reference (if available)<input value={paperReference} onChange={e=>{setPaperReference(e.target.value);setApproved(false);}}/></label>
      {scheme.reference && paperReference && scheme.reference.trim().toLowerCase()!==paperReference.trim().toLowerCase() && <p className="notice">Paper references differ. Check that the scheme matches this paper before approval.</p>}<label>Class code (optional)<input maxLength={32} value={classCode} placeholder="e.g. 10B · no student names" onChange={e=>setClassCode(e.target.value)}/></label><label>Anonymous candidate reference<input value={candidate} onChange={e=>{setCandidate(e.target.value);setApproved(false);}} placeholder="e.g. C001"/></label>
      {access==='teacher' && ai && <details><summary>Transcribe photographed pages</summary><p>Remove names and other identifiers before selecting images. Check all transcriptions against the pages.</p>
        <input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={e=>{setConsent(false);setPages(Array.from(e.target.files).slice(0,6));}}/>
        <label><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> I have permission to send these anonymised pages to the AI provider.</label>
        <button disabled={busy||!consent} onClick={()=>run(transcribe)}>Transcribe up to 6 pages</button></details>}
      {scheme.questions.map(q=><article key={q.id}><h3>Question {q.label}</h3><p>{q.prompt}</p><label>Student response<textarea value={answers[q.id]||''} onChange={e=>setAnswer(q.id,e.target.value)}/></label></article>)}
      <button className="primary" onClick={()=>run(async()=>{validateScheme(scheme);setTab('review');})}>Review marks</button>
    </section>}
    {tab==='review' && <section><h2>3. Review and approve</h2><p>Provisional score {total.earned}/{total.available} ({total.percent}%). {total.reviewed}/{total.available} points reviewed.</p>
      {access==='teacher' && ai && <details><summary>Suggest marks for written answers with AI</summary><label><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> I have permission to send anonymised responses and the scheme to the AI provider.</label><button disabled={busy||!consent} onClick={()=>run(aiReview)}>Suggest marking points</button></details>}
      {scheme.questions.map(q=><article key={q.id}><h3>Question {q.label}</h3><p>{q.prompt}</p><blockquote>{answers[q.id]||'No response'}</blockquote>
        {q.criteria.map((c,i)=>{const d=decisions[q.id+':'+i]||suggestPoint(c,answers[q.id]);return <fieldset key={i}><legend>{c.text}</legend><p>{d.reason}</p>
          <label><input type="checkbox" checked={d.awarded} onChange={e=>decide(q,i,{awarded:e.target.checked,reviewed:false})}/> Award 1 mark</label>
          <label>Feedback<input value={d.feedback||''} onChange={e=>decide(q,i,{feedback:e.target.value,reviewed:false})}/></label>
          <label><input type="checkbox" checked={!!d.reviewed} onChange={e=>decide(q,i,{reviewed:e.target.checked})}/> Reviewed by teacher</label>
        </fieldset>})}
      </article>)}
      <button className="primary" disabled={total.reviewed!==total.available||!total.available||!!(scheme.reference?.trim() && paperReference.trim() && scheme.reference.trim().toLowerCase()!==paperReference.trim().toLowerCase())} onClick={()=>run(async()=>{validateScheme(scheme);setApproved(true);setMessage('Assessment approved.');})}>Approve assessment</button>
      <button disabled={!approved} onClick={()=>download('assessment-feedback.txt',reportText(scheme,answers,decisions,candidate))}>Download feedback</button>
      {approved && nextCandidateButton}
    </section>}
    {['scheme','responses','review'].includes(tab) && <footer><button disabled={busy} onClick={()=>run(save)}>Save assessment</button></footer>}
    {busy && <p role="status">Working…</p>}
  </main>;
}
