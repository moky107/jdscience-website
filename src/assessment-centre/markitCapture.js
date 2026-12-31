import {PDFDocument} from 'pdf-lib';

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
  for(const {blob} of pages){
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
