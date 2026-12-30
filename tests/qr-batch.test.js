import test from 'node:test';
import assert from 'node:assert/strict';
import {PDFDocument,StandardFonts,rgb,degrees} from 'pdf-lib';
import {createCanvas} from '@napi-rs/canvas';
import QRCode from 'qrcode';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
import {makePrintableBatch,parseRoster,parseBatchCode,encodeBatchCode,makeManifest,validateManifest,sha256Pdf,analyseDecodedPages,readBatchPages,splitCompleteScript,QR_BATCH_LIMITS} from '../src/assessment-centre/qrBatch.js';
const assessmentId='c079d056-667d-422e-a24c-6cca6a944486',otherId='e3ebd8a0-befe-47ec-958e-4c0041e9bcaf';
const original=await PDFDocument.create(),font=await original.embedFont(StandardFonts.Helvetica);
for(let i=1;i<=2;i++){
  const page=original.addPage([595,842]);
  page.drawText('Question '+i+' original exam content',{x:30,y:760,size:20,font});
  page.drawRectangle({x:30,y:20,width:530,height:65,borderColor:rgb(.1,.2,.2),borderWidth:2});
}
const bytes=await original.save();
const print=await makePrintableBatch(bytes,{assessmentId,roster:'Synthetic Candidate A\nSynthetic Candidate B'});
const {manifest}=print;
const [a,b]=manifest.candidates;
const qr=(candidate,number)=>encodeBatchCode(manifest,candidate,number);
const decoded=(...codes)=>codes.map((code,index)=>({sourcePage:index+1,codes:Array.isArray(code)?code:code?[code]:[]}));
const render={getDocument,createCanvas};

test('candidate references stay in local manifest, never in QR payload; wrong assessment or altered paper rejected',async()=>{
  const code=qr(a,1);
  assert.ok(!code.includes(a.reference));assert.ok(!code.includes(manifest.assessmentId));
  assert.deepEqual(parseBatchCode(code),{batchId:manifest.batchId,candidateId:a.id,page:1,total:2});
  assert.throws(()=>parseRoster('A\na'),/unique/);
  assert.throws(()=>validateManifest(manifest,{assessmentId:otherId,paperHash:manifest.paperHash}),/assessment/);
  assert.throws(()=>validateManifest(manifest,{assessmentId,paperHash:'0'.repeat(64)}),/different version/);
  assert.equal(manifest.paperHash,await sha256Pdf(bytes));
  const bad={...manifest,candidates:[a,a]};
  assert.throws(()=>validateManifest(bad,{assessmentId,paperHash:manifest.paperHash}),/Duplicate/);
});
test('mixed QR labels group in original candidate page order; complete groups only',()=>{
  const result=analyseDecodedPages(manifest,decoded(qr(b,2),qr(a,2),qr(b,1),qr(a,1)));
  assert.deepEqual(result.groups.map(g=>[g.status,g.sourcePages]),[['complete',[4,2]],['complete',[3,1]]]);
  assert.equal(result.held.length,0);
});
test('duplicate, foreign, ambiguous and unreadable pages stay held; missing candidates never pass',()=>{
  const foreign=makeManifest({assessmentId:otherId,paperHash:manifest.paperHash,pageCount:2,refs:['Other']});
  const result=analyseDecodedPages(manifest,decoded(qr(a,1),qr(a,1),qr(b,1),encodeBatchCode(foreign,foreign.candidates[0],2),null,[qr(b,2),qr(a,2)]));
  assert.equal(result.groups[0].status,'duplicate');
  assert.deepEqual(result.groups[0].duplicates,[1]);
  assert.deepEqual(result.groups[0].missing,[2]);
  assert.equal(result.groups[1].status,'missing');
  assert.deepEqual(result.groups[1].missing,[2]);
  assert.ok(result.held.some(x=>/another batch/.test(x.reason)));
  assert.ok(result.held.some(x=>/Unreadable/.test(x.reason)));
  assert.ok(result.held.some(x=>/Multiple QR/.test(x.reason)));
  assert.equal(result.groups.filter(g=>g.status==='complete').length,0);
});
test('actual printable PDF QR codes decode after shuffle; original content preserved and splits re-sort pages',async()=>{
  const printable=await PDFDocument.load(print.bytes);
  assert.equal(printable.getPageCount(),4);
  assert.equal(printable.getPages()[0].getWidth(),595);
  assert.ok(printable.getPages()[0].getHeight()>842,'QR footer is outside original content');
  const combined=await PDFDocument.create();
  for(const page of await combined.copyPages(printable,[3,1,2,0]))combined.addPage(page);
  const combinedBytes=await combined.save();
  const mapping=await readBatchPages(combinedBytes,manifest,render);
  assert.deepEqual(mapping.groups.map(g=>[g.status,g.sourcePages]),[['complete',[4,2]],['complete',[3,1]]]);
  const split=await splitCompleteScript(combined,mapping.groups[0],manifest);
  const out=await PDFDocument.load(split);assert.equal(out.getPageCount(),2);
  const decodedAgain=await readBatchPages(split,manifest,render);
  assert.deepEqual(decodedAgain.groups[0].sourcePages,[1,2]);
  assert.equal(decodedAgain.groups[1].status,'missing');
  const pdf=getDocument({data:new Uint8Array(split),isEvalSupported:false});
  try{
    const doc=await pdf.promise;
    for(let i=1;i<=2;i++){
      const page=await doc.getPage(i),text=(await page.getTextContent()).items.map(x=>x.str).join(' ');
      assert.ok(text.includes('Question '+i+' original exam content'));
      assert.ok(text.includes('Page '+i+' of 2'));
      assert.ok(!text.includes(a.reference));
    }
  }finally{await pdf.destroy();}
  await assert.rejects(()=>splitCompleteScript(combined,{...mapping.groups[0],status:'missing',missing:[2]},manifest),/incomplete/);
});
test('rendered rotated scan still reads QR; unreadable and duplicate pages held',async()=>{
  const printed=await PDFDocument.load(print.bytes),combined=await PDFDocument.create();
  const copied=await combined.copyPages(printed,[0,0,2,3]);
  copied[2].setRotation(degrees(90));
  for(const p of copied)combined.addPage(p);
  combined.addPage([595,842]); // no QR
  const mapped=await readBatchPages(await combined.save(),manifest,render);
  assert.equal(mapped.groups[0].status,'duplicate');
  assert.equal(mapped.groups[1].status,'complete');
  assert.deepEqual(mapped.groups[1].sourcePages,[3,4]);
  assert.ok(mapped.held.find(p=>p.sourcePage===5&&/Unreadable/.test(p.reason)));
});
test('page count exceeds safe limit or rotated source cannot generate printable roster',async()=>{
  assert.throws(()=>parseRoster(Array.from({length:QR_BATCH_LIMITS.candidates+1},(_,i)=>'Candidate '+i).join('\n')),/60/);
  const rotated=await PDFDocument.load(bytes);rotated.getPages()[0].setRotation(degrees(90));
  const rotatedBytes=await rotated.save();await assert.rejects(()=>makePrintableBatch(rotatedBytes,{assessmentId,roster:'A'}),/upright/);
});

test('two genuine candidate QR symbols on a single scan page are held as ambiguous',async()=>{
  const doc=await PDFDocument.create(),page=doc.addPage([595,842]);
  for(const [x,code] of [[40,qr(a,1)],[455,qr(b,1)]]){
    const png=await QRCode.toDataURL(code,{width:400,margin:4,errorCorrectionLevel:'M'});
    page.drawImage(await doc.embedPng(png),{x,y:10,width:100,height:100});
  }
  const grouped=await readBatchPages(await doc.save(),manifest,render);
  assert.equal(grouped.groups.filter(g=>g.status==='complete').length,0);
  assert.match(grouped.held[0].reason,/Multiple QR/);
});
