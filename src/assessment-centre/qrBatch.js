import {PDFDocument,StandardFonts,rgb} from 'pdf-lib';
import QRCode from 'qrcode';
import jsQR from 'jsqr';

export const QR_BATCH_LIMITS={candidates:60,pages:300,sourceBytes:30*1024*1024,batchBytes:80*1024*1024,scriptBytes:30*1024*1024};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ASSESSMENT_ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DIGEST=/^[0-9a-f]{64}$/;
const tidy = s => String(s||'').trim().replace(/\s+/g,' ');
const folded=s=>tidy(s).toLocaleLowerCase('en-GB');
const die=message=>{throw new Error(message);};
const exactBytes=bytes=>new Uint8Array(bytes);

export async function sha256Pdf(bytes){
  const buffer=await crypto.subtle.digest('SHA-256',exactBytes(bytes));
  return Array.from(new Uint8Array(buffer),x=>x.toString(16).padStart(2,'0')).join('');
}
export function parseRoster(text){
  const refs=String(text||'').split(/\r?\n/).map(tidy).filter(Boolean);
  if(!refs.length||refs.length>QR_BATCH_LIMITS.candidates)die('Enter 1 to '+QR_BATCH_LIMITS.candidates+' candidate references, one per line.');
  if(refs.some(ref=>ref.length>120))die('Candidate references must be 120 characters or fewer.');
  if(new Set(refs.map(folded)).size!==refs.length)die('Use a unique reference for each learner. Duplicate references cannot be safely assigned.');
  return refs;
}
export function makeManifest({assessmentId,paperHash,pageCount,refs,random=()=>crypto.randomUUID()}){
  const manifest={version:1,assessmentId,paperHash,pageCount,batchId:random(),candidates:refs.map(ref=>({id:random(),reference:tidy(ref)}))};
  return validateManifest(manifest,{assessmentId,paperHash});
}
export function validateManifest(raw,{assessmentId,paperHash}){
  if(!raw||raw.version!==1||!ASSESSMENT_ID.test(raw.assessmentId||'')||raw.assessmentId!==assessmentId)
    die('This roster manifest does not belong to the selected assessment.');
  if(!DIGEST.test(raw.paperHash||'')||raw.paperHash!==paperHash)
    die('This roster manifest was created for a different version of the question paper.');
  if(!UUID.test(raw.batchId||'')||!Number.isSafeInteger(raw.pageCount)||raw.pageCount<1||raw.pageCount>QR_BATCH_LIMITS.pages||
    !Array.isArray(raw.candidates)||!raw.candidates.length||raw.candidates.length>QR_BATCH_LIMITS.candidates||
    raw.candidates.length*raw.pageCount>QR_BATCH_LIMITS.pages)
    die('This roster manifest has invalid or excessive batch data.');
  const candidates=raw.candidates.map(c=>{
    if(!c||!UUID.test(c.id||'')||typeof c.reference!=='string'||!tidy(c.reference)||c.reference.length>120)
      die('A candidate in the roster manifest is invalid.');
    return {id:c.id.toLowerCase(),reference:tidy(c.reference)};
  });
  if(new Set(candidates.map(c=>c.id)).size!==candidates.length||new Set(candidates.map(c=>folded(c.reference))).size!==candidates.length)
    die('Duplicate references or identifiers in the roster manifest.');
  return {version:1,assessmentId,paperHash,pageCount:raw.pageCount,batchId:raw.batchId.toLowerCase(),candidates};
}
// Only opaque batch/candidate UUIDs and an ordinal appear in QR codes, never the
// roster reference, student name, account, access code or other personal data.
export function encodeBatchCode(manifest,candidate,page){
  return ['JDS1',manifest.batchId,candidate.id,page,manifest.pageCount].join('|');
}
export function parseBatchCode(code){
  const parts=String(code||'').split('|');
  if(parts.length!==5||parts[0]!=='JDS1'||!UUID.test(parts[1])||!UUID.test(parts[2])||!/^\d{1,3}$/.test(parts[3])||!/^\d{1,3}$/.test(parts[4]))return null;
  const page=Number(parts[3]),total=Number(parts[4]);
  if(page<1||total<1||page>total||total>QR_BATCH_LIMITS.pages)return null;
  return {batchId:parts[1].toLowerCase(),candidateId:parts[2].toLowerCase(),page,total};
}

export async function makePrintableBatch(sourceBytes,{assessmentId,roster,onProgress}){
  if(!sourceBytes?.length||sourceBytes.length>QR_BATCH_LIMITS.sourceBytes)die('Use an original PDF no larger than 30 MB.');
  const src=await PDFDocument.load(sourceBytes);
  const pages=src.getPages(),refs=parseRoster(roster);
  if(!pages.length||pages.length*refs.length>QR_BATCH_LIMITS.pages)die('The printed batch must have no more than 300 pages. Split the roster into smaller batches.');
  const manifest=makeManifest({assessmentId,paperHash:await sha256Pdf(sourceBytes),pageCount:pages.length,refs});
  const output=await PDFDocument.create(),font=await output.embedFont(StandardFonts.Helvetica);
  output.setTitle('JD Science coded assessment batch');
  const footer=96,qrSize=76;
  // Embed each original page as a Form XObject within its exact visible crop;
  // the new blank footer sits underneath it. No QR overlaps exam text or diagrams.
  const original=[];
  for(const p of pages){
    const crop=p.getCropBox();
    const rotation=(p.getRotation().angle+360)%360;
    if(rotation!==0||crop.width<180||crop.height<180||crop.width>1440||crop.height>1440)
      die('Use upright PDF pages with normal paper dimensions. Rotate pages in a PDF editor and save them upright before creating the batch.');
    const embedded=await output.embedPage(p,{left:crop.x,bottom:crop.y,right:crop.x+crop.width,top:crop.y+crop.height});
    original.push({embedded,width:crop.width,height:crop.height});
  }
  for(let c=0;c<manifest.candidates.length;c++){
    const candidate=manifest.candidates[c];
    for(let i=0;i<original.length;i++){
      const {embedded,width,height}=original[i],page=output.addPage([width,height+footer]);
      page.drawPage(embedded,{x:0,y:footer,width,height});
      const png=await QRCode.toDataURL(encodeBatchCode(manifest,candidate,i+1),{type:'image/png',width:400,margin:4,errorCorrectionLevel:'M'});
      page.drawImage(await output.embedPng(png),{x:width-qrSize-8,y:10,width:qrSize,height:qrSize});
      const textSize=width<300?8:10;
      page.drawText('JD SCIENCE | CANDIDATE '+String(c+1).padStart(2,'0'),{x:10,y:60,size:textSize,font,color:rgb(.08,.2,.24)});
      page.drawText('Code '+candidate.id.slice(0,8).toUpperCase(),{x:10,y:43,size:textSize,font});
      page.drawText('Page '+(i+1)+' of '+manifest.pageCount,{x:10,y:26,size:textSize,font});
      onProgress?.(c*original.length+i+1,manifest.candidates.length*manifest.pageCount);
    }
  }
  return {manifest,bytes:await output.save()};
}

function cropPixels(data,width,x,y,w,h){
  const crop=new Uint8ClampedArray(w*h*4);
  for(let row=0;row<h;row++){
    const from=((y+row)*width+x)*4;
    crop.set(data.subarray(from,from+w*4),row*w*4);
  }
  return crop;
}
// Search the four physical edges first, so QR decoding works with rotated
// scans and avoids confusing a QR printed inside the exam questions.
export function decodeQrPixels(data,width,height){
  const found=new Set();
  const decode=(pixels,w,h)=>{
    // Mask a decoded symbol and search the region once more. This detects two
    // printed candidate pages accidentally placed on a single scanned sheet.
    let copy=pixels;
    for(let attempt=0;attempt<3;attempt++){
      const hit=jsQR(copy,w,h,{inversionAttempts:'attemptBoth'});
      if(!hit)break;
      if(hit.data?.startsWith('JDS1|'))found.add(hit.data);
      if(found.size>1)break;
      if(copy===pixels)copy=new Uint8ClampedArray(copy);
      const corners=[hit.location.topLeftCorner,hit.location.topRightCorner,hit.location.bottomLeftCorner,hit.location.bottomRightCorner];
      const left=Math.max(0,Math.floor(Math.min(...corners.map(p=>p.x)))-8),right=Math.min(w,Math.ceil(Math.max(...corners.map(p=>p.x)))+8);
      const top=Math.max(0,Math.floor(Math.min(...corners.map(p=>p.y)))-8),bottom=Math.min(h,Math.ceil(Math.max(...corners.map(p=>p.y)))+8);
      for(let y=top;y<bottom;y++)copy.fill(255,(y*w+left)*4,(y*w+right)*4);
    }
  };
  const edgeW=Math.min(width,Math.max(1,Math.ceil(width*.22)));
  const edgeH=Math.min(height,Math.max(1,Math.ceil(height*.22)));
  for(const [x,y,w,h] of [[0,height-edgeH,width,edgeH],[0,0,width,edgeH],[width-edgeW,0,edgeW,height],[0,0,edgeW,height]]){
    decode(cropPixels(data,width,x,y,w,h),w,h);
  }
  if(!found.size)decode(data,width,height);
  return [...found];
}

export function analyseDecodedPages(manifest,decodedPages){
  const byId=new Map(manifest.candidates.map(candidate=>[candidate.id,{candidate,pages:new Map(),duplicate:new Set()}]));
  const held=[];
  for(const item of decodedPages){
    const codes=[...new Set(item.codes||[])];
    if(codes.length!==1){held.push({sourcePage:item.sourcePage,reason:codes.length?'Multiple QR codes on one scanned page':item.reason||'Unreadable or missing QR'});continue;}
    const decoded=parseBatchCode(codes[0]);
    if(!decoded||decoded.batchId!==manifest.batchId||decoded.total!==manifest.pageCount||!byId.has(decoded.candidateId)){
      held.push({sourcePage:item.sourcePage,reason:'QR belongs to another batch or is invalid'});continue;
    }
    const group=byId.get(decoded.candidateId);
    if(group.pages.has(decoded.page)){
      group.duplicate.add(decoded.page);
      held.push({sourcePage:group.pages.get(decoded.page),reason:'Duplicate page '+decoded.page+' for one candidate'});
      held.push({sourcePage:item.sourcePage,reason:'Duplicate page '+decoded.page+' for one candidate'});
    }else group.pages.set(decoded.page,item.sourcePage);
  }
  const groups=[...byId.values()].map(({candidate,pages,duplicate})=>{
    const missing=[],sourcePages=[];
    for(let n=1;n<=manifest.pageCount;n++)if(pages.has(n))sourcePages.push(pages.get(n));else missing.push(n);
    return {candidate,sourcePages,missing,duplicates:[...duplicate].sort((a,b)=>a-b),
      status:duplicate.size?'duplicate':missing.length?'missing':'complete'};
  });
  return {groups,held};
}

export async function readBatchPages(bytes,manifest,{getDocument,createCanvas,onProgress}){
  if(!bytes?.length||bytes.length>QR_BATCH_LIMITS.batchBytes)die('Choose a combined scan PDF no larger than 80 MB.');
  // PDF.js owns/transfers its buffer; keep the original bytes for splitting.
  const task=getDocument({data:exactBytes(bytes),isEvalSupported:false});
  try{
    const doc=await task.promise;
    if(!doc.numPages||doc.numPages>QR_BATCH_LIMITS.pages)die('The combined scan must contain no more than 300 pages.');
    const decoded=[];
    for(let i=1;i<=doc.numPages;i++){
      let p,canvas;
      try{
        p=await doc.getPage(i);
        const base=p.getViewport({scale:1});
        const scale=Math.min(2.5,2200/Math.max(base.width,base.height));
        const viewport=p.getViewport({scale});
        canvas=createCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height));
        const ctx=canvas.getContext('2d',{willReadFrequently:true});
        await p.render({canvas,canvasContext:ctx,viewport}).promise;
        const pixels=ctx.getImageData(0,0,canvas.width,canvas.height);
        decoded.push({sourcePage:i,codes:decodeQrPixels(pixels.data,pixels.width,pixels.height)});
      }catch{decoded.push({sourcePage:i,codes:[],reason:'Scanned page could not be rendered or decoded'});}
      finally{p?.cleanup();if(canvas){canvas.width=1;canvas.height=1;}}
      onProgress?.(i,doc.numPages);
    }
    return analyseDecodedPages(manifest,decoded);
  }finally{await task.destroy();}
}

export async function splitCompleteScript(doc,group,manifest){
  if(group.status!=='complete'||group.missing.length||group.duplicates.length||group.sourcePages.length!==manifest.pageCount||
    new Set(group.sourcePages).size!==manifest.pageCount||group.sourcePages.some(n=>!Number.isInteger(n)||n<1||n>doc.getPageCount()))
    die('This candidate has incomplete, duplicate or invalid scan pages. Nothing imported.');
  const out=await PDFDocument.create();
  for(const page of await out.copyPages(doc,group.sourcePages.map(n=>n-1)))out.addPage(page);
  const bytes=await out.save();
  if(bytes.length>QR_BATCH_LIMITS.scriptBytes)die('This individual script exceeds 30 MB. Compress the scan and try again.');
  return bytes;
}
