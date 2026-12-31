import React from 'react';
import {conciseQuestionFeedback} from './marking.js';

export default function QuestionFeedback({guidance}){
  const result=conciseQuestionFeedback(guidance);
  if(!result)return null;
  return <div className="acc-small acc-question-feedback">
    <p><b>{result.outcome}.</b>{result.correction&&<> <b>{result.label}:</b> {String(result.correction).replace(/^(?:Correct answer|Marking points)\s*:\s*/i,'')}</>}</p>
  </div>;
}
