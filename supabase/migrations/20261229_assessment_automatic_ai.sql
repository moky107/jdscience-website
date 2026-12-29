-- Optional teacher-authorised marking on submission. Existing assessments remain unchanged.
ALTER TABLE public.assessments ADD COLUMN IF NOT EXISTS auto_ai_marking boolean NOT NULL DEFAULT false;
ALTER TABLE public.submissions ADD COLUMN IF NOT EXISTS auto_mark_status text CHECK (auto_mark_status IN ('pending','processing','done','failed'));
ALTER TABLE public.submissions ADD COLUMN IF NOT EXISTS auto_mark_started_at timestamptz;
