# JD Science Assessment Centre

This branch adds /assessments to the Vite application. The standalone local HTML demo is separate. Do not use the demo for class records.

## Staging

1. Use a separate Supabase staging project and apply supabase/migrations/20261215_assessments.sql once. Ensure sufficient storage and check private object access. Both database tables use RLS with no direct student or teacher grants.
2. Point VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY at staging. Configure NEXT_PUBLIC_SUPABASE_URL for the same project. Set SUPABASE_SERVICE_ROLE_KEY and OPENAI_API_KEY as server secrets only. JD_ASSESSMENT_MODEL optionally overrides gpt-4.1. Check file input, structured output support, cost limits, function count and 60 second timeout on the host.
3. Use Supabase Auth admin tooling to merge jd_teacher=true (boolean) into app_metadata for each approved teacher. Do not grant this through user_metadata. Confirm the teacher and two test learner emails. Use the same auth project across devices.
4. Run node --test scripts/assessment.test.mjs and npm run build. Open the preview deployment at /assessments. Test a short authorised exam with two learners on different devices. Verify wrong codes, early entry, refusal of terms, different accounts, revision conflicts, network interruption, deadline, answer release and teacher-only results. Confirm direct private bucket access fails and signed uploads work.
5. Verify full question coverage against both PDFs including graphs, multi-part items, alternative methods and total marks. Trial generation from a lesson separately. If generation fails for a paper a teacher can populate the answer booklet manually. Students use text and choices only. Handwriting, drawn graphs and file-based responses are unsupported.
6. Before real use approve the privacy notice, processors, permitted materials, retention and deletion schedule, accessibility arrangements, backup and restore. Clean abandoned uploads from private storage. Remove the standalone demo from any production build. Do not share teacher credentials or any server keys.

## Operating rules

A verified account and the random activity code admit one attempt per account. There is no class roster restriction. Share codes privately. The server uses absolute instants converted from the teacher's local date and time. Everyone has the same closing instant. Late joiners receive the remaining time. Last successfully saved responses become final at closing even if the browser disconnects. No scheduled task is required. Unsaved local edits are not recovered. A downloaded PDF cannot be recalled.

Homework and worksheet feedback opens on submission or closing. Exam feedback waits until closing. MCQ marking uses the exact option. Blank responses receive zero. Other answers require teacher marks. Raw scores are calculated from persisted answers and overrides. The register stores attempts until authorised removal, with no automatic expiry. Grade boundaries, AI marking, roster checks, audit history of mark changes and individual extra time are not included.

## Activity types and timing
Apply 20261216_assessment_types.sql after the initial migration in staging. Verify all six activities. Check a printed 105-minute paper, a teacher override, and an undated paper with no duration. Confirm the teacher checks the start and finish. A missing duration requires explicit input. Times are common to all candidates. Test lesson generation with a selected aim using DOCX, PPTX, PDF and pasted transcripts. Check the two worksheet printouts independently for answer leakage. Existing paper questions may refer to a separate original PDF. Direct URL fetching, YouTube caption retrieval and video transcription remain pending. No source links are fetched. Mock tests do not verify model output or cloud services.
