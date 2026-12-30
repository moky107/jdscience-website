import test from 'node:test';
import assert from 'node:assert/strict';
import Stripe from 'stripe';
import {billingOptions,getTestConfig,prepareTestCheckout,settleTestWebhook,currentTestSubscription} from '../api/_lib/markitBilling.js';

const env={VERCEL_ENV:'preview',NODE_ENV:'test',MARKIT_BILLING_TEST_ENABLED:'true',MARKIT_STRIPE_TEST_SECRET_KEY:'sk_test_mock',
  MARKIT_STRIPE_TEST_WEBHOOK_SECRET:'whsec_mock',MARKIT_STRIPE_MONTHLY_TEST_PRICE:'price_m',
  MARKIT_STRIPE_ANNUAL_TEST_PRICE:'price_a',MARKIT_STRIPE_TASK_TEST_PRICE:'price_t',MARKIT_TASK_TEST_CREDITS:'3',
  MARKIT_BILLING_TEST_ORIGIN:'https://example-preview.vercel.app'};
const teacher={id:'11111111-1111-1111-1111-111111111111'};
const requestId='22222222-2222-2222-2222-222222222222';
const setup=()=>{
  const intents=new Map(),settlements=new Map(),events=new Set();
  let form,key,session,subscription,priceOverride,credit=0;
  const signing=new Stripe(env.MARKIT_STRIPE_TEST_SECRET_KEY);
  const stripe={webhooks:signing.webhooks,prices:{retrieve:async id=>({
    id,livemode:false,active:true,currency:'gbp',unit_amount:123,billing_scheme:'per_unit',
    type:id==='price_t'?'one_time':'recurring',recurring:{interval:id==='price_a'?'year':'month',interval_count:1,usage_type:'licensed'},...priceOverride})},
    checkout:{sessions:{create:async(f,o)=>{
      form=f;key=o.idempotencyKey;
      session={id:'cs_test_mock',url:'https://checkout.stripe.com/c/pay/mock',livemode:false,metadata:f.metadata,
        mode:f.mode,client_reference_id:f.client_reference_id,currency:'gbp',amount_subtotal:123,amount_total:123,
        status:'complete',payment_status:'paid',customer:'cus_mock',payment_intent:'pi_mock',subscription:'sub_mock'};
      return session;
    },retrieve:async()=>session,listLineItems:async()=>({has_more:false,data:[{price:{id:form.line_items[0].price},quantity:1}]})}},
    subscriptions:{retrieve:async()=>subscription}};
  const ledger={async putIntent(i){
    if(intents.has(i.id)){const {session_id,...existing}=intents.get(i.id);assert.deepEqual(existing,i);}
    else intents.set(i.id,{...i});
  },async bindSession(id,sid){const i=intents.get(id);if(i.session_id)assert.equal(i.session_id,sid);i.session_id=sid;},
    async getIntent(id){return intents.get(id);},async settleCheckout(e){
      if(events.has(e.event_id))return;
      events.add(e.event_id);if(settlements.has(e.session_id))return;
      settlements.set(e.session_id,e);credit+=e.credits;
    },async getSubscription(owner){return [...settlements.values()].find(e=>e.teacher_id===owner&&e.subscription_id);}};
  const sign=(override={},id='evt_1',type='checkout.session.completed')=>{
    const rawBody=JSON.stringify({id,type,livemode:false,data:{object:{...session,...override}}});
    const signature=signing.webhooks.generateTestHeaderString({payload:rawBody,secret:env.MARKIT_STRIPE_TEST_WEBHOOK_SECRET});
    return {rawBody,signature};
  };
  return {stripe,ledger,sign,get form(){return form;},get key(){return key;},get credit(){return credit;},
    patchSession(p){Object.assign(session,p);},setSubscription(value){subscription=value;},setPriceOverride(value){priceOverride=value;}};
};

test('no approved prices or checkout are exposed and production cannot enable test billing',()=>{
  assert.deepEqual(billingOptions().map(o=>o.key),['monthly','annual','per-task']);
  assert.ok(billingOptions().every(o=>!o.available&&o.price===null));
  assert.equal(getTestConfig({}),null);
  assert.equal(getTestConfig({...env,VERCEL_ENV:'production'}),null);
  assert.equal(getTestConfig({...env,NODE_ENV:'production'}),null);
  assert.equal(getTestConfig({...env,MARKIT_STRIPE_TEST_SECRET_KEY:'sk_live_mock'}),null);
  assert.equal(getTestConfig({...env,MARKIT_BILLING_TEST_ORIGIN:'https://www.jdscience.co.uk'}),null);
  assert.equal(getTestConfig({...env,MARKIT_STRIPE_ANNUAL_TEST_PRICE:'price_m'}),null);
  assert.ok(getTestConfig(env));
});

test('three independent configured Stripe prices; teacher-bound immutable intent; no user-controlled price or redirect',async()=>{
  for(const [optionKey,price,mode] of [['monthly','price_m','subscription'],['annual','price_a','subscription'],['per-task','price_t','payment']]){
    const s=setup();
    assert.match((await prepareTestCheckout({env,...s,teacher,requestId,optionKey,price:'price_wrong',amount:1})).url,/^https:\/\/checkout.stripe.com/);
    assert.deepEqual(s.form.line_items,[{price,quantity:1}]);
    assert.equal(s.form.mode,mode);
    assert.equal(s.form.client_reference_id,teacher.id);
    assert.equal(s.form.success_url,'https://example-preview.vercel.app/assessment-centre/markit?payment=returned');
    assert.equal(s.key,'markit-test:'+teacher.id+':'+requestId);
    assert.equal(s.credit,0);
    await assert.rejects(prepareTestCheckout({env,...s,teacher:{id:'33333333-3333-3333-3333-333333333333'},requestId,optionKey}));
  }
});

test('checkout rejects wrong intervals and all live prices',async()=>{
  const s=setup();
  s.setPriceOverride({recurring:{interval:'year',interval_count:1,usage_type:'licensed'}});
  await assert.rejects(prepareTestCheckout({env,...s,teacher,requestId,optionKey:'monthly'}),/price/);
  s.setPriceOverride({livemode:true});
  await assert.rejects(prepareTestCheckout({env,...s,teacher,requestId,optionKey:'per-task'}),/price/);
});

test('signed webhook ignores tutoring, does not settle unpaid, rejects wrong teacher and wrong total, deduplicates paid events',async()=>{
  const s=setup();
  await prepareTestCheckout({env,...s,teacher,requestId,optionKey:'per-task'});
  const settle=(sig)=>settleTestWebhook({env,...s,...sig});
  const forged=s.sign();await assert.rejects(settle({...forged,rawBody:forged.rawBody+'x'}),/signature/i);
  assert.deepEqual(await settle(s.sign({metadata:{student_name:'booking'}})),{ignored:true});
  s.patchSession({payment_status:'unpaid'});
  assert.deepEqual(await settle(s.sign()),{pending:true});assert.equal(s.credit,0);
  s.patchSession({payment_status:'paid',client_reference_id:'other'});
  await assert.rejects(settle(s.sign()),/does not match/);
  s.patchSession({client_reference_id:teacher.id,amount_total:1});
  await assert.rejects(settle(s.sign()),/quoted price/);
  assert.equal(s.credit,0);
  s.patchSession({amount_total:123});
  assert.deepEqual(await settle(s.sign()),{received:true});
  assert.deepEqual(await settle(s.sign()),{received:true});
  assert.deepEqual(await settle(s.sign({},'evt_2','checkout.session.async_payment_succeeded')),{received:true});
  assert.equal(s.credit,3);
});

test('subscription must be verified, currently active, within period, and bound to owner and price',async()=>{
  const s=setup();await prepareTestCheckout({env,...s,teacher,requestId,optionKey:'annual'});
  assert.equal(await currentTestSubscription({env,...s,teacher}),null);
  await settleTestWebhook({env,...s,...s.sign()});
  const subscription={id:'sub_mock',livemode:false,customer:'cus_mock',status:'active',current_period_end:200,
    items:{data:[{price:{id:'price_a'},quantity:1}],has_more:false}};
  s.setSubscription(subscription);
  assert.equal((await currentTestSubscription({env,...s,teacher,now:100000})).option,'annual');
  assert.equal(await currentTestSubscription({env,...s,teacher,now:201000}),null);
  assert.equal(await currentTestSubscription({env,...s,teacher:{id:'33333333-3333-3333-3333-333333333333'},now:100000}),null);
  s.setSubscription({...subscription,status:'past_due'});
  assert.equal(await currentTestSubscription({env,...s,teacher,now:100000}),null);
  s.setSubscription({...subscription,items:{data:[{price:{id:'price_t'},quantity:1}]}});
  assert.equal(await currentTestSubscription({env,...s,teacher,now:100000}),null);
});
