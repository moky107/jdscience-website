import React from 'react';
import { Notice } from './AssessmentCentre.jsx';
import {gradeLookup,blankGradePolicy,SERIES,TIERS,formatRawGradeScale,parseRawGradeScale,SOURCE_FINDER} from './gradeBoundaries.js';

const confirmKey=(a,p)=>JSON.stringify([a.type,a.exam_board,a.subject,a.qualification,Number(a.total_marks),p.mode,p.year,p.session,p.specification,p.component,p.tier,p.scope,p.source_url,p.source_label,p.raw_text]);
export function restoredGradePolicy(policy,assessment){
 if(!policy)return blankGradePolicy();
 const value={...blankGradePolicy(),...policy,raw_text:policy.mode==='teacher'?formatRawGradeScale(policy.thresholds):'',confirmed:true};
 return {...value,confirmedKey:confirmKey(assessment,value)};
}
export function gradePolicyForSubmit(value,assessment){
 const p=value||blankGradePolicy();
 if(p.mode==='none')return {mode:'none',year:p.year,session:p.session,specification:p.specification,component:p.component,tier:p.tier};
 if(!p.confirmed||p.confirmedKey!==confirmKey(assessment,p))throw Error('Review and confirm the grade boundary selection for these exact paper marks.');
 if(p.mode==='published'){
  const {row,reason}=gradeLookup(assessment,p);
  if(!row)throw Error(reason);
  return {mode:'published',confirmed:true,catalog_id:row.id,year:p.year,session:p.session,specification:p.specification,component:p.component,tier:p.tier};
 }
 const thresholds=parseRawGradeScale(p.raw_text);
 if(!thresholds?.length)throw Error('Enter raw-mark boundaries such as 9: 70, 8: 63, U: 0.');
 return {...p,confirmed:true,maximum:Number(assessment.total_marks),thresholds};
}
export default function GradeBoundarySelector({value,onChange,assessment}){
 const p=value||blankGradePolicy(),set=(key,v)=>onChange({...p,[key]:v,confirmed:false,confirmedKey:null});
 const lookup=gradeLookup(assessment,p),checked=!!p.confirmed&&p.confirmedKey===confirmKey(assessment,p);
 const confirm=checked=>onChange({...p,confirmed:checked,confirmedKey:checked?confirmKey(assessment,p):null});
 const links=SOURCE_FINDER[assessment.exam_board];
 return <section className="acc-card" aria-label="Grade boundaries">
  <h2>Grade boundaries</h2>
  <label>Grade calculation
   <select value={p.mode} onChange={e=>set('mode',e.target.value)}>
    <option value="none">Marks and percentage only</option>
    <option value="published">Published exam board boundaries</option>
    <option value="teacher">Teacher-defined raw-mark estimate</option>
   </select>
  </label>
  <p>Assessment maximum: <b>{assessment.total_marks} marks</b></p>
  {p.mode==='none'&&p.year&&p.specification&&p.component&&<div className="acc-card">
    <b>{p.coverHint?'Exam details detected from the uploaded paper':'Selected examination details'}</b>
    <p>{p.specification}/{p.component} · {p.session} {p.year} · {p.tier}</p>
    {lookup.row?<button type="button" onClick={()=>set('mode','published')}>Review exact published boundary match</button>:<Notice tone="warn">{lookup.reason}</Notice>}
    {lookup.source_url&&<a href={lookup.source_url} target="_blank" rel="noopener noreferrer">{lookup.source_label}</a>}
  </div>}
  {p.mode!=='none'&&<>
    <div className="acc-grid3">
      <label>Exam year<input type="number" min="2000" max="2100" value={p.year??''} onChange={e=>set('year',e.target.value)} placeholder="e.g. 2018"/></label>
      <label>Exam series<select value={p.session} onChange={e=>set('session',e.target.value)}>{SERIES.map(x=><option key={x}>{x}</option>)}</select></label>
      <label>Tier<select value={p.tier} onChange={e=>set('tier',e.target.value)}>{TIERS.map(x=><option key={x}>{x}</option>)}</select></label>
      <label>Specification or qualification code<input maxLength={120} value={p.specification} onChange={e=>set('specification',e.target.value)} placeholder="e.g. 8461, 1PH0"/></label>
      <label>Paper / unit identifier<input maxLength={80} value={p.component} onChange={e=>set('component',e.target.value)} placeholder="e.g. 1H, 31619H"/></label>
      {p.mode==='teacher'&&<label>Scope<select value={p.scope} onChange={e=>set('scope',e.target.value)}><option value="component">Paper / component</option><option value="unit">External unit</option><option value="qualification">Qualification estimate</option><option value="teacher">Class assessment</option></select></label>}
    </div>
    {assessment.exam_board==='Pearson Edexcel'&&String(p.year)==='2020'&&<Notice>Pearson reused summer-dated 2020 papers in the autumn examinations. Use the verified examination series, not merely the printed date.</Notice>}
    {p.mode==='published'?<>
      {lookup.row?<div className="acc-card">
        <h3>Exact published match</h3>
        <p>{lookup.row.subject} · {lookup.row.specification}/{lookup.row.component} · {lookup.row.tier} · {lookup.row.session} {lookup.row.year}</p>
        <p><b>{lookup.row.maximum} raw marks</b> · {lookup.row.scope==='unit'?'External unit/component':'Notional paper grade (not the full qualification)'}</p>
        <p>{formatRawGradeScale(lookup.row.thresholds)}</p>
        <a href={lookup.row.source_url} target="_blank" rel="noopener noreferrer">{lookup.row.source_label}</a>
      </div>:<Notice tone="warn">{lookup.reason}{lookup.source_url&&<p><a href={lookup.source_url} target="_blank" rel="noopener noreferrer">{lookup.source_label}</a></p>}</Notice>}
      {!lookup.row&&<button type="button" onClick={()=>set('mode','teacher')}>Enter checked raw boundaries manually</button>}
    </>:<>
      <label>Raw-mark thresholds<textarea rows={3} value={p.raw_text||''} onChange={e=>set('raw_text',e.target.value)} placeholder="Grade: minimum raw marks, e.g. U: 0"/></label>
      <label>Source or rationale<input maxLength={200} value={p.source_label||''} onChange={e=>set('source_label',e.target.value)} placeholder="Teacher-checked published table or adjusted mock scale"/></label>
      <label>Official source link (optional)<input type="url" maxLength={500} value={p.source_url||''} onChange={e=>set('source_url',e.target.value)} placeholder="https://..."/></label>
      {links&&<a href={links} target="_blank" rel="noopener noreferrer">Open the awarding body's official boundary finder</a>}
      <Notice tone="info">This is a teacher-confirmed grade estimate. Do not reuse full-paper thresholds on a shortened paper, and do not treat individual components as overall qualification grades.</Notice>
    </>}
    <label className="acc-check"><input type="checkbox" checked={checked} disabled={p.mode==='published'?!lookup.row:!p.raw_text?.trim()||!p.source_label?.trim()||!(Number(assessment.total_marks)>0)} onChange={e=>confirm(e.target.checked)}/>I checked the source, exact series, component, tier and raw maximum; apply these thresholds to this assessment.</label>
  </>}
 </section>;
}
