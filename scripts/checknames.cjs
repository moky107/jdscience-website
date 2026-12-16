const assert=require('node:assert/strict'),fs=require('fs');
const source=fs.readFileSync('public/paper-trial.html','utf8').split('<script>')[1].split('</script>')[0].split('\nhome().catch')[0];
const db={};
function boot(teacher=false){
const doc={getElementById:()=>({setAttribute(){}})};
return new Function('document','localStorage','sessionStorage',source+';return Object.assign(api,{login})')(doc,db,{jdNamedRole:teacher?'Teacher':'Learner'});
}
(async()=>{
 const t=boot(true),a=boot(),b=boot(),exam={title:'Practice',kind:'Exam',questions:[{id:'1',prompt:'Question',type:'Short',answer:'yes',marks:1}],opens:new Date(Date.now()-5000),closes:new Date(Date.now()+60000)};
 await assert.rejects(t('home'));await t.login('fictional test password',true);
 const first=await t('publish',exam),other=await t('publish',exam),join={code:first.code,name:'Alex Example',terms:'2026-12-16'};
 await assert.rejects(a('join',{...join,name:'  '}));await assert.rejects(a('join',{...join,terms:''}));
 for(const learner of [a,b]){
 const view=await learner('join',join);assert(!JSON.stringify(view).includes(join.name));await assert.rejects(learner('register',first));
 }
 assert(!JSON.stringify(db).includes(join.name));
 for(const client of [t,a,b])assert(!JSON.stringify(await client('home')).includes(join.name));
 const again=boot(true);await assert.rejects(again.login('incorrect password',false));await assert.rejects(again('register',first));await again.login('fictional test password',false);assert.equal((await again('register',first)).list.length,2);
 const data=await t('register',first);assert.equal(data.list.length,2);assert(data.list.every(x=>x.candidate===join.name));assert.equal((await t('register',other)).list.length,0);
 console.log('PASS names, consent, two independent same-name attempts, scoped results, dashboard and storage privacy');
})()
