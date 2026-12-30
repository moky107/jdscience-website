# JDScience Assessment Centre

## Set up

Apply the patch to the JDScience website at 41016c1. Install dependencies with npm install. For Supabase, apply supabase/migrations/20261218_answer_booklets.sql after the original Assessment Centre migration. The local and object stores use the existing answer records.

Vercel preview and production deployments use the request OIDC token for AI Gateway. Set AI_GATEWAY_API_KEY on the server if you prefer a gateway API key, or set ASSESSMENT_AI_GATEWAY=0 to disable OIDC. A server-only OPENAI_API_KEY takes priority and calls OpenAI directly. Never set a VITE-prefixed key. The optional ASSESSMENT_MARKING_MODEL defaults to gpt-6.1-terra and needs Responses API file, vision and structured output support. Allow up to 50 seconds for the provider response. Check account limits, school permissions, server access controls and spend limits before use. No candidate data is needed for the automated tests.

Run node --test tests/assessment*.test.js and npm run build. Before rollout try a synthetic PDF with a graph and known scores. Compare the AI suggestions with a teacher's marks and confirm the feedback visible after release. Use a PDF for schemes with diagrams because Word files may be processed as text only.

## Create and sit

Use one row per part with its exact question label and maximum mark. Choose teacher-controlled release to avoid showing provisional rule-based scores before review. Check sub-question labels manually. Keep the paper and labels unchanged after the first student starts.

For PDFs select the question in the toolbar, then Type and tap a position, or Draw with a mouse, stylus or finger. Scroll mode lets you pan. Undo removes the last item for the selected question on this page. Work is saved against the question separately from the source PDF. Use the answer panel for long responses. Each part has a 20,000-character limit including drawing coordinates and a 500-item limit. Test long drawings before using this for extended handwriting.

For DOCX start a paragraph with the full label followed by a space, such as 1(a)(ii) Explain the result. The text view places an answer space after the first matching paragraph. Automatic Word numbering, tables and diagrams may need the original view. The original Word viewer uses Microsoft Office Online. Older DOC files use the separate labelled answer panel.

## Mark and release

Open Results, choose a submitted learner and use View annotated paper to check the original work. With a scheme attached, choose Mark with AI using uploaded scheme. Confirm permission to send the documents and responses to OpenAI directly or via Vercel AI Gateway. The request omits the separate learner name and uses store=false. Remove identifying information inside documents and answers before processing. Provider retention policies still apply.

AI marking saves provisional scores, evidence, feedback and confidence to the report. High-confidence marks are saved automatically; medium or low confidence, missing marks and disagreement with objective checks are flagged amber until reviewed. Confidence is a qualitative AI assessment, not a measured probability of correctness. A teacher can accept a proposed mark or enter a new one; a missing mark requires a manual decision. Previously reviewed marks and teacher notes are preserved. Use teacher-controlled release for formal assessments; immediate results with amber items are provisional. AI failure before a valid response leaves existing scores intact. Check against teacher-marked examples before relying on AI marking.

## Verify the integration

Run `node tests/assessment-biology.test.js` for an isolated test using the repository's Pearson June 2023 BTEC Unit 1 biology paper and scheme. The default run simulates the provider. It verifies uploading, saving, submitting, missing-key handling, teacher approval, release and feedback. The expected marks for question 1 are 2, 2 and 0. The simulated total of 4/5 tests the application only.

With an authorised server key in the environment and permission to process these materials, run `JD_LIVE_BIOLOGY=1 node tests/assessment-biology.test.js` to send the two documents with synthetic responses to OpenAI directly or via Vercel AI Gateway. This uses billable API access. The live run checks the returned marks against the same reference and fails on discrepancies. It does not modify the production database. Check feedback quality and use additional papers before relying on it.

## General assignments

Choose General assignment, upload the learner-facing brief and criteria separately (PDF or DOCX), enter the instructions and set a deadline. Share the join code. Students submit one final PDF or DOCX up to 4 MB. They should bookmark the submission page and use the same browser to check feedback.

Open View results, select the learner and open their work. Choose Generate developmental feedback and confirm permission to process the three files. Check the suggested evidence, edit the draft and choose Release feedback for this learner. A saved draft never replaces released feedback until explicitly released. Use Withdraw feedback to hide the published version. This workflow does not calculate an exam grade.

R2 requires no schema change. For Supabase apply 20261219_assignment_feedback.sql after the answer booklet migration. Run node tests/assessment-assignment.test.js for an isolated mock test. JD_LIVE_ASSIGNMENT=1 enables a billable test with synthetic documents.


## Learner navigation and drawing

The learner sees one part at a time, with Previous/Next and a question selector showing answered status. The full question paper remains accessible; PDF page selection exposes every original page. Each non-MCQ part has a separate freehand answer area for finger, pen or mouse. Drawings are stored with the relevant part, rendered in detailed results, and provided to AI as a separate labelled drawing booklet. For imported MCQs, labelled A–H options are detected when present; selecting an option stores its letter. Compare every detected answer box against the paper before publishing, particularly scanned or automatically numbered Word papers. Existing started assessments retain their original question layout.

Teacher results open as a student list with marks, provisional status and a Detailed results button. The detailed view retains marking evidence, teacher overrides and amber review. When no mark scheme is uploaded, a direct OpenAI API credential can optionally research teacher-approved question text (not learner answers) for cited draft criteria. All online-reference marks require teacher review; they are not official exam marks. This path requires complete question text and is subject to provider access, cost, and time limits. Upload a scheme when possible.

## Personalised developmental feedback

AI marking produces question-linked strengths, gaps and actionable next steps, based on the actual written or drawn evidence and marking criteria. The learner and teacher report use the same current summary: up to three strongest marks, three priority gaps (by available marks lost), and matching actions. Pending/amber marks are excluded until reviewed. Changed teacher marks suppress stale AI judgements; teacher notes take precedence. If AI marking has not run, the summary uses confirmed marks and question-type-specific practice advice rather than inventing evidence. Learners only receive feedback when their results are released and can refresh to see subsequent marking and review.

The learner-facing developmental report is a single discursive tutor-style comment addressed by first name, linking strengths, topic-level patterns where supported by at least two marked questions, constructive gaps and practical next steps. The wording is assembled from the current marked evidence and AI-generated direct-address sentences; it does not require a second AI call. Pending answers are excluded and the comment updates after a teacher changes a mark.
