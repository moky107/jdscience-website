import React,{useRef,useState} from 'react';
import {Undo2,Trash2} from 'lucide-react';
import {pack} from './response.js';

const INK='#163a4c';
export function SketchImage({items,label='Learner drawing'}) {
  const strokes=items.filter(a=>a.s&&a.d);
  if(!strokes.length)return null;
  return <svg className="acc-sketch-image" viewBox="0 0 1000 650" role="img" aria-label={label}>
    {strokes.map((a,i)=><polyline key={i} points={a.d.map((n,j)=>j%2?n*.65:n).join(' ')} fill="none" stroke={INK} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>)}
  </svg>;
}
export default function SketchPad({question,text,items,change,disabled}) {
  const [draft,setDraft]=useState(null),[error,setError]=useState('');
  const active=useRef(null);
  const surface=useRef(null);
  const strokes=items.filter(a=>a.s&&a.d);
  function point(e) {
    const r=surface.current.getBoundingClientRect();
    const coord=n=>Math.max(0,Math.min(1000,Math.round(n*1000)));
    return [coord((e.clientX-r.left)/r.width),coord((e.clientY-r.top)/r.height)];
  }
  function save(next){
    const value=pack(text,next);
    if(next.length>500||value.length>19000){setError('Drawing space is full. Undo a stroke or shorten the answer.');return;}
    setError('');change(value);
  }
  function start(e){
    if(disabled||active.current||e.button!==0)return;
    e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId);
    active.current={id:e.pointerId,d:point(e)};
    setDraft(active.current.d);
  }
  function move(e){
    if(active.current?.id!==e.pointerId)return;
    const d=active.current.d;
    const events=e.nativeEvent?.getCoalescedEvents?.()||[e];
    for(const ev of events.length?events:[e]){
      const [x,y]=point(ev);
      if(Math.hypot(x-d.at(-2),y-d.at(-1))>=3&&d.length<4000)d.push(x,y);
    }
    setDraft([...d]);
  }
  function end(e){
    if(active.current?.id!==e.pointerId)return;
    if(e.type!=='pointercancel')move(e);
    const d=active.current.d;
    if(d.length===2)d.push(d[0]+(d[0]<1000?1:-1),d[1]);
    active.current=null;setDraft(null);
    save([...items,{p:1,s:true,d}]);
  }
  const undo=items.findLastIndex(a=>a.s&&a.d);
  return <div className="acc-sketch">
    <div className="acc-sketch-toolbar"><strong>Drawing / working</strong><button type="button" disabled={disabled||undo<0} onClick={()=>save(items.filter((_,i)=>i!==undo))}><Undo2 size={17}/>Undo</button>
      <button type="button" disabled={disabled||!strokes.length} onClick={()=>{if(confirm('Clear this drawing?'))save(items.filter(a=>!a.s));}}><Trash2 size={17}/>Clear</button></div>
    <svg ref={surface} className="acc-sketch-surface" viewBox="0 0 1000 650" aria-label={'Drawing space for question '+question.question_number} role="img"
      onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>
      {strokes.map((a,i)=><polyline key={i} points={a.d.map((n,j)=>j%2?n*.65:n).join(' ')} fill="none" stroke={INK} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>)}
      {draft&&<polyline points={draft.map((n,j)=>j%2?n*.65:n).join(' ')} fill="none" stroke={INK} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>}
    </svg>
    <small>{error||'Draw with your finger, stylus or mouse. Your work saves automatically.'}</small>
  </div>;
}
