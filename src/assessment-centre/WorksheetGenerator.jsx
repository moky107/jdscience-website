import React, { useRef, useState } from 'react';
import { Copy, Download, Wand2, Printer } from 'lucide-react';
import { call } from './api.js';
import { Notice } from './AssessmentCentre.jsx';
import { QUALIFICATIONS, EXAM_BOARDS } from './marking.js';
import { readPaper } from './readPaper.js';
import { worksheetFilename, worksheetLines, worksheetPdf } from './worksheetOutput.js';

async function sourceFile(file) {
  if(file.size>30*1024*1024)throw Error('Choose a file under 30 MB.');
  const name=file.name.toLowerCase();
  const dataUrl=()=>new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(Error('Unable to read this file.'));reader.readAsDataURL(file);});
  if(/\.(png|jpe?g|webp)$/.test(name)||(/\.pdf$/.test(name)&&file.size<=2_000_000)) {
    if(file.size>2_000_000)throw Error('Choose an image under 2 MB.');
    // Preserve the MIME type even when the operating system supplies an empty file.type.
    const mime=name.endsWith('.pdf')?'application/pdf':name.endsWith('.png')?'image/png':name.endsWith('.webp')?'image/webp':'image/jpeg';
    return {attachment:String(await dataUrl()).replace(/^data:[^;]*;/,'data:'+mime+';')};
  }
  let material;
  if(/\.(pdf|docx)$/.test(name))material=await readPaper(file);
  else if(/\.pptx$/.test(name)){
    const {unzipSync,strFromU8}=await import('fflate');
    let total=0;
    const slides=unzipSync(new Uint8Array(await file.arrayBuffer()),{filter:f=>{
      if(!/^ppt\/slides\/slide\d+\.xml$/.test(f.name))return false;
      total+=f.originalSize;if(total>16_000_000)throw Error('PowerPoint text is too large.');return true;
    }});
    material=Object.keys(slides).sort((a,b)=>Number(a.match(/slide(\d+)/)[1])-Number(b.match(/slide(\d+)/)[1])).map((key,i)=>{
      const xml=new DOMParser().parseFromString(strFromU8(slides[key]),'application/xml');
      return 'Slide '+(i+1)+'\n'+Array.from(xml.getElementsByTagNameNS('*','t'),n=>n.textContent).join('\n');
    }).join('\n\n');
  } else if(/\.(txt|md|vtt|srt)$/.test(name))material=await file.text();
  else throw Error('Use PDF, DOCX, PPTX, text, transcript or an image.');
  if(!material?.trim())throw Error('No readable text found. Upload a smaller PDF or paste the transcript.');
  if(material.length>120000)throw Error('The file contains too much text. Select the relevant pages or slides.');
  return {material};
}
const xmlEscape=s=>String(s).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[ch])).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,'');
async function download(result, answers) {
  const {zipSync,strToU8}=await import('fflate');
  const paragraphs=worksheetLines(result,answers).flatMap(s=>s.split('\n')).map((line,i)=>'<w:p>'+(!i?'<w:pPr><w:spacing w:after="200"/></w:pPr>':'')+'<w:r>'+(!i?'<w:rPr><w:b/><w:sz w:val="32"/></w:rPr>':'')+'<w:t xml:space="preserve">'+xmlEscape(line)+'</w:t></w:r></w:p>').join('');
  const doc='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+paragraphs+'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1000" w:right="1000" w:bottom="1000" w:left="1000"/></w:sectPr></w:body></w:document>';
  const bytes=zipSync({
    '[Content_Types].xml':strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
    '_rels/.rels':strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
    'word/document.xml':strToU8(doc)
  });
  const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'}));
  const a=document.createElement('a');a.href=url;a.download=worksheetFilename(result,answers,'docx');a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);
}

export default function WorksheetGenerator(){
  const [file,setFile]=useState(null),[transcript,setTranscript]=useState(''),[video,setVideo]=useState(''),[subject,setSubject]=useState(''),[topic,setTopic]=useState(''),[qualification,setQualification]=useState(''),[board,setBoard]=useState(''),[count,setCount]=useState(10);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[result,setResult]=useState(null),[showAnswers,setShowAnswers]=useState(false),[status,setStatus]=useState(''),[exporting,setExporting]=useState(false);
  const fileInput=useRef(null);
  async function generate(){
    setError('');setStatus('');setBusy(true);
    try {
      const uploaded=file?await sourceFile(file):{};
      const material=[uploaded.material,transcript.trim()].filter(Boolean).join('\n\n');
      if(material.length>120000)throw Error('The source is too long. Select the relevant section.');
      const out=await call('generate-worksheet',{method:'POST',teacher:true,body:{subject,topic,qualification,exam_board:board,count:Number(count),video:video.trim(),material,attachment:uploaded.attachment}});
      setResult(out);setShowAnswers(false);
    }catch(e){setError(e.message)}finally{setBusy(false);}
  }
  async function copy(answers){try{await navigator.clipboard.writeText(worksheetLines(result,answers).join('\n'));setStatus(answers?'Mark scheme copied.':'Worksheet copied.');}catch{setStatus('Clipboard unavailable. Use the download button instead.');}}
  async function save(answers){try{await download(result,answers);}catch(e){setError('The Word download failed. '+e.message);}}
  async function pdf(answers, print=false){
    let win;
    try{
      setError('');setExporting(true);
      if(print){
        win=window.open('','_blank');
        if(!win)throw Error('Allow pop-ups or download the PDF instead.');
        win.document.body.textContent='Preparing print…';
      }
      const {default:pdfMake}=await import('pdfmake/build/pdfmake');
      const base=window.location.origin+'/fonts/worksheet/DejaVuSans';
      pdfMake.addFonts({Worksheet:{normal:base+'.ttf',bold:base+'-Bold.ttf'}});
      const doc=pdfMake.createPdf(worksheetPdf(result,answers));
      if(print)await doc.print(win);
      else await doc.download(worksheetFilename(result,answers,'pdf'));
    }catch(e){win?.close();setError(e.message||'Unable to prepare the PDF.');}
    finally{setExporting(false);}
  }
  const source=Boolean(file||transcript.trim()||video.trim());
  const validCount=Number.isInteger(Number(count))&&Number(count)>=3&&Number(count)<=20;
  const ready=validCount&&(source||Boolean(subject.trim()&&topic.trim()&&qualification));
  const options=<>
    <div className="acc-grid3">
      <label>Qualification<select value={qualification} onChange={e=>setQualification(e.target.value)}><option value="">{source?'Infer from material':'Choose qualification'}</option>{QUALIFICATIONS.map(q=><option key={q}>{q}</option>)}</select></label>
      <label>Exam board<select value={board} onChange={e=>setBoard(e.target.value)}><option value="">{source?'Not specified':'Any suitable UK board'}</option>{EXAM_BOARDS.map(b=><option key={b}>{b}</option>)}</select></label>
      <label>Number of questions<input type="number" min={3} max={20} value={count} onChange={e=>setCount(e.target.value)}/></label>
    </div>
    <div className="acc-grid2">
      <label>Subject{!source?' *':''}<input maxLength={120} value={subject} onChange={e=>setSubject(e.target.value)} placeholder="e.g. Chemistry"/></label>
      <label>Topic{!source?' *':''}<input maxLength={300} value={topic} onChange={e=>setTopic(e.target.value)} placeholder="e.g. Rates of reaction"/></label>
    </div>
  </>;
  return <>
    <section className="acc-card">
      <h2>Generate a worksheet</h2>
      <div className="acc-grid2">
        <label>Upload teaching material<input ref={fileInput} type="file" accept=".pdf,.docx,.pptx,.txt,.md,.vtt,.srt,.png,.jpg,.jpeg,.webp" onChange={e=>setFile(e.target.files?.[0]||null)}/></label>
        <label>Public YouTube video link<input type="url" value={video} onChange={e=>setVideo(e.target.value)} placeholder="https://www.youtube.com/watch?v=…"/></label>
      </div>
      {file&&<button type="button" onClick={()=>{setFile(null);fileInput.current.value='';}}>Remove file</button>}
      <label>Teaching notes or transcript<textarea rows={5} maxLength={120000} value={transcript} onChange={e=>setTranscript(e.target.value)} placeholder="Paste the material or video transcript"/></label>
      {source?<details><summary>Optional: customise level, topic and question count</summary>{options}</details>:<div>
        <h3>No material? Generate from the UK curriculum</h3>
        {options}
      </div>}
      <button className="primary" type="button" disabled={busy||!ready} onClick={generate}><Wand2 size={17}/>{busy?'Generating worksheet and mark scheme…':'Generate worksheet'}</button>
      <Notice tone="error">{error}</Notice>
    </section>
    {result&&<section className="acc-card">
      <h2>{result.title}</h2>
      <p>{result.questions.length} questions · {result.total_marks} marks</p>
      {result.source_summary&&<p className="acc-muted">{result.source_summary}</p>}
      {result.sources.length>0&&<details><summary>Source references</summary><ul>{result.sources.map(url=><li key={url}><a href={url} target="_blank" rel="noreferrer">{url}</a></li>)}</ul></details>}
      <div className="acc-actions">
        <button type="button" className="primary" onClick={()=>save(false)}><Download size={16}/>Download worksheet (Word)</button>
        <button type="button" onClick={()=>copy(false)}><Copy size={16}/>Copy worksheet</button>
        <button type="button" onClick={()=>save(true)}><Download size={16}/>Download mark scheme (Word)</button>
        <button type="button" onClick={()=>copy(true)}><Copy size={16}/>Copy mark scheme</button>
        <button type="button" disabled={exporting} onClick={()=>pdf(false)}><Download size={16}/>Download worksheet (PDF)</button>
        <button type="button" disabled={exporting} onClick={()=>pdf(true)}><Download size={16}/>Download mark scheme (PDF)</button>
        <button type="button" disabled={exporting} onClick={()=>pdf(false,true)}><Printer size={16}/>Print worksheet</button>
        <button type="button" disabled={exporting} onClick={()=>pdf(true,true)}><Printer size={16}/>Print mark scheme</button>
      </div>
      <div aria-live="polite">{status}</div>
      <button type="button" onClick={()=>setShowAnswers(v=>!v)}>{showAnswers?'Show worksheet':'Preview mark scheme'}</button>
      <ol>{result.questions.map((q,i)=><li key={i} style={{whiteSpace:'pre-wrap',marginBlock:'1rem'}}>{showAnswers?q.answer:q.question} <strong>[{q.marks}]</strong></li>)}</ol>
    </section>}
  </>;
}
