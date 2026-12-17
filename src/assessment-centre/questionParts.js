// Read labels in document order. Never invent missing Roman numerals or marks.
const roman = /^(?:i{1,3}|iv|vi{0,3}|ix|x(?:i{1,3})?)$/i;
const part = /^\s*(?:\(\s*([a-z]{1,5})\s*\)|([a-z]{1,5})[.)](?=\s|$))/i;
const marks = /\s*(?:\[(\d{1,2})(?:\s*marks?)?\]|\((\d{1,2})(?:\s*marks?)?\)|(\d{1,2})\s+marks?)\s*$/i;
export function detectParts(source) {
  let number = '', letter = '', current;
  const nodes = [];
  for (const original of source.normalize('NFKC').split(/\r?\n/)) {
    let line = original.trim().replace(/\s+/g, ' ');
    if (!line || /^(?:page \d+|turn over|total (?:for|marks)|do not write|blank page|[.*_\s]{3,})/i.test(line)) continue;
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
      current = { label, lines: [] };
      nodes.push(current);
    }
    if (!current) continue;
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
    const prompt = [...stems, node].map(n => n.lines.join(' ')).filter(Boolean).join('\n');
    rows.push({ question_number: node.label, prompt, marks_available: node.points ?? '',
      question_type: node.points >= 4 ? 'extended' : 'short', expected_answer: '', tolerance: 0 });
  }
  return rows;
}
