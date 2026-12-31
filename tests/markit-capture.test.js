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
