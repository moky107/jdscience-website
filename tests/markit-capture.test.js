import test from 'node:test';
import assert from 'node:assert/strict';
import {appendScriptFiles,MAX_SCRIPT_BYTES,MAX_SCAN_PAGES,scanPdf} from '../src/assessment-centre/markitCapture.js';
const fixture=(name,size=100,time=1)=>({name,size,lastModified:time});
test('capture and upload append without overwriting earlier references or bypassing quota',()=>{
  const first={file:fixture('a.pdf'),student_name:'001'};
  const after=appendScriptFiles([first],[fixture('b.jpg')],2);
  assert.equal(after[0],first);assert.equal(after[1].student_name,'');
  assert.throws(()=>appendScriptFiles([first],[fixture('b.jpg')],1),/plan allows/);
  assert.throws(()=>appendScriptFiles([first],[fixture('a.pdf')],2),/already/);
  assert.throws(()=>appendScriptFiles([],[fixture('a.exe')],1),/PDF or photo/);
  assert.throws(()=>appendScriptFiles([],[fixture('a.jpg',MAX_SCRIPT_BYTES+1)],1),/30 MB/);
});
test('scan cannot create empty documents or exceed the page cap',async()=>{
  await assert.rejects(scanPdf([]),/between 1 and/);
  await assert.rejects(scanPdf(Array(MAX_SCAN_PAGES+1).fill({})),/between 1 and/);
});
import {suggestedPageStarts,splitConfirmedPages} from '../src/assessment-centre/markitCapture.js';
test('candidate ID changes create suggested boundaries; repeated ID is a continuation; teacher must resolve unknown starts',()=>{
  const pages=[1,2,3,4,5].map(id=>({id}));
  const draft=suggestedPageStarts(pages,[
    {page:1,candidate_ref:'001',starts_script:true},
    {page:2,candidate_ref:'001',starts_script:false},
    {page:3,candidate_ref:'002',starts_script:null},
    {page:4,candidate_ref:null,starts_script:false},
    {page:5,candidate_ref:null,starts_script:true},
  ]);
  assert.deepEqual(draft.map(p=>p.start),[true,false,true,false,true]);
  assert.throws(()=>splitConfirmedPages(draft,3),/unique learner/);
  draft[4].ref='003';
  const groups=splitConfirmedPages(draft,3);
  assert.deepEqual(groups.map(g=>[g.ref,g.pages.map(p=>p.id)]),[['001',[1,2]],['002',[3,4]],['003',[5]]]);
  assert.throws(()=>splitConfirmedPages(draft,1),/allowance/);
  draft[4].ref='001';assert.throws(()=>splitConfirmedPages(draft,3),/unique learner/);
});

test('name plus ID and later ID-only continuation remain one script, while different IDs separate',()=>{
 const pages=Array.from({length:5},(_,i)=>({id:String(i)}));
 const draft=suggestedPageStarts(pages,[
   {page:1,candidate_name:'Synthetic Name One',candidate_id:'001',starts_script:true},
   {page:2,candidate_id:'001',starts_script:false},
   {page:3,candidate_id:'002',starts_script:true},
   {page:4,candidate_name:'Synthetic Name Two',candidate_id:'002',starts_script:false},
   {page:5,candidate_name:'Synthetic Name Two',starts_script:false},
 ]);
 assert.deepEqual(draft.map(p=>p.start),[true,false,true,false,false]);
 const groups=splitConfirmedPages(draft,3);
 assert.deepEqual(groups.map(g=>g.ref),['Synthetic Name One (001)','Synthetic Name Two (002)']);
 assert.deepEqual(groups.map(g=>g.pages.length),[2,3]);
});
