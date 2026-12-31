import {PDFDocument,degrees} from 'pdf-lib';
import {candidateIdentity} from './candidateIdentity.js';

// Camera pages never leave the device until the teacher explicitly saves the script.
export const MAX_SCRIPT_BYTES=30*1024*1024;
export const MAX_SCAN_PAGES=40;
export const SCRIPT_ACCEPT='.pdf,.png,.jpg,.jpeg,.webp,.heic,.heif';
export const PHOTO_ACCEPT='image/*';

export function appendScriptFiles(existing,files,maxScripts){
  if(existing.length+files.length>maxScripts)throw Error('Your plan allows '+maxScripts+' script(s) in this job. Remove a script or start another job.');
  const fingerprints=new Set(existing.map(r=>fileFingerprint(r.file)));
  return [...existing,...files.map(file=>{
    if(!file||!file.size||file.size>MAX_SCRIPT_BYTES||!/\.(pdf|png|jpe?g|webp)$/i.test(file.name))throw Error('Choose a PDF or photo up to 30 MB.');
    const key=fileFingerprint(file);
    if(fingerprints.has(key))throw Error('This file has already been added.');
    fingerprints.add(key);
    return {file,student_name:''};
  })];
}
const fileFingerprint=file=>[file.name,file.size,file.lastModified].join(':');

export async function imageToJpeg(file,quarterTurns=0){
  if(!file?.size||file.size>MAX_SCRIPT_BYTES)throw Error('Choose a photo up to 30 MB.');
  const url=URL.createObjectURL(file);
  try{
    const img=new Image();
    await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(Error('This photo could not be opened. Try a JPEG or PNG image.'));img.src=url;});
    const w=img.naturalWidth,h=img.naturalHeight;
    if(!w||!h)throw Error('This photo is empty.');
    // Keep the colour and all handwritten content; never crop automatically.
    const scale=Math.min(1,3200/Math.max(w,h)),width=Math.max(1,Math.round(w*scale)),height=Math.max(1,Math.round(h*scale));
    const rotated=quarterTurns%2!==0;
    const canvas=document.createElement('canvas');
    canvas.width=rotated?height:width;canvas.height=rotated?width:height;
    const ctx=canvas.getContext('2d');
    if(!ctx)throw Error('Image processing is not available on this device.');
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(quarterTurns*Math.PI/2);
    ctx.drawImage(img,-width/2,-height/2,width,height);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.94));
    if(!blob?.size)throw Error('Could not prepare the photo.');
    return blob;
  }finally{URL.revokeObjectURL(url)}
}
export async function normaliseUpload(file){
  if(!/\.(heic|heif)$/i.test(file.name))return file;
  return new File([await imageToJpeg(file)],file.name.replace(/\.(heic|heif)$/i,'.jpg'),{type:'image/jpeg',lastModified:file.lastModified});
}
export const captureFile=(blob,name='photo')=>new File([blob],name+'-'+crypto.randomUUID()+'.jpg',{type:'image/jpeg'});

export async function scanPdf(pages){
  if(!pages.length||pages.length>MAX_SCAN_PAGES)throw Error('Add between 1 and '+MAX_SCAN_PAGES+' pages.');
  const pdf=await PDFDocument.create();
  const loaded=new Map();
  for(const {blob,pdfBytes,pdfIndex,rotation=0} of pages){
    if(pdfBytes){
      let source=loaded.get(pdfBytes);
      if(!source){source=await PDFDocument.load(pdfBytes);loaded.set(pdfBytes,source);}
      const [page]=await pdf.copyPages(source,[pdfIndex]);
      if(rotation)page.setRotation(degrees((page.getRotation().angle+90*rotation)%360));
      pdf.addPage(page);continue;
    }
    const image=await pdf.embedJpg(await blob.arrayBuffer());
    // Use a page with the exact aspect ratio. This preserves drawings and handwritten margins.
    const scale=842/Math.max(image.width,image.height),w=image.width*scale,h=image.height*scale;
    const page=pdf.addPage([w,h]);
    page.drawImage(image,{x:0,y:0,width:w,height:h});
  }
  const bytes=await pdf.save();
  if(bytes.length>MAX_SCRIPT_BYTES)throw Error('The scan exceeds 30 MB. Remove oversized pages or capture them again.');
  return new File([bytes],'scan-'+crypto.randomUUID()+'.pdf',{type:'application/pdf'});
}

// A draft groups consecutive pages only. A teacher must confirm the boundaries;
// no unknown/illegible candidate is silently assigned as a new identity.
export function suggestedPageStarts(pages,observations){
  const rows=new Map((observations||[]).map(row=>[row.page,row]));
  const result=[];
  let prior=null,startIndex=0;
  const same=(a,b)=>a&&b&&a.toLowerCase()===b.toLowerCase();
  for(let i=0;i<pages.length;i++){
    const observation=rows.get(i+1),identity=candidateIdentity(observation||{});
    const ref=identity.candidate_reference||'';
    const sameId=same(prior?.candidate_id,identity.candidate_id),sameName=same(prior?.candidate_name,identity.candidate_name);
    const changedId=!!prior?.candidate_id&&!!identity.candidate_id&&!sameId;
    const changedName=!!prior?.candidate_name&&!!identity.candidate_name&&!sameName;
    const legacyChanged=!!ref&&!!prior?.candidate_reference&&!identity.candidate_name&&!identity.candidate_id&&!prior.candidate_name&&!prior.candidate_id&&!same(ref,prior.candidate_reference);
    // An ID-only continuation of the same learner is NOT a new script. A
    // conflicting explicit identity always requires a teacher to check it.
    const changed=changedId||changedName||legacyChanged;
    const start=i===0||observation?.starts_script===true||changed;
    const uncertain=!observation||observation.starts_script==null||(start&&!ref)||(sameId&&changedName);
    if(start){prior=identity;startIndex=i;}
    else if(prior&&!changed&&(sameId||sameName)){
      prior=candidateIdentity({candidate_name:prior.candidate_name||identity.candidate_name,candidate_id:prior.candidate_id||identity.candidate_id,candidate_reference:prior.candidate_reference});
      result[startIndex].ref=prior.candidate_reference||result[startIndex].ref;
    }
    result.push({...pages[i],start,ref:start?ref:'',observation:observation?.note||'',uncertain});
  }
  return result;
}
export function splitConfirmedPages(pages,maxScripts){
  const groups=[],refs=new Set();
  if(!pages.length||!pages[0].start)throw Error('Mark the first page as the start of a script.');
  for(const page of pages){
    if(page.start){
      const ref=String(page.ref||'').trim();
      if(!ref||ref.length>120||refs.has(ref.toLowerCase()))throw Error('Enter a unique learner name or ID at each script start.');
      refs.add(ref.toLowerCase());groups.push({ref,pages:[]});
    }
    groups.at(-1).pages.push(page);
  }
  if(groups.length>maxScripts)throw Error('The grouped scripts exceed your account allowance.');
  return groups;
}


export async function combinedPdfPages(file){
  if(!file?.size||file.size>MAX_SCRIPT_BYTES)throw Error('Choose a readable PDF up to 30 MB.');
  const pdfBytes=new Uint8Array(await file.arrayBuffer());
  const pdf=await import('pdfjs-dist/build/pdf.mjs');
  pdf.GlobalWorkerOptions.workerSrc=(await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  // PDF.js may transfer its input to a worker; retain a separate copy for exact-page splitting.
  const task=pdf.getDocument({data:pdfBytes.slice(),isEvalSupported:false});
  try{
    const doc=await task.promise;
    if(doc.numPages<1||doc.numPages>MAX_SCAN_PAGES)throw Error('Select a PDF collection of up to '+MAX_SCAN_PAGES+' pages.');
    const pages=[];
    for(let i=0;i<doc.numPages;i++){
      const page=await doc.getPage(i+1),base=page.getViewport({scale:1}),viewport=page.getViewport({scale:Math.min(1,900/Math.max(base.width,base.height))});
      const canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
      await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.9));
      if(!blob?.size)throw Error('A PDF page could not be previewed.');
      pages.push({id:crypto.randomUUID(),blob,pdfBytes,pdfIndex:i,rotation:0});
      page.cleanup();
    }
    return pages;
  }finally{await task.destroy();}
}
