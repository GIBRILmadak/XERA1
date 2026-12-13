-- XERA1 feed V2 — event intake (forward migration).
-- Schema assumptions are documented in docs/feed-algo.md. Apply only after
-- reviewing the live schema and access policies. This file is never run by the app.

BEGIN;

CREATE TABLE public.feed_v2_events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    viewer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    event_id uuid NOT NULL,
    session_id uuid NOT NULL,
    event_type text NOT NULL CHECK (event_type IN (
        'delivered', 'visible', 'engaged_view', 'video_completion', 'video_replay',
        'open_post', 'open_profile', 'open_arc', 'encouragement',
        'encouragement_removed', 'bookmark', 'bookmark_removed', 'share',
        'follow', 'unfollow', 'search', 'search_result_open', 'quick_skip',
        'hide_post', 'hide_author', 'report', 'candidate_fetch', 'snapshot_page',
        'feed_load', 'feed_fallback'
    )),
    content_id uuid,
    target_user_id uuid,
    duration_ms integer CHECK (duration_ms IS NULL OR duration_ms BETWEEN 0 AND 3600000),
    completion_rate numeric(5, 4) CHECK (completion_rate IS NULL OR completion_rate BETWEEN 0 AND 1),
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT feed_v2_events_viewer_event_unique UNIQUE (viewer_id, event_id),
    CONSTRAINT feed_v2_events_scope_check CHECK (
        (event_type IN (
            'delivered', 'visible', 'engaged_view', 'video_completion', 'video_replay',
            'open_post', 'open_arc', 'encouragement', 'encouragement_removed',
            'bookmark', 'bookmark_removed', 'share', 'search_result_open',
            'quick_skip', 'hide_post', 'report'
        ) AND content_id IS NOT NULL)
        OR (event_type IN ('open_profile', 'follow', 'unfollow', 'hide_author')
            AND target_user_id IS NOT NULL)
        OR (event_type IN ('candidate_fetch', 'snapshot_page', 'feed_load', 'feed_fallback')
            AND duration_ms IS NOT NULL)
        OR event_type = 'search'
    )
);

CREATE INDEX feed_v2_events_viewer_created_idx
    ON public.feed_v2_events (viewer_id, created_at DESC);
CREATE INDEX feed_v2_events_created_idx
    ON public.feed_v2_events (created_at);
CREATE INDEX feed_v2_events_content_type_created_idx
    ON public.feed_v2_events (content_id, event_type, created_at DESC)
    WHERE content_id IS NOT NULL;
CREATE INDEX feed_v2_events_target_type_created_idx
    ON public.feed_v2_events (target_user_id, event_type, created_at DESC)
    WHERE target_user_id IS NOT NULL;

ALTER TABLE public.feed_v2_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.feed_v2_events FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.feed_v2_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.feed_v2_events TO authenticated;

CREATE POLICY feed_v2_events_select_own
    ON public.feed_v2_events FOR SELECT TO authenticated
    USING (viewer_id = auth.uid());
CREATE POLICY feed_v2_events_insert_own
    ON public.feed_v2_events FOR INSERT TO authenticated
    WITH CHECK (viewer_id = auth.uid());

CREATE OR REPLACE FUNCTION public.xera1_record_feed_events_v2(p_events jsonb)
RETURNS integer
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
    v_viewer uuid := auth.uid();
    v_batch_size integer;
    v_existing_recent integer;
    v_new_count integer;
    v_inserted integer;
BEGIN
    IF v_viewer IS NULL THEN
        RAISE EXCEPTION 'AUTHENTICATION_REQUIRED' USING ERRCODE = '42501';
    END IF;
    IF p_events IS NULL OR jsonb_typeof(p_events) <> 'array' THEN
        RAISE EXCEPTION 'EVENTS_MUST_BE_ARRAY' USING ERRCODE = '22023';
    END IF;

    v_batch_size := jsonb_array_length(p_events);
    IF v_batch_size < 1 OR v_batch_size > 50 THEN
        RAISE EXCEPTION 'EVENT_BATCH_LIMIT_EXCEEDED' USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
        SELECT 1
        FROM jsonb_array_elements(p_events) AS e(item)
        WHERE jsonb_typeof(item) <> 'object'
           OR coalesce(item->>'event_type', '') NOT IN (
                'delivered', 'visible', 'engaged_view', 'video_completion', 'video_replay',
                'open_post', 'open_profile', 'open_arc', 'encouragement',
                'encouragement_removed', 'bookmark', 'bookmark_removed', 'share',
                'follow', 'unfollow', 'search', 'search_result_open', 'quick_skip',
                'hide_post', 'hide_author', 'report', 'candidate_fetch', 'snapshot_page',
                'feed_load', 'feed_fallback'
           )
           OR coalesce(item->>'event_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
           OR coalesce(item->>'session_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
           OR (item ? 'content_id' AND jsonb_typeof(item->'content_id') <> 'null'
               AND coalesce(item->>'content_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
           OR (item ? 'target_user_id' AND jsonb_typeof(item->'target_user_id') <> 'null'
               AND coalesce(item->>'target_user_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
           OR (jsonb_typeof(item->'duration_ms') = 'number'
               AND (item->>'duration_ms')::numeric NOT BETWEEN 0 AND 3600000)
           OR (item ? 'duration_ms' AND jsonb_typeof(item->'duration_ms') NOT IN ('number', 'null'))
           OR (jsonb_typeof(item->'completion_rate') = 'number'
               AND (item->>'completion_rate')::numeric NOT BETWEEN 0 AND 1)
           OR (item ? 'completion_rate' AND jsonb_typeof(item->'completion_rate') NOT IN ('number', 'null'))
    ) THEN
        RAISE EXCEPTION 'INVALID_FEED_EVENT' USING ERRCODE = '22023';
    END IF;

    -- Serialize each viewer's quota check so concurrent batches cannot evade it.
    PERFORM pg_advisory_xact_lock(hashtextextended(v_viewer::text, 0));

    SELECT count(*)::integer INTO v_existing_recent
    FROM public.feed_v2_events e
    WHERE e.viewer_id = v_viewer
      AND e.created_at >= now() - interval '1 minute';

    WITH incoming AS (
        SELECT DISTINCT (item->>'event_id')::uuid AS event_id
        FROM jsonb_array_elements(p_events) AS e(item)
    )
    SELECT count(*)::integer INTO v_new_count
    FROM incoming i
    WHERE NOT EXISTS (
        SELECT 1 FROM public.feed_v2_events old
        WHERE old.viewer_id = v_viewer AND old.event_id = i.event_id
    );

    IF v_existing_recent + v_new_count > 120 THEN
        RAISE EXCEPTION 'EVENT_RATE_LIMIT_EXCEEDED' USING ERRCODE = '54000';
    END IF;

    WITH incoming AS (
        SELECT DISTINCT ON ((item->>'event_id')::uuid)
               (item->>'event_id')::uuid AS event_id,
               (item->>'session_id')::uuid AS session_id,
               item->>'event_type' AS event_type,
               nullif(item->>'content_id', '')::uuid AS content_id,
               nullif(item->>'target_user_id', '')::uuid AS target_user_id,
               CASE WHEN jsonb_typeof(item->'duration_ms') = 'number'
                    THEN (item->>'duration_ms')::integer END AS duration_ms,
               CASE WHEN jsonb_typeof(item->'completion_rate') = 'number'
                    THEN (item->>'completion_rate')::numeric END AS completion_rate
        FROM jsonb_array_elements(p_events) WITH ORDINALITY AS e(item, ordinal)
        ORDER BY (item->>'event_id')::uuid, ordinal
    ), eligible AS (
        SELECT i.*
        FROM incoming i
        WHERE (i.target_user_id IS NULL OR i.target_user_id <> v_viewer)
          AND (i.content_id IS NULL OR NOT EXISTS (
              SELECT 1 FROM public.content c
              WHERE c.id = i.content_id AND c.user_id = v_viewer
          ))
    )
    INSERT INTO public.feed_v2_events (
        viewer_id, event_id, session_id, event_type, content_id,
        target_user_id, duration_ms, completion_rate
    )
    SELECT v_viewer, i.event_id, i.session_id, i.event_type, i.content_id,
           i.target_user_id, i.duration_ms, i.completion_rate
    FROM eligible i
    ON CONFLICT (viewer_id, event_id) DO NOTHING;

    GET DIAGNOSTICS v_inserted = ROW_COUNT;
    RETURN v_inserted;
END;
$function$;

REVOKE ALL ON FUNCTION public.xera1_record_feed_events_v2(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.xera1_record_feed_events_v2(jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.xera1_purge_feed_events_v2()
RETURNS bigint
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
    v_deleted bigint;
BEGIN
    DELETE FROM public.feed_v2_events
    WHERE created_at < now() - interval '90 days';
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    RETURN v_deleted;
END;
$function$;

REVOKE ALL ON FUNCTION public.xera1_purge_feed_events_v2() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.xera1_purge_feed_events_v2() TO service_role;

-- Use pg_cron when enabled; otherwise schedule this function daily before
-- enabling V2. Failure to schedule is non-fatal and is documented.
DO $schedule$
DECLARE
    v_job_id bigint;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_extension WHERE extname = 'pg_cron') THEN
        BEGIN
            EXECUTE 'SELECT cron.schedule($1, $2, $3)'
            INTO v_job_id
            USING 'xera1-purge-feed-events-v2', '17 3 * * *',
                  'SELECT public.xera1_purge_feed_events_v2();';
        EXCEPTION WHEN OTHERS THEN
            RAISE NOTICE 'pg_cron could not schedule feed event retention; schedule xera1_purge_feed_events_v2 daily.';
        END;
    ELSE
        RAISE NOTICE 'pg_cron is not installed; schedule xera1_purge_feed_events_v2 daily before enabling V2.';
    END IF;
END;
$schedule$;

COMMIT;
