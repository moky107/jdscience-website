// Shared by the browser and the serverless API. No DOM or Node-only APIs here.

export const ASSESSMENT_TYPES = [
  ['exam', 'Exam'],
  ['homework', 'Homework'],
  ['end_of_topic', 'End-of-topic test'],
  ['plenary', 'Plenary assessment'],
  ['afl', 'AfL (assessment for learning)'],
  ['worksheet', 'Worksheet'],
];
export const RELEASE_OPTIONS = [
  ['immediately', 'Immediately after submission'],
  ['after_deadline', 'After the finish time'],
  ['teacher', 'When I choose to release them'],
];
export const QUESTION_TYPES = [
  ['mcq', 'Multiple choice'],
  ['numerical', 'Numerical'],
  ['short', 'Short answer'],
  ['extended', 'Extended response'],
];
export const QUALIFICATIONS = [
  'Primary (KS1/KS2)', 'KS3', 'GCSE', 'IGCSE', 'AS-Level', 'A-Level', 'BTEC', 'T-Level',
  'Cambridge Technical', 'Access to HE', 'Functional Skills', 'National 5', 'Scottish Higher',
  'IB Diploma', 'Apprenticeship', 'Higher Education', 'Other',
];
export const EXAM_BOARDS = [
  'AQA', 'Pearson Edexcel', 'OCR', 'WJEC / Eduqas', 'CCEA', 'SQA', 'Cambridge International',
  'NCFE', 'City & Guilds', 'IBO', 'Not applicable', 'Other',
];
export const ACCEPTED_FILES = '.pdf,.doc,.docx,.odt,.rtf,.png,.jpg,.jpeg,.webp,.gif';
export const ACCEPTED_EXTENSIONS = ['pdf', 'doc', 'docx', 'odt', 'rtf', 'png', 'jpg', 'jpeg', 'webp', 'gif'];

export const typeLabel = value => (ASSESSMENT_TYPES.find(([v]) => v === value) || [, value])[1];
export const releaseLabel = value => (RELEASE_OPTIONS.find(([v]) => v === value) || [, value])[1];

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I
export function accessCode(random = globalThis.crypto) {
  const bytes = new Uint8Array(6);
  random.getRandomValues(bytes);
  return Array.from(bytes, b => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}
export const normaliseCode = value => String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);

// ---------------------------------------------------------------- text helpers
export function normalise(value) {
  return String(value ?? '')
    .normalize('NFKD').replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[‘’]/g, "'").replace(/[−–—]/g, '-')
    .replace(/[^a-z0-9.+\-'%/ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Mark-scheme points: split on ; , | or new lines. "/" separates acceptable alternatives. */
export function markPoints(expected) {
  return String(expected || '')
    .split(/[;|\n,]+/)
    .map(point => point.split('/').map(normalise).filter(Boolean))
    .filter(alternatives => alternatives.length);
}

function containsPhrase(answer, phrase) {
  // Whole-word match that tolerates simple plurals (cell/cells, process/processes).
  const words = phrase.split(' ').map(w => escapeRe(w) + '(?:s|es)?');
  return new RegExp(`(?:^|[^a-z0-9])${words.join('\\s+')}(?:$|[^a-z0-9])`).test(answer);
}

// ---------------------------------------------------------------- numbers
const SUPERSCRIPT = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁻': '-' };

/** Reads the first number in a string, including standard form (3.2 x 10^4, 3.2e4, 3.2×10⁴). */
export function parseNumber(value) {
  let text = String(value ?? '').replace(/[⁰¹²³⁴-⁹⁻]/g, ch => '^' + SUPERSCRIPT[ch])
    .replace(/\^\^/g, '^').replace(/\^(-?)\^/g, '^$1').replace(/[−–]/g, '-').replace(/\s+/g, ' ').trim();
  text = text.replace(/(\d),(?=\d{3}(?!\d))/g, '$1');
  const match = text.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:\s*(?:x|×|\*)\s*10\s*\^?\s*\(?\s*([-+]?\d+)\s*\)?|e([-+]?\d+))?/i);
  if (!match) return null;
  const base = parseFloat(match[0].replace(/\s*(?:x|×|\*).*$/i, '').replace(/e.*$/i, ''));
  const exponent = match[1] ?? match[2];
  const number = exponent != null ? base * 10 ** Number(exponent) : base;
  return Number.isFinite(number) ? number : null;
}

/** "9.81 ± 0.05", "9.81 +/- 0.05" or "2.5 (2%)" style expected answers. */
export function expectedNumber(expected, tolerance = 0) {
  const text = String(expected ?? '');
  const parts = text.split(/±|\+\/-|\+-/);
  const value = parseNumber(parts[0]);
  let tol = Number(tolerance) || 0;
  if (parts[1] != null) {
    const percent = /%/.test(parts[1]);
    const n = parseNumber(parts[1]);
    if (n != null) tol = Math.max(tol, percent && value != null ? Math.abs(value) * n / 100 : Math.abs(n));
  }
  return { value, tolerance: tol };
}

// ---------------------------------------------------------------- marking
const round = (n, step = 0.5) => Math.round(n / step) * step;
const result = (suggested_mark, flag_status, ai_reasoning) => ({ suggested_mark, flag_status, ai_reasoning });

function mcqLetters(text) {
  const t = String(text || '').trim();
  if (/^\(?[a-h]\)?(?:\s*(?:,|&|and|\s)\s*\(?[a-h]\)?)*\.?$/i.test(t)) return [...new Set(t.replace(/\band\b/gi, ' ').toUpperCase().match(/[A-H]/g))].sort().join('');
  const lead = t.match(/^\(?([a-h])\)?\s*[).:\-]\s+/i);
  return lead ? lead[1].toUpperCase() : null;
}

function pointsMark(question, answer) {
  const marks = Number(question.marks_available) || 0;
  const points = markPoints(question.expected_answer);
  const text = normalise(answer);
  const matched = [], missing = [];
  for (const alternatives of points) (alternatives.some(a => containsPhrase(text, a)) ? matched : missing).push(alternatives[0]);
  // More points than marks means "any N from the list"; otherwise each point carries an equal share.
  const perPoint = points.length > marks ? 1 : (points.length ? marks / points.length : 0);
  const mark = Math.min(marks, round(matched.length * perPoint));
  return { marks, points, matched, missing, mark };
}

/** Suggests a mark and a traffic light for one answer. Every answer gets a suggestion. */
export function markAnswer(question, rawAnswer) {
  const marks = Number(question.marks_available) || 0;
  const answer = String(rawAnswer ?? '').trim();
  const type = question.question_type || 'short';
  const expected = String(question.expected_answer ?? '').trim();
  if (!answer) return result(0, 'red', 'No answer given.');
  if (!expected) return result(0, 'amber', 'No expected answer was entered for this question, so it needs a teacher decision.');

  if (type === 'mcq') {
    const want = mcqLetters(expected), got = mcqLetters(answer);
    const correct = want && got ? want === got : normalise(answer) === normalise(expected);
    return correct
      ? result(marks, 'green', `Matches the correct option (${want || expected}).`)
      : result(0, 'red', `Chose ${got || `"${answer.slice(0, 40)}"`}; the correct option is ${want || expected}.`);
  }

  if (type === 'numerical') {
    const { value, tolerance } = expectedNumber(expected, question.tolerance);
    const got = parseNumber(answer);
    if (value == null) return result(0, 'amber', 'The expected answer is not a number, so this needs checking.');
    if (got == null) return result(0, 'amber', 'Could not read a number in this answer. Please check it (it may be written in words).');
    const slack = tolerance + 1e-9 * Math.max(1, Math.abs(value), Math.abs(got));
    const within = Math.abs(got - value) <= slack;
    const range = tolerance ? ` (accepted ${value} ± ${tolerance})` : '';
    return within
      ? result(marks, 'green', `Read ${got}, which matches ${value}${range}.`)
      : result(0, 'red', `Read ${got}; expected ${value}${range}.`);
  }

  const p = pointsMark(question, answer);
  const detail = `Matched ${p.matched.length} of ${p.points.length} mark-scheme point${p.points.length === 1 ? '' : 's'}`
    + (p.matched.length ? `: ${p.matched.join(', ')}` : '') + (p.missing.length ? `. Not found: ${p.missing.join(', ')}` : '') + '.';

  if (type === 'extended') return result(p.mark, 'amber', `Extended response: suggested mark from key points only. ${detail} Please check the quality of the response.`);

  if (p.mark >= p.marks) return result(p.marks, 'green', detail);
  if (!p.matched.length && answer.split(/\s+/).length < 5) return result(0, 'red', detail);
  return result(p.mark, 'amber', `${detail} The answer may use different wording, so please check.`);
}

// ---------------------------------------------------------------- grades
const scale = (pairs) => pairs.map(([grade, min]) => ({ grade, min }));
export const DEFAULT_BOUNDARIES = {
  gcse: scale([['9', 80], ['8', 70], ['7', 60], ['6', 52], ['5', 44], ['4', 36], ['3', 27], ['2', 18], ['1', 9], ['U', 0]]),
  alevel: scale([['A*', 80], ['A', 70], ['B', 60], ['C', 50], ['D', 40], ['E', 30], ['U', 0]]),
  vocational: scale([['Distinction*', 90], ['Distinction', 70], ['Merit', 55], ['Pass', 40], ['Unclassified', 0]]),
  primary: scale([['Greater depth', 80], ['Expected standard', 55], ['Working towards', 35], ['Below expected', 0]]),
  he: scale([['First', 70], ['2:1', 60], ['2:2', 50], ['Third', 40], ['Fail', 0]]),
  general: scale([['A', 70], ['B', 60], ['C', 50], ['D', 40], ['E', 30], ['U', 0]]),
};
export function defaultBoundaries(qualification = '') {
  const q = qualification.toLowerCase();
  if (/gcse|ks3|national 5/.test(q)) return DEFAULT_BOUNDARIES.gcse;
  if (/a-level|as-level|higher$|scottish higher|ib/.test(q)) return DEFAULT_BOUNDARIES.alevel;
  if (/btec|t-level|technical|access|apprentice|functional/.test(q)) return DEFAULT_BOUNDARIES.vocational;
  if (/primary/.test(q)) return DEFAULT_BOUNDARIES.primary;
  if (/higher education/.test(q)) return DEFAULT_BOUNDARIES.he;
  return DEFAULT_BOUNDARIES.general;
}
export const formatBoundaries = list => (list || []).map(b => `${b.grade}: ${b.min}`).join(', ');
export function parseBoundaries(text) {
  const list = String(text || '').split(/[,\n]+/).map(part => {
    const m = part.match(/^\s*(.+?)\s*[:=]\s*(\d+(?:\.\d+)?)\s*%?\s*$/);
    return m && { grade: m[1].slice(0, 30), min: Math.min(100, Number(m[2])) };
  }).filter(Boolean);
  return list.length ? list.sort((a, b) => b.min - a.min) : null;
}
export function gradeFor(percentage, boundaries) {
  if (percentage == null || !Number.isFinite(Number(percentage))) return null;
  const sorted = [...(boundaries || DEFAULT_BOUNDARIES.general)].sort((a, b) => b.min - a.min);
  return (sorted.find(b => Number(percentage) >= b.min) || sorted[sorted.length - 1])?.grade ?? null;
}

// ---------------------------------------------------------------- totals and timing
export const markOf = a => (a?.final_mark ?? a?.suggested_mark ?? 0);
export const needsReview = a => a?.flag_status === 'amber' && !a?.teacher_reviewed;

export function summarise(questions, answers, boundaries) {
  const byQuestion = new Map((answers || []).map(a => [a.question_id, a]));
  const available = questions.reduce((s, q) => s + (Number(q.marks_available) || 0), 0);
  const total = questions.reduce((s, q) => s + Number(markOf(byQuestion.get(q.id))), 0);
  const percentage = available ? Math.round((total / available) * 1000) / 10 : 0;
  const flagged = (answers || []).filter(needsReview).length;
  return { total: Math.round(total * 100) / 100, available, percentage, grade: gradeFor(percentage, boundaries), flagged };
}

export function availability(assessment, now = Date.now()) {
  if (assessment.status === 'archived') return 'archived';
  if (now < Date.parse(assessment.start_time)) return 'scheduled';
  if (now > Date.parse(assessment.end_time)) return 'closed';
  return 'open';
}

/** The moment a learner's time runs out: the finish time, or earlier if there is a time limit. */
export function deadlineFor(assessment, startedAt) {
  const end = Date.parse(assessment.end_time);
  const limit = Number(assessment.duration_minutes);
  return limit > 0 ? Math.min(end, Date.parse(startedAt) + limit * 60000) : end;
}

export function resultsVisible(assessment, now = Date.now()) {
  if (assessment.results_release === 'immediately') return true;
  if (assessment.results_release === 'after_deadline') return now > Date.parse(assessment.end_time) || !!assessment.results_released;
  return !!assessment.results_released;
}

/** Bulk-paste helper: "1 B", "2) 9.8 ± 0.1", "3. chlorophyll; light" (one question per line). */
export function parseAnswerList(text) {
  return String(text || '').split(/\n+/).map(line => line.trim()).filter(Boolean).map((line, i) => {
    const m = line.match(/^(?:q(?:uestion)?\s*)?(\d+[a-z]?(?:\s*\(?[ivx]+\)?)?)\s*[).:\-\s]\s*(.*)$/i);
    const number = m ? m[1].replace(/\s+/g, '') : String(i + 1);
    let answer = (m ? m[2] : line).trim();
    const marksMatch = answer.match(/\s*\[(\d+(?:\.\d+)?)\s*(?:marks?)?\]\s*$/i);
    const marks = marksMatch ? Number(marksMatch[1]) : null;
    if (marksMatch) answer = answer.slice(0, marksMatch.index).trim();
    let type = 'short';
    if (/^\(?[a-h]\)?$/i.test(answer)) type = 'mcq';
    else if (/^[-+−]?[\d.,]+(?:\s*(?:x|×)\s*10\^?-?\d+)?\s*(?:(?:±|\+\/-)\s*[\d.]+%?)?(?:\s*[a-zµΩ°%][a-z0-9µΩ°%/²³⁻^\-]*)?\s*$/i.test(answer)) type = 'numerical';
    else if (answer.split(/\s+/).length > 25) type = 'extended';
    return { question_number: number, expected_answer: answer, question_type: type, marks_available: marks ?? (type === 'extended' ? 6 : 1), tolerance: 0 };
  });
}


// Generate coaching from the saved mark. Never change the grade or send a private scheme.
export function coaching(q, a, closed = false) {
  if (!q || !a || a.teacher_note?.trim()) return '';
  const response = String(a.student_answer || '').trim();
  const full = Number(markOf(a)) >= Number(q.marks_available);
  const pending = needsReview(a);
  if (!response) return 'No answer was recorded. On your next attempt, underline the command word and write down one relevant fact or equation first.';
  if (a.teacher_reviewed) return full ? 'Your teacher awarded full marks. Try explaining the same idea without your notes.' : 'Your teacher checked this mark. Rewrite your answer and ask which part still needs more detail.';
  if (!q.expected_answer?.trim()) return 'Your teacher needs to check this answer before specific feedback is available.';
  if (q.question_type === 'mcq') {
    if (full) return 'Correct choice. Explain why the closest alternative is wrong.';
    const option = mcqLetters(q.expected_answer);
    return (closed && option ? 'The expected option was ' + option + '. ' : '') + 'Compare your choice with the wording of the question. Which fact rules out your option?';
  }
  if (q.question_type === 'numerical') {
    if (pending) return 'Your calculation needs checking. Show the equation and substitutions, then put the final value and unit on a separate line.';
    if (full) return 'Your numerical value matches the accepted answer. Check that the unit and rounding meet the question requirements.';
    const n = parseNumber(response), target = expectedNumber(q.expected_answer, q.tolerance).value;
    const hint = closed && target != null ? 'The target value was ' + target + '. ' : '';
    if (closed && n && target && n === -target) return hint + 'Check the sign. Did you subtract the starting value from the final value?';
    if (closed && n && target && [0.001,0.01,0.1,10,100,1000].some(f => Math.abs(n/target-f)<1e-8))
      return hint + 'Your value differs by a power of ten. Check the decimal point and convert units before substituting.';
    return hint + 'Write the equation, substitute each value with its unit and round only at the end.';
  }
  const p = pointsMark(q, response);
  const extended = q.question_type === 'extended';
  const link = 'Link a cause to its effect using “because” and “therefore”, then relate the effect to the question.';
  const intro = pending ? 'Provisional mark. Your teacher will check the meaning. ' : '';
  if (!closed) return intro + (extended ? link : full ? 'You covered the required points. Try applying the idea to another example.' : 'Check the command word and make each point explicit. Review the key ideas after the assessment closes.');
  const found = p.matched.length ? 'Your answer mentions ' + p.matched.slice(0,3).join(', ') + '. ' : '';
  if (full) return intro + found + (extended ? link : 'Try applying the idea to a different example.');
  const next = p.missing.length ? 'One idea to revisit is “' + p.missing[0] + '”. ' : '';
  return intro + found + next + (extended ? link : 'Rewrite your answer in one precise sentence using the idea in context.');
}
