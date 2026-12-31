import React from 'react';
import {feedbackNarrative} from './marking.js';

export default function DevelopmentFeedback({summary,studentName,teacher=false}) {
  if(!summary)return null;
  const {pending=0}=summary;
  return <section className="acc-card acc-development" aria-label="Personalised developmental feedback">
    <h2>Feedback</h2>
    <p className="acc-development-comment">{feedbackNarrative(summary,studentName,teacher?'teacher':'learner')}</p>
    {pending>0&&<p className="acc-feedback-pending" role="status">Based on confirmed marks.</p>}
  </section>
}
