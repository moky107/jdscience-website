import {StoreError,uuidPattern} from './assessmentCentreStore.js';
import {aiMarkDetails} from '../../src/assessment-centre/marking.js';

const FREE_USES=5;
const deny=(message,status=403)=>{throw new StoreError(message,status);};
const premium=(teacher,env=process.env)=>new Set(String(env.MARKIT_PREMIUM_TEACHER_IDS||'').split(/[\s,]+/).filter(id=>uuidPattern.test(id)).map(id=>id.toLowerCase())).has(String(teacher.id).toLowerCase());
export async function markitEntitlement(store,teacher,env=process.env){
  if(premium(teacher,env)){
    const n=Number(env.MARKIT_PREMIUM_MAX_SCRIPTS||30);
    const maxScripts=Number.isSafeInteger(n)&&n>0?Math.min(n,30):30;
    return {plan:'premium',maxScripts,batchEnabled:maxScripts>1,total:null,remaining:null,used:0,totalUses:null,remainingUses:null,usedUses:0,reservedUses:0};
  }
  const usage=await store.db.select('markit_usage',{teacher_id:teacher.id});
  const used=usage.filter(u=>u.status==='consumed').length,reserved=usage.filter(u=>u.status==='reserved').length,remaining=Math.max(0,FREE_USES-used-reserved);
  return {plan:'basic',maxScripts:remaining>0?1:0,batchEnabled:false,total:FREE_USES,remaining,used,totalUses:FREE_USES,remainingUses:remaining,usedUses:used,reservedUses:reserved};
}
// Slots use database uniqueness, not a read/count/write race. They persist after
// an assessment has been deleted, and the same script never consumes twice.
export async function reserveMarkitUse(store,teacher,submissionId,env=process.env){
  if(premium(teacher,env))return null;
  const match={teacher_id:teacher.id,submission_id:submissionId};
  let [existing]=await store.db.select('markit_usage',match);
  if(existing)return existing;
  for(let slot=1;slot<=FREE_USES;slot++){
    try {
      const [row]=await store.db.insert('markit_usage',{...match,slot,status:'reserved',created_at:new Date().toISOString()});
      return row;
    }catch(e){
      if(e.code!=='duplicate')throw e;
      [existing]=await store.db.select('markit_usage',match);
      if(existing)return existing;
    }
  }
  deny('Your five free Markit script uses have been allocated. Existing saved results remain available. Contact your administrator for premium provision.');
}
export async function settleMarkitUse(store,teacher,submissionId){
  const match={teacher_id:teacher.id,submission_id:submissionId,status:'reserved'};
  const [reservation]=await store.db.select('markit_usage',match);
  if(!reservation)return;
  // Even a null suggestion with AI evidence is a saved marking result. An
  // interrupted/failed provider request with no saved result releases its slot.
  const answers=await store.db.select('submission_answers',{submission_id:submissionId});
  if(answers.some(a=>!!aiMarkDetails(a)))await store.db.update('markit_usage',{id:reservation.id,status:'reserved'},{status:'consumed',consumed_at:new Date().toISOString()});
  else await store.db.remove('markit_usage',{id:reservation.id,status:'reserved'});
}
