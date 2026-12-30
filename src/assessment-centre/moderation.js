import {aiMarkDetails,needsReview,markOf,summarise} from './marking.js';

// The moderation queue and the authoritative score use the same test. Missing
// AI evidence during an automatic marking run is not a confirmed mark.
export function reviewRequired(assessment,submission,question,answer){
  if(!answer)return true;
  const value=answer.teacher_reviewed?answer.final_mark:answer.suggested_mark;
  if(value==null||!Number.isFinite(Number(value))||Number(value)<0||Number(value)>Number(question.marks_available))return true;
  if(answer.teacher_reviewed)return false;
  if(assessment.workflow==='markit')return true;
  if(needsReview(answer))return true;
  return !!assessment.auto_ai_marking&&!aiMarkDetails(answer);
}
export function reviewQueue(assessment,submission,questions,answers){
  const byQuestion=new Map((answers||[]).map(a=>[a.question_id,a]));
  return (questions||[]).filter(q=>reviewRequired(assessment,submission,q,byQuestion.get(q.id)));
}
export function moderatedTotals(assessment,submission,questions,answers,boundaries){
  const pending=reviewQueue(assessment,submission,questions,answers),pendingIds=new Set(pending.map(q=>q.id));
  const confirmed=(answers||[]).filter(a=>!pendingIds.has(a.question_id));
  const out=summarise(questions,confirmed,boundaries);
  // A subtotal of confirmed marks is useful to the examiner; never treat
  // unreviewed suggested marks as earned, or assign a grade to a partial script.
  return {...out,flagged:pending.length,percentage:pending.length?null:out.percentage,grade:pending.length?null:out.grade};
}
