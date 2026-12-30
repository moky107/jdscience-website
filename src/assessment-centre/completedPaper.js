// Build a private completed script from the original PDF and authorised saved
// responses. Normalised coordinates use the same top-left origin as PaperWriter.
// Preserve original pages as PDF objects; only the learner's ink is rasterised.
import {PDFDocument,degrees,PageSizes} from 'pdf-lib';
import {unpack} from './response.js';

const validRect=a=>a&&Number.isInteger(a.page)&&[a.x,a.y,a.w,a.h].every(Number.isFinite)&&a.x>=0&&a.y>=0&&a.w>0&&a.h>0&&a.x+a.w<=1.001&&a.y+a.h<=1.001;
const renderablePage=(p,n)=>Number.isInteger(p)&&p>=1&&p<=n;
export function completedPaperPlan(questions,answers,pageCount){
  const pages=Array.from({length:pageCount},()=>[]),extra=[];
  for(const q of questions){
    const label='Q'+q.question_number,{text,items}=unpack(answers[q.id]);
    const place=(p,item)=>{if(renderablePage(p,pageCount))pages[p-1].push({...item,label});else extra.push({...item,label,reason:'No valid paper position'});};
    if(text.trim()){
      if(validRect(q.area))place(q.area.page,{kind:'text',text,x:q.area.x,y:q.area.y,w:q.area.w,h:q.area.h});
      else extra.push({label,kind:'text',text,reason:'Answer entered outside the original paper'});
    }
    for(const a of items){
      if(a.d){
        if(a.s)extra.push({label,kind:'drawing',points:a.d,reason:'Separate drawing response'});
        else place(a.p,{kind:'drawing',points:a.d});
      }else if(a.t.trim()){
        // PaperWriter's free text boxes occupy 31% of page width.
        place(a.p,{kind:'text',text:a.t,x:a.x/1000,y:a.y/1000,w:Math.min(.31,1-a.x/1000),h:1-a.y/1000});
      }
    }
  }
  return {pages,extra};
}
// Match a top-left canvas to the visible crop box, including rotated pages.
export function overlayPlacement(page){
  const {x,y,width,height}=page.getCropBox(),angle=((page.getRotation().angle%360)+360)%360;
  if(angle===90)return {x:x+width,y,width:height,height:width,angle};
  if(angle===180)return {x:x+width,y:y+height,width,height,angle};
  if(angle===270)return {x,y:y+height,width:height,height:width,angle};
  return {x,y,width,height,angle:0};
}
export function wrapCanvasText(ctx,value,width){
  const lines=[];
  for(const paragraph of String(value).replace(/\r\n?/g,'\n').split('\n')){
    let line='';
    for(const token of paragraph.match(/\s+|\S+/gu)||[]){
      if(ctx.measureText(line+token).width<=width){line+=token;continue;}
      if(line.trim()){lines.push(line.trimEnd());line='';}
      if(!token.trim())continue;
      for(const ch of Array.from(token)){
        if(line&&ctx.measureText(line+ch).width>width){lines.push(line);line='';}
        line+=ch;
      }
    }
    lines.push(line);
  }
  return lines;
}
function canvasFor(w,h){
  const c=document.createElement('canvas');c.width=w;c.height=h;
  const ctx=c.getContext('2d');if(!ctx)throw Error('Unable to create the PDF response layer.');
  return {c,ctx};
}
const png=c=>new Promise((resolve,reject)=>c.toBlob(async b=>{
  try{if(!b)throw Error('Unable to create the PDF response layer.');resolve(new Uint8Array(await b.arrayBuffer()));}catch(e){reject(e);}
},'image/png'));
function stroke(ctx,points,x,y,w,h){
  ctx.beginPath();ctx.strokeStyle='#0047b3';ctx.lineWidth=Math.max(1.5,w*.002);ctx.lineCap='round';ctx.lineJoin='round';
  for(let i=0;i<points.length;i+=2){const px=x+points[i]*w/1000,py=y+points[i+1]*h/1000;if(i===0)ctx.moveTo(px,py);else ctx.lineTo(px,py);}
  ctx.stroke();
}
function drawAnswer(ctx,item,w,h){
  if(item.kind==='drawing'){stroke(ctx,item.points,0,0,w,h);return null;}
  const size=w*.02,leading=size*1.2,padding=3;
  ctx.font=size+'px sans-serif';ctx.textBaseline='top';ctx.fillStyle='#0047b3';
  const lines=wrapCanvasText(ctx,item.text,Math.max(1,w*item.w-padding*2));
  const count=Math.max(0,Math.floor((h*item.h-padding*2)/leading));
  lines.slice(0,count).forEach((line,i)=>ctx.fillText(line,w*item.x+padding,h*item.y+padding+i*leading));
  // Never silently truncate a response that does not fit the source answer space.
  return lines.length>count?{...item,text:lines.slice(count).join('\n'),reason:'Continuation of response on original paper'}:null;
}

async function appendExtra(pdf,extra){
  if(!extra.length)return;
  const [pw,ph]=PageSizes.A4,w=1200,h=Math.round(w*ph/pw),margin=65,lineHeight=34;
  let current,ctx,y;
  async function finish(){
    if(!current)return;
    const page=pdf.addPage([pw,ph]),image=await pdf.embedPng(await png(current));
    page.drawImage(image,{x:0,y:0,width:pw,height:ph});current.width=1;current=null;
  }
  async function next(){
    await finish();({c:current,ctx}=canvasFor(w,h));y=margin;
    ctx.fillStyle='#15383d';ctx.font='bold 34px sans-serif';ctx.textBaseline='top';ctx.fillText('Additional saved responses',margin,y);y+=55;
    ctx.font='23px sans-serif';ctx.fillText('Answers without verified paper space or requiring continuation.',margin,y);y+=55;
  }
  await next();
  for(const item of extra){
    if(y+120>h-margin)await next();
    ctx.font='bold 26px sans-serif';ctx.fillStyle='#15383d';
    const title=item.label+' — '+item.reason;
    for(const line of wrapCanvasText(ctx,title,w-margin*2)){if(y+lineHeight>h-margin)await next();ctx.font='bold 26px sans-serif';ctx.fillText(line,margin,y);y+=lineHeight;}
    if(item.kind==='drawing'){
      if(y+420>h-margin)await next();
      stroke(ctx,item.points,margin,y,w-margin*2,380);y+=420;
    }else{
      ctx.font='26px sans-serif';const lines=wrapCanvasText(ctx,item.text,w-margin*2);
      for(const line of lines){if(y+lineHeight>h-margin)await next();ctx.font='26px sans-serif';ctx.fillStyle='#0047b3';ctx.fillText(line,margin,y);y+=lineHeight;}
    }
    y+=28;
  }
  await finish();
}
export async function buildCompletedPaper(bytes,questions,answers){
  const pdf=await PDFDocument.load(bytes),pages=pdf.getPages();
  if(!pages.length||pages.length>500)throw Error('The original PDF has an unsupported number of pages.');
  const plan=completedPaperPlan(questions,answers,pages.length);
  for(let i=0;i<pages.length;i++){
    if(!plan.pages[i].length)continue;
    const p=pages[i],placement=overlayPlacement(p);
    const w=Math.round(1600*Math.min(1,placement.width/placement.height*2)),h=Math.round(w*placement.height/placement.width);
    if(w<1||h<1||w*h>12_000_000)throw Error('This PDF page has unsupported dimensions.');
    const {c,ctx}=canvasFor(w,h);
    for(const item of plan.pages[i]){const continuation=drawAnswer(ctx,item,w,h);if(continuation)plan.extra.push(continuation);}
    const image=await pdf.embedPng(await png(c));c.width=1;
    const {angle,...box}=placement;
    p.drawImage(image,{...box,rotate:degrees(angle)});
  }
  await appendExtra(pdf,plan.extra);
  return {bytes:await pdf.save(),additionalResponses:plan.extra.length};
}
export async function downloadCompletedPaper(url,questions,answers){
  const response=await fetch(url,{cache:'no-store',credentials:'same-origin'});
  if(!response.ok)throw Error('Unable to retrieve the original PDF. Reopen the paper and try again.');
  const result=await buildCompletedPaper(await response.arrayBuffer(),questions,answers);
  const href=URL.createObjectURL(new Blob([result.bytes],{type:'application/pdf'}));
  try{const a=document.createElement('a');a.href=href;a.download='completed-exam-paper.pdf';a.click();}
  finally{setTimeout(()=>URL.revokeObjectURL(href),60000);}
  return result.additionalResponses;
}
