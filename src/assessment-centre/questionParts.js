// Read labels in document order. Never invent missing Roman numerals or marks.
const roman = /^(?:i{1,3}|iv|vi{0,3}|ix|x(?:i{1,3})?)$/i;
const part = /^\s*(?:\(\s*([a-z]{1,5})\s*\)|([a-z]{1,5})[.)](?=\s|$))/i;
const choicePattern = /^([A-H])(?:[.):]|\s)\s*(\S.*)$/;
export function choiceOptions(prompt='') {
  const lines=String(prompt).split(/\r?\n/);
  const choices=lines.map(line=>line.trim().match(choicePattern)).filter(Boolean).map(m=>({letter:m[1],text:m[2]}));
  return choices.length>=2 && new Set(choices.map(c=>c.letter)).size===choices.length && choices[0].letter==='A' && choices[1].letter==='B' ? choices : [];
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
