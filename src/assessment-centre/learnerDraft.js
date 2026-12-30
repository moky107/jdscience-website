// Keep only answers that have not been acknowledged by the server, including deletions.
export function pendingAnswers(latest, acknowledged, uncertain = {}) {
  return Object.fromEntries(Object.entries(latest || {}).filter(([id, value]) => Object.hasOwn(uncertain,id) || String(value ?? '') !== String(acknowledged?.[id] ?? '')));
}
export function mergePending(server, draft, validIds = null) {
  const pending = Object.fromEntries(Object.entries(draft || {}).filter(([id,value]) =>
    (!validIds || validIds.has(id)) && typeof value === 'string' && value.length <= 20000));
  return {...server,...pending};
}
export function applyAcknowledgement(acknowledged, sent) {
  return {...acknowledged,...sent};
}
// The API permits partial saves. Bound JSON bytes, not just character count, so
// drawings, unicode, and a large number of questions cannot exceed its body cap.
export function answerBatches(answers, limit = 240_000) {
  const encoder = new TextEncoder(), batches = [];
  let batch = {}, size = 2;
  for (const [id,value] of Object.entries(answers || {})) {
    const bytes = encoder.encode(JSON.stringify(id)+':'+JSON.stringify(value)).length + 1;
    if (bytes + 2 > limit) throw new Error('One answer is too large to send.');
    if (size + bytes > limit && Object.keys(batch).length) { batches.push(batch); batch = {}; size = 2; }
    batch[id] = value; size += bytes;
  }
  if (Object.keys(batch).length) batches.push(batch);
  return batches;
}
const decodeDraft = raw => {
  if (!raw) return {};
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return value.version === 2 ? value.answers || {} : value; // migrate previous browser drafts
  } catch { return {}; }
};
// Shared classrooms are session-only. Personal-device opt-in permits persistent
// storage. The caller must have authenticated the learner before reading drafts.
export function learnerDraftStorage(local, session, key, persistent) {
  const get = storage => {try {return decodeDraft(storage.getItem(key));} catch {return {};}};
  const remove = storage => {try {storage.removeItem(key);} catch {}};
  return {
    read() {return {...get(local),...get(session)};},
    write(answers) {
      if (!Object.keys(answers).length) {remove(local);remove(session);return true;}
      const storage = persistent ? local : session, other = persistent ? session : local;
      try {storage.setItem(key, JSON.stringify({version:2,answers}));remove(other);return true;}
      catch {return false;}
    },
    clear() {remove(local);remove(session);}
  };
}
// Preserve the exact response string (including packed on-paper text and drawing
// coordinates). This is a private recovery file, not a submitted or marked script.
export function recoveryFile(assessment, studentName, questions, answers) {
  const labels = Object.fromEntries((questions || []).map(q=>[q.id,q.question_number]));
  return JSON.stringify({
    status:'Unsent local backup — not an official submission',
    assessment:assessment?.title || 'Assessment',
    learner:studentName || '',
    answers:Object.entries(answers).map(([id,response])=>({question:labels[id]||id,response}))
  },null,2);
}
