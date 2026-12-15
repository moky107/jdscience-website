# JD Science assessment workspace

Open /assessment on the website. Sign in with an authorised Supabase Auth account. Build a scheme using one marking point per mark, or import a JSON scheme. Optional AI extraction can read a PDF or image. Check imported points against the official scheme. Enter responses manually or transcribe up to six anonymised photographs. Review each suggested mark and approve the assessment before downloading feedback. Saved records belong to the signed-in teacher.

## Configuration

1. Apply supabase/migrations/20261215_assessment.sql to the intended Supabase project. Create each teacher's Auth account and insert its UUID into public.assessment_teachers using the SQL editor. Remove the row to revoke access.
2. In Vercel set SUPABASE_URL and SUPABASE_ANON_KEY (or the corresponding VITE_ variables already used by the site). Never expose a service key in the browser.
3. For optional AI, set OPENAI_API_KEY server-side. ASSESSMENT_AI_MODEL defaults to gpt-4.1-mini and must support image input and structured outputs. Configure billing and review the provider's data terms before use. Each teacher is limited to 30 AI requests per UTC day by the database function.
4. Deploy a preview and test sign-in, scheme import, transcription, marking, saving and export with synthetic data. The API has a 60-second execution limit. The workspace works manually without an AI key.

## Privacy and limitations

Images and PDFs are sent to the AI provider only after the teacher confirms permission. Remove names and identifying details first. Images are held in the browser session and are not saved to the assessment records. Transcriptions, candidate references and feedback are saved when requested. The provider may have its own retention rules even with store=false. Obtain institutional approval and establish retention and deletion processes before processing student work. The interface does not automatically redact images.

Each criterion is worth one mark. Complex level-of-response schemes require teacher judgement and should be represented as individually approved points. Exact matching compares the whole response. Numeric matching expects a number without units. Diagram interpretation and unclear handwriting require teacher review. AI suggestions can be incorrect. Every point must be reviewed before approval. No grades are issued automatically.

## Tests

Run node --test tests/assessment.test.js from the repository root. Local /assessment on localhost opens a synthetic demonstration without saving to Supabase. Production access is checked server-side and protected by database row-level security. AI calls require a configured authenticated deployment.

## Moving to the next candidate

Save or download the approved work first. Choose **Next candidate with this scheme** from Review or Records. The scheme stays in place and the next save creates a separate record. Changing stages clears selected files and AI permission.
