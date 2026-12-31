// Both online assessments and private Markit jobs use the same resumable
// one-script-at-a-time runner. A failed script must never stop other learners.
export function teacherCriteriaReady(questions){
  const marked=(questions||[]).filter(q=>Number(q.marks_available)>0);
  return marked.length>0&&marked.every(q=>String(q.prompt||'').trim()&&String(q.expected_answer||'').trim());
}
export function markingSource(assessment,questions,{gateway=false,scanned=false}={}){
  if(!assessment||assessment.type==='assignment')return null;
  if(assessment.workflow==='markit')return 'markit';
  const paper=!!(assessment.paper_url||assessment.paper),scheme=!!(assessment.mark_scheme_url||assessment.mark_scheme);
  if(paper&&scheme)return 'scheme';
  if(scanned)return null;
  if(teacherCriteriaReady(questions))return 'teacher';
  if(paper&&!gateway&&(questions||[]).some(q=>Number(q.marks_available)>0)&&(questions||[]).filter(q=>Number(q.marks_available)>0).every(q=>String(q.prompt||'').trim()))return 'online';
  return null;
}
export function markingInProgress(submission,at=Date.now()){
  const started=Date.parse(submission?.auto_mark_started_at);
  return submission?.auto_mark_status==='processing'&&Number.isFinite(started)&&at-started<120000;
}
export async function markLearnerBatch({submissions,mark,onProgress=()=>{},onPaper=()=>{},maxBatches=40}){
  const complete=[],failed=[];
  const unique=[...new Map(submissions.map(s=>[s.id,s])).values()];
  for(let i=0;i<unique.length;i++){
    const sub=unique[i];
    try{
      for(let batch=0;batch<maxBatches;batch++){
        onProgress({index:i+1,total:unique.length,batch:batch+1,completed:complete.length,failed:failed.length});
        const out=await mark(sub);
        if(!out||typeof out.remaining!=='boolean')throw Error('Marking returned an incomplete status.');
        if(!out.remaining){complete.push(sub.id);break}
        if(batch===maxBatches-1)throw Error('Marking is not complete. Resume the remaining questions.');
      }
    }catch(e){failed.push({id:sub.id,name:sub.name||'',message:e.message||'Marking interrupted.'})}
    await onPaper({complete:complete.length,failed:failed.length});
  }
  return {complete,failed};
}
