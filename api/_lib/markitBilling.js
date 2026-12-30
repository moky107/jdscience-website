// Test-only, isolated Markit billing preparation. No public route is registered.
// Never reuse tutoring/shop keys, webhooks, products, or prices.
import Stripe from 'stripe';

const OPTIONS = Object.freeze([
  { key: 'monthly', label: 'Monthly subscription', mode: 'subscription', interval: 'month', env: 'MARKIT_STRIPE_MONTHLY_TEST_PRICE' },
  { key: 'annual', label: 'Annual subscription', mode: 'subscription', interval: 'year', env: 'MARKIT_STRIPE_ANNUAL_TEST_PRICE' },
  { key: 'per-task', label: 'Pay per task', mode: 'payment', interval: null, env: 'MARKIT_STRIPE_TASK_TEST_PRICE' },
]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (message) => { throw new Error(message); };

export const billingOptions = () => OPTIONS.map(({key,label}) => ({key,label,available:false,price:null}));
export function getTestConfig(env = process.env) {
  // Production MUST remain disabled, even if a flag or test keys are supplied.
  // A later approved change would need independent live mode, durable ledger,
  // refunds, payment failure, tax, terms, and metering review.
  if (env.VERCEL_ENV === 'production' || env.NODE_ENV === 'production' ||
      env.MARKIT_BILLING_TEST_ENABLED !== 'true') return null;
  if (!/^sk_test_[A-Za-z0-9]+$/.test(env.MARKIT_STRIPE_TEST_SECRET_KEY || '') ||
      !/^whsec_[A-Za-z0-9]+$/.test(env.MARKIT_STRIPE_TEST_WEBHOOK_SECRET || '')) return null;
  const prices = Object.fromEntries(OPTIONS.map(o => [o.key, env[o.env]]));
  if (Object.values(prices).some(p => !/^price_[A-Za-z0-9]+$/.test(p || '')) ||
      new Set(Object.values(prices)).size !== OPTIONS.length) return null;
  const credits = Number(env.MARKIT_TASK_TEST_CREDITS);
  if (!Number.isSafeInteger(credits) || credits < 1 || credits > 1000) return null;
  // No request-derived redirect origin; use configured local/preview HTTPS only.
  let origin;
  try { origin = new URL(env.MARKIT_BILLING_TEST_ORIGIN); } catch { return null; }
  if (origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash ||
      !(['localhost','127.0.0.1'].includes(origin.hostname) && ['http:','https:'].includes(origin.protocol) ||
        origin.protocol === 'https:' && origin.hostname.endsWith('.vercel.app'))) return null;
  return { secret:env.MARKIT_STRIPE_TEST_SECRET_KEY, webhookSecret:env.MARKIT_STRIPE_TEST_WEBHOOK_SECRET,
    prices, credits, origin:origin.origin };
}
function requireConfig(env) {
  return getTestConfig(env) || fail('Markit checkout is not enabled.');
}
function checkedOption(key) {
  return OPTIONS.find(o => o.key === key) || fail('Unknown Markit billing option.');
}
function teacherId(teacher) {
  if (!UUID.test(teacher?.id || '')) fail('Authenticated teacher required.');
  return teacher.id.toLowerCase();
}
async function validatePrice(stripe, cfg, option) {
  const p = await stripe.prices.retrieve(cfg.prices[option.key]);
  if (p.id !== cfg.prices[option.key] || p.livemode !== false || !p.active ||
      p.type !== (option.mode === 'payment' ? 'one_time' : 'recurring') ||
      p.currency !== 'gbp' || !Number.isSafeInteger(p.unit_amount) || p.unit_amount <= 0 ||
      p.billing_scheme !== 'per_unit' ||
      (option.interval && (p.recurring?.interval !== option.interval ||
        p.recurring?.interval_count !== 1 || p.recurring?.usage_type !== 'licensed'))) {
    fail('Markit billing price is not configured correctly.');
  }
  return p;
}

// Contract: caller supplies the server-authenticated teacher and a durable
// service-owned ledger implementing atomic operations documented in docs.
// No checkout route should be exposed until these dependencies are integrated.
export async function prepareTestCheckout({env=process.env,stripe,ledger,teacher,optionKey,requestId}) {
  const cfg = requireConfig(env), owner = teacherId(teacher), option = checkedOption(optionKey);
  if (!UUID.test(requestId || '')) fail('A unique checkout request ID is required.');
  stripe ||= new Stripe(cfg.secret);
  const price = await validatePrice(stripe,cfg,option);
  const intent = { id:requestId.toLowerCase(),teacher_id:owner,option:option.key,price_id:price.id,
    mode:option.mode,currency:price.currency,unit_amount:price.unit_amount,credits:option.mode==='payment'?cfg.credits:0 };
  // A repeated request must reference the exact same immutable approved quote.
  await ledger.putIntent(intent);
  const meta = { product_scope:'markit-test', billing_intent_id:intent.id };
  const form = { mode:option.mode, client_reference_id:owner, line_items:[{price:price.id,quantity:1}],
    metadata: meta, success_url:cfg.origin+'/assessment-centre/markit?payment=returned',
    cancel_url:cfg.origin+'/assessment-centre/markit?payment=cancelled',
    ...(option.mode==='subscription'?{subscription_data:{metadata:meta}}:{payment_intent_data:{metadata:meta}}) };
  const session = await stripe.checkout.sessions.create(form,{idempotencyKey:'markit-test:'+owner+':'+intent.id});
  if(session.livemode!==false || !session.id?.startsWith('cs_test_') || !session.url?.startsWith('https://checkout.stripe.com/'))
    fail('Unexpected checkout response.');
  await ledger.bindSession(intent.id,session.id);
  return {url:session.url};
}

// Signed Stripe webhook, test only. Do not mount on the existing tutoring/shop
// webhook. A return URL alone never grants access. Retrieve canonical session
// and item data from the configured Stripe account; never trust client values.
// Ledger settlement must be a single atomic idempotent DB transaction.
export async function settleTestWebhook({env=process.env,stripe,ledger,rawBody,signature}) {
  const cfg = requireConfig(env);
  stripe ||= new Stripe(cfg.secret);
  const event = stripe.webhooks.constructEvent(rawBody, signature, cfg.webhookSecret);
  if (event.livemode !== false) fail('Live Stripe events are not accepted.');
  if (!['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(event.type)) return {ignored:true};
  const notice=event.data.object;
  if (notice.metadata?.product_scope !== 'markit-test') return {ignored:true};
  const id=notice.metadata?.billing_intent_id;
  if (!UUID.test(id || '')) fail('Invalid billing intent.');
  const intent=await ledger.getIntent(id);
  if (!intent) fail('Unknown Markit checkout intent.');
  const session=await stripe.checkout.sessions.retrieve(notice.id);
  if(session.id!==notice.id || !session.id.startsWith('cs_test_') || session.livemode!==false ||
    session.metadata?.product_scope!=='markit-test' || session.metadata?.billing_intent_id!==intent.id ||
    session.client_reference_id!==intent.teacher_id || session.mode!==intent.mode ||
    (intent.session_id && intent.session_id!==session.id)) fail('Markit checkout does not match its intent.');
  if(session.status!=='complete' || session.payment_status!=='paid') return {pending:true};
  const items=await stripe.checkout.sessions.listLineItems(session.id,{limit:2});
  if(items.has_more || items.data.length!==1 || items.data[0].price?.id!==intent.price_id ||
    items.data[0].quantity!==1 || session.currency!==intent.currency ||
    session.amount_subtotal!==intent.unit_amount || session.amount_total!==intent.unit_amount)
    fail('Paid Markit checkout does not match its quoted price.');
  const shift={event_id:event.id,intent_id:intent.id,session_id:session.id,teacher_id:intent.teacher_id,
    option:intent.option,price_id:intent.price_id,credits:intent.credits,
    payment_intent_id:null,subscription_id:null,customer_id:session.customer};
  if(typeof session.customer!=='string'||!session.customer.startsWith('cus_')) fail('Missing checkout customer.');
  if(intent.mode==='subscription'){
    if(typeof session.subscription!=='string'||!session.subscription.startsWith('sub_'))fail('Missing subscription.');
    shift.subscription_id=session.subscription;
  }else{
    if(typeof session.payment_intent!=='string'||!session.payment_intent.startsWith('pi_'))fail('Missing payment.');
    shift.payment_intent_id=session.payment_intent;
  }
  // Deduplicate event AND checkout session (multiple Stripe events may settle
  // the same session). Credit grants are tied to payment intent; no mutable
  // balance/read-modify-write from the request.
  await ledger.settleCheckout(shift);
  return {received:true};
}

// Future subscription access must query current provider state, not assume
// "paid once = premium forever". The ledger returns a verified binding only.
export async function currentTestSubscription({env=process.env,stripe,ledger,teacher,now=Date.now()}) {
  const cfg=requireConfig(env),owner=teacherId(teacher);
  stripe ||= new Stripe(cfg.secret);
  const binding=await ledger.getSubscription(owner);
  if(!binding) return null;
  const sub=await stripe.subscriptions.retrieve(binding.subscription_id);
  if(sub.livemode!==false||sub.id!==binding.subscription_id||sub.customer!==binding.customer_id ||
      sub.status!=='active' || !Number.isFinite(sub.current_period_end) ||
      sub.current_period_end*1000<=now || sub.items?.has_more || sub.items?.data?.length!==1 ||
      sub.items.data[0].price?.id!==binding.price_id || sub.items.data[0].quantity!==1) return null;
  return {teacher_id:owner,option:binding.option,valid_until:new Date(sub.current_period_end*1000).toISOString()};
}
