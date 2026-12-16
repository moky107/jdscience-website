import {supabase} from './supabaseClient.js';
const $=id=>document.getElementById(id);
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const date=x=>new Date(x).toLocaleString('en-GB');
const local=x=>new Date(x-new Date(x).getTimezoneOffset()*60000).toISOString().slice(0,16);
const root=$('root');
root.innerHTML=`<style>
#studio{font:16px/1.55 system-ui;color:#15304b;max-width:1080px;margin:auto;padding:22px}
#studio *{box-sizing:border-box}#studio header{position:static;background:#142e49;color:white;padding:18px;border-radius:14px;display:flex;gap:18px;align-items:center;flex-wrap:wrap}
#studio a{color:#08685d;text-decoration:underline}#studio header a{color:white}
#studio article,#studio section{background:white;border:1px solid #cad6df;border-radius:15px;padding:20px;margin:18px 0;overflow-wrap:anywhere}
#studio label{display:block;margin:12px 0;font-weight:600}
#studio :is(input,select,textarea,button){font:inherit;border:1px solid #a7b6c5;border-radius:8px;padding:10px;color:inherit;background:white;max-width:100%}
#studio input:not([type=checkbox]),#studio textarea,#studio select{width:100%;display:block}
#studio textarea{min-height:100px}#studio button{background:#08675e;color:white;cursor:pointer;margin:6px 6px 6px 0}
#studio button:disabled{opacity:.55}#studio p{white-space:pre-wrap}#studio summary{cursor:pointer}
#studio .pair{display:grid;grid-template-columns:1fr 1fr;gap:16px}
#studio iframe{width:100%;height:72vh;border:0}#studio aside{position:sticky;top:65px;align-self:start}
#studio nav{position:sticky;top:0;background:#f2f6fa;color:#123;padding:12px;z-index:2}
#msg{color:#a62913;position:sticky;top:0;background:white;z-index:3}
@media(max-width:720px){#studio .pair{display:block}#studio aside{position:static}#studio iframe{height:45vh}}
</style><div id="studio"><header><strong>JD SCIENCE · Assessment Centre</strong><a href="/">Website</a><a href="/assessments">Dashboard</a><button id="signout">Sign out</button></header><div id="msg" role="alert"></div><div id="panel"></div></div>`;
const panel=$('panel'), message=x=>$('msg').textContent=x;
$('signout').onclick=async()=>{await supabase.auth.signOut();location.replace('/')};
async function api(op,body={}){
 const {data:{session}}=await supabase.auth.getSession();
 if(!session)throw Error('Please sign in again on JD Science.');
 const r=await fetch('/api/admin-education-posts?jdAssessment=1',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify({op,...body})});
 const result=await r.json();
 if(!r.ok)throw Error(result.error);
 return result;
}
function bind(id,fn){
 const el=$(id);
 el.onclick=async()=>{el.disabled=true;message('');try{await fn()}catch(e){message(e.message)}finally{el.disabled=false}};
}
function show(html){panel.innerHTML=html;message('');scrollTo(0,0)}
async function home(){
 const {data:{session}}=await supabase.auth.getSession();
 if(!session){
 show(joinForm+'<section><h2>Teacher sign-in</h2><p>Use your verified JD Science account. <a href="/">Register on JD Science</a> if you need an account.</p><label>Email<input id="email" type="email"></label><label>Password<input type="password" id="password"></label><button id="login">Sign in</button></section>');
 bindEntry();bind('login',async()=>{const {error}=await supabase.auth.signInWithPassword({email:$('email').value.trim(),password:$('password').value});if(error)throw error;await home()});return;
 }
 const data=await api('home');
 show(`<h1>${data.teacher?'Teacher workspace':'Learner entrance'}</h1>
 ${data.teacher?'<section><h2>My assessments</h2><button id="new">Set an assessment</button>'+data.tests.map(t=>'<article>'+esc(t.title)+' · Learner code <strong>'+t.code+'</strong><p>'+date(t.opens)+' – '+date(t.closes)+'</p><button id="r'+t.code+'">View results</button></article>').join('')+'</section>':''}
 ${joinForm}
 <section><h2>My attempts</h2>${data.history.map(h=>'<p>'+esc(h.jd_tests.title)+' · closes '+date(h.jd_tests.closes)+' <button id="v'+h.code+'">Open</button></p>').join('')||'No attempts yet.'}</section>`);
 if(data.teacher)bind('new',setup);
 for(const t of data.tests)bind('r'+t.code,()=>register(t.code));
 for(const h of data.history)bind('v'+h.code,()=>openTest(h.code));
 bindEntry();
}
const joinForm=` <section><h2>Join an assessment</h2><label>Access code<input id="code" autocomplete="off"></label>
 <label>Full name<input id="candidateName" autocomplete="off" maxlength="100" required></label>
 <p>JD Science stores your name with this assessment. It is shown in the teacher’s results for this assessment only. We record your agreement time, responses, marks and submission history for your teacher to assess your work. Records remain in the assessment database until removed by the administrator. Contact your teacher about access or corrections. Written answers may be sent to OpenAI for marking. Do not include personal details. Your teacher reviews flagged answers. Submit your own work and keep the paper private.</p>
 <label><input type="checkbox" id="agree"> I agree to these assessment terms (16 December 2026).</label>
 <button id="join">Start assessment</button></section>
`;
function bindEntry(){
 bind('join',async()=>{
 const code=$('code').value.trim().toUpperCase(),name=$('candidateName').value.trim();
 if(!/^[0-9A-F]{16}$/.test(code))throw Error('Check the assessment code.');
 if(!name||!/\p{L}/u.test(name))throw Error('Enter your full name.');
 if(!$('agree').checked)throw Error('Read and accept the assessment terms first.');
 const {data:{session}}=await supabase.auth.getSession();
 if(!session){
 const {error}=await supabase.auth.signInAnonymously();
 if(error)throw Error('Learner access is unavailable. Please tell your teacher.');
 }
 await openTest(code,await api('join',{code,name,terms:'2026-12-16-name'}));
 });
}
async function upload(file){
 if(!file||file.size>25000000)throw Error('Choose a file up to 25 MB.');
 const signed=await api('upload',{ext:file.name.split('.').pop().toLowerCase()});
 const {error}=await supabase.storage.from('jd-assessments').uploadToSignedUrl(signed.path,signed.token,file);
 if(error)throw error;
 return signed.path;
}
function setup(){
 show(`<h1>Set an assessment</h1><section>
 <label>Activity<select id="kind"><option>Exam</option><option>Homework</option><option>End of topic test</option><option>Plenary assessment</option><option>AfL</option><option>Worksheet</option></select></label>
 <fieldset id="source"><legend>Teaching material</legend>
 <label>Source<select id="mode"><option>Existing paper and mark scheme</option><option>PowerPoint, Word, PDF or text</option><option>Website extract or video transcript</option></select></label>
 <div id="aimBox" hidden><label>Learning aim<input id="aim" maxlength="600" placeholder="Explain how temperature affects reaction rate"></label>
 <label>Questions<input type="number" id="count" min="1" max="40" value="12"></label></div>
 <label id="material">Paper or lesson<input type="file" id="file" accept=".pdf"></label>
 <label id="pasteBox" hidden>Paste the article or video transcript here. Links alone cannot be read.<textarea id="extract" rows="7" maxlength="80000"></textarea></label>
 <div id="extra"><label>Mark scheme<input type="file" id="scheme" accept=".pdf"></label></div>
 <p>Use authorised material only. Files are stored privately and sent to OpenAI for processing. Do not upload learner data. Maximum 25 MB each.</p>
 <button id="generate">Prepare questions and answers</button></fieldset>
 <label>Title<input id="title" maxlength="199"></label>
 <label>Optional grade boundaries · minimum raw marks, including zero<input id="scale" placeholder="Leave blank for percentage grades"></label><small>Example for a 20-mark test only · A=16,B=12,C=8,U=0</small>
 <label>Duration in minutes<input id="duration" type="number" min="1" value="90"></label><p id="timing">Confirm the duration before publishing.</p>
 <div class="pair"><label>Start · local time<input type="datetime-local" id="opens" value="${local(Date.now()+300000)}"></label><label>End · local time<input type="datetime-local" id="closes" value="${local(Date.now()+5700000)}"></label></div>
 <p>All learners finish at the same time. Exam answers unlock at closing. Homework and worksheet answers unlock on submission.</p></section><div id="draft"></div>`);
 const updateEnd=()=>{
 const start=Date.parse($('opens').value),mins=Number($('duration').value);
 $('closes').value=Number.isFinite(start)&&Number.isInteger(mins)&&mins>0&&mins<=525600?local(start+mins*60000):'';
 };
 $('opens').onchange=$('duration').oninput=updateEnd;
 $('closes').onchange=()=>{$('duration').value=(Date.parse($('closes').value)-Date.parse($('opens').value))/60000};
 $('kind').onchange=()=>{
 const n=$('kind').selectedIndex;
 $('duration').value=[90,10080,40,5,10,60][n];$('count').value=[12,10,15,3,5,12][n];updateEnd();
 };
 $('mode').onchange=()=>{
 const n=$('mode').selectedIndex;
 $('extra').hidden=!!n;$('aimBox').hidden=!n;$('material').hidden=n===2;$('pasteBox').hidden=n!==2;
 $('file').value='';$('file').accept=n?'.pptx,.docx,.txt,.pdf':'.pdf';
 };
 $('file').onchange=()=>{$('title').value=$('file').files[0]?.name.replace(/\.[^.]+$/,'')||''};
 bind('generate',async()=>{
 const paper=!$('mode').selectedIndex;
 const aim=$('aim').value.trim(),count=Number($('count').value),kind=$('kind').value;
 if(!paper&&(!aim||!Number.isInteger(count)||count<1||count>40))throw Error('Enter a learning aim and choose 1 to 40 questions.');
 const pasted=$('mode').selectedIndex===2,extract=$('extract').value.trim();
 if(pasted&&(!extract||/^https?:\/\/\S+$/i.test(extract)))throw Error('Paste the source text or transcript, not just a link.');
 if(pasted&&!$('title').value)$('title').value=aim.slice(0,150);
 const inputs=[pasted?new File([extract],'source.txt',{type:'text/plain'}):$('file').files[0],...(paper?[$('scheme').files[0]]:[])];
 if(inputs.some(f=>!f||(paper&&!/\.pdf$/i.test(f.name))))throw Error('Choose all required files.');
 $('source').disabled=true;message('Uploading and preparing the assessment…');
 try{
 const files=await Promise.all(inputs.map(upload));
 let questions,durationMinutes;
 try{({questions,durationMinutes}=await api('generate',{files,kind,aim,count}))}
 catch(err){
 if(!paper||!confirm(err.message+' Keep the uploaded PDFs and set up the answer booklet manually?'))throw err;
 questions=[{id:'1',type:'Short',prompt:'Answer question 1 in the attached paper.',options:[],answer:'',marks:1}];
 }
 if(paper){
 $('duration').value=durationMinutes||'';updateEnd();
 $('timing').textContent=durationMinutes?'Suggested from the paper · '+durationMinutes+' minutes. Check against the cover and edit if needed.':'No reliable time found. Enter the duration or closing time.';
 }
 $('kind').disabled=true;
 message('');review(questions,files);
 }catch(e){$('source').disabled=false;throw e}
 });
}
function review(questions,files){
 $('draft').innerHTML='<h2>Review before publishing</h2><p>Check all parts, figures, choices and marks against the originals. Learners see the original exam PDF alongside their answer booklet. For generated lessons, include all necessary information in the prompts.</p><strong id="total"></strong><div id="items"></div><button id="add">Add question</button><label><input type="checkbox" id="reviewed"> I have checked the questions and marking guidance.</label><button id="publish">Publish and create code</button>';
 function read(){return Array.from($('items').children,el=>{
 const [id,type,prompt,options,answer,marks]=Array.from(el.querySelectorAll('input,select,textarea'),x=>x.value.trim());
 return {id,type,prompt,options:options.split('\n').map(s=>s.trim()).filter(Boolean),answer,marks:Number(marks)};
 })}
 function total(){const list=read();$('total').textContent=list.length+' questions · '+list.reduce((s,q)=>s+q.marks,0)+' marks';$('reviewed').checked=false}
 function add(q){
 const el=document.createElement('article');
 el.innerHTML=`<label>Number<input value="${esc(q.id)}"></label><label>Type<select><option>MCQ</option><option>Calculation</option><option>Short</option><option>Extended</option></select></label><label>Question<textarea>${esc(q.prompt)}</textarea></label><label>MCQ options, one per line<textarea>${esc(q.options.join('\n'))}</textarea></label><label>Model answer / marking points<textarea>${esc(q.answer)}</textarea></label><label>Marks<input type="number" min="1" max="100" value="${q.marks}"></label><button>Remove</button>`;
 el.querySelector('select').value=q.type;el.querySelector('button').onclick=()=>{el.remove();total()};$('items').append(el);
 }
 questions.forEach(add);total();$('items').oninput=total;
 bind('add',()=>{add({type:'Short',options:[],marks:1});total()});
 if($('kind').value==='Worksheet'){
 const tools=document.createElement('p');
 tools.innerHTML='<button id="printQ">Print worksheet</button> <button id="printA">Print marking guide</button>';
 $('items').before(tools);
 for(const key of [false,true])bind(key?'printA':'printQ',()=>{
 const list=read();
 if(!list.length||!$('reviewed').checked)throw Error('Check the questions and tick the review box before printing.');
 const w=window.open('','_blank');
 if(!w)throw Error('Allow pop-ups to print.');
 w.document.title=key?'Marking guide':'Worksheet';
 w.document.body.innerHTML=`<style>@page{size:A4;margin:18mm}body{font:12pt/1.5 system-ui;overflow-wrap:anywhere}section{break-inside:avoid}p{white-space:pre-wrap}</style>
 <b>JD SCIENCE · ${w.document.title}</b><h1>${esc($('title').value)}</h1>
 ${key?'':'Name ________________________   Date _____________'}
 ${list.map(q=>`<section><p><b>${esc(q.id)} · ${q.marks} marks</b> ${esc(q.prompt)}</p>${
 key?'<p>'+esc(q.answer)+'</p>':q.type==='MCQ'?q.options.map(o=>'<p>□ '+esc(o)+'</p>').join(''):'<div style="height:'+Math.min(18,Math.max(3,q.marks*2))+'em"></div>'}</section>`).join('')}`;
 w.print();
 });
 }
 bind('publish',async()=>{
 if(!$('opens').value||!$('closes').value)throw Error('Confirm the start and finish times.');
 const {code}=await api('publish',{files,boundaries:$('scale').value,questions:read(),reviewed:$('reviewed').checked,title:$('title').value,kind:$('kind').value,opens:new Date($('opens').value).toISOString(),closes:new Date($('closes').value).toISOString()});
 show('<section><h1>Assessment ready</h1><p>Share this link and code with your class.</p><strong>'+esc(location.origin)+'/assessments</strong><h2>'+code+'</h2><button id="saved">My assessments</button></section>');
 bind('saved',home);
 });
}
async function openTest(code,data){
 const t=data||await api('view',{code});
 if(t.done&&!t.released){show('<section>Submitted. Return at '+date(t.closes)+' to review answers.</section>');return}
 const cards=t.questions.map((q,i)=>`<article><strong>${esc(q.id)} · ${q.marks} marks</strong><p>${esc(q.prompt)}</p>${
 t.done?'<p>Your answer · '+esc(t.answers[i]||'No answer')+'</p><p>Correct answer / guidance · '+esc(q.answer)+'</p><strong>'+ (t.marks[i]??'Awaiting marking')+'</strong>':
 q.type==='MCQ'?'<select aria-label="Answer '+(i+1)+'" id="a'+i+'"><option value="">Choose an answer</option>'+q.options.map(o=>'<option value="'+esc(o)+'">'+esc(o)+'</option>').join('')+'</select>':
 '<textarea aria-label="Answer '+(i+1)+'" maxlength="12000" rows="'+(q.type==='Extended'?10:5)+'" id="a'+i+'"></textarea>'}</article>`).join('');
 show('<h1>'+esc(t.title)+'</h1>'+(t.done?'<h2>'+(t.score===null?'Marking in progress':t.score+' / '+t.total+' · '+esc(t.grade))+'</h2>':'<nav><strong id="clock"></strong> · <span id="save">Last saved answers count at closing</span></nav>')+'<div class="'+(t.pdf?'pair':'')+'">'+(t.pdf?'<aside><a href="'+esc(t.pdf)+'" target="_blank" rel="noopener">Open paper in a new tab</a><iframe title="Exam paper" src="'+esc(t.pdf)+'"></iframe></aside>':'')+'<div>'+cards+(t.done?'':'<button id="submit">Submit final answers</button>')+'</div></div>');
 if(t.done)return;
 const fields=t.questions.map((_,i)=>$('a'+i));
 let dirty=false,busy=false,closed=false,delay;
 const remaining=Date.parse(t.closes)-t.now,started=performance.now();
 const warn=e=>{if(dirty||busy){e.preventDefault();e.returnValue=''}};
 window.addEventListener('beforeunload',warn);
 fields.forEach((el,i)=>{el.value=t.answers[i]||'';el.oninput=()=>{dirty=true;$('save').textContent='Unsaved changes';clearTimeout(delay);delay=setTimeout(()=>save(false),450)}});
 function lock(value){fields.forEach(f=>f.disabled=value);$('submit').disabled=value}
 async function finish(){
 closed=true;clearInterval(timer);clearTimeout(delay);window.removeEventListener('beforeunload',warn);lock(true);
 try{await openTest(code)}catch{show('<p>Activity closed. Return to the dashboard to check the last saved answers.</p>')}
 }
 async function save(final){
 if(closed||busy||(!dirty&&!final))return;
 if(final&&!confirm('Submit now? You cannot edit afterwards.'))return;
 busy=true;dirty=false;$('submit').disabled=true;if(final)lock(true);
 try{
 const r=await api(final?'submit':'save',{code,revision:t.revision,answers:fields.map(f=>f.value)});
 t.revision=r.revision;if(closed)return;
 if(final){busy=false;await finish();autoMark(code).catch(()=>{});return}
 $('save').textContent=dirty?'Saving…':'Saved';message('');
 }catch(e){dirty=true;if(!closed){message(e.message);$('save').textContent='Not saved. Retrying…'}}
 finally{busy=false;if(!closed)lock(false)}
 }
 $('submit').onclick=()=>save(true);
 const timer=setInterval(()=>{
 const left=Math.ceil((remaining-performance.now()+started)/1000);
 $('clock').textContent=Math.max(0,Math.floor(left/60))+':'+String(Math.max(0,left%60)).padStart(2,'0');
 if(left<=0){if(!busy)finish();else lock(true)}else save(false);
 },1000);
}
async function autoMark(code,learner){
 for(let n=0;n<34;n++){
 const r=await api('suggest',{code,learner});
 if(!r.more)return;
 }
}
function report(t,a){
 const group=new Map();
 const answers=t.questions.map((q,i)=>{
 const x=group.get(q.type)||[0,0];x[0]+=a.marks[i];x[1]+=q.marks;group.set(q.type,x);
 return `<section><b>${esc(q.id)} · ${a.marks[i]} / ${q.marks}</b><p>${esc(q.prompt)}</p><p>Answer · ${esc(a.answers[i]||'No answer')}</p><p>Marking guidance · ${esc(q.answer)}</p></section>`;
 }).join('');
 const ids=fn=>t.questions.filter((q,i)=>fn(a.marks[i],q.marks)).map(q=>esc(q.id)).join(', ')||'None';
 return `<article><small>JD SCIENCE · ASSESSMENT REPORT</small><h1>${esc(t.title)}</h1><p>${esc(a.candidate)} · ${a.submitted?'Submitted '+date(a.submitted):'Closed with saved answers'}</p>
 <h2>${a.score} / ${a.total} · ${a.percentage}%${a.grade===a.percentage+'%'?'':' · Grade '+esc(a.grade)}</h2>
 <h3>Performance by question type</h3>${Array.from(group,([k,[m,n]])=>esc(k)+' · '+m+' / '+n).join(' &nbsp; ')}
 <p>Full marks · ${ids((m,n)=>m===n)}<br>Partial credit · ${ids((m,n)=>m>0&&m<n)}<br>No credit · ${ids(m=>m===0)}</p>${answers}</article>`;
}
function printReports(t,rows){
 if(!t.closed||!rows.length||rows.some(a=>!a.final))throw Error('Wait for closing and complete flagged reviews.');
 const w=window.open('','_blank');
 if(!w)throw Error('Allow pop-ups to print reports.');
 w.document.title='JD Science assessment reports';
 w.document.body.innerHTML='<style>@page{size:A4;margin:17mm}body{font:11pt/1.45 system-ui;overflow-wrap:anywhere}article+article{break-before:page}section{border-top:1px solid #aaa;padding-top:10px;break-inside:avoid}p{white-space:pre-wrap}</style>'+rows.map(a=>report(t,a)).join('');
 w.print();
}
// Minimal uncompressed Office Open XML package. No external links or active content.
function paperZip(files){
 const bytes=new TextEncoder(),body=[],directory=[];
 let offset=0;
 function header(size,...fields){
 const raw=new Uint8Array(size),v=new DataView(raw.buffer);
 for(const [i,n,w] of fields)w===4?v.setUint32(i,n,true):v.setUint16(i,n,true);
 return raw;
 }
 for(const [filename,text] of Object.entries(files)){
 const name=bytes.encode(filename),data=bytes.encode(text);
 let crc=-1;
 for(const b of data){crc^=b;for(let k=0;k<8;k++)crc=(crc>>>1)^((crc&1)?0xedb88320:0)}
 crc=~crc;
 const info=[[4,20],[12,33],[14,crc,4],[18,data.length,4],[22,data.length,4],[26,name.length]];
 body.push(header(30,[0,0x04034b50,4],...info),name,data);
 directory.push(header(46,[0,0x02014b50,4],[4,20],...info.map(([i,n,w])=>[i+2,n,w]),[42,offset,4]),name);
 offset+=30+name.length+data.length;
 }
 const count=directory.length/2;
 return new Blob([...body,...directory,header(22,[0,0x06054b50,4],[8,count],[10,count],[12,directory.reduce((n,b)=>n+b.length,0),4],[16,offset,4])],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
}
function studentPaper(t,a){
 if(!a.done)throw Error('This learner is still working.');
 const final=!t.free&&a.score!=null&&a.final!==false;
 const result=final?a.score+' / '+a.total+(a.grade?' · Grade '+a.grade:''):'Marking pending';
 const rows=t.questions.map((q,i)=>({title:'Question '+q.id+(final?' · '+a.marks[i]+' / '+q.marks:''),prompt:q.prompt,answer:a.answers[i]||'No answer recorded'}));
 return {title:t.title,name:a.candidate,time:a.submitted?'Submitted '+date(a.submitted):'Closed with saved answers',result,rows};
}
function paperControls(t,a,j){
 if(!a.done)return '';
 const p=studentPaper(t,a);
 return '<details><summary>View submitted answers</summary><p>'+esc(p.result)+'</p>'+p.rows.map(r=>'<section><strong>'+esc(r.title)+'</strong><p>'+esc(r.prompt)+'</p><p style="white-space:pre-wrap">'+esc(r.answer)+'</p></section>').join('')+'</details><button id="word'+j+'">Download student paper (.docx)</button>';
}
function paperWord(t,a){
 const p=studentPaper(t,a);
 const line=(value,size=23,bold=false)=>'<w:p><w:pPr><w:spacing w:after="140"/></w:pPr><w:r><w:rPr>'+(bold?'<w:b/>':'')+'<w:sz w:val="'+size+'"/></w:rPr><w:t xml:space="preserve">'+esc(value).replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu,'').replace(/\r?\n/g,'</w:t><w:br/><w:t xml:space="preserve">')+'</w:t></w:r></w:p>';
 return paperZip({
 '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
 '_rels/.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
 'word/document.xml':'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+line('JD SCIENCE · STUDENT ANSWER BOOKLET',20,true)+line(p.title,34,true)+line(p.name,26,true)+line(p.time)+line(p.result,24,true)+p.rows.map(r=>line(r.title,25,true)+line(r.prompt,21)+line(r.answer)).join('')+'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>'
 });
}
function bindPaper(t,a,j){
 if(!a.done)return;
 bind('word'+j,()=>{
 const link=document.createElement('a');
 const url=URL.createObjectURL(paperWord(t,a));link.href=url;
 link.download=('JD-'+t.title+'-'+a.candidate).replace(/[^\p{L}\p{N} -]/gu,'_').slice(0,120)+'-'+a.learner.slice(0,8)+'.docx';
 document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
 });
}

async function register(code,retry=true){
 const t=await api('register',{code});
 const ready=t.list.filter(a=>a.final);
 const waiting=t.list.filter(a=>a.needsMarking);
 const order=t.list.slice().sort((a,b)=>b.flags.length-a.flags.length);
 show('<h1>'+esc(t.title)+'</h1>'+(t.scheme?'<a href="'+esc(t.scheme)+'" target="_blank" rel="noopener">Original mark scheme</a>':'')+
 '<p>'+order.length+' attempts · '+ready.length+' final · '+order.reduce((n,a)=>n+a.flags.length,0)+' flags</p><button id="refresh">Refresh and retry pending marking</button> '+
 (t.closed&&ready.length?'<button id="batch">Print all final reports ('+ready.length+')</button>':'<p>Reports unlock after closing and final marking.</p>')+
 order.map((a,j)=>{
 const label=!a.done?'In progress':a.needsMarking?'Marking pending':(a.final?'Final':'Provisional')+' · '+a.score+' / '+a.total+' · '+esc(a.grade);
 return `<article><strong>${esc(a.candidate)}</strong><p>${label}</p>
 ${paperControls(t,a,j)}
 ${a.final&&t.closed?'<button id="print'+j+'">Print learner report</button>':''}
 ${a.done&&!a.needsMarking?a.flags.map(i=>{
 const q=t.questions[i],x=a.suggestions[i];
 return `<section><strong>⚑ Review question ${esc(q.id)} · suggested ${x.mark} / ${q.marks}</strong><p>${esc(q.prompt)}</p><p>Answer · ${esc(a.answers[i])}</p><p>Mark scheme · ${esc(q.answer)}</p><p>System reasoning · ${esc(x.reason)}</p>
 <label>Accept the suggested mark or enter a replacement<input required type="number" min="0" max="${q.marks}" value="${x.mark}" id="m${j}-${i}"></label></section>`;
 }).join('')+(a.flags.length?'<button id="grade'+j+'">Confirm flagged marks and finalise</button>':''):''}</article>`;
 }).join(''));
 bind('refresh',()=>register(code));
 if($('batch'))bind('batch',()=>printReports(t,ready));
 order.forEach((a,j)=>{
 bindPaper(t,a,j);
 if($('print'+j))bind('print'+j,()=>printReports(t,[a]));
 if($('grade'+j))bind('grade'+j,async()=>{
 const changes=a.flags.map(index=>({index,mark:$('m'+j+'-'+index).valueAsNumber}));
 if(changes.some(x=>!Number.isInteger(x.mark)||x.mark<0||x.mark>t.questions[x.index].marks))throw Error('Check the flagged marks against their maximum.');
 await api('grade',{code,learner:a.learner,changes,version:a.review_version});await register(code,false);
 });
 });
 if(waiting.length&&retry){
 const current=$('refresh');current.disabled=true;
 let failed=false;
 for(const a of waiting){
 if(!current.isConnected)return;
 try{await autoMark(code,a.learner)}catch{failed=true;break}
 }
 if(!current.isConnected)return;
 current.disabled=false;current.textContent='Refresh results';
 if(!document.querySelector('[id^="grade"]'))await register(code,false);
 else current.textContent='Refresh after confirming visible flags';
 if(failed)message('Some responses still need automatic marking. Check service settings and retry. No zero has been assigned for this failure.');
 }
}
home().catch(e=>message(e.message));
