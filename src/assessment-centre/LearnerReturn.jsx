import React,{useEffect,useState} from 'react';
import {Copy,KeyRound,ArrowRight} from 'lucide-react';
import {Link,Notice,TopBar,useCentre} from './AssessmentCentre.jsx';
import {call,forgetLearner,rememberLearner} from './api.js';
import {parseResultsCode,privateResultsCode,privateResultsLink} from './learnerAccess.js';

export function ReturnCredentials({id,token,teacher=false,hideSignOut=false}){
  const {go}=useCentre();
  const [message,setMessage]=useState('');
  if(!id||!token)return null;
  const code=privateResultsCode(id,token),link=privateResultsLink(location.origin,id,token);
  async function copy(value){
    try{await navigator.clipboard.writeText(value);setMessage('Copied. Keep it somewhere private.');}
    catch{setMessage('Copy the code from the box below.');}
  }
  return <section className="acc-card no-print" style={{margin:'12px 0'}}>
    <b>{teacher?'Private results access for this learner':'Save your private results code before leaving'}</b>
    <p>{teacher?'Give this only to the learner through your usual secure channel.':'You need this personal code or link if you close your browser or return on a different device.'} Do not share it publicly.</p>
    <div className="acc-actions">
      <button type="button" onClick={()=>copy(code)}><Copy size={15}/>Copy code</button>
      <button type="button" onClick={()=>copy(link)}><Copy size={15}/>Copy private results link</button>
      {!teacher&&!hideSignOut&&<button type="button" onClick={()=>{if(confirm('Have you saved your private results code or link? You will need it to sign in again on this device.')){forgetLearner(id);go('/assessment-centre/return')}}}>Sign out on this device</button>}
    </div>
    <details open={teacher?true:undefined}><summary>Show personal code</summary><label>Personal results code<input readOnly value={code} onFocus={e=>e.target.select()} style={{width:'100%',fontSize:'.85rem'}}/></label></details>
    <p role="status">{message}</p>
  </section>;
}

export function IssueResultsAccess({assessmentId,submission}){
  const [key,setKey]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  useEffect(()=>{setKey(null);setError('')},[submission.id]);
  if(submission.status==='in_progress')return null;
  async function issue(){
    if(!confirm('Create a new private results code for '+submission.student_name+'? Any previous code for this submission will stop working.'))return;
    setBusy(true);setError('');setKey(null);
    try{setKey(await call('issue-learner-access',{method:'POST',teacher:true,body:{id:assessmentId,submission_id:submission.id}}));}
    catch(e){setError(e.message)}finally{setBusy(false)}
  }
  return <div className="no-print"><button type="button" disabled={busy} onClick={issue}><KeyRound size={15}/>{busy?'Creating…':'Issue / replace private learner results access'}</button>
    <Notice tone="error">{error}</Notice>{key&&<ReturnCredentials id={key.submission_id} token={key.token} teacher/>}</div>;
}

export function LearnerReturn(){
  const {go}=useCentre();
  const [code,setCode]=useState(''),[name,setName]=useState(''),[remember,setRemember]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function retrieve(value){
    const parsed=parseResultsCode(value);
    if(!parsed){setError('Enter the full personal results code or private link saved when you submitted.');return;}
    const privateLink=/^(#|https?:\/\/)/i.test(String(value).trim());
    if(!privateLink&&!name.trim()){setError('Enter the same learner name as well as your personal results code.');return;}
    setBusy(true);setError('');
    try{
      const out=await call('resume-learner',{method:'POST',body:{...parsed,...(privateLink?{}:{name:name.trim()})}});
      rememberLearner(out.submission_id,parsed.t,out.access_code,remember);
      setCode('');go('/assessment-centre/sit/'+out.submission_id);
    }catch(e){setError(e.status===401?'The name or personal code does not match. Check your details or ask your teacher for a new one.':e.message);setBusy(false);}
  }
  useEffect(()=>{
    const fragment=location.hash;
    // The fragment is never sent to the server. Discard it immediately from browser history.
    if(fragment){history.replaceState(null,'',location.pathname);setCode(fragment.slice(1));retrieve(fragment);}
  },[]);
  return <main className="assess acc acc-join"><TopBar><Link to="/assessment-centre/join">Join an assessment</Link></TopBar>
    <form className="acc-card" onSubmit={e=>{e.preventDefault();retrieve(code)}}>
      <div className="acc-card-head"><i className="acc-learner"><KeyRound size={22}/></i><div><h1>View my results</h1></div></div>
      <p>Enter your private personal results code, not the shared class access code.</p>
      <label>Same full name (needed when entering a personal code)<input value={name} onChange={e=>setName(e.target.value)} maxLength={120} autoComplete="off"/></label>
      <label>Personal results code or private link<input type="password" autoComplete="off" autoCapitalize="none" spellCheck="false" value={code} onChange={e=>setCode(e.target.value)} autoFocus/></label>
      <label className="acc-check"><input type="checkbox" checked={remember} onChange={e=>setRemember(e.target.checked)}/> Remember access on this personal device (not a shared college computer)</label>
      <Notice tone="error">{error}</Notice>
      <button className="primary acc-wide-btn" disabled={busy||!code.trim()}>{busy?'Checking…':<>View my results <ArrowRight size={16}/></>}</button>
      <p className="acc-muted">Lost your code? Ask your teacher for a new personal results code. If you are on the device you used before, you can also <Link to="/assessment-centre/join">return using the class access code</Link>.</p>
    </form></main>;
}
