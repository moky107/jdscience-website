import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';
import { build } from 'esbuild';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const dir=mkdtempSync(path.join(root,'.tmp-exam-form-'));
const outfile=path.join(dir,'Exam.bundle.mjs');
const stubs={
 './api.js':`export const getConfig=async()=>({markingAvailable:true,strictExamAvailable:true,audienceAvailable:true}); export const uploadFile=async f=>({name:f.name,url:'https://invalid.example/'+f.name}); export const call=async(op,request)=>{globalThis.__examCalls.push({op,request});return {assessment:{id:'synthetic',title:request.body.title}}};`,
 './AssessmentCentre.jsx':`import React from 'react';export const useCentre=()=>({go:()=>{}});export const Link=({children,...p})=><a href={p.to}>{children}</a>;export const Notice=({children})=>children?<div>{children}</div>:null;export const SharePanel=()=>null;export const TopBar=()=>null;`,
 './QuestionSource.jsx':`export const useSourcePdf=()=>({});export default function QuestionSource(){return null;}`,
 './WordPaper.jsx':`export default function WordPaper(){return null;}`,
 './WorksheetGenerator.jsx':`export default function WorksheetGenerator(){return null;}`,
 './PaperFields.jsx':`export default function PaperFields(){return null;}`,
 './PartImport.jsx':`import {useEffect} from 'react';export default function PartImport({file,schemeFile,onExtract,onPending}){useEffect(()=>{if(!file)return;onPending(true);const out=globalThis.__examExtraction;onExtract(out);onPending(false);},[file,schemeFile]);return null;}`
};
try{
 await build({absWorkingDir:root,entryPoints:[path.join(root,'src/assessment-centre/CreateAssessment.jsx')],outfile,bundle:true,platform:'browser',format:'esm',jsx:'automatic',
 external:['react','react-dom','react/jsx-runtime','react-dom/client'],define:{'process.env.NODE_ENV':'"test"'},
 plugins:[{name:'exam-stubs',setup(b){b.onResolve({filter:/^\.\//},args=>Object.hasOwn(stubs,args.path)?{path:args.path,namespace:'exam-stub'}:null);b.onLoad({filter:/.*/,namespace:'exam-stub'},args=>({contents:stubs[args.path],loader:'jsx'}));}}]});
 const dom=new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>',{url:'http://localhost/assessment-centre',pretendToBeVisual:true});
 for(const key of ['window','document','HTMLElement','Node','MutationObserver','Event','File'])Object.defineProperty(globalThis,key,{value:key==='window'?dom.window:dom.window[key],configurable:true,writable:true});
 globalThis.IS_REACT_ACT_ENVIRONMENT=true;
 globalThis.scrollTo=()=>{}; window.confirm=()=>{throw Error('Unexpected extra confirmation popup');};
 const React=await import('react');const {createRoot}=await import('react-dom/client');
 const {default:CreateAssessment}=await import(pathToFileURL(outfile).href);
 const rootNode=createRoot(document.getElementById('root')),act=React.act;
 const flush=()=>new Promise(r=>setTimeout(r,0));
 const rows=[{question_number:'1(a)',prompt:'Describe a process.',marks_available:4,question_type:'extended',expected_answer:'',tolerance:0},{question_number:'1(b)',prompt:'Give a reason.',marks_available:2,question_type:'short',expected_answer:'',tolerance:0}];
 const schemeUnverified='Could not reliably reconcile the uploaded mark scheme. Review question labels and marks.';
 globalThis.__examCalls=[];
 async function selectExam(extraction){
  globalThis.__examExtraction=extraction;
  await act(async()=>{rootNode.render(React.createElement(CreateAssessment,{key:Math.random()}));await flush()});
  await act(async()=>{document.querySelector('input[name="type"][value="exam"]').click();await flush()});
  const title=document.querySelector('input[maxlength="200"]');
  await act(async()=>{Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set.call(title,'Synthetic exam');title.dispatchEvent(new window.Event('input',{bubbles:true}));await flush()});
 }
 async function chooseFile(index,name){
  const input=document.querySelectorAll('input[type="file"]')[index];
  Object.defineProperty(input,'files',{configurable:true,value:[new File(['synthetic'],name,{type:'application/pdf'})]});
  await act(async()=>{input.dispatchEvent(new window.Event('change',{bubbles:true}));await flush();await flush()});
 }
 const submitButton=()=>[...document.querySelectorAll('button')].find(x=>x.textContent.includes('Submit exam'));
 const terms=()=>[...document.querySelectorAll('input[type="checkbox"]')].find(x=>x.closest('label')?.textContent.includes('I accept the terms and conditions'));
 const review=()=>[...document.querySelectorAll('details')].find(x=>x.querySelector('summary')?.textContent.includes('Review questions (optional)'));
 await selectExam({rows,declaredTotal:6,uncertain:true,issues:[schemeUnverified]});
 assert.ok(submitButton().disabled);
 await chooseFile(0,'paper.pdf');assert.ok(submitButton().disabled);
 await chooseFile(1,'scheme.pdf');
 assert.ok(review()&&!review().open,'the normal uploaded paper editor is collapsed');
 assert.ok(terms()&&!terms().disabled,'single terms checkbox ready');
 assert.ok(!document.body.textContent.includes('I checked each question label'));
 assert.ok(submitButton().disabled);
 await act(async()=>{terms().click();await flush()});assert.ok(!submitButton().disabled);
 // Submit using the actual form event rather than navigating or writing to production.
 await act(async()=>{document.querySelector('form').dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));await flush()});
 assert.equal(globalThis.__examCalls.length,1);
 const body=globalThis.__examCalls[0].request.body;
 assert.equal(body.auto_ai_marking,true);assert.equal(body.ai_consent,true);
 assert.deepEqual(body.paper_review,{confirmed:true,total_marks:6,part_count:2});
 assert.equal(body.results_release,'teacher');
 assert.equal(body.questions.length,2);
 assert.equal(body.audience.mode,'open');
 await selectExam({rows,declaredTotal:6,uncertain:false,issues:[]});
 await chooseFile(0,'paper.pdf');await chooseFile(1,'scheme.pdf');
 const group=[...document.querySelectorAll('input[name="audience"]')].find(x=>x.closest('label').textContent.includes('Selected group'));
 await act(async()=>{group.click();await flush()});
 const list=[...document.querySelectorAll('textarea')].find(x=>x.closest('label')?.textContent.includes('Full names (one per line)'));
 assert.ok(list);
 await act(async()=>{Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set.call(list,'Alex Smith\nJamie Jones');list.dispatchEvent(new window.Event('input',{bubbles:true}));await flush()});
 await act(async()=>{terms().click();await flush()});
 await act(async()=>{document.querySelector('form').dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));await flush()});
 assert.deepEqual(globalThis.__examCalls[1].request.body.audience,{mode:'names',entries:'Alex Smith\nJamie Jones',group:''});
 await selectExam({rows,declaredTotal:10,uncertain:true,issues:['Detected marks (6) do not match the printed total (10).']});
 await chooseFile(0,'paper.pdf');await chooseFile(1,'scheme.pdf');
 assert.ok(terms().disabled);assert.ok(submitButton().disabled);assert.ok(document.body.textContent.includes('4 marks missing'));
 assert.ok([...document.querySelectorAll('details')].some(x=>x.open&&x.querySelector('summary')?.textContent.includes('Review or correct detected questions')));
 await selectExam({rows,declaredTotal:6,uncertain:false,issues:[]});
 const manual=document.querySelector('input[name="questionSource"]:not(:checked)');
 await act(async()=>{manual.click();await flush()});
 assert.ok(document.body.textContent.includes('Edit questions and marking criteria'));
 assert.ok(!terms());
 await act(async()=>rootNode.unmount());
 console.log('Uploaded exam: one terms confirmation submits complete reviewed PDF; incomplete paper blocked; manual editor retained.');
}finally{rmSync(dir,{recursive:true,force:true});}
