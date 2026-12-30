-- Optional Supabase-backed assessment centre only. R2 uses document storage.
alter table public.submissions add column if not exists results_released boolean;
alter table public.submissions add column if not exists results_released_at timestamptz;
alter table public.submissions add column if not exists results_release_nonce uuid;
alter table public.submissions add column if not exists moderation_revision text
  check (moderation_revision is null or moderation_revision ~ '^[a-f0-9]{64}$');
alter table public.submissions add column if not exists moderation_calculated_at timestamptz;
