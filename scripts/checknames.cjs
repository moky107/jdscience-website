const assert=require('node:assert/strict'),fs=require('fs');
const source=fs.readFileSync('public/paper-trial.html','utf8').split('<script>')[1].split('</script>')[0].split('home().catch')[0];
const db={};
function boot(teacher=false){
const doc={getElementById:()=>({setAttribute(){}})};
return new Function('document','localStorage','sessionStorage',source+';return api')(doc,db,{jdNamedRole:teacher?'Teacher':'Learner'});
}
(async()=>{
 const t=boot(true),a=boot(),b=boot(),exam={title:'Practice',kind:'Exam',questions:[{id:'1',prompt:'Question',type:'Short',answer:'yes',marks:1}],opens:new Date(Date.now()-5000),closes:new Date(Date.now()+60000)};
 const first=await t('publish',exam),other=await t('publish',exam),join={code:first.code,name:'Alex Example',terms:'2026-12-16'};
 await assert.rejects(a('join',{...join,name:'  '}));await assert.rejects(a('join',{...join,terms:''}));
 for(const learner of [a,b]){
 const view=await learner('join',join);assert(!JSON.stringify(view).includes(join.name));await assert.rejects(learner('register',first));
 }
 assert(!JSON.stringify(db).includes(join.name));assert(!JSON.stringify(db).includes(first.secret));
 for(const client of [t,a,b])assert(!JSON.stringify(await client('home')).includes(join.name));
 await assert.rejects(t('register',{code:first.code,secret:other.secret}));
 const data=await t('register',first);assert.equal(data.list.length,2);assert(data.list.every(x=>x.candidate===join.name));assert.equal((await t('register',other)).list.length,0);
 console.log('PASS names, consent, two independent same-name attempts, scoped results, dashboard and storage privacy');
})()
