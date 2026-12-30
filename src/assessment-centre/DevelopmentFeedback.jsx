import React from 'react';
import {feedbackNarrative} from './marking.js';

export default function DevelopmentFeedback({summary,studentName,teacher=false}) {
  if(!summary)return null;
  const {pending=0}=summary;
  return <section className="acc-card acc-development" aria-label="Personalised developmental feedback">
    <h2>Personalised developmental feedback</h2>
    <p className="acc-development-comment">{feedbackNarrative(summary,studentName,teacher?'teacher':'learner')}</p>
    {pending>0&&<p className="acc-feedback-pending" role="status">{pending} {pending===1?'answer is':'answers are'} still awaiting review. This feedback reflects confirmed marks only.</p>}
  </section>
}
