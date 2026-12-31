import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import pdfMake from 'pdfmake';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
import {createCanvas} from '@napi-rs/canvas';
import {pack} from '../src/assessment-centre/response.js';
import {individualResultsDocument,compactResultsDocument,classResultsDocument,resultSnapshot,answerResult,resultsFilename} from '../src/assessment-centre/resultsPdf.js';

const font=fileURLToPath(new URL('../public/fonts/worksheet/DejaVuSans.ttf',import.meta.url));
const bold=fileURLToPath(new URL('../public/fonts/worksheet/DejaVuSans-Bold.ttf',import.meta.url));
pdfMake.addFonts({Results:{normal:font,bold,italics:font,bolditalics:bold}});
const q1={id:'q1',question_number:'1(a)',prompt:'Explain the meaning of concentration in µmol dm⁻³.',question_type:'short',marks_available:2,expected_answer:'SECRET MARK SCHEME'};
const q2={id:'q2',question_number:'2(b)',prompt:'Draw and label a sample graph.',question_type:'extended',marks_available:3,expected_answer:'SECRET KEY'};
const data={assessment:{id:'private-assessment-uuid',access_code:'PRIVATE-CODE',title:'GCSE Chemistry – Rates of reaction / Unit α',type:'exam',subject:'Chemistry',qualification:'GCSE',exam_board:'AQA',total_marks:5},questions:[q1,q2]};
const mark1={id:'a1',question_id:'q1',student_answer:'Chloë wrote α and β, 2 µmol dm⁻³.',suggested_mark:2,final_mark:null,flag_status:'green',teacher_reviewed:false,ai_reasoning:'AI_MARK_V1:'+JSON.stringify({confidence:'high',reason:'PRIVATE MODEL RATIONALE',evidence:'Correct calculation',feedback:'You correctly used the concentration unit.',strength:'You correctly used the concentration unit.',improvement:null,next_step:null,topic:'concentration'})};
const mark2={id:'a2',question_id:'q2',student_answer:pack('Graph increases over time.',[{p:2,d:[0,0,1000,1000]}]),suggested_mark:2,final_mark:2,flag_status:'amber',teacher_reviewed:true,teacher_note:'Label the y-axis precisely; practise using units.'};
const final={id:'private-submission-uuid',student_name:'Chloë Müller',status:'submitted',submitted_at:'2026-12-30T09:00:00Z',total_mark:4,percentage:80,grade:'9',flagged_count:0,answers:[mark1,mark2],access_token_hash:'SECRET TOKEN',work_key:'PRIVATE STORAGE KEY'};
const pending={...final,id:'pending-id',student_name:'Niamh Test',work_key:'assessments/scans/PRIVATE STORAGE KEY',percentage:null,total_mark:null,grade:null,flagged_count:1,answers:[mark1,{...mark2,student_answer:'',teacher_reviewed:false,final_mark:null,suggested_mark:null}]};
const provisional={...final,id:'provisional-id',student_name:'Provisional Learner',flagged_count:1,answers:[mark1,{...mark2,teacher_reviewed:false,final_mark:null,flag_status:'amber'}]};
const inProgress={...final,id:'pending-online',student_name:'Unsubmitted Learner',status:'in_progress',answers:[{...mark1,student_answer:'PRIVATE UNSUBMITTED RESPONSE'}],percentage:null,total_mark:null,grade:null};

async function render(doc,{checkBounds=true}={}){
  const buffer=await pdfMake.createPdf(doc).getBuffer(),pdf=getDocument({data:new Uint8Array(buffer),isEvalSupported:false});
  const texts=[];
  try{
    const d=await pdf.promise;
    for(let i=1;i<=d.numPages;i++){
      const p=await d.getPage(i),v=p.getViewport({scale:1});
      assert.ok(Math.abs(v.width-595.28)<1&&Math.abs(v.height-841.89)<1,'A4 portrait page');
      const content=await p.getTextContent(),labels=content.items.filter(x=>x.str?.trim());
      texts.push(labels.map(x=>x.str).join(' '));
      if(checkBounds)for(const x of labels){
        assert.ok(x.transform[4]>=-1&&x.transform[4]+x.width<=v.width+2,'Horizontal overflow: '+x.str.slice(0,70));
        assert.ok(x.transform[5]>=0&&x.transform[5]<=v.height+1,'Vertical overflow: '+x.str.slice(0,70));
      }
      if(i===1||i===d.numPages){
        const canvas=createCanvas(Math.ceil(v.width),Math.ceil(v.height)),context=canvas.getContext('2d');
        await p.render({canvas,canvasContext:context,viewport:v}).promise;
        assert.ok(canvas.toBuffer('image/png').length>1000,'PDF renders to visible A4 page');
      }
    }
    return {pages:d.numPages,text:texts.join('\n'),texts};
  }finally{await pdf.destroy();}
}

test('result snapshot does not conflate pending or provisional with final zero or grade',()=>{
  assert.deepEqual(answerResult(q2,{...mark2,teacher_reviewed:false,final_mark:null,suggested_mark:null}),{maximum:3,mark:null,confirmed:false,status:'Teacher review required'});
  assert.equal(answerResult(q2,{...mark2,teacher_reviewed:true,final_mark:0}).mark,0);
  assert.equal(resultSnapshot(data,final).grade,'9');
  assert.equal(resultSnapshot(data,pending).grade,'Pending');
  assert.equal(resultSnapshot(data,pending).marks,'2 / 5 (provisional)');
  assert.equal(resultSnapshot(data,pending).percentage,'40% (provisional)');
  assert.equal(resultSnapshot(data,provisional).provisional,true);
  assert.equal(resultSnapshot(data,provisional).grade,'Pending');
  assert.equal(resultSnapshot(data,inProgress).submitted,false);
  assert.equal(resultSnapshot(data,{...final,auto_mark_status:'failed'}).grade,'Pending');
  assert.equal(resultSnapshot(data,{...pending,total_mark:3,percentage:60,grade:'4'}).marks,'2 / 5 (provisional)','Recompute from actual marked responses rather than stale totals');
  assert.equal(resultSnapshot(data,{...pending,total_mark:3,percentage:60,grade:'4'}).grade,'Pending');
});
test('individual PDF renders Unicode, real responses, per-question status, confirmed feedback and comments without private credentials or key',async()=>{
  const doc=individualResultsDocument(data,final,{generatedAt:'2026-12-30T10:00:00Z'});
  const definition=JSON.stringify(doc);
  for(const secret of ['SECRET TOKEN','PRIVATE STORAGE KEY','PRIVATE-CODE','private-assessment-uuid','private-submission-uuid','SECRET MARK SCHEME','PRIVATE MODEL RATIONALE','@JDpaper1:'])assert.ok(!definition.includes(secret),secret);
  const pdf=await render(doc);
  for(const text of ['Chloë Müller','GCSE Chemistry','80%','Question 1(a)','Question 2(b)','2 / 2','2 / 3','Teacher confirmed','concentration unit','Label the y-axis precisely','µmol dm⁻³','Drawing on source page 2','Feedback'])assert.ok(pdf.text.replace(/μ/g,'µ').includes(text),text);
  assert.ok(pdf.text.includes('Page 1 of'));
  assert.match(resultsFilename(data,final),/Chloe_Muller_results\.pdf$/);
});
test('pending individual PDF identifies the absent transcript and withholds grade, no provisional conclusions',async()=>{
  const pdf=await render(individualResultsDocument(data,pending));
  assert.ok(pdf.text.includes('2 / 5 (provisional)'));
  assert.ok(pdf.text.includes('Teacher review required'));
  assert.ok(pdf.text.includes('No transcription available.'));
  assert.ok(pdf.text.includes('not a reproduction of the original scanned paper'));
  assert.ok(pdf.text.includes('awaiting review'));
  assert.ok(!pdf.text.includes('PRIVATE STORAGE KEY'));
  const provisionalPdf=await render(individualResultsDocument(data,provisional));
  assert.ok(provisionalPdf.text.includes('provisional'));
  assert.ok(provisionalPdf.text.includes('final grade is withheld'));
  const notSubmitted=JSON.stringify(individualResultsDocument(data,inProgress));
  assert.ok(!notSubmitted.includes('PRIVATE UNSUBMITTED RESPONSE'));
});
test('class PDF paginates and repeats column headings; confirmed-only average excludes pending',async()=>{
  const longName='A very long synthetic learner reference returning across the report table without overflowing 1234567890';
  const records=Array.from({length:95},(_,i)=>({...final,id:'synthetic'+i,student_name:longName+' '+(i+1)}));
  records.push(pending,provisional,inProgress);
  const pdf=await render(classResultsDocument({...data,submissions:records}));
  assert.ok(pdf.pages>2);
  assert.ok(pdf.texts.slice(1).every(page=>page.includes('Learner')&&page.includes('Review status')));
  for(const t of ['Confirmed class average: 80%','Niamh Test','Provisional Learner','Unsubmitted Learner','Not submitted','Pending / 5','Provisional'])assert.ok(pdf.text.includes(t),t);
  assert.match(resultsFilename(data),/class_results\.pdf$/);
});
test('long learner responses and notes split across A4 pages without horizontal overflow',async()=>{
  const lengthy={...final,answers:[{...mark1,student_answer:('Synthetic explanation – μmol dm⁻³ and Greek α β. '.repeat(350))+'x'.repeat(1200)},{...mark2,teacher_note:'LongWord'.repeat(300)}]};
  const pdf=await render(individualResultsDocument(data,lengthy));
  assert.ok(pdf.pages>2);
  assert.ok(pdf.text.includes('Question 2(b)'));
});
test('general assignment PDF distinguishes released and saved draft feedback; no fabricated marks',async()=>{
  const assignment={assessment:{...data.assessment,title:'Science assignment',type:'assignment'},questions:[],submissions:[]};
  const learner={student_name:'Synthetic learner',status:'submitted',submitted_at:final.submitted_at,released_feedback:'Released feedback: good work.',feedback_draft:'Draft feedback: explain the analysis.'};
  const pdf=await render(individualResultsDocument(assignment,learner));
  assert.ok(pdf.text.includes('qualitative feedback rather than numerical grades'));
  assert.ok(pdf.text.includes('Released learner feedback'));
  assert.ok(pdf.text.includes('Private saved draft feedback (not released)'));
  const all=await render(classResultsDocument({...assignment,submissions:[learner]}));
  assert.ok(all.text.includes('Feedback released'));
  assert.ok(!all.text.includes('Confirmed class average'));
});

test('Markit criterion mode shows teacher-confirmed outcome without percentage; provisional estimate is explicitly separate',async()=>{
  const criterion={...data,assessment:{...data.assessment,workflow:'markit',markit_metadata:{grade_mode:'criteria'}}};
  const outcome={...final,percentage:null,grade:'Merit criterion achieved',work_key:'assessments/scans/synthetic',answers:[{...mark1,teacher_reviewed:true,final_mark:2},mark2]};
  const snap=resultSnapshot(criterion,outcome);
  assert.equal(snap.final,true);assert.equal(snap.percentage,'Not applicable');assert.equal(snap.grade,'Merit criterion achieved');
  const pdf=await render(individualResultsDocument(criterion,outcome));
  assert.ok(pdf.text.includes('Merit criterion achieved'));assert.ok(pdf.text.includes('Not applicable'));assert.ok(pdf.text.includes('Teacher-confirmed assessment outcome'));
  const classPdf=await render(classResultsDocument({...criterion,submissions:[outcome]}));
  assert.ok(classPdf.text.includes('Confirmed class average: Not applicable'));
  const marking={...data,assessment:{...data.assessment,workflow:'markit',markit_metadata:{grade_mode:'marks'}}};
  const pending={...outcome,percentage:null,total_mark:null,grade:null,flagged_count:1,markit_draft:{status:'provisional',total:4,percentage:80,grade:'Draft grade 9'},answers:[mark1,{...mark2,teacher_reviewed:false,final_mark:null}]};
  const draft=resultSnapshot(marking,pending);assert.equal(draft.final,false);assert.equal(draft.grade,'Pending');assert.equal(draft.draftGrade,'Draft grade 9');
  const draftPdf=await render(individualResultsDocument(marking,pending));
  assert.ok(draftPdf.text.includes('AI draft estimate only'));assert.ok(draftPdf.text.includes('Draft grade 9 (not final)'));
});


test('compact PDF shows only concise per-question correction and reflects a teacher change',async()=>{
 const question={id:'q',question_number:'1',question_type:'mcq',marks_available:1,prompt:'Process in mitochondria?',expected_answer:'Correct answer: aerobic respiration.'};
 const marked={...final,total_mark:0,percentage:0,grade:'U',answers:[{question_id:'q',student_answer:'photosynthesis',suggested_mark:0,flag_status:'red',teacher_reviewed:false}]};
 const fixture={...data,assessment:{...data.assessment,total_marks:1},questions:[question]};
 const wrong=await render(compactResultsDocument(fixture,marked));
 assert.ok(wrong.text.includes('Incorrect. Correct answer: aerobic respiration.'));
 assert.ok(!wrong.text.includes('Next step:'));
 const revised={...marked,total_mark:1,percentage:100,grade:'9',answers:[{...marked.answers[0],teacher_reviewed:true,final_mark:1}]};
 const corrected=await render(compactResultsDocument(fixture,revised));
 assert.ok(corrected.text.includes('Correct'));
 assert.ok(!corrected.text.includes('Incorrect. Correct answer'));
});
