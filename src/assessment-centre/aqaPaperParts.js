// AQA-style numbered boxes: PDF.js often emits "0 1 . 1" rather
// than "01.1". Only switch parser when several such layout labels exist.
// The source is always the paper, not the scheme or any answer key.
const clean=s=>String(s||'').normalize('NFC').trim().replace(/\s+/g,' ');
const lines=p=>String(p||'').split(/\r?\n/).map(clean).filter(Boolean);
const leaf=/^(\d)\s*(\d)\s*\.\s*(\d{1,2}|\d\s+\d)\s+(\S.*)$/;
const boxed=/^\d\s+\d\s*\.\s*\d/;
const rootLabel=/^(\d)\s+(\d)\s+([A-Za-z].*)$/;
const mark=/\[(\d{1,3})\s*marks?\]\s*$/i;
const footer=s=>/^\*\d+\*\s|^turn over|^end of questions|^do not write|^outside the|^box$|^copyright/i.test(s);
const notice=p=>/withdraw\s+the\s+question|question\s+(?:has been|was|is)\s+withdrawn/i.test(clean(p));
const totalCover=/\bthere\s+are\s+(\d{1,4})\s+marks?\s+available\s+on\s+this\s+paper\b/i;
const key=s=>String(s).replace(/\s/g,'');
const qroot=s=>s.split('.')[0];
const labelFor=(a,b,n)=>a+b+'.'+key(n);
const boardRef=p=>String(p).match(/\b\d{4}\/\d[HF]\b/i)?.[0]?.toUpperCase();
function readWithdrawals(pages,issues){
  const removed=new Map(),noticePages=new Set();
  for(const [i,p] of pages.entries()){
    if(!notice(p))continue;
    noticePages.add(i+1);
    const stats=lines(p);
    for(const l of stats){
      const m=l.match(/^Question\s+(\d{1,2})\s+[\d.]+\s*\((\d{1,3})\)$/i);
      if(!m)continue;
      const r=m[1].padStart(2,'0'),total=Number(m[2]);
      const items=stats.map(x=>x.match(/^(\d{2})\.(\d{1,2})\s+[\d.]+\s*\((\d{1,3})\)$/)).filter(x=>x&&x[1]===r);
      const sum=items.reduce((n,x)=>n+Number(x[3]),0);
      if(total>0&&sum===total&&new Set(items.map(x=>x[2])).size===items.length)removed.set(r,total);
      else issues.push('Could not verify the printed marks of withdrawn question '+Number(r)+'.');
    }
    if(!removed.size)issues.push('A withdrawal notice is present; confirm which question and marks were removed.');
  }
  return {removed,noticePages};
}
function choicesFor(node){
  const tick=/^tick\s+(?:one|two|three|four|\d+)\s+box(?:es)?\.?$/i;
  const all=[...node.body,...node.after];
  const found=all.findIndex(x=>tick.test(x));
  if(found<0)return null;
  const stem=all[found];
  let after=all.slice(found+1).filter(x=>!footer(x)&&!/^\d+$/.test(x)&&!/^figure\s+\d+$/i.test(x));
  if(!after.length)return {instruction:stem,choices:[],uncertain:true};
  let values=[];
  // Diagram-only choices, e.g. A B C; the diagram itself is retained.
  if(after.length===1&&/^[A-H](?:\s+[A-H])+$/.test(after[0]))values=after[0].split(' ').map(c=>'Option '+c);
  else if(after.every(s=>/^[A-H][.)\s]+\S/.test(s)))values=after.map(s=>s.replace(/^[A-H][.)\s]+/,''));
  else if(after.some(s=>/[.!?]$/.test(s))){
    let pending='';
    for(const l of after){pending= [pending,l].filter(Boolean).join(' ');if(/[.!?]$/.test(l)){values.push(pending);pending='';}}
    if(pending)return {instruction:stem,choices:[],uncertain:true};
  }else values=after;
  if(values.length<2||values.length>8)return {instruction:stem,choices:[],uncertain:true};
  return {instruction:stem,choices:values.map((v,i)=>String.fromCharCode(65+i)+' '+v),uncertain:false};
}
export function detectAqaPaperParts(pages,schemePages=[]){
  // Distinct boxed labels prevent taking over ordinary decimal labels or
  // numeric graph/table lines in other exam boards' papers.
  if(pages.flatMap(lines).filter(s=>boxed.test(s)&&leaf.test(s)).length<2)return null;
  const issues=[],{removed,noticePages}=readWithdrawals(pages,issues);
  const coverTotals=new Set(pages.slice(0,2).map(p=>clean(p).match(totalCover)).filter(Boolean).map(m=>Number(m[1])));
  const originalTotal=coverTotals.size===1?[...coverTotals][0]:null;
  const declaredTotal=originalTotal==null?null:originalTotal-[...removed.values()].reduce((a,b)=>a+b,0);
  if(coverTotals.size>1)issues.push('Conflicting printed paper totals.');
  if(declaredTotal==null)issues.push('No reliable original paper total found. Confirm the total marks yourself.');
  if(declaredTotal!=null&&declaredTotal<1)issues.push('Withdrawn marks do not leave a valid paper total.');
  const nodes=[],rootPages=new Map(),groupTotals=new Map(),seen=new Set(),groups=[];
  let current=null,lastRoot=null;
  for(const [i,p] of pages.entries()){
    const page=i+1;
    if(i===0||noticePages.has(page))continue;
    const ls=lines(p);
    // A printed boxed group total is located immediately before the turn-over
    // / end / page footer, not arbitrary graph values elsewhere.
    const end=ls.filter(s=>!footer(s));
    const candidate=end.at(-1)?.match(/^(\d{1,3})$/);
    let pageRoot=null,lastOnPage=null;
    for(const [j,line0] of ls.entries()){
      const line=line0.replace(/\s+box$/i,'').trim();
      if(!line||footer(line0)||(/^\d+$/.test(line)&&j===0))continue;
      const m=line.match(leaf);
      if(m){
        const label=labelFor(m[1],m[2],m[3]),r=qroot(label);
        if(removed.has(r)){issues.push('A withdrawn question still appears as a live answer part: '+label+'.');continue;}
        if(seen.has(label)){issues.push('Duplicate question label '+label+'.');continue;}
        seen.add(label);pageRoot=r;lastOnPage=label;
        if(lastRoot!==r){groups.push(r);lastRoot=r;}
        if(!rootPages.has(r))rootPages.set(r,page);
        const score=m[4].match(mark);
        current={label,r,page,end:page,body:[score?m[4].slice(0,score.index).trim():m[4]],after:[],points:score?Number(score[1]):null,nodesIndex:nodes.length};
        nodes.push(current);continue;
      }
      const rm=line.match(rootLabel);
      if(rm&&!leaf.test(line)){
        const r=rm[1]+rm[2];
        // Graph ticks are numeric-only; this root marker has a textual stem.
        if(!rootPages.has(r))rootPages.set(r,page);
        continue;
      }
      if(!current)continue;
      if(current.points==null){
        const score=line.match(mark);
        if(score){const prefix=line.slice(0,score.index).trim();if(prefix)current.body.push(prefix);current.points=Number(score[1]);current.end=page;}
        else if(!/^\d+$/.test(line))current.body.push(line);
      }else if(page===current.page){
        if(candidate&&line===candidate[0]&&j===ls.lastIndexOf(line0))continue;
        current.after.push(line);
      }
    }
    if(pageRoot&&lastOnPage&&candidate){
      const max=Number(candidate[1]);
      if(max>0&&max<=100)groupTotals.set(pageRoot,{total:max,last:lastOnPage});
    }
  }
  const rows=[];
  for(const n of nodes){
    if(!Number.isInteger(n.points)||n.points<1||n.points>100)issues.push('Check printed marks for '+n.label+'.');
    const maybe=choicesFor(n);
    const body=n.body.filter(s=>!/^tick\s+(?:one|two|three|four|\d+)\s+boxes?\.?$/i.test(s)).join('\n');
    const endNext=nodes[n.nodesIndex+1];let start=n.page,end=n.end;
    const rootPage=rootPages.get(n.r)||n.page;
    if(n.page>rootPage)start=Math.max(rootPage,n.page-1);
    // An image/graph may appear on the very next page before the next question.
    if(endNext&&endNext.r===n.r&&endNext.page>n.page&&/\b(?:graph|figure|diagram)\b/i.test(body)){
      for(let p=n.page+1;p<=endNext.page;p++){
        const before=lines(pages[p-1]).slice(0,15).find(s=>/^figure\s+\d+/i.test(s));
        if(before)end=p;
      }
    }
    if(maybe?.uncertain)issues.push('Check multiple-choice options for '+n.label+'.');
    const prompt=[body,maybe?.instruction,...(maybe?.choices||[])].filter(Boolean).join('\n');
    if(!prompt.trim())issues.push('Check question text for '+n.label+'.');
    rows.push({question_number:n.label,prompt,marks_available:n.points??'',question_type:maybe&&!maybe.uncertain?'mcq':n.points>=4?'extended':'short',expected_answer:'',tolerance:0,area:{source_pages:[start,Math.min(pages.length,end)]}});
  }
  for(const r of groups){
    const group=rows.filter(x=>qroot(x.question_number)===r),labels=group.map(x=>Number(x.question_number.split('.')[1]));
    if(labels.some((v,i)=>v!==i+1))issues.push('Missing or out-of-order parts in question '+Number(r)+'.');
    const last=group.at(-1)?.question_number,printed=groupTotals.get(r);
    // A single spare answer label (1 or 2) could look like a total. Only
    // accept the final part's end-of-page number and reconcile its sum.
    if(!printed||printed.last!==last)issues.push('Could not verify the printed total for question '+Number(r)+'.');
    else if(group.reduce((a,q)=>a+(Number(q.marks_available)||0),0)!==printed.total)issues.push('Detected marks do not match the printed total for question '+Number(r)+'.');
  }
  const allRoots=[...new Set([...groups,...removed.keys()])].sort((a,b)=>Number(a)-Number(b));
  if(allRoots.some((r,i)=>Number(r)!==i+1)||new Set(groups).size!==groups.length)issues.push('Missing or out-of-order question groups.');
  const sum=rows.reduce((a,r)=>a+(Number(r.marks_available)||0),0);
  if(declaredTotal!=null&&sum!==declaredTotal)issues.push('Detected marks ('+sum+') do not match the adjusted paper total ('+declaredTotal+').');
  if(schemePages.length){
    const paperRef=pages.map(boardRef).find(Boolean),schemeRef=schemePages.map(boardRef).find(Boolean);
    if(paperRef&&schemeRef&&paperRef!==schemeRef)issues.push('Paper and mark scheme identifiers differ.');
    const labels=new Set(),schemeTotals=[];
    const maxRoot=Math.max(0,...allRoots.map(Number))+1;
    for(const p of schemePages){if(notice(p))continue;for(const l of lines(p)){
      // Ignore decimal calculation results such as 32.1 or 75.7, rather
      // than mistaking them for numbered question rows. Cover/group totals
      // independently constrain the plausible root range.
      const m=l.match(/^(\d{2})\s*\.\s*(\d{1,2})(?=\s|$)/);
      if(m&&Number(m[1])>=1&&Number(m[1])<=maxRoot)labels.add(m[1]+'.'+m[2]);
      const t=l.match(/^Total\s+(\d{1,3})$/i);if(t)schemeTotals.push(Number(t[1]));
    }}
    if(!labels.size||rows.some(r=>!labels.has(r.question_number))||[...labels].some(l=>!seen.has(l)))issues.push('Could not reliably reconcile the mark scheme question labels. Review the paper marks.');
    const printedTotals=groups.map(r=>groupTotals.get(r)?.total);
    if(schemeTotals.length!==printedTotals.length||schemeTotals.some((v,i)=>v!==printedTotals[i]))issues.push('Could not verify that the mark scheme and paper question totals agree.');
  }
  if(!rows.length)issues.push('No question parts could be detected.');
  if(rows.length>300)issues.push('More than 300 question parts were detected.');
  return {rows,declaredTotal,uncertain:issues.length>0,issues:[...new Set(issues)],withdrawnQuestions:[...removed.keys()]};
}
