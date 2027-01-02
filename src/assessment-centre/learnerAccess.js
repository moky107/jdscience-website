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
  const bytes=new Uint8Array(24);crypto.getRandomValues(bytes);
  return Array.from(bytes,b=>alphabet[b&31]).join('').match(/.{1,6}/g).join('-');
}
export const tidyTeacherResultCode=value=>String(value||'').trim().toUpperCase().replace(/[\s-]/g,'');
// New learners choose a memorisable private passphrase. Keep validation
// shared by the browser and API, but always enforce it on the server.
export const LEARNER_PASSWORD_MIN = 8;
export function learnerPasswordError(value,surname=''){
  const password=typeof value==='string'?value:'';
  if(password.length<LEARNER_PASSWORD_MIN)return `Enter a password with at least ${LEARNER_PASSWORD_MIN} characters.`;
  if(password.length>128)return 'Use no more than 128 characters for your password.';
  const compact=password.toLowerCase().replace(/[^a-z0-9]/g,'');
  const family=String(surname||'').toLowerCase().replace(/[^a-z0-9]/g,'');
  if(!/\p{L}/u.test(password)||(!compact&&!/[\p{L}]{3}/u.test(password))||/^([\s\S])\1+$/u.test(password)||
    /^(?:password|passphrase|qwerty|letmein|123456|abcdef|welcome|changeme|jdscience|assessment|learner|student|threerandomwords|correcthorsebatterystaple)/i.test(compact)||
    (family&&compact.startsWith(family)&&/^[0-9]*$/.test(compact.slice(family.length)))||
    (compact.length>0&&[...new Set(compact)].length<4)||
    (compact.length>=8&&/^(.{1,20})\1{2,}$/.test(compact)))
    return 'Choose a password that is harder to guess. Avoid your name, common passwords and repeated patterns.';
  return '';
}

// One source of truth for the visible blocker and submit handler.
export function learnerStartError({surname='',givenName='',identifier='',audienceMode,password='',passwordConfirmation='',agreed=false,strictExam=false,strictAck=false}={}){
  if(!/\p{L}/u.test(surname.trim()))return 'Enter your surname.';
  if(audienceMode==='names'&&!givenName.trim())return 'Enter your first name as listed by your examiner.';
  if([givenName.trim(),surname.trim()].filter(Boolean).join(' ').length>120)return 'Your name is too long. Use no more than 120 characters in total.';
  if(audienceMode==='identifiers'&&!identifier.trim())return 'Enter your student ID or identifier.';
  const problem=learnerPasswordError(password,surname);if(problem)return problem;
  if(password!==passwordConfirmation)return 'The passwords do not match. Re-enter your password in both boxes.';
  if(strictExam&&!strictAck)return 'Read and tick the box to acknowledge the strict exam warning.';
  if(!agreed)return 'Tick the box to accept the assessment terms.';
  return '';
}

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
      if(persistent){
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
