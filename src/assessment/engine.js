export const blankQuestion = () => ({ id: crypto.randomUUID(), label: '', prompt: '', criteria: [] });
export const blankCriterion = () => ({ text: '', mode: 'review', answers: [], tolerance: 0 });
const normal = s => String(s ?? '').toLowerCase().normalize('NFKC').replace(/[−–]/g, '-').trim().replace(/\s+/g, ' ');
export function validateScheme(s) {
  if (!s || typeof s.title !== 'string' || !s.title.trim() || !Array.isArray(s.questions) || !s.questions.length) throw Error('Add a title and at least one question.');
  if (s.questions.length > 100) throw Error('A scheme can contain up to 100 questions.');
  const labels = new Set();
  for (const q of s.questions) {
    if (!q.label?.trim() || labels.has(q.label.trim()) || !Array.isArray(q.criteria) || !q.criteria.length || q.criteria.length > 30) throw Error('Each question needs a unique label and 1–30 marking points.');
    labels.add(q.label.trim());
    for (const c of q.criteria) {
      if (!c.text?.trim() || !['review','exact','number'].includes(c.mode)) throw Error('Each marking point needs a description and marking method.');
      if (c.mode !== 'review' && (!Array.isArray(c.answers) || !c.answers.length || c.answers.some(a => !String(a).trim()))) throw Error('Automatic points need accepted answers.');
      if (c.mode === 'number' && (c.answers.some(a => !Number.isFinite(Number(a))) || !Number.isFinite(Number(c.tolerance)) || Number(c.tolerance) < 0)) throw Error('Numeric answers and tolerance must be valid.');
    }
  }
  return s;
}
export function suggestPoint(c, response) {
  const r = normal(response);
  if (!r) return { awarded: false, reason: 'No response', reviewed: false };
  if (c.mode === 'exact') {
    const match = c.answers.some(a => normal(a) === r);
    return { awarded: match, reason: match ? 'Matches an accepted answer' : 'No exact match; check alternatives', reviewed: false };
  }
  if (c.mode === 'number') {
    const n = /^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(r) ? Number(r) : NaN;
    const match = Number.isFinite(n) && c.answers.some(a => Math.abs(n - Number(a)) <= Number(c.tolerance) + 1e-10);
    return { awarded: match, reason: match ? 'Within tolerance' : 'Check value and units', reviewed: false };
  }
  return { awarded: false, reason: 'Teacher judgement required', reviewed: false };
}
export function totals(scheme, answers, decisions = {}) {
  let earned = 0, available = 0, reviewed = 0;
  for (const q of scheme.questions) q.criteria.forEach((c, i) => {
    const d = decisions[q.id + ':' + i] || suggestPoint(c, answers[q.id]);
    available++; if (d.awarded) earned++; if (d.reviewed) reviewed++;
  });
  return { earned, available, reviewed, percent: available ? Math.round(1000 * earned / available) / 10 : 0 };
}
export function reportText(scheme, answers, decisions, candidate) {
  const t = totals(scheme, answers, decisions);
  return [scheme.title, 'Candidate: ' + (candidate || 'Anonymous'), 'Teacher-approved marks: ' + t.earned + '/' + t.available + ' (' + t.percent + '%)', ...scheme.questions.flatMap(q => [
    '', 'Question ' + q.label + ' — ' + q.prompt, 'Response: ' + (answers[q.id] || '(blank)'),
    ...q.criteria.map((c,i) => {
      const d = decisions[q.id + ':' + i];
      return (d?.awarded ? '[1]' : '[0]') + ' ' + c.text + (d?.feedback ? ' — ' + d.feedback : '');
    })
  ])].join('\n');
}
export const demoScheme = () => ({
  title: 'Practice assessment',
  questions: [
    { id: 'q1', label: '1', prompt: 'Name the gas produced when an acid reacts with a carbonate.', criteria: [{text:'Carbon dioxide',mode:'exact',answers:['carbon dioxide','CO2','CO₂'],tolerance:0}] },
    { id: 'q2', label: '2', prompt: 'Calculate 20% of 150.', criteria: [{text:'30',mode:'number',answers:['30'],tolerance:0}] },
    { id: 'q3', label: '3', prompt: 'Explain one function of the cell membrane.', criteria: [{text:'Controls movement of substances into and out of the cell',mode:'review',answers:[],tolerance:0}] }
  ]
});
