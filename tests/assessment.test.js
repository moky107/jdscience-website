import test from 'node:test';
import assert from 'node:assert/strict';
import {demoScheme,validateScheme,suggestPoint,totals,reportText} from '../src/assessment/engine.js';
import {buildRequest,parseDataUrl,extractOutput} from '../api/_lib/assessmentAi.js';
test('valid scheme and missing criteria',()=>{assert.ok(validateScheme(demoScheme()));assert.throws(()=>validateScheme({title:'x',questions:[]}));});
test('exact matching avoids credit for negation',()=>{const c=demoScheme().questions[0].criteria[0];assert.equal(suggestPoint(c,' CO₂ ').awarded,true);assert.equal(suggestPoint(c,'not carbon dioxide').awarded,false);});
test('numeric tolerance and invalid input',()=>{const c={mode:'number',answers:['30'],tolerance:0.1};assert.equal(suggestPoint(c,'30.1').awarded,true);assert.equal(suggestPoint(c,'30 cm').awarded,false);assert.equal(suggestPoint(c,'').awarded,false);});
test('written answers require review',()=>{const s=demoScheme();const c=s.questions[2].criteria[0];assert.equal(suggestPoint(c,'controls movement').awarded,false);assert.equal(suggestPoint(c,'controls movement').reviewed,false);});
test('totals and report use teacher decisions',()=>{const s=demoScheme(),a={q1:'CO2',q2:'30',q3:'controls movement'},d={'q3:0':{awarded:true,reviewed:true,feedback:'Correct'}};assert.deepEqual(totals(s,a,d),{earned:3,available:3,reviewed:1,percent:100});assert.match(reportText(s,a,d,'C001'),/3\/3/);});
test('reject invalid imports and unconsented requests',()=>{assert.throws(()=>parseDataUrl('https://example.com/a'));assert.throws(()=>parseDataUrl('data:application/pdf;base64,YQ=='));assert.throws(()=>buildRequest({action:'scheme'},'test'));assert.throws(()=>buildRequest({action:'transcribe',consent:true,images:[],questions:[]},'test'));});
test('structured requests and output parsing',()=>{const r=buildRequest({action:'scheme',consent:true,data:'data:application/pdf;base64,YQ=='},'test');assert.equal(r.store,false);assert.equal(r.input[0].content[1].type,'input_file');assert.equal(r.text.format.strict,true);assert.deepEqual(extractOutput({output:[{content:[{type:'output_text',text:'{"points":[]}'}]}]}),{points:[]});assert.throws(()=>extractOutput({output:[]}));});
import handler from '../api/_lib/assessmentAi.js';
test('endpoint denies requests without a session and denies non-teachers',async()=>{
  const old={url:process.env.SUPABASE_URL,key:process.env.SUPABASE_ANON_KEY,fetch:globalThis.fetch};
  process.env.SUPABASE_URL='https://example.test';process.env.SUPABASE_ANON_KEY='public-test-key';
  const response=()=>({statusCode:0,headers:{},setHeader(k,v){this.headers[k]=v;},end(v){this.body=JSON.parse(v);}});
  try {
    let res=response();await handler({method:'GET',headers:{}},res);assert.equal(res.statusCode,401);
    globalThis.fetch=async url=>({ok:true,json:async()=>url.includes('/auth/')?{id:'test-user'}:[]});
    res=response();await handler({method:'GET',headers:{authorization:'Bearer test'}},res);assert.equal(res.statusCode,403);
    globalThis.fetch=async url=>({ok:true,json:async()=>url.includes('/auth/')?{id:'test-user'}:[{user_id:'test-user'}]});
    res=response();await handler({method:'GET',headers:{authorization:'Bearer test'}},res);assert.equal(res.statusCode,200);assert.equal(res.body.authorised,true);
  } finally {
    globalThis.fetch=old.fetch;
    if(old.url===undefined)delete process.env.SUPABASE_URL;else process.env.SUPABASE_URL=old.url;
    if(old.key===undefined)delete process.env.SUPABASE_ANON_KEY;else process.env.SUPABASE_ANON_KEY=old.key;
  }
});
