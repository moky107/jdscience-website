import {pack,unpack} from './response.js';
import React,{useEffect,useState} from 'react';
import {unzipSync,strFromU8} from 'fflate';

export function matchParts(lines,questions) {
  const labels=new Map(questions.map(q=>[q.question_number.toLowerCase(),q]));
  const seen=new Set();
  return lines.map(line=>{
    const label=line.replace(/^q(?:uestion)?\s*(?=\d)/i,'').split(/\s/)[0].replace(/[.:]$/,'').toLowerCase();
    const q=labels.get(label);
    if(!q || seen.has(q.id))return {line};
    seen.add(q.id);
    return {line,q};
  });
}

export default function WordPaper({url,office,questions,answers,change,disabled}) {
  const [lines,setLines]=useState(null);
  const [original,setOriginal]=useState(false);
  useEffect(()=>{
    let live=true;
    fetch(url).then(r=>r.arrayBuffer()).then(buffer=>{
      const name='word/document.xml';
      const files=unzipSync(new Uint8Array(buffer),{filter:f=>f.name===name && f.originalSize<8000000});
      const xml=new DOMParser().parseFromString(strFromU8(files[name]),'application/xml');
      const text=Array.from(xml.getElementsByTagNameNS('*','p'),p=>
        Array.from(p.getElementsByTagNameNS('*','t'),t=>t.textContent).join('').trim()).filter(Boolean);
      if(live)setLines(text);
    }).catch(()=>{if(live)setLines([])});
    return ()=>{live=false};
  },[url]);
  const parts=matchParts(lines || [],questions);
  return <>
    <div className="paper-tools">
      <button onClick={()=>setOriginal(!original)}>{original?'Show answer spaces':'Original with diagrams'}</button>
      <small>Use My answers for any missing parts.</small>
    </div>
    {original ? <iframe className="acc-paper-frame" title="Original Word paper" src={office}/> :
      <div style={{overflow:'auto',padding:18}}>
        {!lines ? 'Reading Word paper…' : !lines.length && 'Open the original and use My answers.'}
        {parts.map(({line,q},i)=><div key={i}>
          <p>{line}</p>
          {q && <label>Answer {q.question_number} · {q.marks_available} marks
            <textarea rows={q.question_type==='extended'?7:3} disabled={disabled} maxLength={20000}
              value={unpack(answers[q.id]).text} onChange={e=>change(q.id,pack(e.target.value,unpack(answers[q.id]).items))}/>
          </label>}
        </div>)}
      </div>}
  </>;
}

