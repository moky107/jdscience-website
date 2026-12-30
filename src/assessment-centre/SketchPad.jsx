import React,{useRef,useState} from 'react';
import {Undo2,Trash2} from 'lucide-react';
import {pack} from './response.js';
import {beginStroke,extendStroke,completeStroke} from './drawPointer.js';

const INK='#163a4c';
export function SketchImage({items,label='Learner drawing'}) {
  const strokes=items.filter(a=>a.s&&a.d);
  if(!strokes.length)return null;
  return <svg className="acc-sketch-image" viewBox="0 0 1000 650" role="img" aria-label={label}>
    {strokes.map((a,i)=><polyline key={i} points={a.d.map((n,j)=>j%2?n*.65:n).join(' ')} fill="none" stroke={INK} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>)}
  </svg>;
}
export default function SketchPad({question,text,items,change,disabled}) {
  const [draft,setDraft]=useState(null),[error,setError]=useState(''),[trackpad,setTrackpad]=useState(false);
  const active=useRef(null);
  const surface=useRef(null);
  const strokes=items.filter(a=>a.s&&a.d);
  function save(next){
    if(disabled)return;
    const value=pack(text,next);
    if(next.length>500||value.length>19000){setError('Drawing space is full. Undo a stroke or shorten the answer.');return;}
    setError('');change(value);
  }
  function finish(e,includePoint=true){
    const current=active.current;
    if(!current||(e&&current.id!==e.pointerId))return;
    if(e&&includePoint)extendStroke(current,e,surface.current.getBoundingClientRect());
    const d=completeStroke(current);
    active.current=null;setDraft(null);
    save([...items,{p:1,s:true,d}]);
  }
  function start(e){
    if(disabled||e.button!==0||e.isPrimary===false)return;
    e.preventDefault();
    if(active.current){
      if(active.current.style==='latched')finish(e);
      return;
    }
    active.current=beginStroke(e,surface.current.getBoundingClientRect(),trackpad);
    if(!active.current)return;
    if(active.current.style!=='latched')e.currentTarget.setPointerCapture(e.pointerId);
    setDraft([...active.current.d]);
  }
  function move(e){
    if(extendStroke(active.current,e,surface.current.getBoundingClientRect()))setDraft([...active.current.d]);
  }
  function end(e){
    if(active.current?.style==='latched'&&e.type==='pointerup')return;
    finish(e,e.type==='pointerup');
  }
  function leave(e){if(active.current?.style==='latched')finish(e,false);}
  function toggleTrackpad(){if(active.current)finish();setTrackpad(v=>!v);}
  const undo=items.findLastIndex(a=>a.s&&a.d);
  return <div className="acc-sketch">
    <div className="acc-sketch-toolbar"><strong>Drawing / working</strong><button type="button" aria-pressed={trackpad} disabled={disabled} onClick={toggleTrackpad}>Trackpad mode</button><button type="button" disabled={disabled||undo<0} onClick={()=>save(items.filter((_,i)=>i!==undo))}><Undo2 size={17}/>Undo</button>
      <button type="button" disabled={disabled||!strokes.length} onClick={()=>{if(confirm('Clear this drawing?'))save(items.filter(a=>!a.s));}}><Trash2 size={17}/>Clear</button></div>
    {trackpad&&<small role="status">{draft?'Drawing: tap again to finish.':'Tap to start, move your finger on the trackpad, then tap to finish.'}</small>}
    <svg ref={surface} className="acc-sketch-surface" viewBox="0 0 1000 650" aria-label={'Drawing space for question '+question.question_number} role="img"
      onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end} onPointerLeave={leave}>
      {strokes.map((a,i)=><polyline key={i} points={a.d.map((n,j)=>j%2?n*.65:n).join(' ')} fill="none" stroke={INK} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>)}
      {draft&&<polyline points={draft.map((n,j)=>j%2?n*.65:n).join(' ')} fill="none" stroke={INK} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>}
    </svg>
    {error&&<small role="alert">{error}</small>}
  </div>;
}
