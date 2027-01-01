import {unpack,hasWork} from './response.js';
import {choiceOptions} from './questionParts.js';
// Shared by the browser and the serverless API. No DOM or Node-only APIs here.

export const ASSESSMENT_TYPES = [
  ['assignment', 'General assignment'],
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
  const {text,items} = unpack(String(rawAnswer ?? ''));
  if (items.some(a=>a.d)) return result(0,'amber','Drawing on paper. Review the page before awarding marks.');
  const answer = [text,...items.map(a=>a.t)].join(' ').trim();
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

// Teacher-only running totals include valid AI suggestions, not invented zeros
// for missing responses. A teacher override always supersedes the suggestion.
export function validRecordedMark(question, answer) {
  const value=answer?.teacher_reviewed?answer.final_mark:answer?.suggested_mark;
  const maximum=Number(question?.marks_available);
  return value!==null&&value!==undefined&&value!==''&&Number.isFinite(Number(value))&&
    Number.isFinite(maximum)&&Number(value)>=0&&Number(value)<=maximum?Number(value):null;
}
export function provisionalMarks(questions,answers) {
  const byQuestion=new Map((answers||[]).map(a=>[a.question_id,a]));
  const rows=(questions||[]).map(q=>({question:q,answer:byQuestion.get(q.id)}));
  const available=rows.reduce((n,r)=>n+(Number(r.question.marks_available)||0),0);
  const rated=rows.map(r=>({...r,mark:validRecordedMark(r.question,r.answer)})).filter(r=>r.mark!==null);
  const missing=rows.length-rated.length;
  const reviewed=rows.filter(r=>validRecordedMark(r.question,r.answer)===null||needsReview(r.answer)).length;
  const total=rated.length?Math.round(rated.reduce((n,r)=>n+r.mark,0)*100)/100:null;
  return {total,available,percentage:total!==null&&available>0?Math.round(total/available*1000)/10:null,
    marked_questions:rated.length,total_questions:rows.length,missing,reviewed,
    marked_available:rated.reduce((n,r)=>n+Number(r.question.marks_available),0),
    complete:rows.length>0&&missing===0};
}
export function reviewableSuggestions(questions,answers) {
  const byQuestion=new Map((questions||[]).map(q=>[q.id,q]));
  return (answers||[]).filter(a=>needsReview(a)&&validRecordedMark(byQuestion.get(a.question_id),a)!==null);
}


// Store structured AI evidence in the existing reasoning field, without changing the database schema.
const AI_PREFIX = 'AI_MARK_V1:';
export function aiMarkDetails(answer) {
  const raw = answer?.ai_reasoning;
  if (typeof raw !== 'string' || !raw.startsWith(AI_PREFIX)) return null;
  try { return JSON.parse(raw.slice(AI_PREFIX.length)); } catch { return null; }
}
export function aiMarkPatch(question, answer, suggestion, {scanned=false}={}) {
  let confidence = suggestion.confidence;
  let reason = suggestion.review_reason || '';
  if (suggestion.mark === null || !['high','medium','low'].includes(confidence)) confidence = 'low';
  // Objective rule and AI disagreements must be checked, not silently resolved.
  const rule = markAnswer(question, answer.student_answer);
  if (!scanned && ['mcq','numerical'].includes(question.question_type) && rule.flag_status !== 'amber' && rule.suggested_mark !== suggestion.mark) {
    confidence = 'low';
    reason = [reason, 'AI and automatic answer checks disagree.'].filter(Boolean).join(' ');
  }
  const flag_status = confidence !== 'high' ? 'amber' : suggestion.mark === 0 ? 'red' : 'green';
  return { suggested_mark: suggestion.mark, flag_status,
    ai_reasoning: AI_PREFIX + JSON.stringify({confidence, reason, evidence:suggestion.evidence, feedback:suggestion.feedback,strength:suggestion.strength||null,improvement:suggestion.improvement||null,next_step:suggestion.next_step||null,topic:suggestion.topic||null,sources:suggestion.sources||[],...(suggestion.review_version?{review_version:suggestion.review_version}:{}),...(suggestion.scan_page_verified===true&&Number.isSafeInteger(suggestion.scan_page)&&suggestion.scan_page>0?{scan_page:suggestion.scan_page,scan_page_verified:true}:{})}),
    updated_at: new Date().toISOString() };
}
// Do not repeat outdated AI judgement after a teacher changes the mark.
function currentAiFeedback(answer) {
  if (!answer || needsReview(answer) || answer.suggested_mark == null ||
      (answer.teacher_reviewed && (Number(answer.final_mark) !== Number(answer.suggested_mark) || answer.final_mark == null))) return null;
  if(answer.teacher_reviewed && answer.teacher_note) return null;
  return aiMarkDetails(answer);
}
export function learnerFeedback(answer) {
  return answer.teacher_note || currentAiFeedback(answer)?.feedback || null;
}

// A stored AI comment is learner-directed. Render a separate teacher-facing
// comment locally, without another model call or changing the saved feedback.
// Do not rewrite raw learner responses, quoted evidence or the teacher's draft.
const lowerInitial = value => value ? value[0].toLowerCase()+value.slice(1) : value;
const raiseInitial = value => value ? value[0].toUpperCase()+value.slice(1) : value;
export function teacherPerspective(value,{action=false}={}){
  if(typeof value!=='string'||!value.trim())return '';
  const learnerWord='the learner';
  const pastOrModal='had|was|were|did|could|can|would|should|might|must|may|will|selected|identified|calculated|explained|used|showed|shown|earned|gave|missed|confused|wrote|included|excluded|named|stated|described|answered|provided|recognised|demonstrated|linked|compared|applied|achieved|made|completed|plotted|understood|got|lost|attempted|omitted|needed|read|chose|worked|found|recorded|defined|performed|reached|substituted|converted|balanced|labelled|evaluated|analysed';
  const inflect={are:'is',were:'was',have:'has',do:'does',need:'needs',show:'shows',understand:'understands',know:'knows',lack:'lacks',make:'makes',demonstrate:'demonstrates',provide:'provides',use:'uses',identify:'identifies',explain:'explains',give:'gives',get:'gets',include:'includes',miss:'misses',fail:'fails',confuse:'confuses',answer:'answers',appear:'appears',seem:'seems',state:'states',select:'selects',calculate:'calculates'};
  const makeSubject=(match,adverbs,verb)=> (match[0]==='Y'?'The learner':learnerWord)+' '+adverbs+(inflect[verb.toLowerCase()]||verb);
  const simpleAction=/^(add|address|analyse|apply|attempt|calculate|check|choose|clarify|compare|complete|consider|correct|define|demonstrate|describe|draw|evaluate|explain|give|identify|include|label|link|name|outline|plan|plot|practise|provide|read|recalculate|reattempt|redo|refer|remember|repeat|review|revise|revisit|select|show|solve|state|substitute|support|use|write|work)\b/i;
  const quoted=String(value).trim().split(/("[^"\n]*"|“[^”\n]*”)/g);
  const projected=quoted.map((part,i)=>{
    if(i%2)return part;
    return part
      .replace(/\byou['’]re\b/gi,m=>(m[0]==='Y'?'The learner':'the learner')+' is')
      .replace(/\byou['’]ve\b/gi,m=>(m[0]==='Y'?'The learner':'the learner')+' has')
      .replace(/\byou['’]ll\b/gi,m=>(m[0]==='Y'?'The learner':'the learner')+' will')
      .replace(/\byou['’]d\b/gi,m=>m[0]==='Y'?'They’d':'they’d')
      .replace(new RegExp('\\b(you)\\s+((?:(?:correctly|accurately|clearly|partly|partially|successfully|incorrectly|adequately|effectively|appropriately|precisely|fully|only|also|not|still|already|consistently)\\s+)*?)('+Object.keys(inflect).join('|')+'|'+pastOrModal+')\\b','gi'),(m,_,adverbs,verb)=>makeSubject(m,adverbs,verb))
      .replace(/\b(help|helps|helped|support|supports|supported|allow|allows|allowed|enable|enables|enabled|give|gives|gave|show|shows|showed|tell|tells|told|ask|asks|asked|remind|reminds|reminded|guide|guides|guided|teach|teaches|taught|for|to|with|from|about|by|of|on)\s+you\b/gi,(_,word)=>word+' the learner')
      .replace(/\byours\b/gi,m=>m[0]==='Y'?'The learner’s':'the learner’s')
      .replace(/\byourself\b/gi,'themselves')
      .replace(/\byour\b/gi,m=>m[0]==='Y'?'The learner’s':'the learner’s')
      .replace(/\byou\b/gi,m=>m[0]==='Y'?'They':'they');
  }).join('');
  // Convert standalone instructions as well as direct pronouns.
  return projected.replace(/(^|[.!?]\s+|\n+)([^.!?\n]+)/g,(all,lead,clause)=>{
    const trimmed=clause.trimStart();
    const leading=clause.slice(0,clause.length-trimmed.length);
    if(simpleAction.test(trimmed))return lead+leading+'The learner should '+lowerInitial(trimmed);
    if((action||/^to (?:gain|earn|receive|get|secure|achieve)\b/i.test(trimmed))&&/^(?:to (?:gain|earn|receive|get|secure|achieve)\b|for full marks\b)/i.test(trimmed)&&trimmed.includes(',')){
      const at=trimmed.indexOf(',');const tail=trimmed.slice(at+1).trimStart();
      if(simpleAction.test(tail))return lead+leading+raiseInitial(trimmed.slice(0,at))+', the learner should '+lowerInitial(tail);
    }
    return lead+clause;
  });
}
const feedbackText = value => typeof value==='string' ? value.trim().slice(0,800) : '';
const questionAction = q => ({
  mcq:'Revisit the topic and practise explaining why each alternative is or is not correct.',
  numerical:'Reattempt the calculation, show each step, check units and review the final value.',
  extended:'Plan the key points, explain each one with relevant evidence, then compare your response with your teacher’s feedback.',
  short:'Revisit the relevant concept, then answer the question again using precise subject-specific vocabulary.'
}[q.question_type] || 'Review your feedback, practise the relevant skill and reattempt the question.');

// After explicit release, explain a confirmed deterministic marking decision
// using only its question-specific criterion, not the entire scheme or raw key.
// Do not guess when no exact criterion was recorded or the teacher changed the mark.
function ruleImprovement(question,answer,mark,lost){
  if(!question?.expected_answer?.trim()||aiMarkDetails(answer)||answer.suggested_mark==null||
    Number(answer.suggested_mark)!==mark||answer.teacher_note)return null;
  const result=markAnswer(question,answer.student_answer);
  if(Number(result.suggested_mark)!==mark||(!answer.teacher_reviewed&&result.flag_status==='amber'))return null;
  const attempt=unpack(answer.student_answer||'');
  if(attempt.items.some(a=>a.d))return null;
  if(question.question_type==='mcq'){
    const option=mcqLetters(question.expected_answer);
    return option?'To earn the mark, select '+(option.length>1?'options ':'option ')+option.split('').join(', ')+'. Explain why '+(option.length>1?'these options are':'this option is')+' correct.':null;
  }
  if(question.question_type==='numerical'){
    const {value,tolerance}=expectedNumber(question.expected_answer,question.tolerance);
    return value!=null?'To earn the remaining mark'+(lost===1?'':'s')+', calculate '+value+(tolerance?' (accepted within ±'+tolerance+')':'')+'. Show your working and include the required unit if the question asks for one.':null;
  }
  const p=pointsMark(question,[attempt.text,...attempt.items.map(a=>a.t||'')].join(' '));
  const perPoint=p.points.length>p.marks?1:p.points.length?p.marks/p.points.length:0;
  const needed=perPoint>0?Math.max(1,Math.ceil(lost/perPoint)):0;
  const missing=p.missing.slice(0,needed).map(v=>String(v).trim()).filter(v=>v&&v.length<=300);
  if(!missing.length)return null;
  return 'To earn the remaining mark'+(lost===1?'':'s')+', include '+(missing.length>1?'the following missing points: ':'this missing point: ')+missing.join('; ')+'. Use precise subject language and explain the evidence required by this question.';
}
// Return only confirmed, current feedback: never expose unpublished evidence,
// the answer key, a provisional gap, or AI notes superseded by a teacher decision.
// The API calls this only after results are released. Manual marks without a
// criterion-specific note are honest about the missing detail.
export function questionGuidance(question,answer,{audience='learner',scanned=false}={}){
  const maximum=Number(question?.marks_available);
  if(!answer||!Number.isFinite(maximum)||maximum<=0||needsReview(answer)||
    (answer.teacher_reviewed?answer.final_mark==null:answer.suggested_mark==null||!['green','red'].includes(answer.flag_status)))return null;
  const mark=Number(markOf(answer));
  if(!Number.isFinite(mark)||mark<0||mark>maximum)return null;
  const lost=Math.round((maximum-mark)*100)/100;
  const ai=currentAiFeedback(answer), note=typeof answer.teacher_note==='string'?answer.teacher_note.trim().slice(0,2000):'';
  const attempted=hasWork(answer.student_answer||'');
  const teacher=audience==='teacher', project=t=>teacher?teacherPerspective(t):t;
  const fallback=lost===0?'You earned all the available marks.':`You earned ${mark} of ${maximum} marks.`;
  let improvement=null,next_step=null;
  if(lost>0){
    if(note){
      // A teacher-authored note is authoritative; it may already contain all
      // the required guidance. Do not resurrect the superseded AI feedback.
      improvement=note;
    }else{
      improvement=feedbackText(ai?.improvement)||(!scanned?ruleImprovement(question,answer,mark,lost):null)||(!attempted&&!scanned?'No answer was recorded. Attempt the question and demonstrate the required evidence.':
        !aiMarkDetails(answer)&&!answer.teacher_reviewed&&question.question_type==='mcq'?'Your selected option did not match the marking criterion. Identify the relevant concept before selecting an option.':
        !aiMarkDetails(answer)&&!answer.teacher_reviewed&&question.question_type==='numerical'?'Your final value did not match the marking criterion. Check the calculation and its required units.':
        (teacher?'The specific missing criterion has not been recorded. The examiner should identify the evidence needed for the remaining marks.':'The specific missing criterion has not been recorded. Ask your teacher which evidence was needed for the remaining marks.'));
    }
    next_step=feedbackText(ai?.next_step)||(!attempted&&!scanned?'Attempt this question and check every required part before submitting.':questionAction(question));
  }
  const aiComment=typeof ai?.feedback==='string'?ai.feedback.trim().slice(0,2000):'';
  const feedback=(lost>0&&note)?fallback:note||aiComment||fallback;
  const strength=feedbackText(ai?.strength)||null;
  const outcome=lost===0?'Correct':mark===0?'Incorrect':'Partly correct';
  const expected=String(question.expected_answer||'').trim().replace(/^correct answer\s*:\s*/i,'');
  const letters=question.question_type==='mcq'?mcqLetters(expected):null;
  const selected=letters?choiceOptions(question.prompt).filter(c=>letters.includes(c.letter)):[];
  const criteria=expected?(letters?(selected.length===letters.length?selected.map(c=>c.letter+'. '+c.text).join('; '):'Option '+letters.split('').join(', ')):expected):null;
  // The actual criterion belongs to this question only, and this projection
  // is returned to learners only after their results have been released.
  // For partial credit retain the specific missing evidence where available.
  const correction=lost===0?null:note||(mark===0&&criteria?criteria:feedbackText(ai?.improvement)||criteria||feedbackText(ai?.next_step)||null);
  return {mark,maximum,lost,outcome,correction:correction?project(correction):null,feedback:project(feedback),
    strength:strength&&strength!==feedback?project(strength):null,
    improvement:improvement?(teacher?teacherPerspective(improvement,{action:true}):improvement):null,
    next_step:next_step&&next_step!==improvement?(teacher?teacherPerspective(next_step,{action:true}):next_step):null};
}

// Compact, identical feedback for the on-screen report and both PDF formats.
// Older saved guidance can still be rendered without an additional AI call.
export function conciseQuestionFeedback(guidance){
  if(!guidance)return null;
  const outcome=guidance.outcome||(Number(guidance.lost)===0?'Correct':Number(guidance.mark)===0?'Incorrect':'Partly correct');
  const correction=outcome==='Correct'?null:Object.hasOwn(guidance,'correction')?guidance.correction:guidance.improvement??null;
  const label=outcome==='Incorrect'?'Correct answer':`To gain ${guidance.lost} more mark${Number(guidance.lost)===1?'':'s'}`;
  return {outcome,correction,label,text:outcome+(correction?'. '+label+': '+String(correction).replace(/^(?:Correct answer|Marking points)\s*:\s*/i,''):'.')};
}

// Summarise only confirmed evidence. The same summary is rebuilt for each learner,
// including previously marked scripts; no model call or stored generic overview is needed.
const shortText = value => String(value||'').trim().replace(/\s+/g,' ').replace(/[.!?]+$/,'');
const firstSentence = value => shortText(String(value||'').trim().split(/(?<=[.!?])\s+(?=[A-Z])/)[0]);
const wordCount = value => String(value||'').trim().split(/\s+/).filter(Boolean).length;
const compactText = (value,limit=18) => {const t=firstSentence(value);return t&&wordCount(t)<=limit?t:'';};
const genericEvidence = value => /^(?:correct|incorrect|partly correct|well done|good (?:work|answer|effort|response)|not applicable|none|n\/a|you (?:answered (?:this |the )?question correctly|earned (?:all the available|full) marks)|your response earned\b.*|(?:there is )?no (?:further )?improvement (?:is )?(?:needed|required)|revisit the (?:criteria|topic)(?: for this question)?|review your (?:answer|feedback))[.!?]*$/i.test(shortText(value));
function usableDetail(value,limit=18){
  const t=compactText(value,limit);
  return t&&!genericEvidence(t)?t:'';
}
function questionFocus(q,topic){
  if(topic)return topic;
  // A short original question is a more useful anchor than an invented subject topic.
  const first=shortText(String(q?.prompt||'').split(/\n/)[0]);
  if(first.length>=8&&first.length<=95&&wordCount(first)>=3&&wordCount(first)<=12&&!/^(?:question|answer|source|uploaded|refer to|see (?:the )?paper|image|https?:)/i.test(first))return '“'+first.replace(/^[“"]|[”"]$/g,'')+'”';
  return '';
}
function ruleStrengthEvidence(q,a,mark,scanned){
  // Use marking criteria as evidence only when the deterministic check actually
  // matches the confirmed decision; never infer evidence from a changed teacher mark.
  if(scanned||a.teacher_note||aiMarkDetails(a)||!q.expected_answer||!hasWork(a.student_answer||'')||a.suggested_mark==null||Number(a.suggested_mark)!==mark)return '';
  const rule=markAnswer(q,a.student_answer);
  if(rule.flag_status==='amber'||Number(rule.suggested_mark)!==mark)return '';
  const {text,items}=unpack(a.student_answer||'');
  if(items.some(i=>i.d))return '';
  if(q.question_type==='mcq'){
    const options=mcqLetters(q.expected_answer);
    const choices=options?choiceOptions(q.prompt).filter(c=>options.includes(c.letter)):[];
    const detail=choices.length===options?.length?shortText(choices.map(c=>c.text).join('; ')):'';
    return detail&&wordCount(detail)<=10?'You correctly selected '+detail:'You selected the correct option'+(options?' ('+options.split('').join(', ')+')':'');
  }
  if(q.question_type==='numerical'){
    const {value}=expectedNumber(q.expected_answer,q.tolerance);
    return value==null?'':'You calculated the required value of '+value+' correctly';
  }
  const p=pointsMark(q,[text,...items.map(item=>item.t||'')].join(' '));
  const points=p.matched.filter(v=>wordCount(v)<=7).slice(0,2);
  return points.length?'You included '+points.join(' and '):'';
}
export function developmentSummary(questions, answers, {scanned=false}={}) {
  const byQuestion=new Map((answers||[]).map(a=>[a.question_id,a]));
  const strengths=[], improvements=[], actions=[];
  let pending=0, confirmed=0, aiCount=0, earned=0, available=0;
  const topics=new Map();
  for(const q of questions||[]) {
    const a=byQuestion.get(q.id), maximum=Number(q.marks_available);
    if(!Number.isFinite(maximum)||maximum<=0)continue;
    if(!a || needsReview(a) || (a.suggested_mark==null && !a.teacher_reviewed) ||
      (!a.teacher_reviewed && !['green','red'].includes(a.flag_status)) ||
      (a.teacher_reviewed && a.final_mark==null)){pending++;continue;}
    const mark=Number(markOf(a));
    if(!Number.isFinite(mark)||mark<0||mark>maximum){pending++;continue;}
    confirmed++; earned+=mark; available+=maximum;
    const ai=currentAiFeedback(a);
    if(ai)aiCount++;
    const topicValue=ai?.topic||q.topic||(typeof q.area==='object'?q.area?.topic:q.area);
    const topic=typeof topicValue==='string'?topicValue.trim().replace(/\s+/g,' ').slice(0,100):'';
    const question=String(q.question_number), attempted=hasWork(a.student_answer||'')||mark>0;
    if(topic){
      const key=topic.toLowerCase(),entry=topics.get(key)||{topic,total:0,correct:0,earned:0,available:0,questions:[]};
      entry.total++;if(mark===maximum)entry.correct++;entry.earned+=mark;entry.available+=maximum;entry.questions.push(question);topics.set(key,entry);
    }
    const focus=questionFocus(q,topic);
    const base={question,mark,maximum,...(topic?{topic}:{}),...(focus?{focus}:{}),attempted,scanned,question_type:q.question_type};
    if(mark>0&&attempted){
      const fallback=mark===maximum?(q.question_type==='mcq'?'You selected the correct answer.':'Your response earned all '+maximum+' marks.'):'Your response earned '+mark+' of '+maximum+' marks, showing some of the required evidence.';
      const detail=usableDetail(ai?.strength)||ruleStrengthEvidence(q,a,mark,scanned);
      strengths.push({...base,text:detail?(feedbackText(ai?.strength)&&usableDetail(ai?.strength)?feedbackText(ai?.strength):detail+'.'):fallback,specific:!!detail,priority:mark/maximum});
    }
    if(mark<maximum){
      const lost=maximum-mark;
      const teacherNote=feedbackText(a.teacher_note),aiGap=feedbackText(ai?.improvement);
      const ruleGap=!scanned?ruleImprovement(q,a,mark,lost):null;
      const exact=(!attempted&&!scanned)?teacherNote:(teacherNote||aiGap||ruleGap);
      const missing=(!attempted&&!scanned)?'No answer was recorded for this question.':('You earned '+mark+' of '+maximum+' marks. Revisit the criteria for this question.');
      improvements.push({...base,text:exact||missing,specific:!!usableDetail(exact,22),priority:lost});
      const specificAction=feedbackText(ai?.next_step);
      actions.push({...base,text:specificAction||((attempted||scanned)?questionAction(q):'Attempt this question and check that all required parts are answered before submitting.'),generic:!specificAction,priority:lost});
    }
  }
  const compare=(a,b)=>b.priority-a.priority||Number(!!b.specific)-Number(!!a.specific);
  const top=rows=>[...rows].sort(compare).slice(0,3).map(({priority,...item})=>item);
  const selectedStrengths=top(strengths);
  const topicProfile=[...topics.values()].sort((a,b)=>b.earned/b.available-a.earned/a.available||b.available-a.available);
  const establishedTopics=topicProfile.filter(t=>t.total>=2&&t.correct>t.total/2).sort((a,b)=>b.correct-a.correct).slice(0,2).map(({topic,total,correct})=>({topic,total,correct}));
  if(establishedTopics.length){const covered=new Set(establishedTopics.map(t=>t.topic.toLowerCase()));const different=strengths.find(s=>s.topic&&!covered.has(s.topic.toLowerCase()));if(different&&!selectedStrengths.some(s=>s.question===different.question)){const {priority,...item}=different;selectedStrengths[selectedStrengths.length-1]=item;}}
  return {strengths:selectedStrengths,improvements:top(improvements),next_steps:top(actions),pending,confirmed,ai_count:aiCount,earned,available,topic_strengths:establishedTopics,topic_profile:topicProfile.slice(0,12)};
}

// Candidate references can be IDs rather than names; never greet an ID as a name.
export function feedbackFirstName(value){
  const name=String(value||'').trim().split(/\s+/)[0];
  return name&&/^[\p{L}][\p{L}\p{M}'’.-]*$/u.test(name)&&!(/^(?:candidate|learner|student|unknown|anonymous|id)$/i.test(name))?name:'';
}
// Apply a personal greeting locally to an approved assignment AI draft. Names
// stay in the platform and are not passed to the model for this purpose.
export function nameAssignmentFeedback(value,studentName){
  const feedback=String(value||'').trim(),name=feedbackFirstName(studentName);
  if(!feedback||!name||feedback.toLocaleLowerCase().startsWith(name.toLocaleLowerCase()+','))return feedback;
  return name+', '+(/^(?:You|Your|This|The|In|For|By|On|With)\b/.test(feedback)?lowerInitial(feedback):feedback);
}

// Start with the actual performance (named evidence, score or an unanswered
// question) rather than a standard band-based verdict. Different evidence patterns
// give different sentence structures, and no review-pending item is reported as fact.
export function feedbackNarrative(summary,studentName='',audience='learner'){
  if(!summary)return '';
  const {strengths=[],improvements=[],next_steps=[],topic_strengths=[],topic_profile=[],confirmed=0,pending=0,earned=0,available=0}=summary;
  const teacher=audience==='teacher',first=teacher?'':feedbackFirstName(studentName);
  const prefix=first?first+', ':'';
  const subject=teacher?'The learner':'You';
  const pronoun=teacher?'the learner':'you';
  const possessive=teacher?'The learner’s':'Your';
  const project=(value,action=false)=>teacher?teacherPerspective(value,{action}):value;
  const sentence=value=>{const t=shortText(value);return t?raiseInitial(t)+'.':'';};
  const lower=t=>t&&/^(?:You|Your|The learner|They)\b/.test(t)?lowerInitial(t):t;
  const num=n=>String(Math.round(Number(n)*100)/100);
  const score=(a,b)=>num(a)+'/'+num(b);
  const markWord=n=>'mark'+(Number(n)===1?'':'s');
  const label=x=>'Q'+x.question+(x.focus||x.topic?' ('+(x.focus||x.topic)+')':'');
  const anchored=(detail,x)=>detail+(!detail.includes('Q'+x.question)?' ('+['Q'+x.question,x.topic&&!detail.toLowerCase().includes(x.topic.toLowerCase())?x.topic:!x.topic&&x.focus?x.focus:null].filter(Boolean).join(', ')+')':'');
  const same=(a,b)=>shortText(a).toLowerCase()===shortText(b).toLowerCase();
  if(!confirmed)return teacher?'The learner’s work is still being marked.':prefix+(first?'your':'Your')+' work is still being marked.';
  const parts=[];
  const add=(value,{optional=false}={})=>{
    const next=sentence(value);
    if(!next||parts.some(p=>same(p,next))||(optional&&wordCount([...parts,next].join(' '))>64))return;
    parts.push(next);
  };
  const open=value=>add(prefix+(first?lower(value):value));
  const strong=strengths[0], gap=improvements[0];
  // Full marks and no credit are distinct outcomes, not merely score bands.
  if(available>0&&Math.abs(earned-available)<1e-8){
    open(subject+' earned every '+(pending?'confirmed ':'available ')+'mark ('+score(earned,available)+')'+(pending?' so far':''));
  }else if(earned===0){
    open(subject+' scored '+score(0,available)+' on the confirmed questions'+(pending?' so far':''));
  }else{
    const group=topic_profile.find(t=>t.total>=2&&t.correct>t.total/2&&t.earned>0);
    const legacy=!group&&topic_strengths[0];
    const detail=strong?.specific!==false&&usableDetail(strong?.text,20);
    if(group){
      open(subject+' earned '+score(group.earned,group.available)+' marks on '+group.topic+' across '+group.total+' questions');
    }else if(legacy){
      open(subject+' answered '+legacy.correct+' of '+legacy.total+' marked questions on '+legacy.topic+' correctly');
    }else if(strong&&detail&&/^(?:you|your)\b/i.test(detail)){
      open(anchored(project(detail),strong));
    }else if(strong){
      open(subject+' earned '+score(strong.mark,strong.maximum)+' marks on '+label(strong));
      if(detail)add(project(detail),{optional:true});
    }else{
      open(subject+' earned '+score(earned,available)+' '+markWord(available)+(pending?' confirmed so far':''));
    }
  }
  // When the opening described the entire paper, highlight actual full-credit
  // evidence too. For a topic-grouped opening, give distinct evidence if space allows.
  const grouped=topic_profile.find(t=>t.total>=2&&t.correct>t.total/2&&t.earned>0);
  if(strong&&(!gap)&&(earned===available||grouped)){
    const candidates=[strong,...strengths.slice(1)].filter((x,i,a)=>a.findIndex(y=>y.question===x.question)===i);
    for(const x of candidates.slice(0,2)){
      const detail=x.specific!==false&&usableDetail(x.text,17);
      add(detail?anchored(project(detail),x):subject+' earned full marks on '+label(x),{optional:true});
    }
  }
  if(gap){
    const lost=gap.maximum-gap.mark;
    const action=next_steps.find(x=>x.question===gap.question);
    const actionDetail=usableDetail(action?.text,20);
    const detail=gap.specific!==false&&usableDetail(gap.text,22);
    if(gap.attempted===false&&!gap.scanned){
      add(label(gap)+' was left unanswered, costing '+num(lost)+' '+markWord(lost));
      add(teacher?'The learner should attempt '+label(gap)+' and cover every required part':'Attempt '+label(gap)+' and cover every required part');
    }else if(detail){
      add(anchored(project(detail,!/^(?:you|your)\b/i.test(detail)),gap));
      if(actionDetail&&!same(actionDetail,detail)&&(!action.generic||!/\b(?:include|add|explain|calculate|select|show|label|practise|attempt|review|provide|state|write)\b/i.test(detail))){
        add(project(actionDetail,true),{optional:true});
      }
    }else{
      // A missing or ambiguous transcription is not a blank answer. Use the
      // verified score, specific question and an achievable question-type action.
      add(label(gap)+' cost '+(teacher?'the learner':'you')+' '+num(lost)+' '+markWord(lost)+' ('+score(gap.mark,gap.maximum)+')');
      add(project(actionDetail||questionAction(gap),true));
    }
    // A second different topic is useful only when it can be stated concretely.
    const other=improvements.find(x=>x.question!==gap.question&&x.topic&&x.topic.toLowerCase()!==String(gap.topic||'').toLowerCase());
    if(other){
      const otherDetail=other.specific!==false&&usableDetail(other.text,12);
      if(otherDetail)add(anchored(project(otherDetail,true),other),{optional:true});
    }
  }
  // Include an actual demonstrated point in a grouped-topic opening when it
  // fits alongside the actionable weakness, rather than merely repeating the score.
  if(gap&&grouped&&strong){
    const detail=strong.specific!==false&&usableDetail(strong.text,17);
    const supporting=detail?sentence(anchored(project(detail),strong)):'';
    if(supporting&&!parts.some(p=>same(p,supporting))&&wordCount([...parts,supporting].join(' '))<=64)parts.splice(1,0,supporting);
  }
  if(pending)add('Other answers are still awaiting review',{optional:true});
  return parts.filter(Boolean).join(' ');
}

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
    const m = line.match(/^(?:q(?:uestion)?\s*)?(\d+(?:\.\d+)*[a-z]?(?:\s*\([a-z0-9]+\))*)\s*[).:\-\s]\s*(.*)$/i);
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

