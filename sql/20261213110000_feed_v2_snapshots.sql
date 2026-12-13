-- XERA1 feed V2 — per-viewer immutable order and stable cursor pages.
-- Apply after 20261213100000_feed_v2_events.sql and live schema review.
-- The function is SECURITY INVOKER: content visibility continues to use RLS.

BEGIN;

CREATE TABLE public.feed_v2_snapshots (
    viewer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    session_id uuid NOT NULL,
    feed_mode text NOT NULL CHECK (feed_mode = 'for_you'),
    filter_key text NOT NULL CHECK (filter_key = 'all'),
    content_ids uuid[] NOT NULL DEFAULT ARRAY[]::uuid[],
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL DEFAULT (now() + interval '48 hours'),
    CONSTRAINT feed_v2_snapshots_scope_unique
        UNIQUE (viewer_id, session_id, feed_mode, filter_key),
    CONSTRAINT feed_v2_snapshots_candidate_limit
        CHECK (cardinality(content_ids) <= 200)
);

CREATE INDEX feed_v2_snapshots_expires_idx
    ON public.feed_v2_snapshots (expires_at);

ALTER TABLE public.feed_v2_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.feed_v2_snapshots FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.feed_v2_snapshots FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.feed_v2_snapshots TO authenticated;
GRANT INSERT (viewer_id, session_id, feed_mode, filter_key, content_ids)
    ON TABLE public.feed_v2_snapshots TO authenticated;

CREATE POLICY feed_v2_snapshots_select_own
    ON public.feed_v2_snapshots FOR SELECT TO authenticated
    USING (viewer_id = auth.uid());
CREATE POLICY feed_v2_snapshots_insert_own
    ON public.feed_v2_snapshots FOR INSERT TO authenticated
    WITH CHECK (viewer_id = auth.uid());
CREATE OR REPLACE FUNCTION public.xera1_guard_feed_v2_snapshot_insert()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
    v_viewer uuid := auth.uid();
    v_recent_creations integer;
    v_existing_snapshots integer;
BEGIN
    IF v_viewer IS NULL OR NEW.viewer_id <> v_viewer THEN
        RAISE EXCEPTION 'AUTHENTICATION_REQUIRED' USING ERRCODE = '42501';
    END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(v_viewer::text, 1));
    SELECT count(*)::integer INTO v_recent_creations
    FROM public.feed_v2_snapshots s
    WHERE s.viewer_id = v_viewer
      AND s.created_at >= now() - interval '1 hour';
    SELECT count(*)::integer INTO v_existing_snapshots
    FROM public.feed_v2_snapshots s
    WHERE s.viewer_id = v_viewer;
    IF v_recent_creations >= 10 OR v_existing_snapshots >= 100 THEN
        RAISE EXCEPTION 'FEED_SNAPSHOT_RATE_LIMIT_EXCEEDED' USING ERRCODE = '54000';
    END IF;
    RETURN NEW;
END;
$function$;

CREATE TRIGGER feed_v2_snapshots_rate_limit
    BEFORE INSERT ON public.feed_v2_snapshots
    FOR EACH ROW EXECUTE FUNCTION public.xera1_guard_feed_v2_snapshot_insert();

CREATE OR REPLACE FUNCTION public.xera1_get_feed_v2_page(
    p_session_id uuid,
    p_feed_mode text,
    p_filter text,
    p_candidate_ids uuid[],
    p_offset integer,
    p_limit integer
)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
    v_viewer uuid := auth.uid();
    v_snapshot public.feed_v2_snapshots%ROWTYPE;
    v_candidate_ids uuid[];
    v_page_ids uuid[] := ARRAY[]::uuid[];
    v_has_snapshot boolean := false;
    v_next_offset integer;
    v_page_end integer;
BEGIN
    IF v_viewer IS NULL THEN
        RAISE EXCEPTION 'AUTHENTICATION_REQUIRED' USING ERRCODE = '42501';
    END IF;
    IF p_session_id IS NULL OR p_feed_mode IS DISTINCT FROM 'for_you' OR p_filter IS DISTINCT FROM 'all' THEN
        RAISE EXCEPTION 'INVALID_FEED_SNAPSHOT_SCOPE' USING ERRCODE = '22023';
    END IF;
    IF p_offset IS NULL OR p_offset < 0 OR p_offset > 200
       OR p_limit IS NULL OR p_limit < 1 OR p_limit > 20 THEN
        RAISE EXCEPTION 'INVALID_FEED_SNAPSHOT_PAGE' USING ERRCODE = '22023';
    END IF;
    IF p_candidate_ids IS NOT NULL AND cardinality(p_candidate_ids) > 200 THEN
        RAISE EXCEPTION 'FEED_CANDIDATE_LIMIT_EXCEEDED' USING ERRCODE = '22023';
    END IF;

    SELECT s.* INTO v_snapshot
    FROM public.feed_v2_snapshots s
    WHERE s.viewer_id = v_viewer
      AND s.session_id = p_session_id
      AND s.feed_mode = p_feed_mode
      AND s.filter_key = p_filter;
    v_has_snapshot := FOUND;

    IF v_has_snapshot AND v_snapshot.expires_at <= now() THEN
        RAISE EXCEPTION 'FEED_SNAPSHOT_EXPIRED' USING ERRCODE = '22023';
    END IF;

    IF NOT v_has_snapshot THEN
        IF p_offset <> 0 OR p_candidate_ids IS NULL THEN
            RAISE EXCEPTION 'FEED_SNAPSHOT_NOT_FOUND' USING ERRCODE = '22023';
        END IF;

        -- Keep the first occurrence and preserve the supplied ranking order.
        -- The join is subject to content RLS and excludes deleted content.
        SELECT coalesce(array_agg(visible_candidate.content_id ORDER BY visible_candidate.ordinality), ARRAY[]::uuid[])
        INTO v_candidate_ids
        FROM (
            SELECT DISTINCT ON (c.id) c.id AS content_id, incoming.ordinality
            FROM unnest(p_candidate_ids) WITH ORDINALITY AS incoming(content_id, ordinality)
            JOIN public.content c ON c.id = incoming.content_id
            WHERE c.is_deleted = false
            ORDER BY c.id, incoming.ordinality
        ) AS visible_candidate;

        INSERT INTO public.feed_v2_snapshots (
            viewer_id, session_id, feed_mode, filter_key, content_ids
        ) VALUES (
            v_viewer, p_session_id, p_feed_mode, p_filter, v_candidate_ids
        )
        ON CONFLICT (viewer_id, session_id, feed_mode, filter_key) DO NOTHING;

        -- If simultaneous first-page calls race, both use the same winner.
        SELECT s.* INTO v_snapshot
        FROM public.feed_v2_snapshots s
        WHERE s.viewer_id = v_viewer
          AND s.session_id = p_session_id
          AND s.feed_mode = p_feed_mode
          AND s.filter_key = p_filter;
        v_has_snapshot := FOUND;
    END IF;

    IF NOT v_has_snapshot THEN
        RAISE EXCEPTION 'FEED_SNAPSHOT_NOT_FOUND' USING ERRCODE = '22023';
    END IF;

    v_page_end := least(p_offset + p_limit, cardinality(v_snapshot.content_ids));
    v_next_offset := least(p_offset + p_limit, cardinality(v_snapshot.content_ids));

    IF p_offset < v_page_end THEN
        SELECT coalesce(array_agg(page_candidate.content_id ORDER BY page_candidate.ordinality), ARRAY[]::uuid[])
        INTO v_page_ids
        FROM unnest(v_snapshot.content_ids[p_offset + 1:v_page_end])
             WITH ORDINALITY AS page_candidate(content_id, ordinality)
        JOIN public.content c ON c.id = page_candidate.content_id
        WHERE c.is_deleted = false;
    END IF;

    RETURN jsonb_build_object(
        'content_ids', to_jsonb(v_page_ids),
        'total', cardinality(v_snapshot.content_ids),
        'next_offset', v_next_offset,
        'has_more', v_next_offset < cardinality(v_snapshot.content_ids)
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.xera1_get_feed_v2_page(uuid, text, text, uuid[], integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.xera1_get_feed_v2_page(uuid, text, text, uuid[], integer, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.xera1_purge_feed_v2_snapshots()
RETURNS bigint
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
    v_deleted bigint;
BEGIN
    DELETE FROM public.feed_v2_snapshots WHERE expires_at <= now();
    GET DIAGNOSTICS v_deleted = ROW_COUNT;
    RETURN v_deleted;
END;
$function$;

REVOKE ALL ON FUNCTION public.xera1_purge_feed_v2_snapshots() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.xera1_purge_feed_v2_snapshots() TO service_role;

DO $schedule$
DECLARE
    v_job_id bigint;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_extension WHERE extname = 'pg_cron') THEN
        BEGIN
            EXECUTE 'SELECT cron.schedule($1, $2, $3)'
            INTO v_job_id
            USING 'xera1-purge-feed-v2-snapshots', '29 3 * * *',
                  'SELECT public.xera1_purge_feed_v2_snapshots();';
        EXCEPTION WHEN OTHERS THEN
            RAISE NOTICE 'pg_cron could not schedule feed snapshot cleanup; schedule xera1_purge_feed_v2_snapshots daily.';
        END;
    ELSE
        RAISE NOTICE 'pg_cron is not installed; schedule xera1_purge_feed_v2_snapshots daily before enabling V2.';
    END IF;
END;
$schedule$;

COMMIT;
