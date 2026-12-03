-- Older GitHub ingestion rows may include commits from private repositories.
-- Hide those legacy records until the user reconnects with public-only access.
UPDATE public.work_items
SET metadata = jsonb_set(
        COALESCE(metadata, '{}'::jsonb),
        '{isPublic}',
        'false'::jsonb,
        true
    ),
    "codeSnippet" = NULL
WHERE source = 'github';

CREATE TABLE IF NOT EXISTS public.github_contribution_calendars (
    user_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
    data jsonb NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.github_contribution_calendars ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.github_contribution_calendars FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.github_contribution_calendars TO service_role;

NOTIFY pgrst, 'reload schema';
