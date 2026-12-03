ALTER TABLE public.user_oauth_tokens
    ADD COLUMN IF NOT EXISTS account_metadata jsonb NOT NULL DEFAULT '{}'::jsonb;

NOTIFY pgrst, 'reload schema';
