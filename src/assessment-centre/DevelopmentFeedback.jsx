import React from 'react';
import {feedbackNarrative} from './marking.js';

export default function DevelopmentFeedback({summary,studentName,teacher=false}) {
  if(!summary)return null;
  const {pending=0,confirmed=0,ai_count=0}=summary;
  return <section className="acc-card acc-development" aria-label="Personalised developmental feedback">
    <h2>Personalised developmental feedback</h2>
    {teacher&&<p className="acc-muted acc-small">Learner-facing feedback</p>}
    <p className="acc-development-comment">{feedbackNarrative(summary,studentName)}</p>
    {pending>0&&<p className="acc-feedback-pending" role="status">{pending} {pending===1?'answer is':'answers are'} still awaiting review. This feedback reflects confirmed marks only.</p>}
    {confirmed>0&&ai_count===0&&<p className="acc-muted acc-small">Based on confirmed marks and automatic checks. More specific feedback will appear after AI marking where available.</p>}
  </section>
}
