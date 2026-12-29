import React,{useEffect,useState,useRef} from 'react';
import {unzipSync,strFromU8} from 'fflate';

const children=node=>Array.from(node?.children||[]);
const first=(node,name)=>children(node).find(n=>n.localName===name);
const descendants=(node,name)=>Array.from(node.getElementsByTagNameNS('*',name));
const attr=(node,name)=>Array.from(node?.attributes||[]).find(a=>a.localName===name)?.value;
const mediaType={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp'};
function xml(bytes){const doc=new DOMParser().parseFromString(strFromU8(bytes),'application/xml');if(doc.getElementsByTagName('parsererror').length)throw Error('Invalid Word document');return doc;}

// Render the uploaded document locally. Never send its private file URL to an external viewer.
// Only internal raster images and known Word elements are rendered, never arbitrary HTML or scripts.
export function readWordStructure(buffer, makeImage, urls=[]){
  let total=0;
  const archive=unzipSync(new Uint8Array(buffer),{filter:f=>{
    const allowed=f.name==='word/document.xml'||f.name==='word/_rels/document.xml.rels'||(/^word\/media\/[\w .-]+$/i.test(f.name)&&mediaType[f.name.split('.').pop().toLowerCase()]);
    if(!allowed)return false;
    total+=f.originalSize;
    if(f.originalSize>16000000||total>64000000)throw Error('Word paper is too large to display safely');
    return true;
  }});
  if(!archive['word/document.xml'])throw Error('Word document is missing');
  const doc=xml(archive['word/document.xml']);
  const relationships=new Map();
  if(archive['word/_rels/document.xml.rels']) for(const r of descendants(xml(archive['word/_rels/document.xml.rels']),'Relationship')){
    if(attr(r,'TargetMode')==='External'||!String(attr(r,'Type')).endsWith('/image'))continue;
    const target=String(attr(r,'Target')||'').replace(/^\/word\//,'');
    if(/^media\/[\w .-]+$/i.test(target)&&archive['word/'+target])relationships.set(attr(r,'Id'),'word/'+target);
  }
  const images=new Map();let unsupported=false;
  function picture(node,key){
    const blip=descendants(node,'blip')[0], vml=descendants(node,'imagedata')[0];
    const id=attr(blip,'embed')||attr(vml,'id');const file=relationships.get(id);
    if(!file){unsupported=true;return null;}
    if(!images.has(file)){const src=makeImage(archive[file],mediaType[file.split('.').pop().toLowerCase()]);images.set(file,src);urls.push(src);}
    return <img key={key} src={images.get(file)} alt={attr(descendants(node,'docPr')[0],'descr')||'Diagram from question paper'}/>;
  }
  function render(node,key){
    const content=()=>children(node).map((n,i)=>render(n,`${key}-${i}`));
    switch(node.localName){
      case 'p': return <p key={key}>{content()}</p>;
      case 'r': {const props=first(node,'rPr');const style={fontWeight:first(props,'b')?'bold':undefined,fontStyle:first(props,'i')?'italic':undefined,verticalAlign:attr(first(props,'vertAlign'),'val')==='superscript'?'super':attr(first(props,'vertAlign'),'val')==='subscript'?'sub':undefined};return <span key={key} style={style}>{content()}</span>}
      case 't': return node.textContent;
      case 'tab': return '\t';
      case 'br': return <br key={key}/>;
      case 'drawing': case 'pict': return picture(node,key);
      case 'tbl': return <table key={key}><tbody>{children(node).filter(n=>n.localName==='tr').map((n,i)=>render(n,`${key}-${i}`))}</tbody></table>;
      case 'tr': return <tr key={key}>{children(node).filter(n=>n.localName==='tc').map((n,i)=>render(n,`${key}-${i}`))}</tr>;
      case 'tc': {const span=Math.min(100,Math.max(1,Number(attr(first(first(node,'tcPr'),'gridSpan'),'val'))||1));return <td key={key} colSpan={span}>{content()}</td>}
      case 'hyperlink': case 'sdt': case 'sdtContent': case 'smartTag': return <React.Fragment key={key}>{content()}</React.Fragment>;
      case 'oMath': case 'oMathPara': case 'object': case 'AlternateContent': unsupported=true;return <React.Fragment key={key}>{descendants(node,'t').map(n=>n.textContent).join('')}</React.Fragment>;
      default: return null;
    }
  }
  const body=descendants(doc,'body')[0];if(!body)throw Error('Word document has no body');
  const blocks=children(body).map((n,i)=>({key:i,element:render(n,`word-${i}`),text:descendants(n,'t').map(t=>t.textContent).join('')}));
  return {blocks,unsupported};
}

export default function WordPaper({url,source,questions,selected}){
  const [paper,setPaper]=useState(null),[error,setError]=useState('');
  const scroll=useRef();
  useEffect(()=>{
    let live=true;const urls=[];const abort=new AbortController();setPaper(null);setError('');
    (source instanceof File?source.arrayBuffer():fetch(url,{signal:abort.signal}).then(r=>{if(!r.ok)throw Error('Unable to retrieve Word paper');return r.arrayBuffer()})).then(buffer=>{
      if(!live)return;
      setPaper(readWordStructure(buffer,(bytes,type)=>URL.createObjectURL(new Blob([bytes],{type})),urls));
    }).catch(e=>{if(live)setError(e.message)});
    return ()=>{live=false;abort.abort();urls.forEach(u=>URL.revokeObjectURL(u))};
  },[url,source]);
  useEffect(()=>{
    const q=questions.find(q=>q.id===selected);if(!q||!paper)return;
    const label=String(q.question_number).replace(/\s+/g,'').toLowerCase();
    const candidates=paper.blocks.filter(b=>b.text.trim().replace(/^q(?:uestion)?\s*(?=\d)/i,'').split(/\s/)[0].replace(/[.:]$/,'').toLowerCase()===label);
    if(candidates.length===1){const target=scroll.current?.querySelector(`[data-block="${candidates[0].key}"]`);if(target)scroll.current.scrollTop=target.offsetTop;}
  },[selected,paper]);
  return <>
    <div className="paper-tools"><strong>Original Word question paper</strong></div>
    {error&&<p role="alert">{error}. Please ask your teacher for a PDF copy.</p>}
    {!error&&!paper&&<p>Opening question paper…</p>}
    {paper&&<div className="acc-word-paper" ref={scroll}>
      {paper.unsupported&&<p role="alert">Some advanced Word drawing or equation objects cannot be displayed. Please ask your teacher for a PDF copy.</p>}
      {paper.blocks.map(b=><div data-block={b.key} key={b.key}>{b.element}</div>)}
    </div>}
  </>;
}
