import React, {useState} from 'react';
import {Download,Printer,Eye} from 'lucide-react';
import {blankSheet,fromScheme,newPrompt,worksheetDocument} from './worksheet.js';

export default function Worksheet({sheet,setSheet,scheme}) {
  const [error,setError]=useState('');
  const [working,setWorking]=useState(false);
  function update(patch) {
    setError('');
    setSheet({...sheet,...patch});
  }
  function edit(index,patch) {
    update({questions:sheet.questions.map((q,i)=>index===i?{...q,...patch}:q)});
  }
  function replace(next) {
    if ((sheet.title || sheet.instructions || sheet.questions.some(q=>q.prompt || q.marks)) &&
        !window.confirm('Replace this worksheet draft? Your assessment will stay unchanged.')) return;
    setError('');
    setSheet(next);
  }
  async function output(action) {
    let win;
    try {
      setError('');
      const doc=worksheetDocument(sheet);
      if(action!=='download'){
        win=window.open('','_blank');
        if(!win)throw Error('Allow pop-ups for JD Science or download the PDF and print it.');
        win.document.body.textContent='Preparing worksheet…';
      }
      setWorking(true);
      const {default:pdfMake}=await import('pdfmake/build/pdfmake');
      const base=window.location.origin+'/fonts/worksheet/DejaVuSans';
      pdfMake.addFonts({Worksheet:{normal:base+'.ttf',bold:base+'-Bold.ttf'}});
      const pdf=pdfMake.createPdf(doc);
      if(action==='download') await pdf.download((sheet.title.trim().replace(/[^a-z0-9_-]+/gi,'-').slice(0,80)||'worksheet')+'.pdf');
      else if(action==='print') await pdf.print(win);
      else await pdf.open(win);
    } catch(e) {
      win?.close();
      setError(e.message || 'Unable to prepare the PDF. Please try again.');
    } finally {setWorking(false);}
  }
  return <section className="worksheet">
    <h2>Printable worksheet</h2>
    <p>Create an A4 student copy with space to write. Only the title, instructions, numbered questions and marks appear alongside blank name, class and date fields.</p>
    {scheme && <button onClick={()=>replace(fromScheme(scheme))}>Copy current assessment questions</button>}
    <button onClick={()=>replace(blankSheet())}>Start blank</button>
    <label>Worksheet title<input maxLength={120} value={sheet.title} onChange={e=>update({title:e.target.value})} placeholder="e.g. Acids and carbonates"/></label>
    <label>Instructions (optional)<textarea maxLength={1000} value={sheet.instructions} onChange={e=>update({instructions:e.target.value})} placeholder="Show your working and include units."/></label>
    {sheet.questions.map((q,i)=><article key={i}>
      <label>Question {i+1}<textarea value={q.prompt} maxLength={5000} onChange={e=>edit(i,{prompt:e.target.value})}/></label>
      <div className="ws-fields">
        <label>Marks (optional)<input type="number" min="1" max="100" value={q.marks} onChange={e=>edit(i,{marks:e.target.value})}/></label>
        <label>Answer lines<select value={q.lines} onChange={e=>edit(i,{lines:+e.target.value})}>{Array.from({length:17},(_,n)=><option key={n}>{n}</option>)}</select></label>
        <button disabled={sheet.questions.length===1} onClick={()=>update({questions:sheet.questions.filter((_,k)=>i!==k)})}>Remove question</button>
      </div>
    </article>)}
    <button disabled={sheet.questions.length>=100} onClick={()=>update({questions:[...sheet.questions,newPrompt()]})}>Add question</button>
    <p>Download a copy before leaving or refreshing the Assessment Centre. The draft stays in this tab only.</p>
    <div className="ws-actions">
      <button disabled={working} onClick={()=>output('preview')}><Eye size={17}/> Preview PDF</button>
      <button disabled={working} className="primary" onClick={()=>output('download')}><Download size={17}/> Download PDF</button>
      <button disabled={working} onClick={()=>output('print')}><Printer size={17}/> Print worksheet</button>
    </div>
    {working && <p role="status">Preparing worksheet…</p>}
    {error && <p role="alert" className="notice">{error}</p>}
  </section>;
}
