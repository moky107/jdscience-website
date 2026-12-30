import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import pdfMake from 'pdfmake';
import {PDFDocument, StandardFonts} from 'pdf-lib';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
import {createCanvas} from '@napi-rs/canvas';
import {annotationRows,annotatedWorkDocument,createAnnotatedWorkPdf} from '../src/assessment-centre/annotatedWork.js';

const font=fileURLToPath(new URL('../public/fonts/worksheet/DejaVuSans.ttf',import.meta.url));
const bold=fileURLToPath(new URL('../public/fonts/worksheet/DejaVuSans-Bold.ttf',import.meta.url));
pdfMake.addFonts({Results:{normal:font,bold,italics:font,bolditalics:bold}});
const renderNoteBytes=doc=>pdfMake.createPdf(doc).getBuffer();
const evidence=(feedback,extra={})=>'AI_MARK_V1:'+JSON.stringify({feedback,confidence:'high',reason:'RAW SECRET RATIONALE',
  evidence:'RAW SECRET EVIDENCE',strength:'Precise use of α and β.',improvement:'Explain the relevant criterion.',next_step:'Practise writing µmol dm⁻³.', ...extra});
const questions=[
  {id:'q1',question_number:'1(a)',question_type:'extended',marks_available:2,prompt:'Private question prompt',expected_answer:'SECRET ANSWER KEY'},
  {id:'q2',question_number:'2(b)',question_type:'extended',marks_available:3,expected_answer:'SECRET SCHEME'},
  {id:'q3',question_number:'3',question_type:'short',marks_available:1,expected_answer:'SECRET SCHEME'}
];
const data={assessment:{id:'SECRET ID',access_code:'SECRET CODE',title:'Marking test – Health and social care',subject:'Health and social care',qualification:'T-Level',type:'exam',total_marks:6},questions};
const auto={question_id:'q1',flag_status:'green',teacher_reviewed:false,suggested_mark:2,final_mark:null,
  ai_reasoning:evidence('Good explanation using the context.')};
const reviewed={question_id:'q2',flag_status:'amber',teacher_reviewed:true,suggested_mark:1,final_mark:3,
  teacher_note:'Discuss the social factors more precisely.',ai_reasoning:evidence('SUPERSEDED AI COMMENT')};
const pending={question_id:'q3',flag_status:'amber',teacher_reviewed:false,suggested_mark:0,final_mark:null,
  ai_reasoning:evidence('UNCERTAIN MODEL COMMENT',{scan_page:2,reason:'Found on page 2'})};
const submission={id:'SECRET SUBMISSION',student_name:'Chloë Müller',status:'submitted',grade:'9',total_mark:5,percentage:83.33,
  flagged_count:1,access_token_hash:'SECRET TOKEN',work_key:'assessments/scans/SECRET KEY',answers:[auto,reviewed,pending]};
async function sourcePdf(){
  const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica);
  for(const [i,size] of [[1,[420,600]],[2,[600,420]]]){
    const page=doc.addPage(size);page.drawText('ORIGINAL SOURCE '+i,{font,x:35,y:60,size:17});
    page.drawRectangle({x:25,y:130,width:120,height:35,borderWidth:2});
  }
  return doc.save();
}
async function inspectPdf(buffer){
  const task=getDocument({data:new Uint8Array(buffer),isEvalSupported:false});
  try{
    const doc=await task.promise, pages=[];
    for(let i=1;i<=doc.numPages;i++){
      const page=await doc.getPage(i),viewport=page.getViewport({scale:1});
      const content=await page.getTextContent();
      const labels=content.items.filter(x=>x.str?.trim());
      const canvas=createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height));
      await page.render({canvas,canvasContext:canvas.getContext('2d'),viewport}).promise;
      assert.ok(canvas.toBuffer('image/png').length>1000);
      pages.push({width:viewport.width,height:viewport.height,text:labels.map(x=>x.str).join(' '),labels,image:canvas.toBuffer('image/png')});
    } return pages;
  }finally{await task.destroy();}
}
const normal=s=>s.replace(/μ/g,'µ');
test('annotation comments use current saved marks, retain teacher notes, withhold uncertain/superseded judgement and raw credentials',()=>{
  const rows=annotationRows(data,submission);
  assert.equal(rows[0].comments[0].label,'AI feedback');
  assert.equal(rows[1].comments.map(c=>c.value).join(' '),reviewed.teacher_note);
  assert.equal(rows[2].mark.confirmed,false);
  assert.equal(rows[2].comments.length,0);
  const def=JSON.stringify(annotatedWorkDocument(data,submission,{sourcePages:2}));
  for(const secret of ['SECRET ID','SECRET CODE','SECRET SUBMISSION','SECRET TOKEN','SECRET KEY','SECRET ANSWER KEY','SECRET SCHEME','RAW SECRET','SUPERSEDED AI COMMENT','UNCERTAIN MODEL COMMENT','Private question prompt'])assert.ok(!def.includes(secret),secret);
  assert.ok(def.includes('location of these individual responses has not been verified'));
  assert.ok(def.includes('Pending moderation'));
  assert.ok(!def.includes('Grade: 9'));
});
test('annotated PDF preserves original dimensions/order and raster appearance; notes render Unicode, paginate and do not clip',async()=>{
  const originalBytes=await sourcePdf();
  const lengthy={...submission,answers:[auto,{...reviewed,teacher_note:reviewed.teacher_note+' '+('Development feedback – α and µmol dm⁻³. '.repeat(200))+'x'.repeat(1500)},pending]};
  const output=await createAnnotatedWorkPdf({originalBytes,kind:'pdf',data,submission:lengthy,renderNoteBytes});
  const source=await inspectPdf(originalBytes),pages=await inspectPdf(output);
  assert.ok(pages.length>4);
  for(let i=0;i<source.length;i++){
    assert.equal(pages[i].width,source[i].width);assert.equal(pages[i].height,source[i].height);
    assert.equal(pages[i].text,source[i].text);assert.deepEqual(pages[i].image,source[i].image,'original page visual preserved');
  }
  const notes=normal(pages.slice(2).map(p=>p.text).join(' '));
  for(const label of ['Chloë Müller','Question 1(a)','Question 2(b)','Question 3','Pending / 1','Discuss the social factors','Good explanation using the context','µmol dm⁻³','Teacher confirmed','Pending moderation'])assert.ok(notes.includes(label),label);
  assert.ok(!notes.includes('Grade: 9'));
  for(const page of pages.slice(2)){
    assert.ok(Math.abs(page.width-595.28)<1&&Math.abs(page.height-841.89)<1,'A4 note');
    for(const x of page.labels){assert.ok(x.transform[4]>=-1&&x.transform[4]+x.width<=page.width+2,'text within width');assert.ok(x.transform[5]>=0&&x.transform[5]<=page.height+1,'text within height');}
  }
});
test('photo originals fit A4 without cropping; single-page annotations do not claim handwriting coordinates',async()=>{
  const canvas=createCanvas(800,600),ctx=canvas.getContext('2d');
  ctx.fillStyle='white';ctx.fillRect(0,0,800,600);ctx.fillStyle='#990000';ctx.fillRect(0,0,800,20);ctx.fillRect(0,580,800,20);
  const bytes=canvas.toBuffer('image/png');
  const output=await createAnnotatedWorkPdf({originalBytes:bytes,kind:'png',data,submission,renderNoteBytes});
  const [first,second]=await inspectPdf(output);
  assert.ok(first.width>first.height);
  assert.ok(second.text.includes('single original source page'));
  assert.ok(second.text.includes('not exact handwriting positions'));
  const jpeg=canvas.toBuffer('image/jpeg');
  const outputJpeg=await createAnnotatedWorkPdf({originalBytes:jpeg,kind:'jpg',data,submission,renderNoteBytes});
  assert.ok((await PDFDocument.load(outputJpeg)).getPageCount()>=2);
  const outputWebp=await createAnnotatedWorkPdf({originalBytes:bytes,kind:'webp',data,submission,renderNoteBytes,
    decodeImage:async()=>({bytes,kind:'png'})});
  assert.ok((await PDFDocument.load(outputWebp)).getPageCount()>=2);
});
test('criterion-mode notes omit numeric grades and report only saved comments and review status',()=>{
  const criterionData={...data,assessment:{...data.assessment,workflow:'markit',markit_metadata:{grade_mode:'criteria'}}};
  const doc=JSON.stringify(annotatedWorkDocument(criterionData,submission));
  assert.ok(doc.includes('Criterion-based assessment'));assert.ok(doc.includes('Criterion 1(a)'));
  assert.ok(!doc.includes('Percentage: '));assert.ok(!doc.includes('Grade: '));
});
test('invalid or in-progress originals fail without producing a result',async()=>{
  await assert.rejects(createAnnotatedWorkPdf({originalBytes:new Uint8Array(),kind:'pdf',data,submission,renderNoteBytes}),/no larger/);
  await assert.rejects(createAnnotatedWorkPdf({originalBytes:new Uint8Array([1,2]),kind:'pdf',data,submission,renderNoteBytes}),/could not be opened/);
  await assert.rejects(createAnnotatedWorkPdf({originalBytes:new Uint8Array([1,2]),kind:'png',data,submission:{...submission,status:'in_progress'},renderNoteBytes}),/Submit the scanned/);
});

test('only server-verified, in-range page notes are interleaved; unmatched or invalid page notes remain appended',async()=>{
  const originalBytes=await sourcePdf();
  const anchored={...submission,answers:[
    {...auto,ai_reasoning:evidence('Matched comment for page one',{scan_page:1,scan_page_verified:true})},
    {...reviewed,teacher_note:'Teacher note with invalid page metadata.',ai_reasoning:evidence('Old feedback',{scan_page:99,scan_page_verified:true})},
    {...pending,ai_reasoning:evidence('Unverified old match',{scan_page:2,scan_page_verified:false})}
  ]};
  const rows=annotationRows(data,anchored,{sourcePages:2});
  assert.deepEqual(rows.map(x=>x.verifiedPage),[1,null,null]);
  const source=await inspectPdf(originalBytes),pages=await inspectPdf(await createAnnotatedWorkPdf({originalBytes,kind:'pdf',data,submission:anchored,renderNoteBytes}));
  assert.deepEqual(pages[0].image,source[0].image);
  assert.ok(pages[1].text.includes('Source page 1'));
  assert.ok(pages[1].text.includes('Question 1(a)'));
  assert.ok(!pages[1].text.includes('Question 2(b)'));
  const secondOriginal=pages.findIndex(p=>p.text.includes('ORIGINAL SOURCE 2'));
  assert.ok(secondOriginal>1);assert.deepEqual(pages[secondOriginal].image,source[1].image);
  const appendix=pages.slice(secondOriginal+1).map(p=>p.text).join(' ');
  assert.ok(appendix.includes('Question 2(b)')&&appendix.includes('Question 3'));
  assert.ok(!appendix.includes('Source page 99'));
});
test('criterion outcome is withheld unless all criteria were teacher reviewed and outcome is saved',()=>{
  const criterionData={...data,assessment:{...data.assessment,workflow:'markit',markit_metadata:{grade_mode:'criteria'}}};
  const saved={...submission,grade:'Pass',flagged_count:0,auto_mark_status:'done',answers:[
    {...auto,teacher_reviewed:true,final_mark:2},reviewed,{...pending,teacher_reviewed:true,final_mark:1}
  ]};
  const completed=JSON.stringify(annotatedWorkDocument(criterionData,saved));
  assert.ok(completed.includes('Teacher-confirmed outcome')&&completed.includes('Pass'));
  const unfinished=JSON.stringify(annotatedWorkDocument(criterionData,{...saved,answers:[auto,reviewed,pending]}));
  assert.ok(unfinished.includes('Pending teacher decision'));assert.ok(!unfinished.includes('Pass'));
});
