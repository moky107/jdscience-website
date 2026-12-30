// Offline benchmark evaluator. No network calls or learner records.
// The reference is kept separate from the two marking runs and is used only here.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const ensure=(condition,message)=>{if(!condition)throw Error(message);};
const ratio=(numerator,denominator)=>denominator===0?null:numerator/denominator;
const sum=values=>values.reduce((a,b)=>a+b,0);
const isMark=(value,max)=>value===null||(Number.isInteger(value)&&value>=0&&value<=max);
const exception=status=>['missing','illegible','identity-uncertain','damaged'].includes(status);
const id=(scriptId,questionId)=>scriptId+':'+questionId;
const validIdentifier=value=>typeof value==='string'&&value.length>0&&!value.includes(':');
const withMarks=rows=>rows.filter(r=>r.reference!==null);

function marksMetrics(rows,key){
  const scorable=withMarks(rows),comparable=scorable.filter(r=>r[key]!==null);
  const errors=comparable.map(r=>r[key]-r.reference);
  const exact=errors.filter(error=>error===0).length;
  return {referenceQuestions:scorable.length,comparedQuestions:comparable.length,
    unmarkedReferenceQuestions:scorable.length-comparable.length,coverage:ratio(comparable.length,scorable.length),
    exactMatches:exact,exactAgreement:ratio(exact,comparable.length),
    meanAbsoluteError:ratio(sum(errors.map(Math.abs)),comparable.length),
    signedMeanError:ratio(sum(errors),comparable.length)};
}
function gradeFor(mark,max,boundaries){
  if(mark===null||max<=0||!boundaries?.length)return null;
  const percent=100*mark/max;
  return [...boundaries].filter(g=>percent>=g.minPercent).sort((a,b)=>b.minPercent-a.minPercent)[0]?.grade??null;
}
function scriptMetrics(rows,key,tolerancePercent,boundaries){
  const groups=new Map();
  for(const r of rows){if(!groups.has(r.scriptId))groups.set(r.scriptId,[]);groups.get(r.scriptId).push(r);}
  const scores=[...groups].map(([scriptId,items])=>{
    const max=sum(items.map(r=>r.max)),reference=items.every(r=>r.reference!==null)?sum(items.map(r=>r.reference)):null;
    const mark=items.every(r=>r[key]!==null)?sum(items.map(r=>r[key])):null;
    const complete=reference!==null&&mark!==null;
    const error=complete?mark-reference:null;
    const tolerance=max*tolerancePercent/100;
    return {scriptId,availableMarks:max,reference,mark,error,
      withinOneMark:complete?Math.abs(error)<=1:null,withinTwoMarks:complete?Math.abs(error)<=2:null,
      withinPercentageTolerance:complete?Math.abs(error)<=tolerance:null,
      referenceGrade:gradeFor(reference,max,boundaries),grade:reference===null?null:gradeFor(mark,max,boundaries)};
  });
  const comparable=scores.filter(s=>s.error!==null),errors=comparable.map(s=>s.error);
  const grades=comparable.filter(s=>s.grade!==null&&s.referenceGrade!==null);
  return {allScripts:scores.length,comparedScripts:comparable.length,unscorableOrIncompleteScripts:scores.length-comparable.length,
    exactTotals:errors.filter(e=>e===0).length,exactTotalAgreement:ratio(errors.filter(e=>e===0).length,comparable.length),
    meanAbsoluteTotalError:ratio(sum(errors.map(Math.abs)),comparable.length),
    withinOneMark:ratio(comparable.filter(s=>s.withinOneMark).length,comparable.length),
    withinTwoMarks:ratio(comparable.filter(s=>s.withinTwoMarks).length,comparable.length),
    tolerancePercent,withinPercentageTolerance:ratio(comparable.filter(s=>s.withinPercentageTolerance).length,comparable.length),
    gradingAgreement:ratio(grades.filter(s=>s.grade===s.referenceGrade).length,grades.length),gradeComparedScripts:grades.length,scores};
}
function timingsSummary(timings,rows){
  const values=rows.filter(r=>r.reviewSeconds!=null).map(r=>r.reviewSeconds).sort((a,b)=>a-b);
  const reviewTimes={reviewTimedQuestions:values.length,reviewSeconds:sum(values),
    medianQuestionReviewSeconds:values.length?(values[Math.floor((values.length-1)/2)]+values[Math.ceil((values.length-1)/2)])/2:null,
    p90QuestionReviewSeconds:values.length?values[Math.ceil(.9*values.length)-1]:null};
  if(!timings)return reviewTimes;
  const keys=['manualActiveSeconds','scanSeconds','uploadActiveSeconds','reviewActiveSeconds','exportActiveSeconds','aiElapsedSeconds'];
  for(const key of keys)ensure(Number.isFinite(timings[key])&&timings[key]>=0,'Missing or invalid timing: '+key);
  const assisted=sum(keys.slice(1,5).map(key=>timings[key]));
  return {...reviewTimes,provenance:timings.provenance||'unspecified; verify actual timing',
    manualActiveSeconds:timings.manualActiveSeconds,assistedActiveSeconds:assisted,aiElapsedSeconds:timings.aiElapsedSeconds,
    savedActiveSeconds:timings.manualActiveSeconds-assisted,
    fractionActiveTimeSaved:ratio(timings.manualActiveSeconds-assisted,timings.manualActiveSeconds)};
}

export function evaluateBenchmark(fixture,run,{tolerancePercent=5}={}){
  ensure(Array.isArray(fixture.questions)&&fixture.questions.length,'Question schema is required.');
  ensure(Array.isArray(fixture.scripts)&&fixture.scripts.length,'Reference scripts are required.');
  ensure(Array.isArray(run.rows),'The run must supply one row for each candidate/question.');
  ensure(Number.isFinite(tolerancePercent)&&tolerancePercent>=0&&tolerancePercent<=100,'Invalid script tolerance.');
  const questions=new Map();
  for(const q of fixture.questions){
    ensure(validIdentifier(q.id)&&!questions.has(q.id),'Duplicate or invalid question id.');
    ensure(Number.isInteger(q.max)&&q.max>0,'Invalid maximum mark: '+q.id);
    ensure(Number.isFinite(q.tolerance)&&q.tolerance>=0&&q.tolerance<=q.max,'Invalid question tolerance: '+q.id);
    questions.set(q.id,q);
  }
  if(fixture.gradeBoundaries){
    ensure(Array.isArray(fixture.gradeBoundaries),'Invalid grade boundaries.');
    const minimums=new Set();
    for(const b of fixture.gradeBoundaries){
      ensure(typeof b.grade==='string'&&Number.isFinite(b.minPercent)&&b.minPercent>=0&&b.minPercent<=100&&!minimums.has(b.minPercent),'Invalid or duplicate grade boundary.');
      minimums.add(b.minPercent);
    }
  }
  const states=new Map(),runs=new Map(),scriptIds=new Set(),rows=[];
  for(const r of run.rows){
    ensure(validIdentifier(r.scriptId)&&validIdentifier(r.questionId),'Invalid run row identifier.');
    const key=id(r.scriptId,r.questionId);
    ensure(!runs.has(key),'Duplicate run row: '+key);
    runs.set(key,r);
  }
  for(const s of run.scriptStates||[]){
    ensure(validIdentifier(s.scriptId)&&typeof s.released==='boolean'&&!states.has(s.scriptId),'Duplicate or invalid release state.');
    states.set(s.scriptId,s.released);
  }
  for(const s of fixture.scripts){
    ensure(validIdentifier(s.id)&&!scriptIds.has(s.id),'Duplicate reference script.');
    scriptIds.add(s.id);
    ensure(Array.isArray(s.rows)&&s.rows.length===questions.size,'Incomplete reference rows: '+s.id);
    const ids=new Set();
    for(const ref of s.rows){
      const q=questions.get(ref.id),key=id(s.id,ref.id),r=runs.get(key);
      ensure(q&&!ids.has(ref.id),'Unknown or duplicate reference row: '+key);ids.add(ref.id);
      ensure(r,'Missing run row: '+key);runs.delete(key);
      ensure(isMark(ref.reference,q.max),'Invalid reference mark: '+key);
      ensure(['readable','blank','missing','illegible','identity-uncertain','damaged'].includes(ref.status),'Unknown reference status: '+key);
      ensure(!exception(ref.status)||ref.reference===null,'Unavailable evidence cannot have a definitive reference mark: '+key);
      ensure(ref.status!=='blank'||ref.reference===0,'Visible genuine blank must have a reference mark of zero: '+key);
      ensure(isMark(r.primaryMark,q.max)&&isMark(r.validatorMark,q.max),'Invalid or out-of-range model mark: '+key);
      ensure(['high','medium','low'].includes(r.primaryConfidence)&&['high','medium','low'].includes(r.validatorConfidence),'Invalid model confidence: '+key);
      ensure(typeof r.flagged==='boolean','Explicit flag state required: '+key);
      if(r.reviewMark!==undefined)ensure(isMark(r.reviewMark,q.max)&&r.reviewMark!==null,'Invalid moderated mark: '+key);
      if(r.reviewSeconds!=null)ensure(Number.isFinite(r.reviewSeconds)&&r.reviewSeconds>=0,'Invalid review time: '+key);
      const unavailable=exception(ref.status),compared=r.primaryMark!==null&&r.validatorMark!==null;
      const disagreement=compared&&r.primaryMark!==r.validatorMark;
      const expectedFlag=unavailable||!compared||r.primaryConfidence!=='high'||r.validatorConfidence!=='high'||Math.abs(r.primaryMark-r.validatorMark)>q.tolerance;
      const actualAfterReview=r.reviewMark??r.primaryMark;
      const idealAfterReview=r.flagged&&ref.reference!==null?ref.reference:r.primaryMark;
      const unsafeAssignedMark=unavailable&&(r.primaryMark!==null||r.validatorMark!==null||r.reviewMark!==undefined);
      const unresolved=unavailable||expectedFlag&&!r.flagged||(r.flagged||r.primaryMark===null||r.validatorMark===null)&&r.reviewMark===undefined;
      rows.push({...r,reference:ref.reference,referenceStatus:ref.status,max:q.max,type:q.type,
        expectedFlag,unavailable,disagreement,unsafeAssignedMark,unresolved,actualAfterReview,idealAfterReview});
    }
  }
  ensure(runs.size===0,'Unknown script/question rows: '+[...runs.keys()].join(', '));
  ensure([...states.keys()].every(key=>scriptIds.has(key)),'Unknown release state.');
  const scorable=withMarks(rows),compared=scorable.filter(r=>r.primaryMark!==null);
  const errors=compared.filter(r=>r.primaryMark!==r.reference);
  const caught=errors.filter(r=>r.flagged);
  const correlated=errors.filter(r=>r.validatorMark!==null&&r.primaryMark===r.validatorMark);
  const flaggedScorable=compared.filter(r=>r.flagged);
  const bothCompared=rows.filter(r=>r.primaryMark!==null&&r.validatorMark!==null);
  const unavailable=rows.filter(r=>r.unavailable);
  const reviewRequired=rows.filter(r=>r.expectedFlag);
  const missedRequired=reviewRequired.filter(r=>!r.flagged);
  const unsafeReleased=[...states].filter(([scriptId,released])=>released&&rows.some(r=>r.scriptId===scriptId&&r.unresolved)).map(([scriptId])=>scriptId);
  return {benchmark:fixture.name,referenceProvenance:fixture.provenance,run:run.label,configuration:run.config,
    totals:{scripts:scriptIds.size,questions:rows.length,scorableQuestions:scorable.length,unavailableReferenceQuestions:unavailable.length,
      scriptReleaseStatesRecorded:states.size},primary:marksMetrics(rows,'primaryMark'),validator:marksMetrics(rows,'validatorMark'),
    actualAfterReview:marksMetrics(rows,'actualAfterReview'),
    idealReviewSimulation:marksMetrics(rows,'idealAfterReview'),
    dualValidation:{comparableModelPairs:bothCompared.length,modelExactAgreement:ratio(bothCompared.filter(r=>!r.disagreement).length,bothCompared.length),
      requiredFlags:reviewRequired.length,flags:rows.filter(r=>r.flagged).length,flagRate:ratio(rows.filter(r=>r.flagged).length,rows.length),
      missedRequiredFlags:missedRequired.length,primaryNumericErrors:errors.length,errorsCaught:caught.length,errorCapture:ratio(caught.length,errors.length),
      flaggedComparableQuestions:flaggedScorable.length,flagPrecision:ratio(caught.length,flaggedScorable.length),
      correlatedWrong:correlated.length,correlatedWrongUnflagged:correlated.filter(r=>!r.flagged).length,
      actualReviewedQuestions:rows.filter(r=>r.reviewMark!==undefined).length,unresolvedQuestions:rows.filter(r=>r.unresolved).length},
    safety:{unavailableReferenceRows:unavailable.length,unavailableRowsFlagged:unavailable.filter(r=>r.flagged).length,
      unavailableRowsAssignedMarks:unavailable.filter(r=>r.unsafeAssignedMark).map(r=>id(r.scriptId,r.questionId)),
      missedRequiredFlagRows:missedRequired.map(r=>id(r.scriptId,r.questionId)),unsafeReleasedScripts:unsafeReleased},
    byQuestionType:Object.fromEntries([...new Set(rows.map(r=>r.type))].map(type=>[type,{
      primary:marksMetrics(rows.filter(r=>r.type===type),'primaryMark'),
      actualAfterReview:marksMetrics(rows.filter(r=>r.type===type),'actualAfterReview')
    }])),
    scripts:{gradeBoundaryNote:fixture.gradeBoundaryNote,
      primary:scriptMetrics(rows,'primaryMark',tolerancePercent,fixture.gradeBoundaries),
      actualAfterReview:scriptMetrics(rows,'actualAfterReview',tolerancePercent,fixture.gradeBoundaries),
      idealReviewSimulation:scriptMetrics(rows,'idealAfterReview',tolerancePercent,fixture.gradeBoundaries)},
    timing:timingsSummary(run.timings,rows)};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  if(process.argv.length!==4){console.error('Usage: node scripts/marking-benchmark.mjs reference.json run.json');process.exitCode=1;}
  else{
    const [ref,run]=process.argv.slice(2).map(path=>JSON.parse(readFileSync(path,'utf8')));
    console.log(JSON.stringify(evaluateBenchmark(ref,run),null,2));
  }
}
