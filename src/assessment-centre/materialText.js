import {readPaper} from './readPaper.js';

export async function materialText(file){
  if(!file||file.size>20000000)throw Error('Choose a teaching file up to 20 MB.');
  const ext=file.name.split('.').pop().toLowerCase();
  let text;
  if(['txt','md'].includes(ext))text=await file.text();
  else if(ext==='pptx'){
    const {unzipSync,strFromU8}=await import('fflate');
    let total=0;
    const slides=unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:f=>{
      if(!/^ppt\/slides\/slide\d+\.xml$/.test(f.name))return false;
      total+=f.originalSize;
      if(total>10000000||f.originalSize>1000000)throw Error('The presentation is too large to extract safely.');
      return true;
    }});
    const names=Object.keys(slides).sort((a,b)=>Number(a.match(/slide(\d+)/)[1])-Number(b.match(/slide(\d+)/)[1]));
    if(names.length>150)throw Error('Use a shorter presentation (up to 150 slides).');
    text=names.map((name,i)=>{
      const xml=new DOMParser().parseFromString(strFromU8(slides[name]),'application/xml');
      const paragraphs=Array.from(xml.getElementsByTagNameNS('*','p'),p=>Array.from(p.getElementsByTagNameNS('*','t'),t=>t.textContent).join('')).filter(Boolean);
      return 'Slide '+(i+1)+'\n'+paragraphs.join('\n');
    }).join('\n\n');
  }else if(['docx','pdf'].includes(ext))text=await readPaper(file);
  else throw Error('Use PPTX, DOCX, a text PDF, TXT or Markdown. Convert older PowerPoint files to PPTX.');
  if(!text||text.trim().length<40)throw Error('Not enough readable text. Paste the lesson notes instead.');
  if(text.length>75000)throw Error('The extracted text is too long. Split the teaching material into smaller topics.');
  return text;
}
