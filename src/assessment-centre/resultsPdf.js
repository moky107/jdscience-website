import {developmentSummary,feedbackNarrative,questionGuidance,needsReview,typeLabel} from './marking.js';
import {unpack} from './response.js';
import {reviewRequired} from './moderation.js';

const ink='#15383d',teal='#08736f',muted='#52656b',line='#d6e0e1';
const scanned=s=>typeof s?.work_key==='string'&&s.work_key.startsWith('assessments/scans/');
const pendingAi=s=>['pending','processing','failed'].includes(s?.auto_mark_status);
const finite=value=>value!==null&&value!==undefined&&value!==''&&Number.isFinite(Number(value));
const number=value=>finite(value)?new Intl.NumberFormat('en-GB',{maximumFractionDigits:2}).format(Number(value)):'Pending';
// Preserve normal Unicode and line breaks. Exceptionally long unbroken tokens
// receive invisible break opportunities to prevent table/paragraph clipping.
const printable=value=>String(value??'').normalize('NFC').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'').replace(/[^\s]{45,}/gu,word=>Array.from(word).reduce((out,ch,i)=>out+(i&&i%35===0?'\u200b':'')+ch,''));
const dateLabel=value=>{
  const d=new Date(value);
  return value&&Number.isFinite(d.getTime())?new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/London'}).format(d):'Not recorded';
};
const byQuestion=s=>new Map((s?.answers||[]).map(a=>[a.question_id,a]));
const tag=(text,extra={})=>({text:printable(text),...extra});
const keyValue=(key,value)=>({text:[{text:key+': ',bold:true},{text:printable(value)}],margin:[0,1,0,1]});

export function answerResult(question,answer,submitted=true){
  const maximum=Number(question.marks_available);
  const valid=value=>finite(value)&&Number(value)>=0&&Number(value)<=maximum;
  const base={maximum:finite(question.marks_available)?Number(question.marks_available):null};
  if(!submitted)return {...base,mark:null,confirmed:false,status:'Not submitted'};
  if(!answer)return {...base,mark:null,confirmed:false,status:'Awaiting marking'};
  if(answer.teacher_reviewed&&valid(answer.final_mark))return {...base,mark:Number(answer.final_mark),confirmed:true,status:'Teacher confirmed'};
  if(!answer.teacher_reviewed&&!needsReview(answer)&&['green','red'].includes(answer.flag_status)&&valid(answer.suggested_mark))
    return {...base,mark:Number(answer.suggested_mark),confirmed:true,status:'Marked'};
  return {...base,mark:!answer.teacher_reviewed&&valid(answer.suggested_mark)?Number(answer.suggested_mark):null,confirmed:false,status:needsReview(answer)?'Teacher review required':'Awaiting marking'};
}

// Match the live moderation queue, including missing AI evidence during
// automatic marking. Learner snapshots already passed the server's gate.
function reportAnswerResult(assessment,submission,question,answer,submitted=true){
  const r=answerResult(question,answer,submitted);
  if(submitted&&!submission.public_release&&assessment.workflow!=='markit'&&reviewRequired(assessment,submission,question,answer))
    return {...r,confirmed:false,status:'Teacher review required'};
  return r;
}
export function resultSnapshot(data,submission){
  const a=data.assessment||{},questions=data.questions||[],submitted=submission.status!=='in_progress';
  if(a.type==='assignment'){
    const status=!submitted?'Awaiting submission':submission.released_feedback?'Feedback released':submission.feedback_draft?'Draft feedback saved':'Awaiting feedback review';
    return {assignment:true,submitted,status,final:false,reviewCount:0,marks:'Not applicable',percentage:'Not applicable',grade:'Not applicable'};
  }
  const answers=byQuestion(submission);
  const pendingQuestions=submitted?questions.filter(q=>!reportAnswerResult(a,submission,q,answers.get(q.id),true).confirmed).length:0;
  const reviewCount=submitted?Math.max(Number(submission.flagged_count)||0,pendingQuestions):0;
  if(a.workflow==='markit'){
    const criterion=a.markit_metadata?.grade_mode==='criteria';
    const ready=submitted&&!pendingAi(submission)&&reviewCount===0&&finite(submission.total_mark)&&(criterion||finite(submission.percentage));
    const final=Boolean(ready&&typeof submission.grade==='string'&&submission.grade.trim());
    const draft=!ready&&submission.markit_draft?.status==='provisional'&&finite(submission.markit_draft.total)?submission.markit_draft:null;
    const total=ready?number(submission.total_mark):draft?number(draft.total)+' (draft)':'Pending';
    const available=finite(a.total_marks)?Number(a.total_marks):questions.reduce((sum,q)=>sum+(Number(q.marks_available)||0),0);
    const status=!submitted?'Not submitted':final?'Teacher-confirmed result':ready?'Marks reviewed; teacher outcome pending':reviewCount?reviewCount+' answer'+(reviewCount===1?'':'s')+' awaiting review':'Marking pending';
    return {assignment:false,markit:true,criterion,submitted,final,provisional:!!draft,reviewCount,status,marks:total+' / '+number(available),
      percentage:criterion?'Not applicable':ready?number(submission.percentage)+'%':draft&&finite(draft.percentage)?number(draft.percentage)+'% (draft)':'Pending',
      grade:final?submission.grade:'Pending',draftGrade:draft?.grade||null,numericPercentage:final&&!criterion?Number(submission.percentage):null};
  }
  const basis=a.grade_basis||null;
  const marksConfirmed=submitted&&(submission.moderation_calculated===true||!pendingAi(submission))&&reviewCount===0&&submission.moderation_calculated!==false&&finite(submission.total_mark)&&finite(submission.percentage);
  const final=Boolean(marksConfirmed&&typeof submission.grade==='string'&&submission.grade.trim()&&(!basis||['verified','teacher'].includes(basis.status)));
  const provisional=submitted&&!marksConfirmed&&finite(submission.total_mark);
  // A scanned script's aggregate must never imply a grade when any answer
  // remains unreviewed, even if an older record contains tentative totals.
  const displayTotals=submitted&&marksConfirmed;
  const confirmedTotal=questions.reduce((sum,q)=>{const r=reportAnswerResult(a,submission,q,answers.get(q.id),submitted);return sum+(r.confirmed?r.mark:0)},0);
  const status=!submitted?'Not submitted':final?'Final result':marksConfirmed?'Marks confirmed; grade not available':reviewCount?(reviewCount+' answer'+(reviewCount===1?'':'s')+' awaiting review'):pendingAi(submission)?'Marking incomplete':submission.moderation_calculated===false?'Ready to recalculate':'Grade pending';
  const available=finite(a.total_marks)?Number(a.total_marks):questions.reduce((sum,q)=>sum+(Number(q.marks_available)||0),0);
  return {assignment:false,submitted,final,marksConfirmed,provisional:provisional&&!scanned(submission),reviewCount,status,basis,
    marks:(displayTotals?number(submission.total_mark):submitted&&provisional&&!scanned(submission)?number(confirmedTotal)+' confirmed':'Pending')+' / '+number(available),
    percentage:displayTotals?number(submission.percentage)+'%':'Pending',
    grade:final?submission.grade:marksConfirmed?'Not available':'Pending',
    numericPercentage:marksConfirmed?Number(submission.percentage):null};
}

function baseDocument(title,generatedAt){
  return {pageSize:'A4',pageOrientation:'portrait',pageMargins:[40,48,40,52],
    info:{title:printable(title),author:'JD Science',subject:'Assessment Centre teacher report'},
    defaultStyle:{font:'Results',fontSize:10,lineHeight:1.2,color:ink},
    header:{text:'JD SCIENCE  /  ASSESSMENT CENTRE',fontSize:9,bold:true,color:teal,margin:[40,19,40,0]},
    footer:(currentPage,pageCount)=>({columns:[
      {text:'Private educational record • '+dateLabel(generatedAt),color:muted,fontSize:8,width:'*'},
      {text:'Page '+currentPage+' of '+pageCount,alignment:'right',color:muted,fontSize:8,width:'auto'}],margin:[40,8,40,0]}),
    styles:{title:{fontSize:23,bold:true,color:ink,margin:[0,0,0,8]},assessment:{fontSize:15,bold:true,color:teal,margin:[0,0,0,12]},
      heading:{fontSize:13,bold:true,color:teal,margin:[0,13,0,5]},question:{fontSize:11,bold:true,color:ink,margin:[0,13,0,4]},
      label:{bold:true,color:muted,fontSize:9,margin:[0,5,0,2]},body:{margin:[0,0,0,4]},small:{fontSize:9,color:muted,margin:[0,4,0,4]},tableHead:{bold:true,color:'#ffffff',fillColor:teal,fontSize:9}},
    content:[]};
}
const meta=a=>[a.workflow==='markit'?'Markit external work':typeLabel(a.type),a.subject,a.qualification,a.exam_board].filter(Boolean).join(' · ');
const headings=labels=>labels.map(text=>tag(text,{style:'tableHead'}));
const tableLayout={hLineWidth:()=>.5,vLineWidth:()=>0,hLineColor:()=>line,paddingLeft:()=>7,paddingRight:()=>7,paddingTop:()=>6,paddingBottom:()=>6,
  fillColor:(rowIndex)=>rowIndex>0&&rowIndex%2===0?'#f1f7f7':null};
const summaryTable=r=>({table:{headerRows:1,widths:['*','*','*'],body:[headings([r.criterion?'Criterion points':'Marks','Percentage',r.criterion?'Teacher outcome':r.basis?.label||'Grade']),
  [tag(r.marks,{bold:true,fontSize:14}),tag(r.percentage,{bold:true,fontSize:14}),tag(r.grade,{bold:true,fontSize:14})]]},layout:tableLayout,margin:[0,8,0,5]});
const reportNotice=r=>r.markit?(r.final?'Teacher-confirmed assessment outcome, not an official qualification award.':r.provisional?'AI draft estimate only; all required teacher review must be completed before a grade is final.'+(r.draftGrade?' Estimated grade: '+r.draftGrade+' (not final).':''):'The final assessment outcome is pending. No unconfirmed suggestion is a final grade.') : !r.submitted?'This assessment has not been submitted. No result or learner feedback has been finalised.':r.final?'All recorded marks are confirmed. The grade is an assessment outcome, not an official qualification award.':r.marksConfirmed?'All recorded marks are confirmed. No grade is reported without appropriate verified or teacher-confirmed boundaries.':r.provisional?'Only confirmed marks are shown. The final percentage and grade are withheld until marking and review are complete.':'The final result is pending. Unconfirmed marks have not been counted as a final grade.';

function responseText(answer,isScanned){
  const {text,items}=unpack(String(answer?.student_answer??''));
  const pieces=[text];
  for(const item of items){
    if(item.d)pieces.push(item.s?'Separate drawing response (not reproduced in this PDF).':'Drawing on source page '+item.p+' (not reproduced in this PDF).');
    else if(item.t)pieces.push('Source page '+item.p+': '+item.t);
  }
  const response=[...new Set(pieces.map(s=>String(s||'').trim()).filter(Boolean))].join('\n');
  return response|| (isScanned?'No transcription available. Inspect the original scanned paper separately.':'No answer recorded.');
}

export function detailedResultsDocument(data,submission,{generatedAt=new Date().toISOString(),audience='teacher'}={}){
  const a=data.assessment||{},questions=data.questions||[],result=resultSnapshot(data,submission);
  const doc=baseDocument((a.title||'Assessment')+' – learner report',generatedAt), content=doc.content;
  content.push(tag('Individual learner report',{style:'title'}),tag(a.title||'Untitled assessment',{style:'assessment'}),
    keyValue('Learner',submission.student_name||'Learner'),keyValue('Assessment',meta(a)||'Assessment Centre'),
    keyValue('Submission',result.submitted?dateLabel(submission.submitted_at):'Not submitted'),
    keyValue('Result status',result.status));
  if(result.assignment){
    content.push(tag('Developmental feedback',{style:'heading'}),tag('General assignments use qualitative feedback rather than numerical grades.',{style:'small'}));
    if(submission.released_feedback)content.push(tag('Released learner feedback',{style:'label'}),tag(submission.released_feedback,{style:'body'}));
    if(audience==='teacher'&&submission.feedback_draft&&submission.feedback_draft!==submission.released_feedback)content.push(tag('Private saved draft feedback (not released)',{style:'label'}),tag(submission.feedback_draft,{style:'body'}));
    if(!submission.released_feedback&&!submission.feedback_draft)content.push(tag('No saved feedback yet.',{style:'body'}));
    return doc;
  }
  if(scanned(submission))content.push(tag('Handwritten script: this is a results report, not a reproduction of the original scanned paper. The original remains separately accessible in the Assessment Centre; transcriptions may require verification.',{style:'small'}));
  content.push(summaryTable(result),tag(reportNotice(result),{style:'small'}),...gradeBasisBlock(a,result));
  if(!result.submitted)return doc;
  const answers=byQuestion(submission);
  // Teacher-confirmed scan marks can be legitimate even without AI transcription.
  // Avoid implying that a manually inspected handwritten response was blank.
  const summaryAnswers=(submission.answers||[]).map(answer=>scanned(submission)&&answer.teacher_reviewed&&!String(answer.student_answer||'').trim()?{...answer,student_answer:'[Original scanned work reviewed; transcription unavailable]'}:answer);
  const summary=developmentSummary(questions,summaryAnswers,{assessment:a,scanned:scanned(submission)});
  content.push(tag('Personalised developmental feedback',{style:'heading'}),
    tag(feedbackNarrative(submission.public_developmental_feedback||summary,submission.student_name)||'No confirmed developmental feedback yet.',{style:'body'}));
  if(summary.pending>0)content.push(tag(summary.pending+' answer'+(summary.pending===1?' is':'s are')+' still awaiting review. This feedback reflects confirmed marks only.',{style:'small'}));
  content.push(tag('Question-by-question results',{style:'heading'}));
  for(const q of questions){
    const answer=answers.get(q.id),mark=reportAnswerResult(a,submission,q,answer,true);
    const award=mark.mark===null?'Pending':number(mark.mark)+(mark.confirmed?'':' (provisional)');
    content.push(tag('Question '+q.question_number,{style:'question'}),keyValue('Mark',award+' / '+number(mark.maximum)),keyValue('Review status',mark.status));
    if(q.prompt)content.push(tag(q.prompt,{style:'small'}));
    content.push(tag(scanned(submission)?'Transcribed learner response':'Learner response',{style:'label'}),tag(responseText(answer,scanned(submission)),{style:'body'}));
    // Teacher comments are explicitly separate from automated feedback, and no
    // provisional, superseded or unapproved AI judgement is presented as fact.
    if(answer?.teacher_note)content.push(tag('Teacher comment (learner-facing)',{style:'label'}),tag(answer.teacher_note,{style:'body'}));
    if(mark.confirmed){
      const guidance=audience==='learner'?submission.public_guidance?.[q.id]:questionGuidance(q,answer,{audience:'teacher',scanned:scanned(submission)});
      if(guidance){
        if(!answer?.teacher_note&&guidance.feedback&&guidance.feedback!==guidance.improvement)content.push(tag('Feedback',{style:'label'}),tag(guidance.feedback,{style:'body'}));
        if(guidance.strength)content.push(tag('Strength',{style:'label'}),tag(guidance.strength,{style:'body'}));
        if(guidance.lost>0){
          const criterionMode=data.assessment?.workflow==='markit'&&data.assessment?.markit_metadata?.grade_mode==='criteria';
          content.push(tag(criterionMode?'How to strengthen this criterion':`How to gain the remaining ${guidance.lost} mark${guidance.lost===1?'':'s'}`,{style:'label'}),tag(guidance.improvement,{style:'body'}));
          if(guidance.next_step)content.push(tag('Next step',{style:'label'}),tag(guidance.next_step,{style:'body'}));
        }
      }
    }else content.push(tag('Feedback will be updated after review.',{style:'small'}));
  }
  if(!questions.length)content.push(tag('No question breakdown recorded.',{style:'body'}));
  return doc;
}

function gradeBasisBlock(assessment,result){
  const b=result.basis||assessment.grade_basis;
  if(!b||b.status==='not_applicable')return [];
  const context=[b.year,b.session,b.component,b.maximum!=null?'Maximum '+b.maximum+' marks':null].filter(Boolean).join(' · ');
  const out=[tag(b.label||'Grade basis',{style:'label'})];
  if(context)out.push(tag(context,{style:'small'}));
  if(b.reason)out.push(tag(b.reason,{style:'small'}));
  if(b.source_url&&/^https:\/\//i.test(b.source_url))out.push(tag(b.source_label||'Official grade boundary source',{link:b.source_url,decoration:'underline',color:teal,fontSize:9,margin:[0,1,0,4]}));
  return out;
}
const concise=(value,max=360)=>{
  const t=String(value||'').replace(/\s+/g,' ').trim();
  if(t.length<=max)return t;
  const cut=t.lastIndexOf(' ',max-1);
  return t.slice(0,cut>max*.6?cut:max-1)+'…';
};
function compactQuestion(q,answer,mark,data,submission,audience){
  if(!mark.confirmed)return audience==='teacher'?'Review the saved response and marking suggestion.':'Marking is being reviewed.';
  const guidance=audience==='learner'?submission.public_guidance?.[q.id]:questionGuidance(q,answer,{audience:'teacher',scanned:scanned(submission)});
  if(guidance?.lost>0)return concise(guidance.improvement||guidance.next_step||guidance.feedback||answer?.teacher_note)||'Review feedback and revisit the marking criterion.';
  if(guidance?.strength||guidance?.feedback||answer?.teacher_note)return concise(guidance?.strength||guidance?.feedback||answer.teacher_note,220);
  return mark.mark===mark.maximum?'Full marks earned.':'Review the recorded marks and feedback.';
}
export function individualResultsDocument(data,submission,{generatedAt=new Date().toISOString(),audience='teacher',detail='summary'}={}){
  if(detail==='detailed'||data.assessment?.type==='assignment')return detailedResultsDocument(data,submission,{generatedAt,audience});
  const a=data.assessment||{},questions=data.questions||[],result=resultSnapshot(data,submission);
  const doc=baseDocument((a.title||'Assessment')+' – individual results',generatedAt),content=doc.content;
  doc.info.subject=audience==='learner'?'Assessment Centre learner report':'Assessment Centre teacher report';
  content.push(tag('Individual assessment report',{style:'title'}),tag(a.title||'Untitled assessment',{style:'assessment'}),
    keyValue('Learner',submission.student_name||'Learner'),keyValue('Assessment',meta(a)||'Assessment Centre'),
    keyValue('Submitted',result.submitted?dateLabel(submission.submitted_at):'Not submitted'),keyValue('Result status',result.status),
    ...(audience==='teacher'&&submission.results_released!==undefined?[keyValue('Release',submission.results_released?'Released to this learner':'Not released')]:[]),
    summaryTable(result),tag(reportNotice(result),{style:'small'}),...gradeBasisBlock(a,result));
  if(!result.submitted)return doc;
  const answers=byQuestion(submission),entries=questions.map(q=>({q,answer:answers.get(q.id),mark:reportAnswerResult(a,submission,q,answers.get(q.id),true)}));
  const pending=entries.filter(r=>!r.mark.confirmed);
  if(audience==='teacher'&&pending.length){
    content.push(tag('Priority review — '+pending.length+' question'+(pending.length===1?'':'s'),{style:'heading'}),
      tag('Approve or amend these marks in the Assessment Centre, then recalculate and release the individual result.',{style:'small'}));
    const body=[headings(['Question','AI suggestion','Action'])];
    for(const {q,mark} of pending)body.push([tag('Q'+q.question_number),tag(mark.mark==null?'Pending / '+number(mark.maximum):number(mark.mark)+' / '+number(mark.maximum)+' (unconfirmed)'),tag(mark.status)]);
    content.push({table:{headerRows:1,dontBreakRows:true,widths:[82,110,'*'],body},layout:tableLayout});
  }
  const summaryAnswers=(submission.answers||[]).map(answer=>scanned(submission)&&answer.teacher_reviewed&&!String(answer.student_answer||'').trim()?{...answer,student_answer:'[Original scanned work reviewed; transcription unavailable]'}:answer);
  const summary=submission.public_developmental_feedback||developmentSummary(questions,summaryAnswers,{assessment:a,scanned:scanned(submission)});
  content.push(tag('Personalised developmental feedback',{style:'heading'}),tag(feedbackNarrative(summary,submission.student_name)||'No confirmed developmental feedback yet.',{style:'body'}));
  if(summary.pending>0)content.push(tag('Feedback reflects confirmed marks only; '+summary.pending+' answer'+(summary.pending===1?' awaits':'s await')+' review.',{style:'small'}));
  content.push(tag('Question-by-question results',{style:'heading'}));
  const body=[headings(['Question','Mark','Feedback / how to gain the remaining marks'])];
  for(const {q,answer,mark} of entries){
    const score=mark.mark==null?'Pending / '+number(mark.maximum):number(mark.mark)+' / '+number(mark.maximum)+(mark.confirmed?'':' (review)');
    body.push([tag('Q'+q.question_number,{bold:true}),tag(score),tag(compactQuestion(q,answer,mark,data,submission,audience))]);
  }
  if(entries.length)content.push({table:{headerRows:1,dontBreakRows:true,widths:[66,79,'*'],body},layout:{...tableLayout,paddingTop:()=>4,paddingBottom:()=>4},margin:[0,4,0,0]});
  else content.push(tag('No question breakdown recorded.',{style:'body'}));
  content.push(tag(audience==='teacher'?'The learner’s original question paper, submitted responses and detailed feedback remain available separately in the Assessment Centre.':'Your original question paper, submitted responses and detailed feedback remain available separately in the Assessment Centre.',{style:'small',margin:[0,12,0,0]}));
  return doc;
}

// Only authenticated released learner data may be passed to this projection;
// it cannot expose a teacher draft, AI reasoning, scheme or other candidate.
export function releasedLearnerReport(state){
  if(!state?.submission||state.submission.status==='in_progress')throw Error('Results have not been released.');
  const a=state.assessment||{},r=state.result,s=state.submission;
  if(a.type==='assignment'){
    if(!state.feedback)throw Error('Feedback has not been released.');
    return {data:{assessment:a,questions:[]},submission:{id:s.id,student_name:s.student_name,status:s.status,submitted_at:s.submitted_at,released_feedback:state.feedback}};
  }
  if(!r||r.provisional)throw Error('Your final results have not been released.');
  const qs=state.questions||[];
  const data={assessment:{...a,total_marks:r.available,grade_basis:r.grade_basis||a.grade_basis},questions:qs};
  const answers=qs.map(q=>{
    const m=r.marks?.[q.id];
    return {question_id:q.id,student_answer:state.answers?.[q.id]||'',suggested_mark:m?.mark??null,final_mark:m?.reviewed?m.mark:null,
      teacher_reviewed:!!m?.reviewed,flag_status:m?.flag||null,teacher_note:m?.note||null};
  });
  const submission={id:s.id,student_name:s.student_name,status:s.status,submitted_at:s.submitted_at,total_mark:r.total,percentage:r.percentage,grade:r.grade,
    flagged_count:0,answers,results_released:true,public_release:true,public_guidance:Object.fromEntries(qs.map(q=>[q.id,r.marks?.[q.id]?.guidance])),public_developmental_feedback:r.developmental_feedback};
  return {data,submission};
}

export function classResultsDocument(data,{generatedAt=new Date().toISOString()}={}){
  const a=data.assessment||{},rows=(data.submissions||[]).map(submission=>({submission,result:resultSnapshot(data,submission)}));
  const doc=baseDocument((a.title||'Assessment')+' – class results',generatedAt),content=doc.content;
  content.push(tag('Class results report',{style:'title'}),tag(a.title||'Untitled assessment',{style:'assessment'}),
    keyValue('Assessment',meta(a)||'Assessment Centre'),keyValue('Learners',rows.length),keyValue('Submitted',rows.filter(x=>x.result.submitted).length));
  const assignment=a.type==='assignment';
  if(!assignment){
    const confirmed=rows.filter(x=>x.result.marksConfirmed||x.result.final),scored=confirmed.filter(x=>x.result.numericPercentage!=null),average=scored.length?scored.reduce((sum,x)=>sum+x.result.numericPercentage,0)/scored.length:null;
    content.push(keyValue('Final results',confirmed.length),keyValue('Awaiting marking or review',rows.filter(x=>x.result.submitted&&!x.result.final&&!x.result.marksConfirmed).length),
      keyValue('Confirmed class average',a.workflow==='markit'&&a.markit_metadata?.grade_mode==='criteria'?'Not applicable':average===null?'Pending':number(average)+'%'),
      tag('Class average includes only confirmed marks. Pending and provisional results are excluded. A reported grade is not an official qualification award.',{style:'small'}));
  }else content.push(tag('General assignment feedback status. Numerical marks and grades are not applicable.',{style:'small'}));
  const body=assignment?[headings(['Learner','Submitted','Feedback status'])]:
    [headings(['Learner','Marks','Percentage','Grade','Review status'])];
  for(const {submission:s,result:r} of rows){
    const status=r.provisional?'Provisional • '+r.status:r.status;
    body.push(assignment?[tag(s.student_name||'Learner'),tag(r.submitted?dateLabel(s.submitted_at):'Not submitted'),tag(r.status)]:
      [tag(s.student_name||'Learner'),tag(r.marks),tag(r.percentage),tag(r.grade),tag(status)]);
  }
  if(rows.length)content.push({table:{headerRows:1,dontBreakRows:true,widths:assignment?['*',95,140]:['*',62,66,72,112],body},layout:tableLayout,margin:[0,12,0,0]});
  else content.push(tag('No submissions recorded.',{style:'body'}));
  return doc;
}

const safeFile=value=>String(value||'').normalize('NFKD').replace(/\p{M}/gu,'').replace(/[^a-zA-Z0-9-]+/g,'_').replace(/^_+|_+$/g,'').slice(0,80);
export function resultsFilename(data,submission){
  return [safeFile(data.assessment?.title)||'assessment',submission?(safeFile(submission.student_name)||'learner'):'class','results'].join('_')+'.pdf';
}
export async function downloadTeacherResultsPdf(data,submission,{detail='summary',audience='teacher'}={}){
  const {default:pdfMake}=await import('pdfmake/build/pdfmake');
  // Use the site's own existing Unicode font assets; the document and student
  // data stay on the teacher's device, without any external report service.
  const base=window.location.origin+'/fonts/worksheet/DejaVuSans';
  pdfMake.addFonts({Results:{normal:base+'.ttf',bold:base+'-Bold.ttf',italics:base+'.ttf',bolditalics:base+'-Bold.ttf'}});
  const doc=submission?individualResultsDocument(data,submission,{detail,audience}):classResultsDocument(data);
  const filename=resultsFilename(data,submission);
  await pdfMake.createPdf(doc).download(detail==='detailed'?filename.replace(/\.pdf$/,'_detailed.pdf'):filename);
}
