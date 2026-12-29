import React from 'react';
import {CircleCheck,Target,ArrowRight} from 'lucide-react';

export default function DevelopmentFeedback({summary,studentName,teacher=false}) {
  if(!summary)return null;
  const {strengths=[],improvements=[],next_steps=[],pending=0,confirmed=0,ai_count=0}=summary;
  const first=String(studentName||'').trim().split(/\s+/)[0];
  const groups=[
    {title:'What went well',rows:strengths,Icon:CircleCheck,style:'strength',empty:confirmed?'No specific strength can yet be identified from the confirmed responses.':'Strengths will appear once marking is confirmed.'},
    {title:'What needs improvement',rows:improvements,Icon:Target,style:'improvement',empty:confirmed&&!pending?'No mark losses were identified in the confirmed responses.':'Areas for development will be updated once marking is confirmed.'},
    {title:'Your next steps',rows:next_steps,Icon:ArrowRight,style:'next',empty:confirmed&&!pending?'Apply what you have learnt to a new practice question.':'Review the feedback when the remaining answers have been checked.'}
  ];
  return <section className="acc-card acc-development" aria-label="Personalised developmental feedback">
    <h2>Personalised developmental feedback</h2>
    <p>{teacher?`Feedback for ${studentName||'this learner'}.`:`${first?first+', here':'Here'} are your strengths and areas to develop, based on your marked work.`}</p>
    {pending>0&&<p className="acc-feedback-pending" role="status">{pending} {pending===1?'answer is':'answers are'} still awaiting review. This summary excludes those answers and will update after marking.</p>}
    {confirmed>0&&ai_count===0&&<p className="acc-muted acc-small">Based on confirmed marks and automatic checks. More specific AI feedback will appear after AI marking where available.</p>}
    <div className="acc-development-grid">{groups.map(({title,rows,Icon,style,empty})=><section className={`acc-development-group acc-development-${style}`} key={title}>
      <h3><Icon size={19} aria-hidden="true"/>{title}</h3>
      {rows.length?<ul>{rows.map(item=><li key={item.question}><b>Q{item.question} <span>{item.mark}/{item.maximum}</span></b><p>{item.text}</p></li>)}</ul>:<p className="acc-muted">{empty}</p>}
    </section>)}</div>
  </section>
}
