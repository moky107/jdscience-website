import {developmentSummary,feedbackNarrative,questionGuidance,needsReview,typeLabel} from './marking.js';
import {unpack} from './response.js';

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

export function resultSnapshot(data,submission){
  const a=data.assessment||{},questions=data.questions||[],submitted=submission.status!=='in_progress';
  if(a.type==='assignment'){
    const status=!submitted?'Awaiting submission':submission.released_feedback?'Feedback released':submission.feedback_draft?'Draft feedback saved':'Awaiting feedback review';
    return {assignment:true,submitted,status,final:false,reviewCount:0,marks:'Not applicable',percentage:'Not applicable',grade:'Not applicable'};
  }
  const answers=byQuestion(submission);
  const pendingQuestions=submitted?questions.filter(q=>!answerResult(q,answers.get(q.id),true).confirmed).length:0;
  const reviewCount=submitted?Math.max(Number(submission.flagged_count)||0,pendingQuestions):0;
  if(a.workflow==='markit'){
    const criterion=a.markit_metadata?.grade_mode==='criteria';
    const ready=submitted&&!pendingAi(submission)&&reviewCount===0&&finite(submission.total_mark)&&(criterion||finite(submission.percentage));
    const final=Boolean(ready&&typeof submission.grade==='string'&&submission.grade.trim());
    const draft=!ready&&submission.markit_draft?.status==='provisional'&&finite(submission.markit_draft.total)?submission.markit_draft:null;
    const confirmedSubtotal=questions.reduce((sum,q)=>{const r=answerResult(q,answers.get(q.id),true);return sum+(r.confirmed?r.mark:0);},0);
    const total=ready?number(submission.total_mark):draft?number(draft.total)+' (draft)':submitted?number(confirmedSubtotal)+' (subtotal)':'Pending';
    const available=finite(a.total_marks)?Number(a.total_marks):questions.reduce((sum,q)=>sum+(Number(q.marks_available)||0),0);
    const status=!submitted?'Not submitted':final?(criterion?'Teacher-confirmed result':'Result complete'):ready?'Marks reviewed; teacher outcome pending':reviewCount?reviewCount+' answer'+(reviewCount===1?'':'s')+' awaiting review':'Marking pending';
    return {assignment:false,markit:true,criterion,submitted,final,provisional:!!draft,reviewCount,status,marks:total+' / '+number(available),
      percentage:criterion?'Not applicable':ready?number(submission.percentage)+'%':draft&&finite(draft.percentage)?number(draft.percentage)+'% (draft)':'Pending',
      grade:final?submission.grade:'Pending',draftGrade:draft?.grade||null,numericPercentage:final&&!criterion?Number(submission.percentage):null};
  }
  const resolvable=submitted&&!pendingAi(submission)&&reviewCount===0&&finite(submission.total_mark)&&finite(submission.percentage)&&typeof submission.grade==='string'&&submission.grade.trim();
  const final=Boolean(resolvable);
  const provisional=submitted&&!final&&finite(submission.total_mark)&&finite(submission.percentage);
  // A scanned script's aggregate must never imply a grade when any answer
  // remains unreviewed, even if an older record contains tentative totals.
  const displayTotals=submitted&&(final||(provisional&&!scanned(submission)));
  const status=!submitted?'Not submitted':final?'Final result':reviewCount?(reviewCount+' answer'+(reviewCount===1?'':'s')+' awaiting review'):pendingAi(submission)?'Marking incomplete':'Grade pending';
  const available=finite(a.total_marks)?Number(a.total_marks):questions.reduce((sum,q)=>sum+(Number(q.marks_available)||0),0);
  return {assignment:false,submitted,final,provisional:displayTotals&&!final,reviewCount,status,
    marks:(displayTotals?number(submission.total_mark):'Pending')+' / '+number(available),
    percentage:displayTotals?number(submission.percentage)+'%':'Pending',
    grade:final?submission.grade:'Pending',
    numericPercentage:final?Number(submission.percentage):null};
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
const summaryTable=r=>({table:{headerRows:1,widths:['*','*','*'],body:[headings([r.criterion?'Criterion points':'Marks','Percentage',r.criterion?'Teacher outcome':'Grade']),
  [tag(r.marks,{bold:true,fontSize:14}),tag(r.percentage,{bold:true,fontSize:14}),tag(r.grade,{bold:true,fontSize:14})]]},layout:tableLayout,margin:[0,8,0,5]});
const reportNotice=r=>r.markit?(r.final?(r.criterion?'Teacher-confirmed assessment outcome, not an official qualification award.':'Assessment result, not an official qualification award.'):r.provisional?'AI draft estimate only; all required teacher review must be completed before a grade is final.'+(r.draftGrade?' Estimated grade: '+r.draftGrade+' (not final).':''):'The final assessment outcome is pending. No unconfirmed suggestion is a final grade.') : !r.submitted?'This assessment has not been submitted. No result or learner feedback has been finalised.':r.final?'All recorded marks are confirmed. The grade uses this assessment’s configured boundaries; it is not an official qualification award.':r.provisional?'Marks and percentage shown are provisional. The final grade is withheld until marking and review are complete.':'The final result is pending. Unconfirmed marks have not been counted as a final grade.';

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

export function individualResultsDocument(data,submission,{generatedAt=new Date().toISOString()}={}){
  const a=data.assessment||{},questions=data.questions||[],result=resultSnapshot(data,submission);
  const doc=baseDocument((a.title||'Assessment')+' – learner report',generatedAt), content=doc.content;
  content.push(tag('Individual learner report',{style:'title'}),tag(a.title||'Untitled assessment',{style:'assessment'}),
    keyValue('Learner',submission.student_name||'Learner'),keyValue('Assessment',meta(a)||'Assessment Centre'),
    keyValue('Submission',result.submitted?dateLabel(submission.submitted_at):'Not submitted'),
    keyValue('Result status',result.status));
  if(result.assignment){
    content.push(tag('Developmental feedback',{style:'heading'}),tag('General assignments use qualitative feedback rather than numerical grades.',{style:'small'}));
    if(submission.released_feedback)content.push(tag('Released learner feedback',{style:'label'}),tag(submission.released_feedback,{style:'body'}));
    if(submission.feedback_draft&&submission.feedback_draft!==submission.released_feedback)content.push(tag('Private saved draft feedback (not released)',{style:'label'}),tag(submission.feedback_draft,{style:'body'}));
    if(!submission.released_feedback&&!submission.feedback_draft)content.push(tag('No saved feedback yet.',{style:'body'}));
    return doc;
  }
  if(scanned(submission))content.push(tag('Handwritten script: this is a results report, not a reproduction of the original scanned paper. The original remains separately accessible in the Assessment Centre; transcriptions may require verification.',{style:'small'}));
  content.push(summaryTable(result),tag(reportNotice(result),{style:'small'}));
  if(a.workflow==='markit'&&data.markitGradeBasis?.source_label)content.push(keyValue('Grade basis',data.markitGradeBasis.label+' · '+data.markitGradeBasis.source_label),...(data.markitGradeBasis.source_url?[tag(data.markitGradeBasis.source_url,{style:'small'})]:[]));
  if(!result.submitted)return doc;
  const answers=byQuestion(submission);
  // Teacher-confirmed scan marks can be legitimate even without AI transcription.
  // Avoid implying that a manually inspected handwritten response was blank.
  const summaryAnswers=(submission.answers||[]).map(answer=>scanned(submission)&&answer.teacher_reviewed&&!String(answer.student_answer||'').trim()?{...answer,student_answer:'[Original scanned work reviewed; transcription unavailable]'}:answer);
  const summary=developmentSummary(questions,summaryAnswers);
  content.push(tag('Personalised developmental feedback',{style:'heading'}),
    tag(feedbackNarrative(summary,submission.student_name,'learner')||'No confirmed developmental feedback yet.',{style:'body'}));
  if(summary.pending>0)content.push(tag(summary.pending+' answer'+(summary.pending===1?' is':'s are')+' still awaiting review. This feedback reflects confirmed marks only.',{style:'small'}));
  content.push(tag('Question-by-question results',{style:'heading'}));
  for(const q of questions){
    const answer=answers.get(q.id),mark=answerResult(q,answer,true);
    const award=mark.mark===null?'Pending':number(mark.mark)+(mark.confirmed?'':' (provisional)');
    content.push(tag('Question '+q.question_number,{style:'question'}),keyValue('Mark',award+' / '+number(mark.maximum)),keyValue('Review status',mark.status));
    if(q.prompt)content.push(tag(q.prompt,{style:'small'}));
    content.push(tag(scanned(submission)?'Transcribed learner response':'Learner response',{style:'label'}),tag(responseText(answer,scanned(submission)),{style:'body'}));
    // Teacher comments are explicitly separate from automated feedback, and no
    // provisional, superseded or unapproved AI judgement is presented as fact.
    if(answer?.teacher_note)content.push(tag('Teacher comment (learner-facing)',{style:'label'}),tag(answer.teacher_note,{style:'body'}));
    if(mark.confirmed){
      const guidance=questionGuidance(q,answer,{audience:'teacher',scanned:scanned(submission)});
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

export function classResultsDocument(data,{generatedAt=new Date().toISOString()}={}){
  const a=data.assessment||{},rows=(data.submissions||[]).map(submission=>({submission,result:resultSnapshot(data,submission)}));
  const doc=baseDocument((a.title||'Assessment')+' – class results',generatedAt),content=doc.content;
  content.push(tag('Class results report',{style:'title'}),tag(a.title||'Untitled assessment',{style:'assessment'}),
    keyValue('Assessment',meta(a)||'Assessment Centre'),keyValue('Learners',rows.length),keyValue('Submitted',rows.filter(x=>x.result.submitted).length));
  const assignment=a.type==='assignment';
  if(!assignment){
    const confirmed=rows.filter(x=>x.result.final),scored=confirmed.filter(x=>x.result.numericPercentage!=null),average=scored.length?scored.reduce((sum,x)=>sum+x.result.numericPercentage,0)/scored.length:null;
    content.push(keyValue('Final results',confirmed.length),keyValue('Awaiting marking or review',rows.filter(x=>x.result.submitted&&!x.result.final).length),
      keyValue('Confirmed class average',a.workflow==='markit'&&a.markit_metadata?.grade_mode==='criteria'?'Not applicable':average===null?'Pending':number(average)+'%'),
      tag('Class average includes final results only. Pending and provisional grades are excluded. Grades use this assessment’s configured boundaries, not official qualification awards.',{style:'small'}));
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
export function compactResultsDocument(data,submission,{generatedAt=new Date().toISOString()}={}){
  if(!submission)return classResultsDocument(data,{generatedAt});
  const a=data.assessment||{},questions=data.questions||[],r=resultSnapshot(data,submission);
  if(r.assignment)return individualResultsDocument(data,submission,{generatedAt});
  const doc=baseDocument((a.title||'Assessment')+' – results',generatedAt),content=doc.content;
  content.push(tag(submission.student_name||'Learner',{style:'title'}),tag(a.title||'Assessment',{style:'assessment'}),summaryTable(r),tag(r.status+(r.draftGrade?' · Estimated grade '+r.draftGrade:''),{style:'small'}));
  if(data.markitGradeBasis?.label)content.push(tag(data.markitGradeBasis.label,{style:'small'}));
  if(!r.submitted)return doc;
  const answers=byQuestion(submission);
  content.push(tag('Feedback',{style:'heading'}),tag(feedbackNarrative(developmentSummary(questions,submission.answers),submission.student_name,'learner'),{style:'body'}));
  const body=[headings(['Question','Marks','Feedback'])];
  for(const q of questions){
    const answer=answers.get(q.id),m=answerResult(q,answer,true);
    const g=m.confirmed?questionGuidance(q,answer,{audience:'learner',scanned:scanned(submission)}):null;
    const comment=m.confirmed?[g?.feedback,g?.improvement,g?.next_step].filter((v,i,l)=>v&&l.indexOf(v)===i).join(' '):'Review required';
    body.push([tag(q.question_number),tag((m.mark===null?'—':number(m.mark)+(m.confirmed?'':'*'))+' / '+number(m.maximum),{bold:true}),tag(comment)]);
  }
  if(questions.length)content.push(tag('Question marks',{style:'heading'}),{table:{headerRows:1,widths:[55,65,'*'],body},layout:tableLayout});
  if(r.reviewCount)content.push(tag('* Suggested, not final.',{style:'small'}));
  return doc;
}

export async function createTeacherResultsPdf(data,submission,compact=false){
  const {default:pdfMake}=await import('pdfmake/build/pdfmake');
  const base=window.location.origin+'/fonts/worksheet/DejaVuSans';
  pdfMake.addFonts({Results:{normal:base+'.ttf',bold:base+'-Bold.ttf',italics:base+'.ttf',bolditalics:base+'-Bold.ttf'}});
  const doc=compact?compactResultsDocument(data,submission):submission?individualResultsDocument(data,submission):classResultsDocument(data);
  return pdfMake.createPdf(doc);
}
export async function downloadTeacherResultsPdf(data,submission){
  const pdf=await createTeacherResultsPdf(data,submission);
  await pdf.download(resultsFilename(data,submission));
}
