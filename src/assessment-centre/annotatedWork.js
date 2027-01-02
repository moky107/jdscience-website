import { PDFDocument, PageSizes, PDFName, PDFHexString, StandardFonts, rgb } from 'pdf-lib';
import { aiMarkDetails,questionGuidance,conciseQuestionFeedback } from './marking.js';
import { answerResult, resultSnapshot, resultsFilename } from './resultsPdf.js';

const ink='#15383d',teal='#08736f',muted='#52656b',line='#d6e0e1';
const MAX_IMAGE_PIXELS=40000000;
export const ANNOTATION_MAX_SCAN_BYTES=30*1024*1024;
const text=value=>String(value??'').normalize('NFC').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'').replace(/[^\s]{45,}/gu,word=>Array.from(word).reduce((out,ch,i)=>out+(i&&i%35===0?'\u200b':'')+ch,''));
const fmt=value=>value!==null&&value!==undefined&&value!==''&&Number.isFinite(Number(value))?new Intl.NumberFormat('en-GB',{maximumFractionDigits:2}).format(Number(value)):'Pending';
const tag=(value,other={})=>({text:text(value),...other});
const field=(label,value)=>({text:[{text:label+': ',bold:true},{text:text(value)}],margin:[0,2,0,2]});

export function annotationRows(data,submission,{sourcePages=0}={}){
  const answers=new Map((submission.answers||[]).map(a=>[a.question_id,a]));
  return (data.questions||[]).map(q=>{
    const answer=answers.get(q.id),mark=answerResult(q,answer,submission.status!=='in_progress');
    const teacherNote=String(answer?.teacher_note||'').trim();
    const aiDetails=aiMarkDetails(answer);
    const verifiedPage=aiDetails?.scan_page_verified===true&&Number.isInteger(aiDetails.scan_page)&&aiDetails.scan_page>=1&&aiDetails.scan_page<=sourcePages?aiDetails.scan_page:null;
    // An AI comment is current only if the underlying mark is recorded, the
    // teacher hasn't changed it, and no newer teacher comment supersedes it.
    const evidence=mark.confirmed&&!teacherNote&&answer?.suggested_mark!=null&&
      Number(answer.suggested_mark)===mark.mark?aiDetails:null;
    const comments=[];
    if(teacherNote)comments.push({label:'Teacher comment',value:teacherNote});
    if(mark.confirmed&&!teacherNote){
      const feedback=conciseQuestionFeedback(questionGuidance(q,answer,{audience:'learner',scanned:true}));
      if(feedback)comments.push({label:'Feedback',value:feedback.text});
    }
    return {label:String(q.question_number||''),mark,comments,verifiedPage,teacherReviewed:answer?.teacher_reviewed===true,aiReviewed:Boolean(evidence&&answer?.teacher_reviewed)};
  });
}

// Use only the server's independently validated, in-range page metadata.
// Never infer page numbers or handwriting positions from model prose.
export function annotatedWorkDocument(data,submission,{sourcePages=1,sourcePage=null,rowsOverride,generatedAt=new Date().toISOString()}={}){
  const a=data.assessment||{}, result=resultSnapshot(data,submission);
  const criterionMode=a.workflow==='markit'&&a.markit_metadata?.grade_mode==='criteria';
  const allRows=annotationRows(data,submission,{sourcePages});
  const complete=allRows.length>0&&allRows.every(row=>row.mark.confirmed)&&!['pending','processing','failed'].includes(submission.auto_mark_status);
  const doc={pageSize:'A4',pageOrientation:'portrait',pageMargins:[40,48,40,52],
    info:{title:text((a.title||'Marking')+' – annotated work'),author:'JD Science',subject:'Question-linked comments on saved marked work'},
    defaultStyle:{font:'Results',fontSize:10,lineHeight:1.2,color:ink},
    header:{text:'JD SCIENCE  /  ANNOTATED WORK',fontSize:9,bold:true,color:teal,margin:[40,19,40,0]},
    footer:(currentPage,pageCount)=>({columns:[{text:'Private educational record • Commentary',color:muted,fontSize:8,width:'*'},
      {text:'Notes '+currentPage+' of '+pageCount,alignment:'right',color:muted,fontSize:8,width:'auto'}],margin:[40,8,40,0]}),
    styles:{
      title:{fontSize:22,bold:true,color:ink,margin:[0,0,0,7]},
      assessment:{fontSize:14,bold:true,color:teal,margin:[0,0,0,9]},
      heading:{fontSize:13,bold:true,color:teal,margin:[0,12,0,4]},
      question:{fontSize:11,bold:true,color:ink,margin:[0,10,0,4]},
      label:{bold:true,color:muted,fontSize:9,margin:[0,4,0,2]},
      note:{fontSize:9,color:muted,margin:[0,3,0,5]},
      body:{margin:[0,0,0,4]}
    },content:[]};
  const content=doc.content;
  content.push(tag('Annotated work – commentary',{style:'title'}),tag(a.title||'Marked work',{style:'assessment'}),
    field('Learner',submission.student_name||'Learner'),field('Subject',[a.subject,a.qualification,a.exam_board].filter(Boolean).join(' · ')||'Assessment Centre'),
    field('Exported',new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/London'}).format(new Date(generatedAt))),
    {canvas:[{type:'line',x1:0,y1:2,x2:515,y2:2,lineWidth:.5,lineColor:line}],margin:[0,6,0,5]},
    tag(sourcePage!==null?'Source page '+sourcePage+' – independently matched question or criterion notes. Source numbering refers to the original scan; exact handwriting positions are not verified.':sourcePages===1?'This commentary follows the single original source page. Notes are linked to question or criterion labels, not exact handwriting positions.':
      'The '+sourcePages+' original source pages are preserved in order. The location of these individual responses has not been verified; notes are linked to question or criterion labels, not exact lines or pages.',{style:'note'}));
  if(criterionMode){
    const outcome=complete&&typeof submission.grade==='string'&&submission.grade.trim()?submission.grade:'Pending teacher decision';
    content.push(field('Teacher-confirmed outcome',outcome),tag('Criterion-based assessment: numerical percentage grades are not inferred. Refer to the applicable qualification rules.',{style:'note'}));
  } else if(a.type!=='assignment'){
    const marksOnly=a.workflow==='markit'&&complete&&!result.final&&submission.total_mark!=null&&submission.percentage!=null;
    content.push(field('Marks',marksOnly?fmt(submission.total_mark)+' / '+fmt(a.total_marks):result.marks),field('Percentage',marksOnly?fmt(submission.percentage)+'%':result.percentage),field('Grade',marksOnly?'Pending teacher grade':result.grade),
      tag(result.final?'Recorded result using the assessment’s configured boundaries. This is not an official qualification award.':marksOnly?'Marks are recorded; a teacher-confirmed grade or configured boundaries are still required.':'Marking or moderation is incomplete. No final grade is reported.',{style:'note'}));
  }
  if(submission.status==='in_progress'){
    content.push(tag('This work is not yet submitted. No marking commentary is available.',{style:'note'}));
    return doc;
  }
  content.push(tag('Question-linked notes',{style:'heading'}));
  const rows=rowsOverride||allRows;
  for(const row of rows){
    const {mark}=row;
    content.push(tag((criterionMode?'Criterion ':'Question ')+row.label,{style:'question'}));
    if(!criterionMode)content.push(field('Mark',mark.confirmed?fmt(mark.mark)+' / '+fmt(mark.maximum):'Pending / '+fmt(mark.maximum)));
    content.push(field('Review status',mark.status));
    if(!mark.confirmed)content.push(tag('Pending moderation. No unconfirmed automated judgement is included.',{style:'note'}));
    for(const comment of row.comments){
      const label=comment.label==='AI feedback'?('AI feedback on recorded mark'+(row.aiReviewed?' (teacher reviewed)':'')):comment.label;
      content.push(tag(label,{style:'label'}),tag(comment.value,{style:'body'}));
    }
    if(!row.comments.length&&mark.confirmed)content.push(tag('No saved, current feedback comment for this answer.',{style:'note'}));
  }
  if(!rows.length) content.push(tag('No question or criterion breakdown has been saved.',{style:'note'}));
  return doc;
}

const extension=value=>String(value||'').toLowerCase().replace(/^image\//,'').replace(/^\./,'');
const isPdf=kind=>extension(kind)==='pdf';
async function imageToPng(bytes,kind){
  if(typeof document==='undefined'){
    if(kind==='png'||kind==='jpg'||kind==='jpeg')return {bytes,kind:kind==='jpeg'?'jpg':kind};
    throw Error('WebP image conversion needs a browser.');
  }
  const original=new Blob([bytes],{type:kind==='jpg'||kind==='jpeg'?'image/jpeg':'image/'+kind});
  let image,url;
  try{
    if(typeof createImageBitmap==='function'){
      try{image=await createImageBitmap(original,{imageOrientation:'from-image'});}catch{/* fall back to image element */}
    }
    if(!image){
      url=URL.createObjectURL(original);
      image=await new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=()=>reject(Error('The original photo could not be decoded.'));im.src=url;});
    }
    const width=image.naturalWidth||image.width,height=image.naturalHeight||image.height;
    if(!width||!height||width*height>MAX_IMAGE_PIXELS)throw Error('The original photo is too large to render safely. Use a smaller or compressed image.');
    const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
    const context=canvas.getContext('2d');if(!context)throw Error('This browser could not prepare the image.');
    context.drawImage(image,0,0);
    const png=await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('The original photo could not be converted.')),'image/png'));
    canvas.width=1;canvas.height=1;
    return {bytes:new Uint8Array(await png.arrayBuffer()),kind:'png'};
  } finally {if(image?.close)image.close();if(url)URL.revokeObjectURL(url);}
}

async function appendOriginal(output,bytes,kind,{decodeImage=imageToPng}={}){
  if(isPdf(kind)){
    let source;
    try{source=await PDFDocument.load(bytes);}catch{throw Error('The original PDF could not be opened. Check whether it is damaged or password protected.');}
    const total=source.getPageCount();
    if(!total||total>500)throw Error('Choose a scanned PDF with between 1 and 500 pages.');
    const pages=await output.copyPages(source,source.getPageIndices());
    for(const page of pages)output.addPage(page);
    return total;
  }
  const format=extension(kind);
  if(!['jpg','jpeg','png','webp'].includes(format))throw Error('Choose a PDF, JPG, PNG or WebP scan.');
  let decoded,embedded;
  try{
    decoded=await decodeImage(bytes,format);
    embedded=decoded.kind==='png'?await output.embedPng(decoded.bytes):await output.embedJpg(decoded.bytes);
  }catch(e){throw Error(e?.message||'The original photo could not be opened.');}
  if(!embedded.width||!embedded.height||embedded.width*embedded.height>MAX_IMAGE_PIXELS)throw Error('The original photo is too large to render safely.');
  const landscape=embedded.width>embedded.height;
  const [w,h]=landscape?[PageSizes.A4[1],PageSizes.A4[0]]:PageSizes.A4;
  const page=output.addPage([w,h]), margin=18;
  const ratio=Math.min((w-margin*2)/embedded.width,(h-margin*2)/embedded.height);
  const width=embedded.width*ratio,height=embedded.height*ratio;
  page.drawImage(embedded,{x:(w-width)/2,y:(h-height)/2,width,height});
  return 1;
}

// A renderer can be injected for server-free regression tests. Actual output
// uses the site's existing browser-local Unicode PDF fonts and pdfmake.
export async function createAnnotatedWorkPdf({originalBytes,kind,data,submission,renderNoteBytes,decodeImage}){
  const bytes=originalBytes instanceof Uint8Array?originalBytes:new Uint8Array(originalBytes);
  if(!bytes.byteLength||bytes.byteLength>ANNOTATION_MAX_SCAN_BYTES)throw Error('The original scan must be no larger than 30 MB.');
  if(!submission||submission.status==='in_progress')throw Error('Submit the scanned work before exporting commentary.');
  const out=await PDFDocument.create();
  const sourcePages=await appendOriginal(out,bytes,kind,{decodeImage});
  const rows=annotationRows(data,submission,{sourcePages});
  const groups=new Map(),unanchored=[];
  for(const row of rows){
    if(row.verifiedPage==null){unanchored.push(row);continue;}
    if(!groups.has(row.verifiedPage))groups.set(row.verifiedPage,[]);
    groups.get(row.verifiedPage).push(row);
  }
  async function notePages(scope){
    const bytes=await renderNoteBytes(annotatedWorkDocument(data,submission,{sourcePages,...scope}));
    const notes=await PDFDocument.load(bytes);
    return out.copyPages(notes,notes.getPageIndices());
  }
  // Insert verified commentary immediately after its original source page.
  // Original page dimensions, content and relative order are never changed.
  let offset=0;
  for(const [sourcePage,group] of [...groups.entries()].sort((a,b)=>a[0]-b[0])){
    const pages=await notePages({sourcePage,rowsOverride:group});
    for(const [i,page] of pages.entries())out.insertPage(sourcePage+offset+i,page);
    offset+=pages.length;
  }
  // Older records, mismatched pages and absent readings never guess a location.
  if(unanchored.length||!groups.size){
    const pages=await notePages({rowsOverride:unanchored});
    for(const page of pages)out.addPage(page);
  }
  out.setTitle(text((data.assessment?.title||'Marked work')+' – annotated copy'));
  out.setAuthor('JD Science');
  return out.save();
}

export async function downloadAnnotatedWork({originalBytes,kind,data,submission}){
  const {default:pdfMake}=await import('pdfmake/build/pdfmake');
  const base=window.location.origin+'/fonts/worksheet/DejaVuSans';
  pdfMake.addFonts({Results:{normal:base+'.ttf',bold:base+'-Bold.ttf',italics:base+'.ttf',bolditalics:base+'-Bold.ttf'}});
  const bytes=await createAnnotatedWorkPdf({originalBytes,kind,data,submission,renderNoteBytes:doc=>pdfMake.createPdf(doc).getBuffer()});
  const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
  const anchor=document.createElement('a');anchor.href=url;
  anchor.download=resultsFilename(data,submission).replace(/_results\.pdf$/i,'_annotated_work.pdf');
  document.body.appendChild(anchor);anchor.click();anchor.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

/** Unit assignment annotations are copied from the editable criterion report.
 * Page numbers are model/assessor-reported anchors, not verified coordinates.
 * The original PDF stays exactly as submitted; adjacent red notes never cover it.
 */
export function assignmentAnnotationRows(report,sourcePages=0){
  const rows=[];
  for(const block of String(report||'').split(/\n\s*\n/)){
    const lines=block.split('\n');
    const status=lines.find(l=>l.startsWith('Status: '));
    const evidence=lines.find(l=>l.startsWith('Evidence: '))?.slice(10).trim();
    const annotation=lines.find(l=>l.startsWith('Annotation: '))?.slice(12).trim();
    if(!status||!evidence||!annotation)continue;
    const match=/^Page (\d+)\b(?!\s*[-–]\s*\d)/i.exec(evidence);
    const page=match?Number(match[1]):null;
    rows.push({criterion:lines[0],status:status.slice(8),evidence,annotation,page:page>=1&&page<=sourcePages?page:null});
  }
  return rows;
}

async function addAssignmentPageNote(output,page,rows){
  // Add a new margin on unrotated pages with ordinary equal media/crop boxes.
  // Never place a note over source content, or imply a handwriting position.
  const media=page.getMediaBox(),crop=page.getCropBox();
  if(page.getRotation().angle!==0||['x','y','width','height'].some(k=>Math.abs(media[k]-crop[k])>0.1))return;
  const margin=36;
  page.setMediaBox(media.x,media.y,media.width+margin,media.height);
  page.setCropBox(crop.x,crop.y,crop.width+margin,crop.height);
  const x=media.x+media.width+7,y=media.y+media.height-28;
  const font=await output.embedFont(StandardFonts.Helvetica);
  page.drawText('Note',{x:x-2,y:y-12,font,size:8,color:rgb(.65,.05,.1)});
  const note=output.context.obj({
    Type:PDFName.of('Annot'),Subtype:PDFName.of('Text'),Rect:[x,y,x+22,y+22],
    Contents:PDFHexString.fromText('Reported page – check the evidence location.\n'+rows.map(row=>[row.criterion,row.status,row.annotation,'Evidence: '+row.evidence].join('\n')).join('\n\n')),
    T:PDFHexString.fromText('JD Science'),Name:PDFName.of('Comment'),C:[.65,.05,.1],F:4
  });
  page.node.addAnnot(output.context.register(note));
}

export async function createAssignmentAnnotatedPdf({originalBytes,report,title='',renderNoteBytes,draft=false}){
  const input=originalBytes instanceof Uint8Array?originalBytes:new Uint8Array(originalBytes);
  const out=await PDFDocument.create(),sourcePages=await appendOriginal(out,input,'pdf');
  const rows=assignmentAnnotationRows(report,sourcePages);
  if(!rows.length)throw Error('No criterion annotations found in this feedback report.');
  const groups=new Map(),unanchored=[];
  for(const row of rows){
    if(row.page==null){unanchored.push(row);continue;}
    if(!groups.has(row.page))groups.set(row.page,[]);
    groups.get(row.page).push(row);
  }
  const document=(group,page)=>({
    pageSize:'A4',pageMargins:[40,45,40,45],defaultStyle:{font:'Results',fontSize:11,color:'#9f202c',lineHeight:1.2},
    content:[tag(title||'Unit assignment',{fontSize:18,bold:true,color:ink}),tag(draft?'Private draft annotations – assessor review':'Released criterion annotations',{fontSize:14,bold:true}),
      tag(page?'Notes linked to the reported source page '+page+'. Exact position is not verified.':'Notes linked to named criteria or sections; exact page is not known.',{fontSize:10,color:muted,margin:[0,5,0,12]}),
      ...group.flatMap(row=>[tag(row.criterion,{bold:true,margin:[0,8,0,2]}),tag(row.status,{bold:true}),tag(row.evidence,{fontSize:10,color:muted}),tag(row.annotation,{italics:true,margin:[0,2,0,5]})])]
  });
  let offset=0;
  async function rendered(group,page){
    const pdf=await PDFDocument.load(await renderNoteBytes(document(group,page)));
    return out.copyPages(pdf,pdf.getPageIndices());
  }
  for(const [page,group] of [...groups.entries()].sort((a,b)=>a[0]-b[0])){
    await addAssignmentPageNote(out,out.getPage(page+offset-1),group);
    const notes=await rendered(group,page);
    for(const [i,note] of notes.entries())out.insertPage(page+offset+i,note);
    offset+=notes.length;
  }
  if(unanchored.length)for(const page of await rendered(unanchored,null))out.addPage(page);
  out.setTitle(text(title||'Unit assignment')+' – criterion annotations');
  out.setAuthor('JD Science');
  return out.save();
}
export async function downloadAssignmentAnnotatedWork({originalBytes,report,title,draft=false}){
  const {default:pdfMake}=await import('pdfmake/build/pdfmake');
  const base=window.location.origin+'/fonts/worksheet/DejaVuSans';
  pdfMake.addFonts({Results:{normal:base+'.ttf',bold:base+'-Bold.ttf',italics:base+'.ttf',bolditalics:base+'-Bold.ttf'}});
  const bytes=await createAssignmentAnnotatedPdf({originalBytes,report,title,draft,renderNoteBytes:doc=>pdfMake.createPdf(doc).getBuffer()});
  const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
  const link=document.createElement('a');link.href=url;link.download='assignment_annotated_work.pdf';
  document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
