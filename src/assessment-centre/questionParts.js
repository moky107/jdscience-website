import {detectAqaPaperParts} from './aqaPaperParts.js';

// Read labels in document order. Never invent missing Roman numerals or marks.
const roman = /^(?:i{1,3}|iv|vi{0,3}|ix|x(?:i{1,3})?)$/i;
const part = /^\s*(?:\(\s*([a-z]{1,5})\s*\)|([a-z]{1,5})[.)](?=\s|$))/i;
const choicePattern = /^([A-H])(?:[.):]|\s)\s*(\S.*)$/;
export function choiceOptions(prompt='') {
  const lines=String(prompt).split(/\r?\n/);
  const parse=pattern=>lines.map(line=>line.trim().match(pattern)).filter(Boolean).map(m=>({letter:m[1],text:m[2]}));
  const valid=choices=>choices.length>=2&&new Set(choices.map(c=>c.letter)).size===choices.length&&choices[0].letter==='A'&&choices[1].letter==='B';
  // Explicit option punctuation takes precedence. A normal stem beginning
  // “A student…” is not an option, even though older booklet choices use spaces.
  const explicit=parse(/^([A-H])[.):]\s*(\S.*)$/);
  if(valid(explicit))return explicit;
  const choices=parse(choicePattern);
  return valid(choices)?choices:[];
}
const marks = /\s*(?:\[(\d{1,2})(?:\s*marks?)?\]|\((\d{1,2})(?:\s*marks?)?\)|(\d{1,2})\s+marks?)\s*$/i;
export function detectParts(source, { includePages = false } = {}) {
  let number = '', letter = '', current, sourcePage = 1;
  const nodes = [];
  const originals=source.normalize('NFKC').split(/\r?\n/);
  for (const [lineIndex,original] of originals.entries()) {
    if (original === '\f') { sourcePage++; continue; }
    let line = original.trim().replace(/\s+/g, ' ');
    if (!line || /^(?:page \d+|turn over|total (?:for|marks)|do not write|blank page|[.*_\s]{3,})/i.test(line)) continue;
    // Options in a lettered consecutive list are not sub-question labels.
    const option=line.match(choicePattern);
    const following=originals.slice(lineIndex+1,lineIndex+4).some(l=>{const m=l.trim().match(choicePattern);return m&&m[1]==='B'});
    if(current&&option&&((option[1]==='A'&&following)||current.options)){
      current.options=true; const optionScore=line.match(marks); current.lines.push(optionScore?line.slice(0,optionScore.index).trim():line); if(optionScore)current.points=Number(optionScore[1]||optionScore[2]||optionScore[3]); continue;
    }
    const score = line.match(marks);
    if (score) line = line.slice(0, score.index).trim();
    line = line.replace(/^Q(?:uestion)?\s*(?=\d)/i, "").replace(/^(\d{1,3})([a-z])(?=\s|\(|$)/i, '$1($2)');
    const main = line.match(/^(?:Q(?:uestion)?\s*)?(\d{1,3})(?:\s*\.\s*(\d{1,2}))?[.)]?(?=\s|[(]|$)/i);
    let label = '';
    if (main) {
      number = main[1] + (main[2] ? '.' + main[2] : '');
      letter = '';
      label = number;
      line = line.slice(main[0].length).trim();
    }
    for (let j = 0; j < 2 && number; j++) {
      const match = line.match(part) || line.match(/^([IVX]{1,5})(?=\s|$)/);
      if (!match) break;
      const token = (match[1] || match[2]).toLowerCase();
      if (roman.test(token) && !(letter === '(h)' && token === 'i')) {
        label = number + letter + '(' + token + ')';
      } else if (token.length === 1) {
        letter = '(' + token + ')';
        label = number + letter;
      } else break;
      line = line.slice(match[0].length).trim();
    }
    if (label) {
      current = { label, lines: [], sourcePage, endPage:sourcePage };
      nodes.push(current);
    }
    if (!current) continue;
    if (current.points==null) current.endPage=sourcePage;
    if (line && current.points == null) current.lines.push(line.replace(/[._]{4,}/g, '').trim());
    if (score) current.points = Number(score[1] || score[2] || score[3]);
  }
  const rows = [], stems = [];
  for (const [i, node] of nodes.entries()) {
    while (stems.length && !node.label.startsWith(stems.at(-1).label + '(')) stems.pop();
    if (node.points == null && nodes[i + 1]?.label.startsWith(node.label + '(')) {
      stems.push(node);
      continue;
    }
    if (!node.lines.length && node.points == null && /^\d+$/.test(node.label)) continue;
    const prompt = [...stems, node].map(n => n.lines.join('\n')).filter(Boolean).join('\n');
    rows.push({ question_number: node.label, prompt, marks_available: node.points ?? '',
      question_type: choiceOptions(prompt).length ? 'mcq' : node.points >= 4 ? 'extended' : 'short', expected_answer: '', tolerance: 0, ...(includePages ? {source_page:node.sourcePage,source_start_page:Math.min(node.sourcePage,...stems.map(s=>s.sourcePage)),source_end_page:node.endPage} : {}) });
  }
  return rows;
}


// A page hint is advisory: the full original is always available and manually navigable.
// Do not jump on repeated or unrecognised labels (including scanned/image-only pages).
export function questionPageHints(pages, questions) {
  const rows=detectParts(pages.join('\n\f\n'),{includePages:true});
  const hints={};
  for(const q of questions){
    const label=String(q.question_number).replace(/\s+/g,'').toLowerCase();
    const matches=rows.filter(r=>r.question_number.toLowerCase()===label);
    if(matches.length===1 && matches[0].source_page>0 && matches[0].source_page<=pages.length) hints[q.id]=matches[0].source_page;
  }
  return hints;
}

// Map displayed questions to original page ranges, including shared diagrams in earlier
// sub-parts and pages falling between labels. Full pages are retained rather than guessing crops.
export function questionSourceRanges(pages, questions) {
  const rows=detectParts(pages.join('\n\f\n'),{includePages:true});
  const key=q=>String(q.question_number||'').replace(/\s+/g,'').toLowerCase();
  const root=q=>key(q).split(/[.(]/)[0];
  const unique=new Map();
  for(const q of questions){const matches=rows.filter(r=>key(r)===key(q));if(matches.length===1)unique.set(key(q),matches[0]);}
  const result={};
  for(const q of questions){
    const row=unique.get(key(q));if(!row)continue;
    const group=questions.filter(x=>root(x)===root(q)).map(x=>unique.get(key(x))).filter(Boolean);
    const start=Math.min(...group.map(r=>r.source_start_page));
    let end=Math.max(...group.map(r=>Math.max(r.source_page,r.source_end_page)));
    const next=questions.filter(x=>root(x)!==root(q)).map(x=>unique.get(key(x))).filter(r=>r&&r.source_start_page>end).sort((a,b)=>a.source_start_page-b.source_start_page)[0];
    // Image-only continuation pages before the next known question must not vanish.
    if(next)end=Math.max(end,next.source_start_page-1);
    else if(questions.at(-1)&&root(questions.at(-1))===root(q))end=pages.length;
    result[q.id||key(q)]=[start,Math.min(pages.length,end)];
  }
  return result;
}
export function sourceRangeFor(question,hints={}){
  const saved=question?.area?.source_pages;
  const key=question?.id||String(question?.question_number||'').replace(/\s+/g,'').toLowerCase();
  return saved||hints[key]||(question?.area?.page?[question.area.page,question.area.page]:null);
}

// Uploaded paper extraction is deliberately stricter than the free-form editor.
// Bare page numbers, answer lines, figure scales and numerical data must never
// become question IDs. Where available the mark scheme is a separate cross-check,
// not a source of learner-visible answers.
// The PDF text layer can place the vertical page-margin warning on the same
// baseline as a real question label, printed mark or group total.
const paperLine = s => String(s||'').normalize('NFC')
  .replace(/DO\s+NOT\s+WRITE\s+IN\s+THIS\s+AREA/gi,' ')
  .trim().replace(/\s+/g,' ');
const LABEL_TOKEN = /^[*\s]*\(\s*([a-z]{1,5})\s*\)/i;
const TOTAL_ROOT = /^\(?\s*total\s+(?:for\s+)?question\s*(\d{1,3})\s*(?:=|:)\s*(\d{1,3})\s*marks?\s*\)?$/i;
const TOTAL_PAPER = /\b(?:total\s+marks?\s+for\s+(?:this\s+|the\s+)?paper\s*(?:is|=|:)\s*(\d{1,4})|total\s+for\s+(?:this\s+|the\s+)?paper\s*(?:is|=|:)\s*(\d{1,4})|total\s+marks?\s*[:=]\s*(\d{1,4}))\b/i;
const ignorePaperLine = line => !line || /^\d+(?:\s+\d+)*$/.test(line) ||
  /^(?:page\s+\d+|turn over|do not write|blank page|\*?[A-Z]\d{4,}[A-Z]*\d*\*?(?:\s+turn over)?|[.*_·•\s]{3,})$/i.test(line) ||
  /(?:\.\s*){5,}/.test(line) || /^(?:©|copyright)/i.test(line);
const labelKey = label => String(label).toLowerCase().replace(/\s/g,'');
function totalInPages(pages){
  const totals=new Set();
  for(const line of pages.flatMap(p=>String(p).split(/\r?\n/))){
    const m=paperLine(line).match(TOTAL_PAPER);
    if(m)totals.add(Number(m[1]||m[2]||m[3]));
  }
  return {total:totals.size===1?[...totals][0]:null,conflict:totals.size>1};
}
function explicitSchemeRows(pages,paperTotals=new Map(),declaredTotal=null){
  const rows=[], duplicates=new Set(), roots=new Map();
  const scoreAtEnd=text=>text.match(/\((\d{1,3})\)\s*(?:exp|comp|grad|cler|recall)?\s*$/i) ||
    text.match(/\[(\d{1,3})(?:\s*marks?)?\]\s*$/i);
  for(const page of pages){
    const lines=String(page).split(/\r?\n/).map(paperLine).filter(Boolean);
    for(const [i,line] of lines.entries()){
      const rootTotal=line.match(TOTAL_ROOT);
      if(rootTotal){
        if(roots.has(rootTotal[1])&&roots.get(rootTotal[1])!==Number(rootTotal[2]))duplicates.add(rootTotal[1]);
        roots.set(rootTotal[1],Number(rootTotal[2]));continue;
      }
      // Exam board tables can print the star before the root or part, or
      // use a compact starred label such as 9c*. Do not treat numeric units
      // and arbitrary decimals in answer-text as question rows.
      const m=line.match(/^\*?\s*(\d{1,3}(?:\.\d{1,2})?)\s*\*?\s*((?:\(\s*[a-z]{1,5}\s*\)\s*){1,2})\*?\s*(.*)$/i);
      const compact=!m&&line.match(/^\*?\s*(\d{1,3})([a-z])\s*\*\s*(.*)$/i);
      if(!m&&!compact)continue;
      const root=m?m[1]:compact[1], label=labelKey(root+(m?m[2]:'('+compact[2]+')'));
      const text=(m?m[3]:compact[3]).trim();
      if(paperTotals.size&&!paperTotals.has(root))continue;
      let max=scoreAtEnd(text);
      // A narrow marks column may wrap onto the next baseline. Accept an
      // explicit standalone score, or the first content line of a row
      // whose label was on its own line. Verify its group sum below.
      if(!max&&lines[i+1]){
        const next=lines[i+1];
        if(/^\(\d{1,3}\)$/.test(next)||(!text&&!/^\*?\s*\d{1,3}\s*\*?\s*\(/.test(next)))max=scoreAtEnd(next);
      }
      if(!max)continue;
      const points=Number(max[1]);
      if(points<1||points>100)continue;
      if(rows.some(r=>r.label===label)){duplicates.add(label);continue;}
      rows.push({label,points,root});
    }
  }
  let verified=rows.length>0&&!duplicates.size;
  // Printed totals independently check the scheme; an incomplete scheme
  // cannot drive the paper parser or supply missing marks.
  const totals=roots.size?roots:paperTotals;
  if(!totals.size&&declaredTotal==null)verified=false;
  for(const [n,total] of totals)if(rows.filter(r=>r.root===n).reduce((a,r)=>a+r.points,0)!==total)verified=false;
  for(const [n,total] of paperTotals)if(roots.has(n)&&roots.get(n)!==total)verified=false;
  if(paperTotals.size&&rows.some(r=>!paperTotals.has(r.root)))verified=false;
  if(declaredTotal!=null&&rows.reduce((a,r)=>a+r.points,0)!==declaredTotal)verified=false;
  const rootOrder=rows.map(r=>Number(r.root));
  if(rootOrder.some((n,i)=>i>0&&n<rootOrder[i-1]))verified=false;
  return {rows,verified,duplicates,roots};
}

export function detectPaperParts(pages,schemePages=[]){
  pages=(Array.isArray(pages)?pages:[pages]).map(String);
  schemePages=(Array.isArray(schemePages)?schemePages:schemePages?[schemePages]:[]).map(String).filter(Boolean);
  const {total:declaredTotal,conflict}=totalInPages(pages);
  const printedTotals=new Map();
  for(const raw of pages.flatMap(p=>String(p).split(/\r?\n/))){
    const rt=paperLine(raw).match(TOTAL_ROOT);
    if(rt)printedTotals.set(rt[1],Number(rt[2]));
  }
  // Recognisable parenthesised question totals are independent evidence of
  // this layout. Graph tick text in a specimen paper can accidentally look
  // like AQA boxed decimal labels; never let that override printed totals.
  const aqa=printedTotals.size>=2?null:detectAqaPaperParts(pages,schemePages);
  if(aqa)return aqa;
  const scheme=explicitSchemeRows(schemePages,printedTotals,declaredTotal);
  const expected=new Map(scheme.verified?scheme.rows.map(r=>[r.label,r.points]):[]);
  const expectedRoots=scheme.verified?[...new Set(scheme.rows.map(r=>r.root))]:[];
  const groupTotals=new Map(), nodes=[];
  const hasPrintedGroupTotals=printedTotals.size>0;
  let root='',letter='',current=null,rootClosed=false,seenQuestion=false,finished=false;
  const issues=[];
  const leafSeen=new Set();
  function addNode(label,page,text=''){
    current={label,root,lines:[],firstPage:page,lastPage:page,points:null,options:[]};
    if(text)current.lines.push(text);
    nodes.push(current);
  }
  function finishedRoot(){
    if(!root)return true;
    if(rootClosed)return true;
    const parts=scheme.verified?scheme.rows.filter(r=>r.root===root):[];
    return parts.length>0&&parts.every(r=>leafSeen.has(r.label));
  }
  for(const [index,rawPage] of pages.entries()){
    const page=index+1;
    for(const raw of rawPage.split(/\r?\n/)){
      let line=paperLine(raw);
      if(!line)continue;
      const rt=line.match(TOTAL_ROOT);
      if(rt){
        const n=rt[1],total=Number(rt[2]);
        if(groupTotals.has(n)&&groupTotals.get(n)!==total)issues.push('Conflicting printed total for question '+n+'.');
        groupTotals.set(n,total);if(n===root)rootClosed=true;
        continue;
      }
      if(seenQuestion&&/^total\s+for\s+(?:this\s+|the\s+)?paper\s*(?:=|:)/i.test(line)){finished=true;continue;}
      if(finished||ignorePaperLine(line))continue;
      // Mark-only lines are processed before label detection.
      const onlyScore=line.match(/^\((\d{1,3})(?:\s*marks?)?\)$|^\[(\d{1,3})(?:\s*marks?)?\]$/i);
      if(onlyScore&&current&&current.points==null){
        const n=Number(onlyScore[1]||onlyScore[2]);
        if(n>0&&n<=100){current.points=n;current.lastPage=page;leafSeen.add(current.label);}
        continue;
      }
      let nextRoot=null,tail=line.replace(/^\*\s*/,'');
      const main=tail.match(/^(?:Q(?:uestion)?\s*)?(\d{1,3}(?:\.\d{1,2})?)(?:[.)])?(?=\s|\()/i);
      if(main){
        const n=main[1],rest=tail.slice(main[0].length).trim().replace(/^\*\s*/,'');
        const nextKnown=expectedRoots[expectedRoots.indexOf(root)+1];
        const sequence=!root?(!expectedRoots.length?n==='1':n===expectedRoots[0]):
          (expectedRoots.length?n===nextKnown:Number(n.split('.')[0])===Number(root.split('.')[0])+1||n.startsWith(root+'.'));
        const hasPart=LABEL_TOKEN.test(rest);
        // A numbered root with words may be a question stem; numeric-only data or
        // a graph tick is not one. Scheme-backed roots cannot start until the
        // previous group is accounted for or its printed total closes it.
        const words=/^[A-Za-z][\p{L}\s]/u.test(rest)||/^[A-Za-z]\s/.test(rest);
        const canStart=(!root||finishedRoot()||(!scheme.verified&&!hasPrintedGroupTotals&&current?.points!=null))&&sequence&&(hasPart||words);
        if(canStart){nextRoot=n;root=n;letter='';rootClosed=false;tail=rest;seenQuestion=true;}
      }
      if(!root)continue;
      let label=nextRoot||'',tokens=0;
      while(tokens<2){
        const m=tail.match(LABEL_TOKEN);
        if(!m)break;
        const token=m[1].toLowerCase();
        // Prefer the explicit next label in a recognised scheme for ambiguous
        // roman-letter transitions, e.g. (i) as a subpart versus the ninth letter.
        const asLetter=root+'('+token+')',asRoman=root+letter+'('+token+')';
        const romanCandidate=roman.test(token)&&letter&&!(letter==='(h)'&&token==='i');
        if(romanCandidate&&(!expected.has(asLetter)||expected.has(asRoman)||(scheme.verified&&scheme.rows.some(r=>r.label.startsWith(asRoman+'('))))){
          label=asRoman;
        }else if(token.length===1){
          letter='('+token+')';label=asLetter;
        }else if(roman.test(token)){label=root+letter+'('+token+')';}
        else break;
        tail=tail.slice(m[0].length).trim();tokens++;
      }
      // Carry the original context of shared stems, but never reset the current
      // question from an unrelated numeric line encountered on a graph.
      if(label){
        const matchesScheme=expected.has(label)||scheme.rows.some(r=>r.label.startsWith(label+'('));
        if(scheme.verified && !matchesScheme){
          // A real unexpected part must be reviewed, not silently discarded.
          issues.push('Unexpected question label '+label+'.');
        }
        const score=tail.match(marks);
        if(score)tail=tail.slice(0,score.index).trim();
        addNode(label,page,tail);
        if(score){const n=Number(score[1]||score[2]||score[3]);if(n>0&&n<=100){current.points=n;leafSeen.add(current.label);}}
        continue;
      }
      if(!current)continue;
      // Letter choices are often printed AFTER the score. Keep their actual
      // text and ordering. Don't classify a single letter in a diagram as MCQ.
      const choice=line.match(choicePattern);
      if(choice && ((choice[1]==='A'&&current.options.length===0)||choice[1]===String.fromCharCode(65+current.options.length))){
        current.options.push({letter:choice[1],text:choice[2]});current.lastPage=page;continue;
      }
      if(current.points==null){
        const score=line.match(marks);
        const body=score?line.slice(0,score.index).trim():line;
        if(body)current.lines.push(body);
        current.lastPage=page;
        if(score){const n=Number(score[1]||score[2]||score[3]);if(n>0&&n<=100){current.points=n;leafSeen.add(current.label);}}
      }
    }
  }
  const rows=[],stems=[],seen=new Set();
  for(const [i,node] of nodes.entries()){
    while(stems.length&&!node.label.startsWith(stems.at(-1).label+'('))stems.pop();
    if(node.points==null&&nodes[i+1]?.label.startsWith(node.label+'(')){stems.push(node);continue;}
    if(seen.has(node.label)){issues.push('Duplicate question label '+node.label+'.');continue;}
    seen.add(node.label);
    const matches=expected.get(node.label);
    const mark=node.points??matches??'';
    if(node.points==null)issues.push('Check printed marks for '+node.label+'.');
    if(matches!=null&&node.points!=null&&matches!==node.points)issues.push('Paper and mark scheme disagree on marks for '+node.label+'.');
    const text=[...stems,node].map(n=>n.lines.join('\n')).filter(Boolean).join('\n');
    const choices=node.options.length>=2&&node.options[0].letter==='A'&&node.options[1].letter==='B'?node.options:[];
    const prompt=[text,...choices.map(c=>c.letter+' '+c.text)].filter(Boolean).join('\n');
    if(!prompt.trim())issues.push('Check text for '+node.label+'.');
    const start=Math.min(node.firstPage,...stems.map(s=>s.firstPage));
    const next=nodes.slice(i+1).find(n=>n.firstPage>node.lastPage);
    // Include continuation answer pages before the next question when no explicit blank-page marker appears.
    let end=node.lastPage;
    if(next&&next.firstPage>end+1){
      for(let p=end+1;p<next.firstPage;p++){
        if(/\bBLANK PAGE\b/i.test(pages[p-1]))break;
        end=p;
      }
    }
    rows.push({question_number:node.label,prompt,marks_available:mark,
      question_type:choices.length?'mcq':Number(mark)>=4?'extended':'short',
      expected_answer:'',tolerance:0,area:{source_pages:[start,Math.min(pages.length,end)]}});
  }
  if(schemePages.length){
    // An independently printed scheme total that contradicts the paper is
    // a real disagreement, not merely an unfamiliar mark-table layout.
    for(const [n,total] of scheme.roots)if(printedTotals.has(n)&&printedTotals.get(n)!==total)
      issues.push('Paper and mark scheme disagree on total marks for question '+n+'.');
    if(!scheme.verified)issues.push('Could not reliably reconcile the uploaded mark scheme. Review question labels and marks.');
    if(scheme.verified)for(const r of scheme.rows)if(!seen.has(r.label))issues.push('Paper part '+r.label+' is missing from the detected questions.');
    if(scheme.verified&&rows.some(r=>!expected.has(r.question_number)))issues.push('One or more paper parts are not present in the mark scheme.');
  }
  if(conflict)issues.push('Conflicting printed paper totals.');
  if(declaredTotal==null)issues.push('No reliable printed total found. Confirm the total marks yourself.');
  if(!scheme.verified&&!hasPrintedGroupTotals)issues.push('No independently printed question totals or verified mark scheme structure. Confirm every part before publishing.');
  const sum=rows.reduce((a,r)=>a+(Number(r.marks_available)||0),0);
  if(declaredTotal!=null&&sum!==declaredTotal)issues.push('Detected marks ('+sum+') do not match the printed total ('+declaredTotal+').');
  for(const [n,total] of groupTotals)if(rows.filter(r=>r.question_number.split(/[.(]/)[0]===n).reduce((a,r)=>a+(Number(r.marks_available)||0),0)!==total)issues.push('Detected marks do not match the printed total for question '+n+'.');
  if(!rows.length)issues.push('No question parts could be detected.');
  if(rows.length>300)issues.push('More than 300 question parts were detected.');
  return {rows,declaredTotal,uncertain:issues.length>0,issues:[...new Set(issues)]};
}
