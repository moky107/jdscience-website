import React, { useEffect, useState } from 'react';
import { detectParts,detectPaperParts,questionSourceRanges,sourceRangeFor } from './questionParts.js';
import QuestionSource,{useSourcePdf} from './QuestionSource.jsx';
import WordPaper from './WordPaper.jsx';
import { readPaper } from './readPaper.js';
import {paperGradeHint} from './gradeBoundaries.js';
import { call } from './api.js';

export default function PartImport({ file, schemeFile, savedScheme, paper, id, onApply, onPending, onExtract }) {
  const [status, setStatus] = useState('');
  const [source, setSource] = useState('');
  const [rows, setRows] = useState([]);
  const [reading, setReading] = useState(false);
  const [previewFile,setPreviewFile]=useState(null),[selected,setSelected]=useState(0);
  const visual=useSourcePdf(previewFile&&/\.pdf$/i.test(previewFile.name)?previewFile:null,rows);
  function preview(text) {
    const found = detectParts(Array.isArray(text)?text.join('\n\f\n'):text);
    if(Array.isArray(text)){const ranges=questionSourceRanges(text,found);for(const q of found){const range=ranges[q.question_number.toLowerCase()];if(range)q.area={source_pages:range};}}
    setSelected(0);
    setRows(found);
    onPending(found.length > 0);
    setStatus(found.length ? 'Review detected parts.' :
      'No numbered parts detected.');
  }
  const uploadedPdf=!!file&&/\.pdf$/i.test(file.name);
  useEffect(() => {
    let stale = false;
    setRows([]); setSource(''); setStatus(''); setPreviewFile(uploadedPdf?null:file||null); onPending(false);
    setReading(!!file);
    if (file) {
      onPending(true);
      if(uploadedPdf){
        (async()=>{
          try{
            const pages=await readPaper(file,{withPages:true});
            let schemePages=null,schemeIssue=false;
            if(schemeFile)try{const text=await readPaper(schemeFile,{withPages:true});schemePages=Array.isArray(text)?text:[text];if(!schemePages.some(p=>String(p).trim()))schemeIssue=true;}catch{schemeIssue=true;}
            const detected=detectPaperParts(pages,schemePages);detected.gradeHint=paperGradeHint(pages);
            if(schemeIssue){detected.uncertain=true;detected.issues.push('The uploaded mark scheme could not be read for cross-checking. Review the question labels and marks.');}
            if(!stale){onExtract(detected);setStatus('');}
          }catch{
            if(!stale)onExtract({rows:[],declaredTotal:null,uncertain:true,issues:['The question paper could not be read automatically. Enter the labelled parts and total from the original paper.']});
          }finally{if(!stale){setReading(false);onPending(false);}}
        })();
      }else readPaper(file,{withPages:true}).then(text => { if (!stale) preview(text); }).catch(() => {
        if (!stale) { preview(''); }
      }).finally(() => { if (!stale) setReading(false); });
    }
    return () => { stale = true; };
  }, [file,schemeFile]);
  async function existing() {
    setReading(true); onPending(true);
    try {
      const { url } = await call('file', { teacher: true, query: { id } });
      const res = await fetch(url);
      if (!res.ok) throw new Error();
      const f=new File([await res.blob()],paper.name);setPreviewFile(f);
      if(/\.pdf$/i.test(paper.name)){
        const pages=await readPaper(f,{withPages:true});
        let schemePages=null,schemeIssue=false;
        if(schemeFile||savedScheme)try{
          let ms=schemeFile;
          if(!ms){const {url}=await call('file',{teacher:true,query:{id,kind:'mark_scheme'}});const source=await fetch(url);if(!source.ok)throw new Error();ms=new File([await source.blob()],savedScheme.name);}
          const t=await readPaper(ms,{withPages:true});schemePages=Array.isArray(t)?t:[t];
          if(!schemePages.some(p=>String(p).trim()))schemeIssue=true;
        }catch{schemeIssue=true;}
        const detected=detectPaperParts(pages,schemePages);detected.gradeHint=paperGradeHint(pages);
        if(schemeIssue){detected.uncertain=true;detected.issues.push('The marking scheme could not be cross-checked. Review question labels and marks.');}
        onExtract(detected);setStatus('');onPending(false);
      }else preview(await readPaper(f,{withPages:true}));
    } catch { if(/\.pdf$/i.test(paper?.name||'')){onExtract({rows:[],declaredTotal:null,uncertain:true,issues:['The saved question paper could not be read. Check the original paper and correct the parts.']});onPending(false);}else preview(''); }
    finally { setReading(false); }
  }
  function clear() { setRows([]); setStatus(''); onPending(false); }
  if(uploadedPdf)return reading?<p role="status">Reading question paper and marks…</p>:null;
  return <div className="acc-import">
    <h3>Editable answer booklet</h3>
    {paper?.existing && <button type="button" disabled={reading} onClick={existing}>Re-extract saved paper</button>}
    <p role="status">{reading ? 'Reading the question paper…' : status}</p>
    <details>
      <summary>Paste numbered questions instead</summary>
      <textarea aria-label="Numbered questions" rows={5} value={source} onChange={e => setSource(e.target.value)} placeholder={'1(a)(i) Name the organelle. [1]\n(ii) Explain its function. [2]'} />
      <button type="button" disabled={reading || !source.trim()} onClick={() => preview(source)}>Detect parts</button>
    </details>
    {!!rows.length && <>
      <h4>{rows.length} answer boxes detected</h4>
      <ol>{rows.map((q,i) => <li key={i}><button type="button" aria-pressed={selected===i} onClick={()=>setSelected(i)}>Q{q.question_number}</button><span>{q.prompt || 'Refer to original paper'}{q.area?.source_pages&&<small className="acc-source-link">Original pages {q.area.source_pages.join('–')}</small>}</span><b>{q.marks_available === '' ? 'Check marks' : q.marks_available + ' mk'}</b></li>)}</ol>
      {previewFile&&/\.pdf$/i.test(previewFile.name)&&<QuestionSource pdf={visual} question={rows[selected]} onRange={source_pages=>setRows(v=>v.map((q,i)=>i===selected?{...q,area:{...q.area,source_pages}}:q))}/>}
      {previewFile&&/\.docx$/i.test(previewFile.name)&&<div className="acc-inline-word"><WordPaper source={previewFile} questions={rows.map(q=>({...q,id:q.question_number}))} selected={rows[selected]?.question_number}/></div>}
      <p>Applying this draft replaces current questions and expected answers.</p>
      <div className="acc-actions">
        <button type="button" className="primary" disabled={rows.length > 300} onClick={() => { onApply(rows.map(q=>{const range=sourceRangeFor(q,visual.hints);return range?{...q,area:{...q.area,source_pages:range}}:q})); clear(); }}>Use draft and edit</button>
        <button type="button" onClick={clear}>Keep current questions</button>
      </div>
      {rows.length > 300 && <p>Maximum 300 parts. Paste a shorter list.</p>}
    </>}
  </div>;
}

