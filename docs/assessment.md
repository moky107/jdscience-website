# JD Science Assessment Centre

The main menu now opens the multi-institution Assessment Centre at /assessment-centre (described first below). The original single-teacher marking workspace and worksheet generator remain at /assessment and are described afterwards.

## Assessment Centre (/assessment-centre)

Teachers create a free account, then create an assessment in one form: choose the type (exam, homework, end-of-topic test, plenary assessment, AfL or worksheet), drag in the question paper and mark scheme (PDF, DOC, DOCX, ODT, RTF or images, up to 30 MB), set the title, subject, qualification and exam board, the start and finish times (with an optional per-learner time limit), when results are released, and the expected answer, marks and type for each question. Creating it produces a six-character access code and QR code.

Learners go to /assessment-centre/join, enter the code and their full name, accept the terms (the acceptance time is stored) and start. Outside the start and finish times they see “This assessment is not currently available”. The paper is shown on the left and the answer boxes on the right, with a countdown, autosave every 15 seconds (plus a copy kept in the browser) and automatic submission when the time runs out.

Every answer receives a suggested mark. Multiple choice is green or red; numerical answers are green or red within the tolerance; short answers are green when every key point is found and amber otherwise; extended responses are always amber. Green and red marks are locked unless the teacher unlocks them; amber marks can be accepted or changed. Results show each learner’s total, percentage and grade (from editable grade boundaries), the class average and a question-by-question breakdown. Learner names appear only inside an assessment’s results, never on the dashboard. Each learner report can be printed.

### Setting it up

1. Apply supabase/migrations/20261217_assessment_centre.sql in the Supabase SQL editor. It creates assessments, assessment_questions, submissions and submission_answers with row-level security so that teachers can only read their own records.
2. In Vercel set SUPABASE_SERVICE_ROLE_KEY (server only, never VITE_), plus the existing SUPABASE_URL/SUPABASE_ANON_KEY and R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and R2_BUCKET_NAME. Files are stored privately under assessments/files/{teacher id}/ and opened with short-lived signed links.
3. Teacher accounts use Supabase Auth. If email confirmation is switched on, new teachers must click the link in their email before signing in.
4. Optional: add a CORS rule on the R2 bucket allowing PUT from the site’s origins so that files larger than 4 MB upload directly. Without it, uploads go through the API and are limited to about 4 MB.
5. All API calls go through /api/assessment-centre, which is rewritten to /api/education-posts?kind=assessment-centre to stay within the Vercel function limit.

### Storage modes

GET /api/assessment-centre?action=config shows the mode in use:

- **r2**: the production default while the Supabase project is restricted (December 2026). Teacher accounts, assessments and submissions are kept in one JSON file in R2 (assessments/centre-data/centre.json), and papers and mark schemes sit under assessments/ as usual. Teachers sign up with an email address and password, stored as a salted scrypt hash. Writes use ETag checks with retries, so several learners can save at the same time. There is no password-reset email in this mode.
- **supabase**: Supabase Auth plus the tables from the migration. Production only uses it when ASSESSMENT_CENTRE_STORE=supabase (or auto) is set in Vercel. Data in the r2 file is not copied into Supabase automatically, so plan that move before switching.
- **preview**: on preview deployments, when Supabase cannot be used, data is kept in a separate test file in R2 (assessments/preview-data/centre.json) with test teacher accounts. A banner explains this. Nothing in it reaches production.
- **local**: on a developer’s computer (npm run dev), data is kept in .assessment-centre-local/, which is ignored by git.
- **unavailable**: a clear message is shown when the required storage (R2, or Supabase when forced) is not configured.

Optional variables: ASSESSMENT_CENTRE_STORE (or ASSESSMENT_CENTRE_BACKEND) forces a mode: local, r2, preview, supabase, or auto (Supabase when reachable, otherwise R2). ASSESSMENT_CENTRE_SECRET sets the signing secret for teacher sessions in r2, preview and local modes. By default the secret is derived from the R2 secret key, so rotating that key signs everyone out. ASSESSMENT_CENTRE_LOCAL_DIR changes the local data folder.

### Not yet included

AI marking of extended responses, automatic detection of questions from the uploaded paper, handwriting and photo uploads from learners, drawing answers, class lists, and emailing reports. Run node --test tests/assessment-centre-*.test.js to test the marking engine and API.

## AI-generated worksheets

In Create an assessment, choose Worksheet. Upload a PDF, DOCX, PPTX, image or text file, enter a public YouTube link, or paste teaching notes or a transcript. With source material, Generate worksheet works immediately; qualification, exam board, topic and question count are optional refinements. Without material, choose a qualification and enter the subject and topic; an exam board is optional. The server checks the site’s curated official UK awarding-body specification catalogue for an exact qualification and subject match and downloads the official PDF when available. Otherwise it performs a separate web research call and accepts only verified official citations (for the selected awarding board, if supplied) before generating questions. Withdrawn specifications and ambiguous catalogue matches are not used automatically. A link without verifiable video content is not sufficient: paste the transcript if prompted.

The generator produces a separate student worksheet and teacher mark scheme. Both can be copied, downloaded as A4 Word or PDF, or printed independently. Student exports exclude answers and source references and include answer space. Check the generated questions and marking criteria before use. This workflow requires a configured AI provider, but no uploaded marking scheme and no learner data.

## Original marking workspace (/assessment)

Open /assessment directly (it is also linked from the Assessment Centre dashboard). Sign in with an authorised Supabase Auth account. Build a scheme using one marking point per mark, or import a JSON scheme. Optional AI extraction can read a PDF or image. Check imported points against the official scheme. Enter responses manually or transcribe up to six anonymised photographs. Review each suggested mark and approve the assessment before downloading feedback. Saved records belong to the signed-in teacher.

## Configuration

1. Apply supabase/migrations/20261215_assessment.sql to the intended Supabase project. Create each teacher's Auth account and insert its UUID into public.assessment_teachers using the SQL editor. Remove the row to revoke access.
2. In Vercel set SUPABASE_URL and SUPABASE_ANON_KEY (or the corresponding VITE_ variables already used by the site). Never expose a service key in the browser.
3. For optional AI, set OPENAI_API_KEY server-side. ASSESSMENT_AI_MODEL defaults to gpt-4.1-mini and must support image input and structured outputs. Configure billing and review the provider's data terms before use. Each teacher is limited to 30 AI requests per UTC day by the database function.
4. Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and a server-only ASSESSMENT_ENCRYPTION_KEY (32 random bytes encoded as 64 hexadecimal characters). Keep a recoverable backup of the encryption key. Replacing it without migrating data makes saved records unreadable. Verify that jdscience-resources remains private and supports authenticated reads, writes and deletions. Each record is encrypted using AES-256-GCM and bound to its teacher, record and version. Never expose the private/assessments/ prefix through public resource routes.
5. Deploy a preview and test sign-in, scheme import, transcription, marking, saving and export with synthetic data. The API has a 60-second execution limit. The workspace works manually without an AI key.

## Privacy and limitations

Images and PDFs are sent to the AI provider only after the teacher confirms permission. Remove names and identifying details first. Images are held in the browser session and are not saved to the assessment records. Transcriptions, candidate references and feedback are saved when requested. The provider may have its own retention rules even with store=false. Obtain institutional approval and establish retention and deletion processes before processing student work. The interface does not automatically redact images.

Each criterion is worth one mark. Complex level-of-response schemes require teacher judgement and should be represented as individually approved points. Exact matching compares the whole response. Numeric matching expects a number without units. Diagram interpretation and unclear handwriting require teacher review. AI suggestions can be incorrect. Every point must be reviewed before approval. No grades are issued automatically.

## Tests

Run node --test tests/assessment.test.js from the repository root. On localhost the demo keeps synthetic records in React state until refresh. It never saves to Supabase or R2. Production access is checked server-side and protected by database row-level security. AI calls require a configured authenticated deployment.

## Moving to the next candidate

Save or download the approved work first. Choose **Next candidate with this scheme** from Review or Records. The scheme stays in place and the next save creates a separate record. Changing stages clears selected files and AI permission.

## Dashboard and data handling

Use anonymous class codes and assessment titles. The Supabase index contains the class code, title, approval status, percentage, version, owner, record ID and timestamp. Full saved assessment content is encrypted in R2. Original photos and scheme PDFs remain temporary. Opening older database-only records still works. Saving them converts them to encrypted storage.

Classes group saved work by code. Results use the most recent 100 saved records and calculate the mean of approved percentages grouped by class code and title. Reports open approved assessments for text feedback downloads. Reuse scheme clears prior candidate data.

Database and R2 operations are separate. Investigate cleanup warnings and reconcile retained versions against the current index before deleting anything. Removing a teacher account does not automatically purge R2 objects. Establish a retention process before using real student data.

## Paper worksheets

Choose Printable worksheet on the dashboard. Start blank or copy the current assessment questions, then edit the student copy independently. Marks are optional and each question supports 0–16 ruled lines. Check the preview for any answers typed into the question text itself. Download the A4 PDF or print it from the PDF viewer. Some browsers require allowing pop-ups or selecting Print in the viewer. Worksheet drafts are held in memory and cleared on sign-out or reload. Creating a PDF does not require AI, a marking scheme, or a storage upload.

The public /assessment/worksheet route loads independently of Supabase and AI. Only the signed-in editor can import questions from a current assessment.

## Editable booklets and supervised exams

Upload a text PDF or DOCX in section 3. Check every suggested part against the question paper, especially numbering gaps, diagrams, page breaks, automatic Word numbering and multiple-choice options. If there is no usable text layer, paste numbered questions or add them manually. Only the paper is parsed. Expected answers remain private and must be set separately.

Choose Use draft and edit. In section 6 check labels, marks, types, wording and expected answers. Use Insert part below or Remove part to correct the structure. For PDFs choose Place answer boxes on PDF. Select each part, navigate to the relevant page and drag a rectangle over its printed space. Each part supports one rectangle. Check that boxes do not overlap. Parts without rectangles remain in the booklet. Both views edit the same answer. After the first learner joins, create a separate assessment to change the layout.

Supervised exam mode is optional in section 4. It blocks ordinary paste and drop into answer fields and records how often the browser reports the exam tab hidden. It never reads the clipboard, records other site addresses or changes grades. The count is best effort and can reflect system interruptions. Check accessibility needs and explain the rules before starting. For restricted internet access, use institution-managed kiosk devices and a network allowlist tested with the actual paper, including any external viewer dependencies. Use PDF for self-contained delivery. The website alone cannot enforce device lockdown.

R2 needs no schema change. For Supabase, apply 20261218_answer_booklets.sql after the Assessment Centre tables exist and before switching backends.

### QR-coded paper batches (teacher Results screen)

This is an additional option for **question-based assessments** (Exam, Homework, End-of-topic test, Plenary, AfL and Worksheet). General assignments and the existing online assessment and individual scanned-script workflows are unchanged.

1. Attach an upright PDF question paper and its mark scheme. Open the assessment's Results and choose **Print and import a batch**. Enter unique candidate references, preferably school candidate numbers/pseudonyms, one per line. Generate and download the printable multi-candidate PDF and the private JSON roster manifest.
2. The print PDF retains the visible original paper and adds a separate footer to every page, with a candidate slot, short code and page index. Print fit-to-page so the entire QR footer is visible. Distribute copies using the private roster. Each QR carries random batch/candidate UUIDs and page/total only, never learner names or assessment access codes. Keep the roster manifest securely; it contains the candidate references and paper fingerprint. Do not give it to learners.
3. Scan completed copies into one PDF, one physical page per PDF page. Pages may be shuffled or rotated. Reopen the roster manifest for the same assessment; choose the combined completed PDF and select **Analyse pages and match candidates**. Rendering, QR decoding, candidate grouping and PDF splitting happen locally in the browser; the combined scan is never uploaded or sent to AI.
4. Inspect the candidate and scanned page order, preview the grouped script, select complete groups and explicitly confirm their identities and completeness. Missing, duplicate, invalid, foreign-batch, unrenderable or ambiguous QR pages remain held. They cannot enter automatic marking. Re-scan or use the existing individual-upload tool after manually checking the script. Only the selected complete candidate PDFs are privately uploaded. Repeated imports of the same manifest candidate are idempotent; completed uploads remain saved if a later candidate fails.
5. Use **Mark submitted papers** in Results or open a learner report. Existing independent AI validation, mandatory review of scanned MCQ/zero/unclear marks, grade withholding until review, developmental feedback, and manual marking when AI is unavailable still apply.

Limits: 60 candidates, 300 printed pages per batch; combined scan 80 MB and 300 pages, individual upload 30 MB (or the existing smaller proxy limit if direct private upload is not available). Source paper must be an upright PDF with normal page dimensions; convert/rotate non-PDF or rotated source files before printing QR copies. Individual images and other existing question-paper types remain available via the individual workflow. QR recognition depends on legibility and complete footer. This is a teacher-reviewed practice-assessment workflow, not unattended high-stakes exam grading. The manifest is not retained on the server; retain the private file to resume later.

### Teacher results PDFs

On the teacher's assessment Results page, choose **Download class PDF** for an A4 summary of submitted and pending learners, marks, scores, grade and review status. Its class average uses only final results. Existing CSV download remains available. Open an individual learner report and choose **Download learner PDF** for an A4 report containing the assessment title, learner name, marks, percentage, grade or pending/provisional status, personalised developmental feedback, question-by-question responses, review status and saved teacher comments. Existing Print report is unchanged. General assignment reports instead show qualitative saved/released feedback status without inventing marks or grades.

PDFs are generated on the teacher's device using saved results and the site's existing typography; no PDF or report is sent to a third-party generation service. Reports contain learner information for the teacher and should be shared only with authorised recipients. They exclude access codes, return secrets and raw provider evidence/mark schemes. Handwritten and drawing reports describe the recorded response/transcription, not a reproduction of the original paper or drawing. The retained original scanned paper remains available separately to the teacher. Pending and provisional results never display a final grade; confirmed-only feedback is used and pending scans are excluded from the confirmed class average.
