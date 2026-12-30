// Use the site's existing, curated official specification links for exact matches.
// This does not fetch user-provided URLs. No redirects are followed.
import { AQA_SCIENCE_RESOURCES } from '../../src/aqaScienceResources.js';
import { AQA_ALEVEL_CHEMISTRY_RESOURCES } from '../../src/aqaAlevelChemistryResources.js';
import { AQA_GCSE_MATHS_RESOURCES } from '../../src/aqaGcseMathsResources.js';
import { EDEXCEL_SCIENCE_MATHS_RESOURCES } from '../../src/edexcelScienceMathsResources.js';
import { OCR_SCIENCE_MATHS_RESOURCES } from '../../src/ocrScienceMathsResources.js';
import { NCFE_TLEVEL_RESOURCES } from '../../src/ncfeTLevelResources.js';

const rows=[...AQA_SCIENCE_RESOURCES,...AQA_ALEVEL_CHEMISTRY_RESOURCES,...AQA_GCSE_MATHS_RESOURCES,
  ...EDEXCEL_SCIENCE_MATHS_RESOURCES,...OCR_SCIENCE_MATHS_RESOURCES,...NCFE_TLEVEL_RESOURCES];
const hosts=new Set(['filestore.aqa.org.uk','www.aqa.org.uk','qualifications.pearson.com','www.ocr.org.uk','www.ncfe.org.uk']);
const normal=s=>String(s||'').trim().toLowerCase().replace(/[^a-z0-9]/g,'');
const subjectKey=s=>normal(s)==='mathematics'?'maths':normal(s);
const boardKey=s=>['edexcel','pearson','pearsonedexcel'].includes(normal(s))?'pearsonedexcel':normal(s);
const displayBoard=s=>boardKey(s)==='pearsonedexcel'?'Pearson Edexcel':s;
const qualificationMatches=(wanted,row)=>{
  const q=normal(wanted),level=normal(row.level),title=row.title.toLowerCase();
  if(q==='gcse'&&level==='gcseigcse')return /\bgcse\b/i.test(title)&&! /international|igcse/i.test(title);
  if(q==='aslevel'&&level==='alevel')return /\bas and a.level\b/i.test(title);
  return level===q;
};
function safePdf(value){
  try {
    const u=new URL(value);
    return u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&hosts.has(u.hostname)&&/\.pdf$/i.test(u.pathname)?u.href:null;
  }catch{return null;}
}
export function findOfficialSpecification({qualification,subject,board}) {
  const candidates=rows.filter(row=>row.resource_category==='Specifications'&&row.series_label==='Specification'&&
    /\bspecification\b/i.test(row.title)&&! /withdrawn|archived|expired/i.test(row.title)&&qualificationMatches(qualification,row)&&subjectKey(subject)===subjectKey(row.subject)&&
    (!board||boardKey(board)===boardKey(row.exam_board))).map(row=>({
      title:row.title,board:displayBoard(row.exam_board),url:safePdf(row.file_url_override)
    })).filter(row=>row.url);
  const unique=[...new Map(candidates.map(row=>[row.url,row])).values()];
  // Avoid silently choosing between different syllabus variants from the same board.
  if(board)return unique.length===1?unique[0]:null;
  for(const preferred of ['AQA','Pearson Edexcel','OCR','NCFE']){
    const matches=unique.filter(row=>row.board===preferred);
    if(matches.length===1)return matches[0];
  }
  return unique.length===1?unique[0]:null;
}
export async function downloadOfficialSpecification(reference,request=fetch) {
  if(!reference||!safePdf(reference.url))return null;
  try{
    const response=await request(reference.url,{redirect:'error',signal:AbortSignal.timeout(6000),headers:{Accept:'application/pdf'}});
    if(!response.ok||!/^application\/pdf(?:;|$)/i.test(response.headers.get('content-type')||''))return null;
    const maximum=5*1024*1024,declared=Number(response.headers.get('content-length'));
    if(declared>maximum||!response.body)return null;
    const reader=response.body.getReader(),chunks=[];let size=0;
    try{
      while(true){const {done,value}=await reader.read();if(done)break;
        size+=value.length;
        if(size>maximum){await reader.cancel();return null;}chunks.push(Buffer.from(value));
      }
    }finally{reader.releaseLock();}
    const bytes=Buffer.concat(chunks,size);
    if(bytes.subarray(0,5).toString()!=='%PDF-')return null;
    return {type:'input_file',filename:'official-specification.pdf',file_data:'data:application/pdf;base64,'+bytes.toString('base64')};
  }catch{return null;}
}
