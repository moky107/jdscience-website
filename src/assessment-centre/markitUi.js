// Shared UI validation. The server always enforces account entitlement, limits and file ownership.
export function markitEntitlement(value){
  if(!value||!['basic','premium'].includes(value.plan))return null;
  const premium=value.plan==='premium';
  const max=Number(value.maxScripts??value.max_scripts);
  if(!Number.isInteger(max)||max<0)return null;
  const rawRemaining=value.remaining??value.remainingUses??value.remaining_scripts??value.remainingScripts;
  const remaining=rawRemaining==null?null:Number(rawRemaining);
  if(remaining!==null&&(!Number.isInteger(remaining)||remaining<0))return null;
  const maxScripts=Math.max(0,Math.min(premium?30:1,max,remaining??Infinity));
  return {plan:value.plan,remaining,maxScripts,total:value.total??value.totalUses??value.total_scripts??null,batchEnabled:premium&&maxScripts>1};
}
export function parseMarkitBoundaries(text){
  const raw=String(text??'').trim();
  if(!raw)return [];
  const grades=new Set(),thresholds=new Set();
  const result=raw.split(/[,\n]+/).map(part=>{
    const m=part.trim().match(/^([^:=]{1,30}?)\s*[:=]\s*(\d+(?:\.\d+)?)\s*%?$/);
    if(!m)throw Error('Enter each boundary as grade: minimum percentage, for example Pass: 45.');
    const grade=m[1].trim(),min=Number(m[2]);
    if(!grade||min<0||min>100||grades.has(grade.toLowerCase())||thresholds.has(min))throw Error('Grade labels and percentages must be unique, between 0 and 100.');
    grades.add(grade.toLowerCase());thresholds.add(min);
    return {grade,min};
  }).sort((a,b)=>b.min-a.min);
  if(!result.some(b=>b.min===0))throw Error('Include an appropriate grade or outcome at 0% so lower marks are not assigned a passing grade.');
  return result;
}
export const blankMarkitQuestion=()=>({question_number:'',prompt:'',question_type:'extended',marks_available:1,expected_answer:''});
export function reviewedMarkitQuestions(list,{criteriaRequired=true,online=false}={}){
  if(!Array.isArray(list)||!list.length||list.length>(online?20:100))throw Error('Provide between 1 and '+(online?20:100)+' reviewed questions or criteria.');
  const labels=new Set();
  return list.map((q,i)=>{
    const question_number=String(q.question_number??'').trim(),prompt=String(q.prompt??'').trim(),expected_answer=String(q.expected_answer??'').trim(),marks_available=Number(q.marks_available);
    if(!question_number||labels.has(question_number.toLowerCase())||!prompt||!Number.isFinite(marks_available)||marks_available<=0||marks_available>100||(online&&!Number.isInteger(marks_available)))throw Error('Check the unique question label, task and available marks or points in row '+(i+1)+'.');
    if(criteriaRequired&&!expected_answer)throw Error('Enter the expected answer or marking criteria in row '+(i+1)+'.');
    labels.add(question_number.toLowerCase());
    return {question_number,prompt,question_type:['mcq','numerical','short','extended'].includes(q.question_type)?q.question_type:'extended',marks_available,expected_answer};
  });
}
export function reviewedMarkitScripts(scripts,entitlement){
  if(!entitlement||!scripts.length||scripts.length>entitlement.maxScripts)throw Error('Your account allowance does not cover this number of scripts.');
  const names=new Set(),files=new Set();
  return scripts.map((row,i)=>{
    const student_name=String(row.student_name??'').trim(),file=row.file;
    if(!student_name||student_name.length>120||names.has(student_name.toLowerCase()))throw Error('Enter a unique learner reference for script '+(i+1)+'.');
    if(!file||!file.size||file.size>30*1024*1024||!/\.(pdf|png|jpe?g|webp)$/i.test(file.name))throw Error('Script '+(i+1)+' must be a PDF or photo up to 30 MB.');
    const fingerprint=[file.name,file.size,file.lastModified].join(':');
    if(files.has(fingerprint))throw Error('The same file appears more than once. Confirm each learner has their own completed script.');
    names.add(student_name.toLowerCase());files.add(fingerprint);
    return {student_name,file};
  });
}

// The web research payload is intentionally a new object with only teacher-reviewed task text.
// Do not forward files, candidate names, titles containing identities, or answer criteria/transcriptions.
export function markitResearchPayload(form,questions){
  const rows=reviewedMarkitQuestions(questions,{criteriaRequired:false,online:true});
  return {subject:String(form.subject||'').trim(),qualification:form.qualification,exam_board:form.exam_board||undefined,task_context:String(form.task_context||'').trim(),questions:rows.map(q=>({...q,expected_answer:''})),consent:true,question_text_confirmed:true};
}
