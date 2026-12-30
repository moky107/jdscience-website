import React from 'react';

// The teacher/learner voice is already chosen in the guidance projection.
// Missing or unconfirmed marks never get an invented "required" explanation.
export default function QuestionFeedback({guidance,criterionMode=false}){
  if(!guidance)return null;
  const {feedback,strength,lost,improvement,next_step}=guidance;
  const same=improvement&&feedback===improvement;
  return <div className="acc-small acc-question-feedback">
    {feedback&&!same&&<p><b>Feedback:</b> {feedback}</p>}
    {strength&&<p><b>Strength:</b> {strength}</p>}
    {lost>0&&<><p><b>{criterionMode?'How to strengthen this criterion':`How to gain the remaining ${lost} mark${lost===1?'':'s'}`}:</b> {improvement}</p>
      {next_step&&<p><b>Next step:</b> {next_step}</p>}</>}
  </div>;
}
