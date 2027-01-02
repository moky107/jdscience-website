// Uploaded PDF exams use one terms confirmation when the source question
// labels and printed marks are independently consistent. A scheme whose
// table layout cannot be independently reconciled still needs the teacher
// to confirm that the two uploaded documents belong together.
const UNVERIFIED_SCHEME = 'Could not reliably reconcile the uploaded mark scheme. Review question labels and marks.';
const rowShape=q=>[String(q.question_number||'').trim().toLowerCase(),Number(q.marks_available),String(q.prompt||''),String(q.question_type||'')];

export function uploadedExamReviewReady({extraction,questions,validParts,totalsMatch,pending}){
  if(pending||!extraction||!validParts||!totalsMatch||!(Number(extraction.declaredTotal)>0))return false;
  if(!Array.isArray(extraction.rows)||extraction.rows.length!==questions.length)return false;
  if(JSON.stringify(extraction.rows.map(rowShape))!==JSON.stringify(questions.map(rowShape)))return false;
  // Do not waive a real duplicate, mark mismatch, missing part, unreadable
  // document, conflicting totals or other paper-validation issue.
  const issues=Array.isArray(extraction.issues)?extraction.issues:[];
  if(extraction.uncertain&&!issues.length)return false;
  return issues.every(issue=>issue===UNVERIFIED_SCHEME);
}
