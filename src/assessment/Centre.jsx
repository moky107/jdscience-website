import React, {useState} from 'react';
import {Printer, ArrowUpRight, BookOpen, ChartColumn, FileCheck2, ScanText, Users, ArrowRight} from 'lucide-react';
import {totals} from './engine.js';

export const sections = {
  library:'Assessment library', classes:'My classes', results:'Results & analytics', reports:'Reports'
};
const score = ({payload:p}) => p.storage==='r2' ? p.percent : totals(p.scheme,p.answers,p.decisions).percent;
const group = r => r.payload.classCode || 'Unassigned';
const date = r => new Date(r.updated_at).toLocaleString('en-GB',{dateStyle:'medium',timeStyle:'short'});

export function Dashboard({records,go,start,scheme,total,approved,open,ai}) {
  const tools=[
    [BookOpen,'library','Find saved work and reuse schemes.'],
    [ScanText,'review',ai?'Review AI suggestions and award marks.':'Review responses and award marks.'],
    [Users,'classes','Browse assessments by class code.'],
    [ChartColumn,'results','Compare approved scores by paper.'],
    [FileCheck2,'reports','Open approved work for feedback.']
  ];
  return <>
    <div className="ac-hero">
      <small>TEACHER DASHBOARD</small>
      <h2>Assessment Centre</h2>
      <p>Prepare a paper, mark responses and share feedback.</p>
      <div className="ws-actions"><button onClick={start}>New assessment <ArrowRight size={18}/></button>
        <button onClick={()=>go('worksheet')}><Printer size={18}/> Printable worksheet</button></div>
      <svg viewBox="0 0 240 190" aria-hidden="true">
        <circle cx="120" cy="95" r="83" fill="#177673"/>
        {[0,60,120].map(a=><ellipse key={a} cx="120" cy="95" rx="114" ry="44" transform={'rotate('+a+' 120 95)'} stroke="#84d7c9" fill="none"/>)}
        <circle cx="27" cy="69" r="6" fill="#ffcd70"/><circle cx="201" cy="126" r="5" fill="white"/>
        <g transform="rotate(9 120 95)"><rect x="74" y="35" width="96" height="125" rx="10" fill="white"/>
        <rect x="99" y="29" width="46" height="16" rx="5" fill="#ffcd70"/>
        {[66,94,122].map(y=><g key={y} transform={'translate(90 '+y+')'} strokeWidth="4" strokeLinecap="round" fill="none"><path d="M0 0l5 5 10-12" stroke="#069889"/><path d="M26 0h36" stroke="#9bb8c9"/></g>)}</g>
      </svg>
    </div>
    <div className="ac-grid">
      <button className="ac-current" onClick={()=>go('scheme')}><small>CURRENT WORK</small><strong>{scheme.title||'Untitled assessment'}</strong>
        <span>{approved?'Approved':total.reviewed+' of '+total.available+' marks reviewed'}</span>
        <progress value={total.reviewed} max={total.available||1}/><b>Continue <ArrowRight size={16}/></b></button>
      {tools.map(([Icon,key,description])=><button key={key} onClick={()=>go(key)}>
        <i><Icon size={22}/></i><ArrowUpRight className="ac-arrow" size={18}/>
        <strong>{sections[key]||(ai?'AI marking':'Marking review')}</strong><span>{description}</span>
      </button>)}
    </div>
    <div className="ac-line"><h2>Recent assessments</h2><button onClick={()=>go('library')}>View all</button></div>
    {records.length===0 && <p>Save your first assessment to see it here.</p>}
    {records.slice(0,3).map(r=><button className="ac-row" key={r.id} onClick={()=>open(r)}><strong>{r.title}</strong><span>{group(r)} · {date(r)}</span><b>{r.payload.approved?'Approved':'Draft'}</b></button>)}
  </>;
}

export function Library({tab,records,open,remove}) {
  const [filter,setFilter]=useState('');
  const [query,setQuery]=useState('');
  const approvedOnly=['results','reports'].includes(tab);
  const rows=records.filter(r=>(!approvedOnly||r.payload.approved)&&(!filter||group(r)===filter)&&r.title.toLowerCase().includes(query.toLowerCase()));
  const classes=[...new Set(records.map(group))].sort();
  const summaries=new Map();
  for(const r of rows){
    const key=JSON.stringify([group(r),r.title]);
    if(!summaries.has(key)) summaries.set(key,[]);
    summaries.get(key).push(r);
  }
  return <section><h2>{sections[tab]}</h2>
    <p>{tab==='classes'?'Enter a class code in Responses and save the assessment to add it here.':tab==='reports'?'Open an approved assessment to download individual feedback.':tab==='results'?'Mean scores include approved assessments grouped by class and title.':'Open a saved assessment or reuse its scheme with blank responses.'}</p>
    {records.length>=100 && <p>Showing the 100 most recently updated records.</p>}
    <label>Class<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="">All classes</option>{classes.map(c=><option key={c}>{c}</option>)}</select></label>
    <label>Search by assessment title<input type="search" value={query} onChange={e=>setQuery(e.target.value)}/></label>
    {!rows.length && <p>No matching {approvedOnly?'approved ':''}assessments.</p>}
    {tab==='results'?Array.from(summaries,([key,items])=>{
      const mean=items.reduce((sum,r)=>sum+score(r),0)/items.length;
      return <article key={key}><h3>{items[0].title} · {group(items[0])}</h3><progress max="100" value={mean}/> {mean.toFixed(1)}% mean · {items.length} approved</article>;
    }):rows.map(r=><article key={r.id}><h3>{r.title}</h3><p>{group(r)} · {date(r)} · {r.payload.approved?'Approved · '+score(r)+'%':'Draft'}</p>
      <button className="primary" onClick={()=>open(r)}>Open</button>
      {tab==='library' && <><button onClick={()=>open(r,true)}>Reuse scheme</button><button onClick={()=>remove(r)}>Delete</button></>}
    </article>)}
  </section>;
}
