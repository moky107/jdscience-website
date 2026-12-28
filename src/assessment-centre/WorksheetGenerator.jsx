import React,{useState} from 'react';
import {call,uploadFile} from './api.js';
import {Notice} from './AssessmentCentre.jsx';
import {materialText} from './materialText.js';
import {draftQuestions,outputPDF} from './worksheetDraft.js';
const TYPES=[['mcq','Multiple choice'],['short','Short answer'],['numerical','Calculations'],['extended','Extended response']];

export default function WorksheetGenerator({subject,qualification,onApply}){
  const [source,setSource]=useState(''),[name,setName]=useState(''),[count,setCount]=useState(10);
  const [difficulty,setDifficulty]=useState('mixed'),[types,setTypes]=useState(['mcq','short','extended']);
  const [consent,setConsent]=useState(false),[draft,setDraft]=useState(null),[busy,setBusy]=useState(''),[error,setError]=useState('');
  const [destination,setDestination]=useState('homework');
  function revise(i,patch){setDraft(d=>({...d,questions:d.questions.map((q,j)=>i===j?{...q,...patch}:q)}))}
  function validate(){
    if(!draft?.title?.trim()||draft.title.length>120||!draft.questions.length||draft.questions.some(q=>!q.prompt.trim()||!q.expected_answer.trim()||!q.model_answer.trim()||q.criteria.some(c=>!c.point.trim()||!Number.isInteger(c.marks)||c.marks<1)||q.criteria.reduce((n,c)=>n+c.marks,0)!==q.marks_available||q.marks_available<1||q.marks_available>20||
      (q.question_type==='mcq'&&(!/^[A-D]$/i.test(q.expected_answer.trim())||q.marks_available!==1))||
      (q.question_type==='numerical'&&!Number.isFinite(Number(q.expected_answer.trim())))))throw Error('Check titles, answers, questions and criterion totals before continuing.');
  }
  async function action(kind){
    let tab;
    setError('');setBusy(kind);
    try{
      if(kind==='generate'){
        if(!consent||source.trim().length<40||!types.length)throw Error('Provide materials, question types and confirm permission.');
        const {worksheet}=await call('generate-worksheet',{teacher:true,method:'POST',body:{source,subject,qualification,count:Number(count),types,difficulty,consent}});
        setDraft(worksheet);return;
      }
      validate();
      const filename=(draft.title.replace(/[^a-z0-9_-]+/gi,'-').slice(0,80)||'worksheet');
      if(kind==='apply'){
        const student=await outputPDF(draft,'student'),scheme=await outputPDF(draft,'teacher');
        const paperFile=new File([await student.getBlob()],filename+'.pdf',{type:'application/pdf'});
        const schemeFile=new File([await scheme.getBlob()],filename+'-mark-scheme.pdf',{type:'application/pdf'});
        const paper=await uploadFile(paperFile),markScheme=await uploadFile(schemeFile);
        onApply({paper,scheme:markScheme,questions:draftQuestions(draft),title:draft.title,type:destination});
      }else{
        const which=kind.includes('teacher')?'teacher':'student';
        if(kind.startsWith('print')){
          tab=window.open('','_blank');
          if(!tab)throw Error('Allow pop-ups or download the PDF and print it.');
          tab.document.body.textContent='Preparing PDF…';
        }
        const pdf=await outputPDF(draft,which);
        if(tab)await pdf.print(tab);
        else await pdf.download(filename+(which==='teacher'?'-mark-scheme':'')+'.pdf');
      }
    }catch(e){tab?.close();setError(e.message||'Unable to complete this action.')}
    finally{setBusy('')}
  }
  return <section className="acc-card">
    <h2>Generate worksheet from teaching materials</h2>
    <p>Upload lesson slides, notes or a document. The readable text is used to generate original questions, model answers and marking criteria. Images and diagrams within slides are not interpreted.</p>
    <label>Teaching material (PPTX, DOCX, PDF, TXT)<input type="file" accept=".pptx,.docx,.pdf,.txt,.md" disabled={!!busy} onChange={async e=>{
      const f=e.target.files[0];if(!f)return;setBusy('reading');setError('');
      try{setSource(await materialText(f));setName(f.name)}catch(err){setError(err.message)}finally{setBusy('')}
    }}/></label>
    <label>Material text {name&&'· '+name}<textarea rows={5} value={source} maxLength={75000} disabled={!!busy} onChange={e=>setSource(e.target.value)} placeholder="Paste lesson text or edit the extracted content. Remove personal information."/></label>
    <div className="acc-grid2">
      <label>Number of questions<input type="number" min="1" max="30" value={count} disabled={!!busy} onChange={e=>setCount(e.target.value)}/></label>
      <label>Difficulty<select value={difficulty} disabled={!!busy} onChange={e=>setDifficulty(e.target.value)}><option value="foundation">Foundation</option><option value="mixed">Mixed</option><option value="higher">Higher</option></select></label>
    </div>
    <div className="acc-actions">{TYPES.map(([value,label])=><label className="acc-check" key={value}><input type="checkbox" disabled={!!busy} checked={types.includes(value)} onChange={e=>setTypes(t=>e.target.checked?[...t,value]:t.filter(x=>x!==value))}/>{label}</label>)}</div>
    <label className="acc-check"><input type="checkbox" checked={consent} disabled={!!busy} onChange={e=>setConsent(e.target.checked)}/> I am authorised to send these teaching materials to the configured AI provider.</label>
    <button type="button" className="primary" disabled={!!busy||!consent||source.trim().length<40||!types.length} onClick={()=>action('generate')}>{busy==='generate'?'Generating questions and answers…':'Generate worksheet and mark scheme'}</button>
    {draft&&<>
      <h3>Check and edit the generated draft</h3>
      <p>Verify scientific accuracy and mark allocations before printing or assigning.</p>
      <label>Worksheet title<input maxLength={120} value={draft.title} disabled={!!busy} onChange={e=>setDraft(d=>({...d,title:e.target.value}))}/></label>
      <label>Instructions<textarea rows={2} maxLength={1000} value={draft.instructions} disabled={!!busy} onChange={e=>setDraft(d=>({...d,instructions:e.target.value}))}/></label>
      {draft.questions.map((q,i)=><details className="acc-card" key={i} open={i===0?true:undefined}>
        <summary>Question {i+1} · {TYPES.find(t=>t[0]===q.question_type)?.[1]} · {q.marks_available} marks</summary>
        <label>Question<textarea rows={4} maxLength={4000} value={q.prompt} disabled={!!busy} onChange={e=>revise(i,{prompt:e.target.value})}/></label>
        <label>Model answer<textarea rows={3} maxLength={5000} value={q.model_answer} disabled={!!busy} onChange={e=>revise(i,{model_answer:e.target.value})}/></label>
        <label>Expected response for online marking<textarea rows={2} maxLength={5000} value={q.expected_answer} disabled={!!busy} onChange={e=>revise(i,{expected_answer:e.target.value})}/></label>
        {q.criteria.map((c,j)=><div className="acc-grid2" key={j}><label>Criterion {j+1}<textarea rows={2} maxLength={500} value={c.point} disabled={!!busy} onChange={e=>revise(i,{criteria:q.criteria.map((x,k)=>k===j?{...x,point:e.target.value}:x)})}/></label><label>Marks<input type="number" min="1" max="20" disabled={!!busy} value={c.marks} onChange={e=>{const criteria=q.criteria.map((x,k)=>k===j?{...x,marks:Number(e.target.value)}:x);revise(i,{criteria,marks_available:criteria.reduce((n,c)=>n+c.marks,0)})}}/></label></div>)}
      </details>)}
      <div className="acc-actions">
        <button type="button" disabled={!!busy} onClick={()=>action('download-student')}>Download worksheet PDF</button>
        <button type="button" disabled={!!busy} onClick={()=>action('download-teacher')}>Download mark scheme PDF</button>
        <button type="button" disabled={!!busy} onClick={()=>action('print-student')}>Print worksheet</button>
        <button type="button" disabled={!!busy} onClick={()=>action('print-teacher')}>Print mark scheme</button>
      </div>
      <div className="acc-actions">
        <label>Use online as<select disabled={!!busy} value={destination} onChange={e=>setDestination(e.target.value)}><option value="homework">Homework</option><option value="end_of_topic">End-of-topic test</option><option value="worksheet">Worksheet</option><option value="afl">Assessment for learning</option><option value="plenary">Plenary</option><option value="exam">Exam</option></select></label>
        <button type="button" className="primary" disabled={!!busy} onClick={()=>action('apply')}>Use as online assessment</button>
      </div>
      {busy==='apply'&&<p role="status">Preparing and uploading the PDFs…</p>}
    </>}
    <Notice tone="error">{error}</Notice>
  </section>;
}
