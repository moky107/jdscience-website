import React,{useEffect,useState} from 'react';
import {Copy,KeyRound,ArrowRight} from 'lucide-react';
import {Link,Notice,TopBar,useCentre} from './AssessmentCentre.jsx';
import {call,forgetLearner,rememberLearner} from './api.js';
import {parseResultsCode,privateResultsCode,tidyTeacherResultCode,isResultGrant} from './learnerAccess.js';

export function ReturnCredentials({id,token,teacher=false,hideSignOut=false,hasPersonalSecret=false}){
  const {go}=useCentre();
  const [message,setMessage]=useState('');
  if(!id||!token)return null;
  if(!teacher&&(hasPersonalSecret||isResultGrant(token)))return <section className="acc-card no-print" style={{margin:'12px 0'}}>
    <b>Private learner access</b>
    <p>Keep your original assessment code, surname or original name, and private password safe. Use them to view results after your teacher releases them.</p>
    {!hideSignOut&&<div className="acc-actions"><Link to="/assessment-centre/return">View my results</Link><button type="button" onClick={()=>{forgetLearner(id);go('/assessment-centre/return')}}>Sign out on this device</button></div>}
  </section>;
  const code=privateResultsCode(id,token);
  async function copy(value){
    try{await navigator.clipboard.writeText(value);setMessage('Copied. Keep it somewhere private.');}
    catch{setMessage('Copy the private credential from the box below.');}
  }
  return <section className="acc-card no-print" style={{margin:'12px 0'}}>
    <b>{teacher?'Private results access for this learner':'Save your private credential before leaving'}</b>
    <p>{teacher?'Give this replacement password only to the learner through your usual secure channel. They use their original assessment code and name.':'You need this private credential, your original assessment code and name.'} Do not share it publicly.</p>
    <div className="acc-actions">
      <button type="button" onClick={()=>copy(code)}><Copy size={15}/>Copy private credential</button>
      {!teacher&&!hideSignOut&&<button type="button" onClick={()=>{if(confirm('Have you saved your private credential? You will need it to sign in again on this device.')){forgetLearner(id);go('/assessment-centre/return')}}}>Sign out on this device</button>}
    </div>
    <details open={teacher?true:undefined}><summary>Show private credential</summary><label>Private credential<input readOnly value={code} onFocus={e=>e.target.select()} style={{width:'100%',fontSize:'.85rem'}}/></label></details>
    <p role="status">{message}</p>
  </section>;
}

export function IssueResultsAccess({assessmentId,submission}){
  const [key,setKey]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  useEffect(()=>{setKey(null);setError('')},[submission.id]);
  if(submission.status==='in_progress')return null;
  async function issue(){
    if(!confirm('Replace the private password for '+submission.student_name+'? The old password and any previous results access for this submission will stop working.'))return;
    setBusy(true);setError('');setKey(null);
    try{setKey(await call('issue-learner-access',{method:'POST',teacher:true,body:{id:assessmentId,submission_id:submission.id}}));}
    catch(e){setError(e.message)}finally{setBusy(false)}
  }
  return <div className="no-print"><button type="button" disabled={busy} onClick={issue}><KeyRound size={15}/>{busy?'Creating…':'Replace lost private password'}</button>
    <Notice tone="error">{error}</Notice>{key&&<ReturnCredentials id={key.submission_id} token={key.token} teacher/>}</div>;
}

export function LearnerReturn(){
  const {go}=useCentre();
  const [privateSecret,setPrivateSecret]=useState(''),[name,setName]=useState(''),[code,setCode]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [checked,setChecked]=useState(null);
  const change=setter=>e=>{setter(e.target.value);setChecked(null);setError('');};
  async function retrieve(e){
    e?.preventDefault();
    const accessCode=tidyTeacherResultCode(code),legacy=parseResultsCode(privateSecret);
    const oldCode=/^[A-F0-9]{16}$/.test(accessCode);
    if(!name.trim()||!privateSecret.trim()||(!oldCode&&!/^[A-Z0-9]{6}$/.test(accessCode))){
      setError('Enter your original assessment code, surname and private password.');return;
    }
    setBusy(true);setError('');setChecked(null);
    try{
      const out=await call(oldCode?'retrieve-results':'recover-learner',{method:'POST',body:{
        ...(oldCode?{results_code:accessCode}:{access_code:accessCode}),name:name.trim(),personal_secret:legacy?legacy.s+'.'+legacy.t:privateSecret
      }});
      // Keep grants and sitting keys only for this browser session.
      if(out.token)rememberLearner(out.submission_id,out.token,out.access_code,false);
      if(out.return_status==='ready'&&out.token){setPrivateSecret('');setCode('');go('/assessment-centre/sit/'+out.submission_id);}
      else setChecked(out);
    }catch(e){setError(e.status===401?'The assessment code, name or password does not match. Check the details or ask your teacher.':e.message);}
    finally{setBusy(false);}
  }
  useEffect(()=>{
    const fragment=location.hash;
    // Existing private links are accepted for recovery, then scrubbed.
    if(fragment){history.replaceState(null,'',location.pathname);setPrivateSecret(fragment.slice(1));}
  },[]);
  return <main className="assess acc acc-join"><TopBar><Link to="/assessment-centre/join">Join an assessment</Link></TopBar>
    <form className="acc-card" onSubmit={retrieve}>
      <div className="acc-card-head"><i className="acc-learner"><KeyRound size={22}/></i><div><h1>View my results</h1></div></div>
      <label>Original assessment code<input required disabled={busy} value={code} onChange={change(setCode)} autoComplete="off" autoCapitalize="characters" spellCheck="false" autoFocus maxLength={24}/></label>
      <label>Surname (or full name for older assessments)<input required disabled={busy} value={name} onChange={change(setName)} maxLength={120} autoComplete="off"/></label>
      <label>Private password (or previously issued private secret)<input required disabled={busy} type="password" autoComplete="off" autoCapitalize="none" spellCheck="false" value={privateSecret} onChange={change(setPrivateSecret)}/></label>
      <Notice tone="error">{error}</Notice>
      <button className="primary acc-wide-btn" disabled={busy||!code.trim()||!name.trim()||!privateSecret.trim()}>{busy?'Checking…':<>View my results <ArrowRight size={16}/></>}</button>
      {checked&&<div className="acc-card" role="status">
        {checked.return_status==='integrity_locked'?<><h2>Assessment locked</h2><p>Speak to your examiner before continuing.</p></>:checked.return_status==='awaiting_marking'?<><h2>Awaiting marking</h2><p>Your submitted work is being marked.</p></>:checked.return_status==='awaiting_release'?<><h2>Awaiting release</h2><p>Your teacher has not released the results yet.</p></>:checked.return_status==='in_progress'?<><h2>Assessment in progress</h2><button type="button" className="primary" onClick={()=>go('/assessment-centre/sit/'+checked.submission_id)}>Continue assessment <ArrowRight size={16}/></button></>:<p>Your results are not available yet. Please try again later.</p>}
      </div>}
      <p className="acc-muted">Lost your private password? Ask your teacher for a replacement. A previously issued result code can also be entered in the assessment code box.</p>
    </form></main>;
}
