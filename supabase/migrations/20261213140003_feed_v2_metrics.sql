-- Tracked reconciliation of the existing Feed V2 schema; safe for its current production shape.
-- XERA1 feed V2 — aggregate-only measurement RPC (service_role only).
-- Apply after the event and snapshot migrations and live schema review.

BEGIN;

CREATE OR REPLACE FUNCTION public.xera1_feed_v2_metrics(p_since timestamptz DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
    v_since timestamptz;
    v_metrics jsonb;
BEGIN
    v_since := greatest(
        least(coalesce(p_since, now() - interval '14 days'), now()),
        now() - interval '90 days'
    );

    WITH windowed AS MATERIALIZED (
        SELECT e.viewer_id, e.event_type, e.duration_ms, e.completion_rate,
               e.content_id, e.target_user_id, e.created_at,
               c.user_id AS author_id, c.created_at AS content_created_at
        FROM public.feed_v2_events e
        LEFT JOIN public.content c ON c.id = e.content_id
        WHERE e.created_at >= v_since
    ), pair_events AS (
        SELECT least(e.viewer_id, e.target_user_id) AS user_a,
               greatest(e.viewer_id, e.target_user_id) AS user_b,
               e.viewer_id
        FROM windowed e
        WHERE e.event_type IN ('encouragement', 'follow')
          AND e.target_user_id IS NOT NULL
          AND e.viewer_id <> e.target_user_id
    ), mutual_pairs AS (
        SELECT p.user_a, p.user_b
        FROM pair_events p
        GROUP BY p.user_a, p.user_b
        HAVING count(*) FILTER (WHERE p.viewer_id = p.user_a) >= 5
           AND count(*) FILTER (WHERE p.viewer_id = p.user_b) >= 5
    ), eligible_publishers AS (
        SELECT DISTINCT c.user_id
        FROM public.content c
        WHERE c.created_at >= v_since
          AND c.created_at <= now() - interval '7 days'
    ), returned_publishers AS (
        SELECT DISTINCT c.user_id
        FROM public.content c
        JOIN windowed e ON e.viewer_id = c.user_id
        WHERE c.created_at >= v_since
          AND c.created_at <= now() - interval '7 days'
          AND e.created_at > c.created_at
          AND e.created_at <= c.created_at + interval '7 days'
    ), burst_minutes AS (
        SELECT e.viewer_id, date_trunc('minute', e.created_at) AS minute_bucket
        FROM windowed e
        GROUP BY e.viewer_id, date_trunc('minute', e.created_at)
        HAVING count(*) >= 100
    )
    SELECT jsonb_build_object(
        'window_start', v_since,
        'window_end', now(),
        'event_count', count(*),
        'active_viewers', count(DISTINCT e.viewer_id),
        'delivered', count(*) FILTER (WHERE e.event_type = 'delivered'),
        'delivered_authors', count(DISTINCT e.author_id) FILTER (WHERE e.event_type = 'delivered'),
        'creators_published_matured_cohort', (SELECT count(*) FROM eligible_publishers),
        'creators_returned_within_7d', (SELECT count(*) FROM returned_publishers),
        'creator_7d_return_rate', (
            SELECT count(*)::numeric / nullif((SELECT count(*) FROM eligible_publishers), 0)
            FROM returned_publishers
        ),
        'new_content_delivered', count(*) FILTER (
            WHERE e.event_type = 'delivered'
              AND e.content_created_at >= e.created_at - interval '7 days'
              AND e.content_created_at <= e.created_at
        ),
        'visible', count(*) FILTER (WHERE e.event_type = 'visible'),
        'engaged_views', count(*) FILTER (WHERE e.event_type = 'engaged_view'),
        'video_completions', count(*) FILTER (WHERE e.event_type = 'video_completion'),
        'video_completion_rate_avg', round(avg(e.completion_rate) FILTER (WHERE e.event_type = 'video_completion'), 4),
        'video_replays', count(*) FILTER (WHERE e.event_type = 'video_replay'),
        'post_opens', count(*) FILTER (WHERE e.event_type = 'open_post'),
        'profile_opens', count(*) FILTER (WHERE e.event_type = 'open_profile'),
        'arc_opens', count(*) FILTER (WHERE e.event_type = 'open_arc'),
        'encouragements', count(*) FILTER (WHERE e.event_type = 'encouragement'),
        'encouragement_removals', count(*) FILTER (WHERE e.event_type = 'encouragement_removed'),
        'bookmarks', count(*) FILTER (WHERE e.event_type = 'bookmark'),
        'bookmark_removals', count(*) FILTER (WHERE e.event_type = 'bookmark_removed'),
        'shares', count(*) FILTER (WHERE e.event_type = 'share'),
        'follows', count(*) FILTER (WHERE e.event_type = 'follow'),
        'unfollows', count(*) FILTER (WHERE e.event_type = 'unfollow'),
        'quick_skips', count(*) FILTER (WHERE e.event_type = 'quick_skip'),
        'hides', count(*) FILTER (WHERE e.event_type IN ('hide_post', 'hide_author')),
        'reports', count(*) FILTER (WHERE e.event_type = 'report'),
        'candidate_fetch_ms_avg', round(avg(e.duration_ms) FILTER (WHERE e.event_type = 'candidate_fetch'), 1),
        'candidate_fetch_ms_p50', percentile_cont(0.5) WITHIN GROUP (ORDER BY e.duration_ms)
            FILTER (WHERE e.event_type = 'candidate_fetch'),
        'snapshot_page_ms_avg', round(avg(e.duration_ms) FILTER (WHERE e.event_type = 'snapshot_page'), 1),
        'snapshot_page_ms_p95', percentile_cont(0.95) WITHIN GROUP (ORDER BY e.duration_ms)
            FILTER (WHERE e.event_type = 'snapshot_page'),
        'feed_load_ms_avg', round(avg(e.duration_ms) FILTER (WHERE e.event_type = 'feed_load'), 1),
        'feed_fallbacks', count(*) FILTER (WHERE e.event_type = 'feed_fallback'),
        'mutual_exchange_pairs_10plus', (SELECT count(*) FROM mutual_pairs),
        'near_rate_limit_minutes_100plus', (SELECT count(*) FROM burst_minutes)
    ) INTO v_metrics
    FROM windowed e;

    RETURN v_metrics;
END;
$function$;

REVOKE ALL ON FUNCTION public.xera1_feed_v2_metrics(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.xera1_feed_v2_metrics(timestamptz) TO service_role;

COMMIT;
