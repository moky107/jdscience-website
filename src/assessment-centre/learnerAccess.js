// Private recovery credentials encode only a submission identifier and its random secret.
// Never use names or shared access codes as authentication or put the secret in a URL query.
const recovery=/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([a-zA-Z0-9_-]{32})$/;
export const privateResultsCode=(id,token)=>id+'.'+token;
export const privateResultsLink=(origin,id,token)=>origin+'/assessment-centre/return#'+privateResultsCode(id,token);
export function parseResultsCode(input){
  let value=String(input||'').trim().replace(/^#/,'');
  if(/^https?:\/\//i.test(value)){
    try{const url=new URL(value);if(url.pathname!=='/assessment-centre/return')return null;value=url.hash.slice(1);}
    catch{return null;}
  }
  const match=value.match(recovery);
  return match?{s:match[1],t:match[2]}:null;
}

// A strong, human-readable candidate secret, generated on the device before
// the learner starts; the learner records it and enters it to confirm.
const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const tidyPersonalSecret=value=>String(value||'').trim().toUpperCase().replace(/[\s-]/g,'');
export function generatePersonalSecret(){
  const bytes=new Uint8Array(12);crypto.getRandomValues(bytes);
  return Array.from(bytes,b=>alphabet[b&31]).join('').match(/.{1,4}/g).join('-');
}
export const tidyTeacherResultCode=value=>String(value||'').trim().toUpperCase().replace(/[\s-]/g,'');
export const isResultGrant=value=>/^r1\.\d{13}\.[A-Za-z0-9_-]{43}$/.test(String(value||''));

// Isolated so device-retention privacy rules can be regression-tested without a browser or user records.
export function learnerStorage(local,session){
  const sit=id=>'jdAcSit:'+id, remembered=id=>'jdAcRemember:'+id,last=code=>'jdAcLast:'+code;
  return {
    token:id=>session.getItem(sit(id)),
    savedToken:id=>local.getItem(remembered(id))==='1'?local.getItem(sit(id)):null,
    legacyToken:id=>!local.getItem(remembered(id))?local.getItem(sit(id)):null,
    remember(id,token,code,persistent=false){
      session.setItem(sit(id),token);
      if(persistent&&!isResultGrant(token)){
        local.setItem(sit(id),token);
        local.setItem(remembered(id),'1');
        local.setItem(last(code),id);
      }else{
        local.removeItem(sit(id));
        local.removeItem(remembered(id));
        if(local.getItem(last(code))===id)local.removeItem(last(code));
      }
    },
    lastFor(code){
      const id=local.getItem(last(code));
      return id&&local.getItem(remembered(id))==='1'&&local.getItem(sit(id))?id:null;
    },
    forget(id){
      session.removeItem(sit(id));session.removeItem('jdAcDraft:'+id);local.removeItem(sit(id));local.removeItem(remembered(id));local.removeItem('jdAcDraft:'+id);
      for(let i=local.length-1;i>=0;i--){const key=local.key(i);if(key?.startsWith('jdAcLast:')&&local.getItem(key)===id)local.removeItem(key);}
    }
  }
}
