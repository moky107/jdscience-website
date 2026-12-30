# Markit: private teacher workspace

Markit is an additional route, not another online assessment type. Select **Markit** on the Assessment Centre landing or teacher dashboard; sign-in is required and returns to the requested workspace. Existing online assessments and learner Join / View results remain unchanged.

## Teacher workflow

1. Enter a title, subject, qualification and optional exam board or task description. Choose the completed PDF or photo and enter a learner reference. Use anonymous candidate references where possible. Original question paper and marking scheme are separate optional sources.
2. Select uploaded marking scheme, verified online criteria or teacher-provided criteria. Confirm authorisation to process the completed work; remove unnecessary identifying details from scans. Draft question labels/marks with AI using the representative first script, or enter them manually.
3. Review every question label and available mark, task wording, criteria, and grading method. Online research is a separate teacher action using only the confirmed/reviewed task text and question maxima; student names, scan files and answer transcriptions are not sent to web search. Review cited sources and criteria before proceeding; if the wording changes, research again.
4. Save the private marking job and open moderation. Suggest marks with AI, save marks and feedback individually, and compare with the original script. Every proposed Markit AI result requires teacher review. Use explicit task-specific grade boundaries including a 0% outcome, or leave the boundaries empty and record a teacher-approved grade after all marks are confirmed. Criterion-based qualifications can use a teacher outcome instead of a percentage grade.
5. Use the existing individual/class report and PDF download controls. Markit jobs do not include an online learner join QR, class invite, start time or learner result-release switch.

## Account allowance

Basic accounts may submit one script per job with a limited lifetime free AI-marking allowance of five distinct successfully marked scripts. Failed uploads do not consume a script use; retries of the same already-counted script do not consume another. The server supplies and enforces the remaining allowance. A provisioned premium account can select multiple completed files up to its configured per-job limit, confirm unique learner references, and mark them using one reviewed task/rubric. This does not add payment or subscription checkout. Partial marking failures can be retried from saved jobs; the UI checks the list rather than repeating an ambiguous save.

## Verification

`node --test tests/markit-ui.test.js` checks plan display gating, basic/premium quantity limits, unique batch references and files, explicit grade boundaries and research-payload privacy. Production build and integrated backend API tests are required before release.

### Server entitlement and cost controls

New basic teacher accounts can use AI marking for **five distinct Markit scripts total**, one script per private job. The server reserves a unique slot before the first AI batch, consumes it once a marking result is saved, and releases it when a failed first request saves no result. Resuming the same script does not consume another slot. Deleting a job does not refund an already-used slot. A private job cannot be deleted while its marking batch is active. Uploaded-only preparation and manual feedback review are not counted as successfully completed AI script markings.

Provision a trusted teacher UUID via server environment variable `MARKIT_PREMIUM_TEACHER_IDS` (comma/whitespace separated). `MARKIT_PREMIUM_MAX_SCRIPTS` controls maximum scripts in a common-rubric premium job (1–30, default 30). The normal online assessment/QR batch workflow is unchanged. No payment is charged and no monthly, annual, per-task, or unlimited subscription promise is implemented; verified billing/credit allocation is a separate future integration. R2 stores the durable usage ledger alongside the Assessment Centre records. A Supabase-backed deployment must apply `20261230_markit_private_workflow.sql` (workflow metadata, durable usage slots and private-upload uniqueness) before enabling Markit; online rows remain marked `online`. 

Sanitised server log events `markit-provider-usage` record request phase, requested/returned model, elapsed milliseconds, request count, input/cached/output/reasoning tokens when available, and reference web-search tool counts where reported. A marking call correlates only with the internal submission UUID; a reference draft correlates with a random request UUID. No learner name, script, prompt, answer, key or secret is logged. Use the real AI Gateway or provider billing data and actual measured token/tool usage to calculate cost; missing token values remain null and must not be reported as zero cost.
