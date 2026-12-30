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
