import {createHash,createHmac,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {StoreError,uuidPattern} from './assessmentCentreStore.js';
import {accessCode,gradeFor} from '../../src/assessment-centre/marking.js';
import {normaliseGradePolicy,gradeBasis} from '../../src/assessment-centre/gradeBoundaries.js';
import {markitEntitlement} from './markitQuota.js';
import {extractMarkitDraft,identifyMarkitPages,readMarkitIdentity} from './markitGrader.js';
import {validScanSignature} from './scannedPage.js';
const fail=(message,status=400)=>{throw new StoreError(message,status);};
export const isMarkit=a=>a?.workflow==='markit';
const MAX_FILE=30*1024*1024;
const scanExt=['pdf','png','jpg','jpeg','webp'],sourceExt=[...scanExt,'doc','docx'];
const trim=(v,max,label,required=false)=>{
  if(v!=null&&typeof v!=='string')fail('Invalid '+label+'.');
  const t=String(v||'').trim();
  if(t.length>max)fail(label+' is too long (maximum '+max+' characters).');
  if(required&&!t)fail('Enter '+label+'.');return t;
};
const metadata=body=>({title:trim(body.title,200,'assessment title',true),subject:trim(body.subject,120,'subject',true),
  qualification:trim(body.qualification,120,'qualification',true),exam_board:trim(body.exam_board,120,'exam board'),task_context:trim(body.task_context,5000,'task or learning outcomes')});
function modeOf(body){
  if(!['uploaded','online','teacher'].includes(body.source_mode))fail('Choose uploaded scheme, verified online references or teacher criteria.');
  return body.source_mode;
}
const safeAssessment=a=>{const {access_code,...rest}=a;return rest;};
const filePattern=(teacher,scan)=>new RegExp('^assessments/'+(scan?'scans':'files')+'/'+teacher.id+'/[0-9a-f-]{36}\\.('+ (scan?scanExt:sourceExt).join('|')+')$','i');
async function checkedFile({store,teacher},file,isScan=false){
  if(!file){if(isScan)fail('Upload the completed PDF or photo.');return null;}
  const key=String(file.key||'');
  if(!filePattern(teacher,isScan).test(key))fail('Choose your own supported uploaded '+(isScan?'scan or photo':'PDF, Word document or image')+'.');
  if(!store.blobs)fail('Private file storage is unavailable.',503);
  const size=await store.blobs.size(key);
  if(!size||size>MAX_FILE)fail('Upload a readable file no larger than 30 MB.');
  const ext=key.split('.').pop().toLowerCase();
  if(isScan){
    const src=store.blobs.open?await store.blobs.open(key,'bytes=0-11'):null;
    if(src&&!src.ok)fail('The uploaded scan is unavailable.',422);
    const header=src?Buffer.from(await src.arrayBuffer()):store.blobs.read(key).subarray(0,12);
    if(!validScanSignature(ext,header))fail('The completed work is not a valid PDF or supported photo.',422);
  }
  return {key,size,ext,name:trim(file.name,200,'file name')||'document.'+ext,type:trim(file.type,120,'file type')};
}
async function readStored(store,file,name){
  if(!file)return null;
  const source=store.blobs.open?await store.blobs.open(file.key):null;
  if(source&&!source.ok)fail('A private source file could not be read.',502);
  return {name:name+'.'+file.ext,bytes:source?Buffer.from(await source.arrayBuffer()):store.blobs.read(file.key)};
}
async function filesOf(ctx,body){
  const mode=modeOf(body);
  const [paper,scheme]=await Promise.all([checkedFile(ctx,body.paper),checkedFile(ctx,body.mark_scheme)]);
  if(mode==='uploaded'&&!scheme)fail('Upload the mark scheme or choose another criteria source.');
  return {paper,scheme,mode};
}
export async function markitIdentify(ctx){
  const {store,teacher,body}=ctx;
  const entitlement=await markitEntitlement(store,teacher);
  if(!entitlement.batchEnabled)fail('Automatic grouping of multiple learners requires premium batch marking.',403);
  if(body.consent!==true)fail('Confirm permission to read names or candidate IDs in the photographed work.');
  const key=String(body.key||'');
  if(!new RegExp('^assessments/scan-groups/'+teacher.id+'/[0-9a-f-]{36}\\.pdf$','i').test(key))fail('Choose your own temporary page collection.');
  if(!store.blobs)fail('Private file storage is unavailable.',503);
  try{
    const size=await store.blobs.size(key);
    if(!size||size>MAX_FILE)fail('Upload a readable page collection no larger than 30 MB.');
    const scan=await readStored(store,{key,ext:'pdf'},'grouped-pages');
    return {pages:await identifyMarkitPages({scan,provider:ctx.provider}),draft:true};
  }finally{
    // This separate upload namespace can never be attached as a saved learner script.
    await store.blobs.remove(key).catch(()=>{});
  }
}
export async function markitReadIdentity(ctx){
  const {store,teacher,body}=ctx;
  if(body.consent!==true)fail('Confirm permission to read the name and candidate ID.');
  let file;
  if(body.id!==undefined||body.submission_id!==undefined){
    if(!uuidPattern.test(String(body.id||''))||!uuidPattern.test(String(body.submission_id||''))||body.scan)fail('Choose one saved Markit script.');
    const [assessment]=await store.db.select('assessments',{id:body.id,teacher_id:teacher.id});
    if(!isMarkit(assessment))fail('Markit job not found.',404);
    const [submission]=await store.db.select('submissions',{id:body.submission_id,assessment_id:assessment.id});
    if(!submission?.work_key)fail('Script not found.',404);
    file=await checkedFile(ctx,{key:submission.work_key,name:'completed-work.'+submission.work_key.split('.').pop()},true);
  }else{
    if((await markitEntitlement(store,teacher)).maxScripts===0)fail('Your free Markit uses have been allocated.',403);
    file=await checkedFile(ctx,body.scan,true);
  }
  const scan=await readStored(store,file,'completed-work');
  return readMarkitIdentity({scan,provider:ctx.provider});
}
export async function markitRenameLearner({store,teacher,body}){
  if(body.confirm!==true||!uuidPattern.test(String(body.id||''))||!uuidPattern.test(String(body.submission_id||'')))fail('Confirm the learner identity.');
  const [assessment]=await store.db.select('assessments',{id:body.id,teacher_id:teacher.id});
  if(!isMarkit(assessment))fail('Markit job not found.',404);
  const rows=await store.db.select('submissions',{assessment_id:assessment.id});
  const current=rows.find(s=>s.id===body.submission_id);
  if(!current)fail('Script not found.',404);
  const name=trim(body.student_name,120,'learner name or ID',true);
  if(body.expected_name!==current.student_name)fail('The learner reference has changed. Refresh and check it again.',409);
  if(rows.some(s=>s.id!==current.id&&s.student_name.toLowerCase()===name.toLowerCase()))fail('Another script has that learner reference. Include the candidate ID to distinguish them.',409);
  const [saved]=await store.db.update('submissions',{id:current.id,assessment_id:assessment.id,student_name:current.student_name},{student_name:name});
  if(!saved)fail('The learner reference has changed. Refresh and check it again.',409);
  return {student_name:saved.student_name};
}
export async function markitPrepare(ctx){
  const body=ctx.body;
  if((await markitEntitlement(ctx.store,ctx.teacher)).maxScripts===0)fail('Your five free Markit uses have been allocated. Existing jobs remain available.',403);
  if(body.consent!==true)fail('Confirm permission to read the submitted work.');
  const context=metadata(body),{paper,scheme,mode}=await filesOf(ctx,body),scan=await checkedFile(ctx,body.scan,true);
  const [p,s,w]=await Promise.all([readStored(ctx.store,paper,'question-paper'),readStored(ctx.store,scheme,'mark-scheme'),readStored(ctx.store,scan,'completed-work')]);
  return extractMarkitDraft({paper:p,scheme:s,scan:w,context:{...context,source_mode:mode},provider:ctx.provider});
}
const cleanRows=(questions,questionRows,{research=false}={})=>{
  if(!Array.isArray(questions)||questions.length>(research?20:100))fail(research?'Research up to 20 questions at a time.':'Create up to 100 questions or criteria per Markit job.');
  const rows=questionRows(questions).map(({id,...q})=>q);
  if(rows.some(q=>!q.prompt?.trim()))fail('Enter reviewed task or question text for every label.');
  if(research&&rows.some(q=>!Number.isInteger(q.marks_available)||q.marks_available<1))fail('For online research, give each reviewed question a whole-number maximum from 1 to 100.');
  if(!research&&!rows.some(q=>q.marks_available>0))fail('Enter a teacher-reviewed positive maximum for at least one question or criterion.');
  return rows;
};
function researchContext(body,rows){
  return {subject:trim(body.subject,120,'subject',true),qualification:trim(body.qualification,120,'qualification',true),
    board:trim(body.exam_board,120,'exam board'),questionContext:trim(body.task_context,5000,'teacher task context'),
    questions:rows.map(q=>({label:q.question_number,prompt:q.prompt,maximum:q.marks_available,type:q.question_type}))};
}
const contextDigest=context=>createHash('sha256').update(JSON.stringify(context)).digest('hex');
function signingSecret(store){
  const secret=store.secret||process.env.ASSESSMENT_CENTRE_SECRET||process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!secret)fail('Verified reference signing is unavailable; attach a marking scheme instead.',503);
  return createHmac('sha256',secret).update('jd-markit-reference-v1').digest();
}
function issueReference(store,teacher,context,sources){
  const body=Buffer.from(JSON.stringify({teacher:teacher.id,context:contextDigest(context),sources,expires:Date.now()+24*60*60*1000})).toString('base64url');
  const sig=createHmac('sha256',signingSecret(store)).update(body).digest('base64url');
  return body+'.'+sig;
}
function verifyReference(store,teacher,context,token){
  if(typeof token!=='string'||token.length>60000)fail('Research and verify the reference criteria again before saving.');
  let payload;
  try{
    const [body,sig,extra]=token.split('.');
    if(!body||!sig||extra)throw Error();
    const expected=createHmac('sha256',signingSecret(store)).update(body).digest();
    const supplied=Buffer.from(sig,'base64url');
    if(expected.length!==supplied.length||!timingSafeEqual(expected,supplied))throw Error();
    payload=JSON.parse(Buffer.from(body,'base64url').toString());
  }catch{fail('Reference verification is invalid. Research the reviewed questions again.');}
  if(payload.teacher!==teacher.id||payload.context!==contextDigest(context)||payload.expires<Date.now()||!Array.isArray(payload.sources)||!payload.sources.length)
    fail('The reviewed question text, qualification or reference has changed. Research again before saving.');
  return payload.sources;
}
export async function markitResearch(ctx){
  const body=ctx.body;
  if((await markitEntitlement(ctx.store,ctx.teacher)).maxScripts===0)fail('Your five free Markit uses have been allocated. Existing jobs remain available.',403);
  if(body.consent!==true||body.question_text_confirmed!==true)fail('Confirm the edited question text has no learner names, responses or identifiers before research.');
  const rows=cleanRows(body.questions,ctx.questionRows,{research:true}),context=researchContext(body,rows);
  // The research module receives only a whitelist of teacher-reviewed metadata.
  // No scan, original attachment, student identity or uploaded scheme can reach web tools.
  const {draftReferenceCriteria}=await import('./standaloneReference.js');
  const result=await draftReferenceCriteria({...context},ctx.provider);
  if(!result?.draft||!result.requiresReview||!Array.isArray(result.sources)||!result.sources.length||typeof result.criteria!=='string'||!result.criteria.trim())
    fail('No verified draft criteria were available. Upload a scheme or enter teacher criteria.',422);
  const sources=[...new Set(result.sources.filter(url=>typeof url==='string'&&/^https:\/\//i.test(url)&&url.length<2000))].slice(0,20);
  if(!sources.length)fail('No verified sources were returned.',422);
  return {...result,sources,reference_token:issueReference(ctx.store,ctx.teacher,context,sources)};
}
function boundaries(body){
  if(!['marks','criteria'].includes(body.grade_mode))fail('Choose numerical marks or criterion-based teacher judgement.');
  const raw=body.grade_boundaries;
  if(raw==null||Array.isArray(raw)&&!raw.length)return null;
  if(body.grade_mode!=='marks'||!Array.isArray(raw)||raw.length>20)fail('Criterion-based work does not use automatic percentage grade boundaries.');
  const list=raw.map(b=>{
    if(!b||b.min===''||b.min===null||b.min===undefined||!Number.isFinite(Number(b.min))||Number(b.min)<0||Number(b.min)>100)fail('Invalid grade boundary percentage.');
    return {grade:trim(b.grade,30,'grade label',true),min:Number(b.min)};
  }).sort((a,b)=>b.min-a.min);
  if(list[list.length-1].min!==0||new Set(list.map(x=>x.min)).size!==list.length||new Set(list.map(x=>x.grade.toLowerCase())).size!==list.length)
    fail('Use distinct grade labels and thresholds, including a 0% lowest boundary.');
  return list;
}
export function markitGradeBasis(assessment){
  const policy=assessment.markit_metadata?.grade_policy;
  return policy?gradeBasis({...assessment,workflow:'external',type:'exam',grade_policy:policy}):null;
}
export function hasMarkitGradeScale(assessment){
  const basis=markitGradeBasis(assessment);
  return ['verified','teacher'].includes(basis?.status)&&!!basis.thresholds?.length||!!assessment.grade_boundaries?.length;
}
export function calculateMarkitGrade(assessment,total){
  if(assessment.markit_metadata?.grade_mode==='criteria'||!Number.isFinite(total))return null;
  const basis=markitGradeBasis(assessment);
  if(basis){
    if(!['verified','teacher'].includes(basis.status)||basis.maximum!==Number(assessment.total_marks))return null;
    return [...basis.thresholds].sort((a,b)=>b.min-a.min).find(b=>total>=b.min)?.grade??null;
  }
  return gradeFor(total/Number(assessment.total_marks)*100,assessment.grade_boundaries||[]);
}
const safeSubmission=s=>{const {access_token_hash,...rest}=s;return rest;};
export async function markitCreate(ctx){
  const {store,teacher,body}=ctx;
  if(body.consent!==true||body.criteria_reviewed!==true)fail('Confirm permission to store the work and that you reviewed the questions, criteria and marks.');
  const entitlement=await markitEntitlement(store,teacher);
  const input=body.scripts!==undefined?body.scripts:[{student_name:body.student_name,scan:body.scan}];
  if(body.scripts!==undefined&&(body.student_name!==undefined||body.scan!==undefined))fail('Submit either a single script or one batch, not both.');
  if(!Array.isArray(input)||!input.length||input.length>entitlement.maxScripts)fail(entitlement.plan==='basic'?(entitlement.maxScripts?'Basic Markit supports one script per job. Bulk marking requires premium provision.':'Your five free Markit uses are allocated. Existing saved work remains available.'):'This batch exceeds your provisioned script limit.',403);
  const fields=metadata(body),questions=cleanRows(body.questions,ctx.questionRows),gradeBoundaries=boundaries(body);
  const total_marks=questions.reduce((n,q)=>n+q.marks_available,0);
  let gradePolicy=null;
  if(body.grade_policy!=null){
    if(body.grade_mode!=='marks'||gradeBoundaries?.length)fail('Choose one grade calculation method.');
    try{gradePolicy=normaliseGradePolicy(body.grade_policy,{...fields,type:'exam',total_marks});}catch(e){fail(e.message);}
  }
  const {paper,scheme,mode}=await filesOf(ctx,body);
  const criteria=trim(body.criteria_text,40000,'reviewed criteria');
  if(mode!=='uploaded'&&!criteria&&questions.some(q=>!q.expected_answer?.trim()))
    fail('Enter reviewed marking criteria for each question, or a reviewed rubric.');
  let sources=[];
  if(mode==='online'){
    const reviewedRows=cleanRows(body.questions,ctx.questionRows,{research:true});
    sources=verifyReference(store,teacher,researchContext(body,reviewedRows),body.reference_token);
  }
  const scripts=[];
  for(const row of input){
    const student_name=trim(row?.student_name,120,'learner name or reference',true);
    const scan=await checkedFile(ctx,row?.scan,true);
    if(scripts.some(s=>s.student_name.toLowerCase()===student_name.toLowerCase()||s.scan.key===scan.key))fail('Each script needs a unique learner reference and upload.');
    if((await store.db.select('submissions',{work_key:scan.key})).length)fail('A scan has already been assigned to another saved script. Open the original job or upload a separate new file.',409);
    if(scan.size+(paper?.size||0)+(scheme?.size||0)>32_000_000)fail('A script plus its sources exceeds 32 MB. Compress it before importing.',413);
    scripts.push({student_name,scan});
  }
  // Do not alias an existing assessment's private source objects, because deleting
  // one job removes its source files. A single source is shared only inside this job.
  const linked=await store.db.select('assessments',{teacher_id:teacher.id});
  for(const file of [paper,scheme].filter(Boolean))if(linked.some(a=>[a.paper_url,a.mark_scheme_url].some(key=>String(key||'').replace(/^(r2|local):/,'')===file.key)))fail('Upload a separate copy of the common source for this job.',409);
  if(paper&&scheme&&paper.key===scheme.key)fail('Use separate question-paper and mark-scheme uploads.');
  const now=new Date().toISOString(),future=new Date(Date.now()+60000).toISOString();
  const {task_context,...assessmentFields}=fields;
  const job={...assessmentFields,teacher_id:teacher.id,type:'exam',workflow:'markit',markit_metadata:{source_mode:mode,criteria_text:criteria,sources,grade_mode:body.grade_mode,task_context,...(gradePolicy?{grade_policy:gradePolicy}:{})},
    status:'active',start_time:now,end_time:future,duration_minutes:null,exam_mode:false,auto_ai_marking:false,results_release:'teacher',results_released:false,grade_boundaries:gradeBoundaries,
    question_count:questions.length,total_marks,
    ...(paper?{paper_url:store.blobs.prefix+paper.key,paper_name:paper.name,paper_mime:paper.type}:{}),
    ...(scheme?{mark_scheme_url:store.blobs.prefix+scheme.key,mark_scheme_name:scheme.name,mark_scheme_mime:scheme.type}:{})};
  let assessment;
  for(let i=0;!assessment&&i<8;i++){
    try{[assessment]=await store.db.insert('assessments',{...job,access_code:accessCode()});}
    catch(e){if(e.code!=='duplicate'||i===7)throw e;}
  }
  try{
    const savedQuestions=await store.db.insert('assessment_questions',questions.map(q=>({...q,assessment_id:assessment.id})));
    const submissions=await store.db.insert('submissions',scripts.map(s=>({assessment_id:assessment.id,student_name:s.student_name,work_key:s.scan.key,status:'submitted',
      submitted_at:now,started_at:now,agreed_terms:false,agreed_at:now,access_token_hash:createHash('sha256').update(randomBytes(32)).digest('hex'),
      auto_mark_status:'pending',total_mark:null,percentage:null,grade:null,flagged_count:questions.length})));
    await store.db.insert('submission_answers',submissions.flatMap(s=>savedQuestions.map(q=>({submission_id:s.id,question_id:q.id,student_answer:'',suggested_mark:null,final_mark:null,
      teacher_reviewed:false,flag_status:'amber',ai_reasoning:'External work awaiting teacher/AI marking.',updated_at:now}))));
    return {assessment:safeAssessment(assessment),submission_id:submissions[0].id,submission_ids:submissions.map(s=>s.id)};
  }catch(e){
    await store.db.remove('assessments',{id:assessment.id,teacher_id:teacher.id}).catch(()=>{});
    if(e.code==='duplicate')fail('A scan is already linked to another job. No duplicate job was saved.',409);
    throw e;
  }
}
// Reuse this job's exact saved questions, rubric and grade policy. No new
// assessment or source objects are created and previously marked rows stay intact.
export async function markitAppend(ctx){
  const {store,teacher,body}=ctx;
  if(body.consent!==true||body.same_assessment!==true||!uuidPattern.test(String(body.id||'')))fail('Confirm the scripts belong to the same assessment and permission to process them.');
  const [assessment]=await store.db.select('assessments',{id:body.id,teacher_id:teacher.id});
  if(!isMarkit(assessment))fail('Markit job not found.',404);
  if(assessment.status!=='active')fail('Restore the marking job before adding scripts.',409);
  const entitlement=await markitEntitlement(store,teacher),input=body.scripts;
  if(!Array.isArray(input)||!input.length||input.length>entitlement.maxScripts)fail('Your account allowance does not cover this number of additional scripts.',403);
  const questions=await store.db.select('assessment_questions',{assessment_id:assessment.id});
  if(!questions.length||questions.length!==Number(assessment.question_count))fail('The saved assessment criteria are incomplete.',409);
  if(!store.blobs)fail('Private file storage is unavailable.',503);
  let sourceSize=0;
  for(const ref of [assessment.paper_url,assessment.mark_scheme_url].filter(Boolean)){
    const size=await store.blobs.size(String(ref).replace(/^(r2|local):/,''));
    if(!size)fail('A saved source document is unavailable. Check this assessment before adding scripts.',409);
    sourceSize+=size;
  }
  const prepared=[],names=new Set(),keys=new Set(),stamp=new Date().toISOString();
  for(const row of input){
    const name=trim(row?.student_name,120,'learner name or ID',true),scan=await checkedFile(ctx,row?.scan,true);
    if(names.has(name.toLowerCase())||keys.has(scan.key))fail('Each additional script needs a unique learner reference and upload.');
    if(scan.size+sourceSize>32_000_000)fail('A script plus its saved sources exceeds 32 MB. Compress it before importing.',413);
    names.add(name.toLowerCase());keys.add(scan.key);
    prepared.push({id:randomUUID(),student_name:name,work_key:scan.key,status:'submitted',submitted_at:stamp,started_at:stamp,agreed_terms:false,agreed_at:stamp,
      access_token_hash:createHash('sha256').update(randomBytes(32)).digest('hex'),auto_mark_status:'pending',total_mark:null,percentage:null,grade:null,flagged_count:questions.length});
  }
  return store.db.appendMarkitRows(assessment.id,teacher.id,prepared);
}
export async function markitList({store,teacher}){
  const jobs=(await store.db.select('assessments',{teacher_id:teacher.id},{order:['created_at','desc']})).filter(isMarkit);
  const submissions=await store.db.select('submissions',{}, {in:['assessment_id',jobs.map(a=>a.id)]});
  const entitlement=await markitEntitlement(store,teacher);
  return {entitlement,assessments:jobs.map(a=>{
    const mine=submissions.filter(s=>s.assessment_id===a.id);
    return {id:a.id,title:a.title,subject:a.subject,qualification:a.qualification,exam_board:a.exam_board,workflow:'markit',created_at:a.created_at,status:a.status,
      question_count:a.question_count,total_marks:a.total_marks,markit_metadata:{source_mode:a.markit_metadata.source_mode,grade_mode:a.markit_metadata.grade_mode},
      submission_count:mine.length,submitted_count:mine.length,flagged_count:mine.reduce((n,s)=>n+(s.flagged_count||0),0)};
  })};
}
export async function markitConfig({store,teacher}){const entitlement=await markitEntitlement(store,teacher);return {...entitlement,max_scripts:entitlement.maxScripts,entitlement};}
export async function markitGrade({store,teacher,body,owned,questionsOf}){
  const assessment=await owned(store,teacher,body.id);
  if(!isMarkit(assessment)||!uuidPattern.test(String(body.submission_id||'')))fail('Markit submission not found.',404);
  if(body.confirm!==true)fail('Confirm the teacher’s final outcome.');
  if(assessment.markit_metadata.grade_mode==='marks'&&hasMarkitGradeScale(assessment))fail('This job uses the teacher-approved automatic grade boundaries.',409);
  const [submission]=await store.db.select('submissions',{id:body.submission_id,assessment_id:assessment.id});
  if(!submission)fail('Markit submission not found.',404);
  const [questions,answers]=await Promise.all([questionsOf(store,assessment.id),store.db.select('submission_answers',{submission_id:submission.id})]);
  if(submission.total_mark==null||submission.flagged_count!==0||!questions.every(q=>answers.some(a=>a.question_id===q.id&&(a.teacher_reviewed?a.final_mark!=null:a.suggested_mark!=null&&a.flag_status!=='amber'))))fail('Review all question or criterion marks before recording a final outcome.',409);
  const grade=trim(body.grade,60,'teacher outcome',true);
  const [saved]=await store.db.update('submissions',{id:submission.id,assessment_id:assessment.id,flagged_count:0,total_mark:submission.total_mark},{grade});
  if(!saved)fail('The marking changed. Refresh and confirm the outcome again.',409);
  return {submission:safeSubmission(saved)};
}
