# Markit billing preparation (not activated)

The existing tutoring checkout (/api/create-checkout-session) and shop/tutoring
webhook (/api/webhook) use live shared Stripe credentials, and the webhook treats
unknown completed sessions as tutoring bookings. Do not send Markit sessions to
that webhook or reuse its metadata/signing secret. This branch adds no public API
route, no Stripe configuration changes, no migrations and no live payments.
`MarkitBillingOptions.jsx` is an informational panel for the teacher-only
Markit workspace; it has no checkout control. Import the panel after the
standalone workspace is merged, if approved.

## Options

Monthly and annual subscriptions, plus per-task credits. No cost, credit quantity,
subscription usage allowance, retention, or batch limit is approved here.
Stripe Prices and usage policy must be agreed together; a paid subscription
must never imply unbounded expensive marking by default.

Separate sandbox-only keys and IDs: MARKIT_BILLING_TEST_ENABLED=true,
MARKIT_STRIPE_TEST_SECRET_KEY, MARKIT_STRIPE_TEST_WEBHOOK_SECRET,
MARKIT_STRIPE_MONTHLY_TEST_PRICE, MARKIT_STRIPE_ANNUAL_TEST_PRICE,
MARKIT_STRIPE_TASK_TEST_PRICE, MARKIT_TASK_TEST_CREDITS,
MARKIT_BILLING_TEST_ORIGIN. Production and non-test secrets are rejected.
Prices must be active GBP fixed unit Stripe test Prices (one-month,
one-year, or one-time); their amount comes from Stripe, not the client.
Checkout redirects only to a configured localhost or preview Vercel origin.
The module currently has no actual route or durable repository; only test
doubles run. Sandbox use must not point to real teacher records.

## Activation checklist

1. Obtain explicit approval of currencies/rates, monthly/annual quotas, per-task
   credit denomination, subscription cancellation/renewal, applicable tax,
   refunds and customer terms. No live products/prices configured yet.
2. Provision an isolated test merchant integration with dedicated webhook
   endpoint/secret, using the authenticated teacher UUID already verified by
   the Assessment Centre. Never trust client-supplied account IDs, plans,
   credit amounts or subscription IDs. Session creation must be rate limited.
   Keep billing separate from tutoring and shop, and do not let any Markit
   event reach their catch-all booking handler.
3. Implement the following service-owned transactional ledger and test
   concurrently. The current assessment storage may use R2; individual JSON
   operations are not a substitute for a cross-record financial transaction.
   A separate transactional database is required, with RLS deny-by-default and
   service-only writes; no names, student data or scripts in the ledger.
   Stable teacher identity must be planned before switching assessment stores.
   - putIntent: insert an immutable server-created intent keyed by UUID and
     owner; duplicate retries must match all immutable fields or fail, and
     enforce one pending subscription checkout per owner as appropriate.
   - bindSession: associate only one unique Stripe session with the intent,
     atomically allowing repeated identical bindings. Reject all conflicts.
   - getIntent: service-only lookup; no exposure to browser.
   - settleCheckout: in one transaction lock the intent, validate the
     session/ownership/quote again, bind the session if not already bound,
     insert event ID and settlement (unique event ID, intent ID, session ID
     and payment-intent/subscription ID). Duplicate identical settlements
     return success without regranting. Any conflicting settlement fails.
     Per-task credit grant is an immutable ledger entry; subscriptions store
     the verified teacher/customer/subscription binding, not permanent premium.
   - getSubscription: service-only verified binding for the current owner;
     do not trust an ID from the browser. Resolve duplicate subscriptions and
     provide account-specific cancellation/management before launch.
4. Implement subscription state reconciliation and failure handling,
   including renewal invoice outcomes, cancellation, expiring periods,
   refunds and disputes; currentTestSubscription demonstrates checking
   current Stripe status, period and bound product. Do not grant credits for
   unpaid events. Reconcile lost webhook messages; signed events must be
   scoped, and processing failures must return non-2xx for retry. Do not
   approve live checkout until refunds/reversals and dispute policy are
   implemented and tested. The success URL only says "returned", not paid.
5. Integrate a server-only entitlement adapter in markitQuota. Preserve the
   five free lifetime scripts and administrator-provisioned premium rules.
   For paid entitlements, read verified ledger/current subscription state,
   apply approved batch and usage caps, and atomically reserve a distinct
   credit under unique (teacher_id, submission_id) before AI work. Mark
   consumed on durably saved result; release only if no result. Concurrent
   requests cannot double-spend credits; deleting work does not restore
   consumed credit. Retrying the same script must not consume twice.
   Resolve reservations after interruptions without a second debit.
   Fail closed if billing storage/reconciliation unavailable; previous
   reports and manual moderation remain available. Do not replace the
   current quota with an untested paid-plan flag.
6. Add authenticated test checkout actions and a dedicated signed raw-body
   webhook handler (respect deployment's function-count limit), browser
   return flow and accessible purchase controls only after ledger integration.
   Test test-mode checkout, declined/async payment, replay, cross-account
   spoofing, competing sessions, quota races, refund/dispute and cancellation.
   Amend the hard production block only after approval, then separately deploy
   the approved live configuration. Never use the existing tutoring price
   IDs, checkout, or webhook as a shortcut.

This independent branch intentionally cannot accept payment, and no charged
or test-checkout session was opened against a merchant. The tests use Stripe's
real signature verification with mock Stripe API methods and an in-memory
ledger double, not a production financial store.
