// Private, teacher-reviewed identity fields. Never infer a name from a file
// name, answer text, an ID, or an unreadable field.
const field=(value,max)=>typeof value==='string'?value.replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max):'';
export function candidateIdentity(raw={}){
  const candidate_name=field(raw.candidate_name,100)||null,candidate_id=field(raw.candidate_id,60)||null;
  const legacy=field(raw.candidate_reference??raw.candidate_ref,120)||null;
  const candidate_reference=candidate_name&&candidate_id?
    candidate_name.slice(0,120-candidate_id.length-3).trim()+' ('+candidate_id+')':candidate_name||candidate_id||legacy;
  return {candidate_name,candidate_id,candidate_reference};
}
export function needsCandidateName(value){
  const v=field(value,120);
  return !v||(/\d/.test(v)&&/^[\p{L}\p{N}_-]+$/u.test(v));
}
export function mergeCandidateReference(current,raw){
  const value=field(current,120),out=candidateIdentity(raw);
  // A teacher-entered name or already confirmed combined reference is never
  // silently replaced. A matching ID alone can be enriched with the name.
  if(!value)return out.candidate_reference||'';
  if(out.candidate_name&&out.candidate_id&&value.toLowerCase()===out.candidate_id.toLowerCase())return out.candidate_reference;
  return value;
}
