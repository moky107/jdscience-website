import React,{useEffect,useState} from 'react';
import {Copy,KeyRound,ArrowRight} from 'lucide-react';
import {Link,Notice,TopBar,useCentre} from './AssessmentCentre.jsx';
import {call,forgetLearner,rememberLearner} from './api.js';
import {parseResultsCode,privateResultsCode,privateResultsLink,tidyTeacherResultCode,isResultGrant} from './learnerAccess.js';

export function ReturnCredentials({id,token,teacher=false,hideSignOut=false,hasPersonalSecret=false}){
  const {go}=useCentre();
  const [message,setMessage]=useState('');
  if(!id||!token)return null;
  if(!teacher&&(hasPersonalSecret||isResultGrant(token)))return <section className="acc-card no-print" style={{margin:'12px 0'}}>
    <b>Private learner access</b>
    <p>Keep the private access key you saved at sign-in. Use the same assessment code, surname or name and key to view results after your teacher releases them.</p>
    {!hideSignOut&&<div className="acc-actions"><Link to="/assessment-centre/return">Sign in to view results</Link><button type="button" onClick={()=>{forgetLearner(id);go('/assessment-centre/return')}}>Sign out on this device</button></div>}
  </section>;
  const code=privateResultsCode(id,token),link=privateResultsLink(location.origin,id,token);
  async function copy(value){
    try{await navigator.clipboard.writeText(value);setMessage('Copied. Keep it somewhere private.');}
    catch{setMessage('Copy the code from the box below.');}
  }
  return <section className="acc-card no-print" style={{margin:'12px 0'}}>
    <b>{teacher?'Private results access for this learner':'Save your private results code before leaving'}</b>
    <p>{teacher?'Give this only to the learner through your usual secure channel. They will use it with the original assessment code and their surname or name.':'You need this personal code, your surname or name and the original assessment code.'} Do not share it publicly.</p>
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
  const [privateSecret,setPrivateSecret]=useState(''),[name,setName]=useState(''),[code,setCode]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[status,setStatus]=useState('');
  async function retrieve(e){
    e?.preventDefault();
    const assessmentCode=tidyTeacherResultCode(code),legacy=parseResultsCode(privateSecret);
    const old=/^[A-F0-9]{16}$/.test(assessmentCode);
    if(!name.trim()||!privateSecret.trim()||(!/^[A-Z0-9]{6}$/.test(assessmentCode)&&!old)){setError('Enter the original assessment code, the same surname, name or student ID and your private access key.');return;}
    setBusy(true);setError('');setStatus('');
    try{
      const out=await call(old?'retrieve-results':'recover-learner',{method:'POST',body:{...(old?{results_code:assessmentCode}:{access_code:assessmentCode}),name:name.trim(),personal_secret:legacy?legacy.s+'.'+legacy.t:privateSecret.trim()}});
      if(!out.token){setStatus(out.return_status==='awaiting_marking'?'Your submitted work is still being marked.':'Your examiner has not yet released your individual result.');return;}
      // Do not keep a result grant on a shared or persistent device.
      rememberLearner(out.submission_id,out.token,out.access_code,false);
      setPrivateSecret('');setCode('');go('/assessment-centre/sit/'+out.submission_id);
    }catch(e){setError(e.status===401?'The assessment code, name or private access key does not match. Check all three or ask your teacher.':e.message);}finally{setBusy(false);}
  }
  useEffect(()=>{
    const fragment=location.hash;
    // Legacy links may fill the recovery credential but cannot authorise
    // results without the surname or name and original assessment code.
    if(fragment){history.replaceState(null,'',location.pathname);setPrivateSecret(fragment.slice(1));}
  },[]);
  return <main className="assess acc acc-join"><TopBar><Link to="/assessment-centre/join">Join an assessment</Link></TopBar>
    <form className="acc-card" onSubmit={retrieve}>
      <div className="acc-card-head"><i className="acc-learner"><KeyRound size={22}/></i><div><h1>View my results</h1></div></div>
      <label>Original assessment code from your teacher<input required value={code} onChange={e=>{setCode(e.target.value);setStatus('');}} autoComplete="off" autoCapitalize="characters" spellCheck="false" autoFocus/></label>
      <label>Same surname, name or student ID entered at sign-in<input required value={name} onChange={e=>setName(e.target.value)} maxLength={120} autoComplete="off"/></label>
      <label>Private access key from sign-in (or replacement key)<input required type="password" autoComplete="off" autoCapitalize="none" spellCheck="false" value={privateSecret} onChange={e=>setPrivateSecret(e.target.value)}/></label>
      <Notice tone="error">{error}</Notice>
      {status&&<Notice>{status}</Notice>}
      <button className="primary acc-wide-btn" disabled={busy||!code.trim()||!name.trim()||!privateSecret.trim()}>{busy?'Checking…':<>View my results <ArrowRight size={16}/></>}</button>
      <p className="acc-muted">Lost your private access key? Ask your teacher for a replacement. To resume an active assessment, <Link to="/assessment-centre/join">enter your assessment access code</Link>.</p>
    </form></main>;
}
