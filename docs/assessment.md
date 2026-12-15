# JD Science Assessment Centre

Choose Assessment Centre from the main menu or open /assessment. Sign in with an authorised Supabase Auth account. Build a scheme using one marking point per mark, or import a JSON scheme. Optional AI extraction can read a PDF or image. Check imported points against the official scheme. Enter responses manually or transcribe up to six anonymised photographs. Review each suggested mark and approve the assessment before downloading feedback. Saved records belong to the signed-in teacher.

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
