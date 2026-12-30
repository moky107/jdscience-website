// Verified raw-mark rows from awarding-body publications. No generative AI or
// percentage fallback for formal exam papers. Add records only after checking
// the series, qualification, exact component, tier and raw maximum in source.
// Compact data below stores the factual thresholds, not copyrighted tables.
const AQA18='https://filestore.aqa.org.uk/over/stat_pdf/AQA-GCSE-RF-GDE-BDY-JUN-2018.PDF';
const AQA25='https://www.aqa.org.uk/files/276a73e7-66d8-46aa-8497-59bdb6d8d5a4/ae1e25e87bcd136c90d5db0577ff92ffce552c7b.pdf';
const EDX20='https://qualifications.pearson.com/content/dam/pdf/Support/Grade-boundaries/GCSE/notional-component-grade-boundaries-november-2020-gcse-9-1.pdf';
const EDXA25='https://qualifications.pearson.com/content/dam/pdf/Support/Grade-boundaries/A-level/grade-boundaries-june-2025-notional-component-gce.pdf';
const BTEC25='https://qualifications.pearson.com/content/dam/pdf/Support/Grade-boundaries/BTEC-Nationals/btec-grade-boundaries-june-2025-l3-nationals.pdf';
const NCFE25='https://www.ncfe.org.uk/media/2f1fuut4/science-chief-examiner-report-core-a-and-b-autumn-2025.pdf';
const TLEVEL25='https://qualifications.pearson.com/content/dam/pdf/Support/Grade-boundaries/t-levels/t-level-grade-boundaries-summer-2025.pdf';
const gradeHF={Higher:['9','8','7','6','5','4','3','U'],Foundation:['5','4','3','2','1','U']};
const gradeGCE=['A*','A','B','C','D','E','U'],gradeBTEC=['Distinction','Merit','Pass','Near Pass','U'];
function record({board,qualification,subject,year,session,specification,component,tier='Not applicable',maximum,scope='component',grades,mins,source_url,source_label}){
  const id=[board,qualification,year,session,specification,component,tier].join('|');
  return {id,board,qualification,subject,year,session,specification,component,tier,maximum,scope,source_url,source_label,thresholds:grades.map((grade,i)=>({grade,min:mins[i]}))};
}
function scienceGCSE(board,year,session,source,label,subject,specification,rows){
  return rows.map(([component,tier,...mins])=>record({board,year,session,source_url:source,source_label:label,subject,specification,component,tier,qualification:'GCSE',maximum:100,grades:gradeHF[tier],mins:[...mins,0]}));
}
function gce(subject,specification,rows){return rows.map(([component,maximum,...mins])=>record({board:'Pearson Edexcel',qualification:'A-Level',subject,year:2025,session:'June',specification,component,maximum,source_url:EDXA25,source_label:'Pearson June 2025 GCE notional component grade boundaries',grades:gradeGCE,mins:[...mins,0]}))}
function btec(specification,component,maximum,mins){return record({board:'Pearson Edexcel',qualification:'BTEC',subject:'Applied Science',year:2025,session:'June',specification,component,maximum,scope:'unit',source_url:BTEC25,source_label:'Pearson June 2025 BTEC Level 3 Nationals external assessment grade boundaries',grades:gradeBTEC,mins:[...mins,0]})}
export const PUBLISHED_BOUNDARIES=Object.freeze([
 ...scienceGCSE('AQA',2018,'June',AQA18,'AQA June 2018 GCSE component grade boundaries','Biology','8461',[['1F','Foundation',60,53,39,26,13],['1H','Higher',64,56,48,40,32,25,18],['2F','Foundation',61,54,40,26,13],['2H','Higher',68,61,54,45,36,28,20]]),
 ...scienceGCSE('AQA',2018,'June',AQA18,'AQA June 2018 GCSE component grade boundaries','Chemistry','8462',[['1F','Foundation',63,54,39,25,11],['1H','Higher',74,64,54,44,34,25,16],['2F','Foundation',64,55,41,27,13],['2H','Higher',76,67,58,47,37,27,17]]),
 ...scienceGCSE('AQA',2018,'June',AQA18,'AQA June 2018 GCSE component grade boundaries','Physics','8463',[['1F','Foundation',64,56,41,27,13],['1H','Higher',69,61,54,45,36,27,18],['2F','Foundation',59,51,38,26,14],['2H','Higher',66,57,49,40,32,24,16]]),
 ...scienceGCSE('AQA',2025,'June',AQA25,'AQA June 2025 GCSE component grade boundaries','Biology','8461',[['1F','Foundation',72,63,45,28,11],['1H','Higher',72,65,59,49,40,31,26],['2F','Foundation',68,58,41,24,8],['2H','Higher',69,61,54,44,34,25,20]]),
 ...scienceGCSE('AQA',2025,'June',AQA25,'AQA June 2025 GCSE component grade boundaries','Chemistry','8462',[['1F','Foundation',66,55,40,26,12],['1H','Higher',74,65,56,43,30,18,12],['2F','Foundation',66,54,40,26,12],['2H','Higher',76,67,59,47,35,24,18]]),
 ...scienceGCSE('AQA',2025,'June',AQA25,'AQA June 2025 GCSE component grade boundaries','Physics','8463',[['1F','Foundation',72,66,48,30,12],['1H','Higher',80,74,69,59,50,41,36],['2F','Foundation',72,65,47,29,12],['2H','Higher',72,64,57,47,38,29,24]]),
 ...[['1F','Foundation',64,56,41,26,12],['1H','Higher',74,65,57,46,35,25,20],['2F','Foundation',62,52,39,26,13],['2H','Higher',73,63,53,41,30,19,13],['3F','Foundation',62,52,39,26,14],['3H','Higher',73,63,54,42,30,19,13]].map(([component,tier,...mins])=>record({board:'AQA',qualification:'GCSE',subject:'Mathematics',year:2025,session:'June',specification:'8300',component,tier,maximum:80,source_url:AQA25,source_label:'AQA June 2025 GCSE component grade boundaries',grades:gradeHF[tier],mins:[...mins,0]})),
 ...[['English Language','8700','1',80,59,54,49,44,40,36,26,17,8],['English Language','8700','2',80,60,55,51,46,41,37,27,17,8],['English Literature','8702','1',64,55,49,44,38,33,28,20,13,6],['English Literature','8702','2',96,81,72,64,54,44,34,25,17,9]].map(([subject,specification,component,maximum,...mins])=>record({board:'AQA',qualification:'GCSE',subject,year:2025,session:'June',specification,component,maximum,source_url:AQA25,source_label:'AQA June 2025 GCSE component grade boundaries',grades:['9','8','7','6','5','4','3','2','1','U'],mins:[...mins,0]})),
 ...scienceGCSE('Pearson Edexcel',2020,'November',EDX20,'Pearson November 2020 GCSE notional component grade boundaries','Physics','1PH0',[['1F','Foundation',56,41,29,17,5],['1H','Higher',77,67,57,43,30,17,10],['2F','Foundation',57,42,29,17,5],['2H','Higher',72,63,54,42,30,19,13]]),
 ...gce('Biology','9BN0',[['1',100,79,70,59,48,38,28],['2',100,72,64,56,48,40,32],['3',100,74,66,57,48,40,32]]),
 ...gce('Biology','9BI0',[['1',90,59,51,43,35,27,20],['2',90,73,63,54,45,36,28],['3',120,85,74,63,52,41,30]]),
 ...gce('Chemistry','9CH0',[['1',90,75,66,54,42,31,20],['2',90,70,59,49,39,29,19],['3',120,101,82,66,51,36,21]]),
 ...gce('Mathematics','9MA0',[['1',100,88,74,61,48,36,24],['2',100,83,67,55,44,33,22]]),
 ...gce('Business','9BS0',[['1',100,76,70,61,52,43,34],['2',100,75,69,59,50,41,32],['3',100,73,68,58,48,40,31]]),
 ...['B','C','P'].map(c=>btec('BTEC Nationals Applied Science 2016','31617H'+c,90,[54,37,21,10])),
 ...['B','C','P'].map(c=>btec('BTEC Nationals Applied Science 2016','31627H'+c,120,[70,48,27,13])),
 btec('BTEC Nationals Applied Science 2016','31619H',60,[39,28,18,9]),
 btec('BTEC Nationals Applied Science 2016','31629H',50,[34,25,17,9]),
 ...[['P003005',112,92,80,68,56,45,34],['P003007',112,92,80,68,56,45,34],['P003006',119,99,87,74,61,49,37],['P003008',119,99,87,74,61,49,37]].map(([component,maximum,...mins])=>record({board:'NCFE',qualification:'T-Level',subject:'Science',year:2025,session:'Autumn',specification:'603/6989/9',component,maximum,source_url:NCFE25,source_label:'NCFE Science Autumn 2025 chief examiner report, notional Core Paper boundaries',grades:gradeGCE,mins:[...mins,0]})),
 record({board:'Pearson Edexcel',qualification:'T-Level',subject:'Digital Production, Design and Development',year:2025,session:'Summer',specification:'Digital Production, Design and Development',component:'U-005019762',maximum:145,scope:'unit',source_url:TLEVEL25,source_label:'Pearson Summer 2025 T Level occupational specialism raw grade boundaries',grades:['Distinction','Merit','Pass','U'],mins:[102,72,44,0]})
]);
export const SOURCE_FINDER=Object.freeze({
 'AQA':'https://www.aqa.org.uk/exams-administration/results-days/grade-boundaries/archive',
 'Pearson Edexcel':'https://qualifications.pearson.com/en/support/support-topics/results-certification/grade-boundaries.html',
 'OCR':'https://www.ocr.org.uk/administration/grade-boundaries/',
 'WJEC / Eduqas':'https://www.wjec.co.uk/ed/home/administration/results-grade-boundaries-and-prs/grade-boundaries/',
 'NCFE':'https://www.ncfe.org.uk/qualification-search/'
});
export const SERIES=['January','February','March','May','June','Summer','October','November','December','Autumn'];
export const TIERS=['Not applicable','Foundation','Higher'];
const norm=s=>String(s??'').trim().toLowerCase().replace(/\s+/g,' ');
const normalCode=s=>String(s??'').toUpperCase().replace(/\s+/g,'').replace(/^PAPER/,'');
const eq=(a,b)=>norm(a)===norm(b);
const contextMatches=(r,a)=>eq(r.board,a.exam_board)&&eq(r.qualification,a.qualification)&&eq(r.subject,a.subject);
const sameMeta=(r,p)=>String(r.year)===String(p.year)&&eq(r.session,p.session)&&eq(r.specification,p.specification)&&normalCode(r.component)===normalCode(String(p.component||'').toUpperCase().startsWith(String(p.specification||'').toUpperCase()+'/')?String(p.component).slice(String(p.specification).length+1):p.component)&&eq(r.tier,p.tier);
export function gradeLookup(assessment,query={}){
 const rows=PUBLISHED_BOUNDARIES.filter(r=>contextMatches(r,assessment)&&sameMeta(r,query));
 const max=Number(assessment.total_marks);
 const options=rows.filter(r=>Number(r.maximum)===max);
 const row=options.length===1?options[0]:null;
 let reason=null;
 if(!row)reason=rows.length?'The published paper or unit has '+rows.map(r=>r.maximum).join(' / ')+' raw marks, but this assessment has '+(Number.isFinite(max)?max:'an unknown number of')+'. Altered or withdrawn questions cannot use an unchanged boundary table.':'No exact verified published row for this board, qualification, subject, series, specification, component and tier. Check the awarding body and enter a teacher-confirmed raw-mark scale, or leave ungraded.';
 return {row,matched:!!row,reason,source_url:rows[0]?.source_url||SOURCE_FINDER[assessment.exam_board]||null,source_label:rows[0]?.source_label||'Awarding-body boundary finder'};
}
// Suggest metadata from a known awarding-body cover, never a grade. The
// teacher still confirms the exact row. Missing/ambiguous cover data is not
// guessed. May papers normally belong to June; Pearson's cancelled summer
// 2020 papers were reused in the November series.
export function paperGradeHint(pages){
 const cover=String(Array.isArray(pages)?pages[0]||'':pages||'');
 const aqa=cover.match(/\b(\d{4})\/([12][HF])\b/i);
 const series=cover.match(/IB\/M\/(Jan|Jun|Nov)(\d{2})\b/i);
 if(aqa&&series){const session={jan:'January',jun:'June',nov:'November'}[series[1].toLowerCase()];return {board:'AQA',year:2000+Number(series[2]),session,specification:aqa[1],component:aqa[2].toUpperCase(),tier:aqa[2].toUpperCase().endsWith('H')?'Higher':'Foundation'};}
 if(/Pearson Edexcel/i.test(cover)){
   const ref=cover.match(/Paper Reference\s*([19][A-Z]{2}0)\/([123][HF]?)(?=\s|$)/i);
   const date=cover.match(/\b(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)?\s*\d{1,2}\s+(January|May|June|October|November)\s+(20\d{2})\b/i);
   if(ref&&date){const year=Number(date[2]),month=date[1].toLowerCase(),session=year===2020&&['may','june','october','november'].includes(month)?'November':month==='may'?'June':month==='october'?'November':date[1];
     const component=ref[2].toUpperCase();return {board:'Pearson Edexcel',year,session,specification:ref[1].toUpperCase(),component,tier:component.endsWith('H')?'Higher':component.endsWith('F')?'Foundation':'Not applicable'};}
 }
 return null;
}
export const blankGradePolicy=()=>({mode:'none',year:'',session:'June',specification:'',component:'',tier:'Not applicable',scope:'component',source_url:'',source_label:'',confirmed:false});
const short=s=>String(s??'').trim().slice(0,200);
function canonicalMeta(p,a){return {board:short(a.exam_board),qualification:short(a.qualification),subject:short(a.subject),year:p.year===''||p.year==null?null:Number(p.year),session:short(p.session),specification:short(p.specification),component:short(p.component),tier:short(p.tier)||'Not applicable',scope:short(p.scope)||'teacher'};}
const allowedHost=h=>['aqa.org.uk','pearson.com','ocr.org.uk','wjec.co.uk','eduqas.co.uk','ncfe.org.uk','ccea.org.uk','sqa.org.uk','cityandguilds.com','cambridgeinternational.org','ibo.org'].some(d=>h===d||h.endsWith('.'+d));
export function validGradeSourceUrl(value){
 try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&allowedHost(u.hostname.toLowerCase())?u.href:null;}catch{return null;}
}
export function parseRawGradeScale(text){
 const list=String(text??'').split(/[,\n]+/).map(s=>s.trim()).filter(Boolean);
 if(!list.length)return [];
 const rows=list.map(s=>{const m=s.match(/^(.{1,30}?)\s*[:=]\s*(\d+(?:\.\d+)?)$/);return m?{grade:m[1].trim(),min:Number(m[2])}:null;});
 return rows.some(x=>!x)?null:rows;
}
export const formatRawGradeScale=rows=>(rows||[]).map(x=>x.grade+': '+x.min).join(', ');
function validateThresholds(rows,maximum,qualification){
 if(!Array.isArray(rows)||rows.length<2||rows.length>24)throw Error('Enter at least two raw-mark grade boundaries (maximum 24).');
 const clean=rows.map(r=>({grade:String(r?.grade??'').trim(),min:typeof r?.min==='number'?r.min:NaN}));
 if(clean.some(r=>!r.grade||r.grade.length>30||!Number.isFinite(r.min)||r.min<0||r.min>maximum))throw Error('Grade thresholds must be raw marks between zero and the confirmed maximum.');
 const q=norm(qualification);
 const validLabel=g=>{const k=g.toLowerCase();
  if(q==='gcse'||q==='igcse')return /^(?:[1-9](?:-[1-9])?|u|unclassified)$/.test(k);
  if(q==='a-level'||q==='as-level')return /^(?:a\*|[a-e]|u|unclassified)$/.test(k);
  if(q==='btec'||q==='t-level')return /^(?:a\*|[a-e]|d\*|m|p|n|u|unclassified|(?:level [12] )?(?:distinction\*?|merit|pass|near pass)|l[12][dmp])$/.test(k);
  return true;
 };
 if(clean.some(r=>!validLabel(r.grade)))throw Error('Use grade labels appropriate for the selected qualification.');
 const sorted=clean.sort((a,b)=>b.min-a.min);
 if(new Set(sorted.map(r=>norm(r.grade))).size!==sorted.length||new Set(sorted.map(r=>r.min)).size!==sorted.length||sorted.at(-1)?.min!==0)throw Error('Use unique grades and thresholds, including the lowest outcome at 0 marks.');
 return sorted;
}
export function normaliseGradePolicy(input,assessment){
 if(input==null)return null; // preserve older records; no generic exam grade
 if(typeof input!=='object'||Array.isArray(input)||!['none','published','teacher'].includes(input.mode))throw Error('Choose how to determine grades.');
 const meta=canonicalMeta(input,assessment);
 const maximum=Number(assessment.total_marks);
 if(input.mode==='none'||assessment.type==='assignment')return {mode:'none',...meta,maximum:null,thresholds:[]};
 if(!Number.isFinite(maximum)||maximum<=0||maximum>30000)throw Error('Enter all question marks before setting grade boundaries.');
 if(input.confirmed!==true)throw Error('Confirm that the selected grade boundaries match this assessment.');
 if(input.mode==='published'){
   const found=gradeLookup(assessment,input);
   if(!found.row||input.catalog_id!==found.row.id)throw Error(found.reason||'The selected published row is not a verified match.');
   const row=found.row;
   return {mode:'published',catalog_id:row.id,confirmed:true,...row,thresholds:row.thresholds.map(x=>({...x}))};
 }
 if(Number(input.maximum)!==maximum)throw Error('Teacher-defined raw boundaries must match the exact total marks available.');
 const source=String(input.source_url??'').trim();
 const source_url=source?validGradeSourceUrl(source):null;
 if(source&&!source_url)throw Error('Use an HTTPS link from an official awarding-body website, or leave the link empty for your own mock estimate.');
 if(!short(input.source_label))throw Error('Record the reason or source for these teacher-defined boundaries.');
 if(meta.year!=null&&(!Number.isInteger(meta.year)||meta.year<2000||meta.year>2100))throw Error('Enter a valid examination year.');
 if(!['component','unit','qualification','teacher'].includes(meta.scope))throw Error('Select the type of grade evidence.');
 return {mode:'teacher',confirmed:true,...meta,maximum,source_url,source_label:short(input.source_label),thresholds:validateThresholds(input.thresholds,maximum,assessment.qualification)};
}
const unavailable=(reason,extra={})=>({status:'unavailable',label:'No verified grade',reason,source_url:null,source_label:null,maximum:null,scope:null,year:null,session:null,component:null,thresholds:[],...extra});
export function gradeBasis(assessment={}){
 if(assessment.type==='assignment')return {status:'not_applicable',label:'Not applicable',reason:'General assignments use qualitative assessment.',thresholds:[]};
 if(assessment.workflow==='markit')return {status:'teacher',label:'Teacher-confirmed assessment outcome',reason:'Not an official qualification award.',thresholds:[]};
 const p=assessment.grade_policy;
 if(!p){
   if(assessment.type==='exam')return unavailable('No confirmed year-specific grade boundary has been selected. Existing generic percentages are not a verified exam grade.');
   return {status:'teacher',label:'Teacher-defined estimate',reason:'Legacy class assessment percentage scale; not an awarding-body qualification grade.',thresholds:[]};
 }
 if(p.mode==='none'){
   const found=p.year&&p.specification&&p.component?gradeLookup(assessment,p):null;
   return unavailable(found&&!found.matched?found.reason:'No verified boundary scale has been selected. Marks and percentage can still be reported.',{source_url:found?.source_url||SOURCE_FINDER[assessment.exam_board]||null,source_label:found?.source_label||null,year:p.year,session:p.session,component:p.component});
 }
 if(p.mode==='published'){
   const m=gradeLookup(assessment,p);
   if(!m.row||p.catalog_id!==m.row.id||p.confirmed!==true)return unavailable(m.reason||'Published boundary metadata no longer matches this assessment.',{source_url:m.source_url,source_label:m.source_label,year:p.year,session:p.session,component:p.component});
   const r=m.row;
   return {status:'verified',label:r.scope==='unit'?'External unit / component grade':r.scope==='qualification'?'Qualification grade estimate':'Notional paper grade',reason:r.scope==='unit'?'This is the result for this external component, not the overall qualification.':'Awarding-body notional component thresholds are illustrative, not an official qualification grade.',source_url:r.source_url,source_label:r.source_label,maximum:r.maximum,scope:r.scope,year:r.year,session:r.session,component:r.component,thresholds:r.thresholds};
 }
 if(p.mode==='teacher'){
  try{
   if(p.confirmed!==true||!contextMatches(p,assessment)||Number(p.maximum)!==Number(assessment.total_marks))throw Error('The assessment details or available marks no longer match the teacher-confirmed scale.');
   const thresholds=validateThresholds(p.thresholds,Number(p.maximum),assessment.qualification);
   return {status:'teacher',label:'Teacher-defined grade estimate',reason:'Confirmed by the teacher. Not an independently verified awarding-body or qualification grade.',source_url:p.source_url?validGradeSourceUrl(p.source_url):null,source_label:p.source_label,maximum:p.maximum,scope:p.scope,year:p.year,session:p.session,component:p.component,thresholds};
  }catch(e){return unavailable(e.message);}
 }
 return unavailable('Invalid or unrecognised grade policy.');
}
export function assessmentBoundaries(assessment,defaultBoundaries){
 if(assessment.workflow==='markit')return assessment.grade_boundaries||[];
 if(!assessment.grade_policy&&assessment.type!=='exam'&&assessment.type!=='assignment')return Array.isArray(assessment.grade_boundaries)&&assessment.grade_boundaries.length?assessment.grade_boundaries:defaultBoundaries(assessment.qualification||'');
 const basis=gradeBasis(assessment);
 if(!['verified','teacher'].includes(basis.status)||!basis.maximum)return [];
 return basis.thresholds.map(b=>({grade:b.grade,min:b.min/basis.maximum*100}));
}
export function gradeForSubmission(assessment,submission,defaultBoundaries,gradeFor){
 if(assessment.workflow==='markit')return submission.grade??null;
 if(submission.status==='in_progress'||submission.total_mark==null||submission.flagged_count>0||['pending','processing','failed'].includes(submission.auto_mark_status))return null;
 const maximum=Number(assessment.total_marks),mark=Number(submission.total_mark);
 if(!Number.isFinite(maximum)||maximum<=0||!Number.isFinite(mark)||mark<0||mark>maximum)return null;
 const basis=gradeBasis(assessment);
 if(['verified','teacher'].includes(basis.status)&&basis.maximum===maximum&&basis.thresholds?.length)
   return [...basis.thresholds].sort((a,b)=>b.min-a.min).find(b=>mark>=b.min)?.grade??null;
 return gradeFor(mark/maximum*100,assessmentBoundaries(assessment,defaultBoundaries));
}
