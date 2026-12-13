-- Tracked reconciliation of the existing Feed V2 schema; safe for its current production shape.
-- XERA1 feed V2 — aggregate viewing-duration diagnostics.
-- Requires the feed_v2_events table from 20261213100000.
-- This function is for trusted service_role reporting only; it returns no IDs.

BEGIN;

CREATE OR REPLACE FUNCTION public.xera1_feed_v2_watch_metrics(
    p_since timestamptz DEFAULT now() - interval '14 days'
)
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
    v_since := LEAST(
        now(),
        GREATEST(COALESCE(p_since, now() - interval '14 days'), now() - interval '90 days')
    );

    WITH windowed AS MATERIALIZED (
        SELECT e.event_type, e.duration_ms, e.completion_rate
        FROM public.feed_v2_events e
        WHERE e.created_at >= v_since
          AND e.created_at <= now()
    )
    SELECT jsonb_build_object(
        'window_start', v_since,
        'window_end', now(),
        'visible_events', count(*) FILTER (WHERE e.event_type = 'visible'),
        'engaged_views', count(*) FILTER (WHERE e.event_type = 'engaged_view'),
        'engaged_view_rate_per_visible',
            (count(*) FILTER (WHERE e.event_type = 'engaged_view'))::numeric
            / nullif(count(*) FILTER (WHERE e.event_type = 'visible'), 0),
        'qualified_engaged_views_5s', count(*) FILTER (
            WHERE e.event_type = 'engaged_view' AND e.duration_ms >= 5000
        ),
        'engaged_duration_ms_total', sum(e.duration_ms) FILTER (WHERE e.event_type = 'engaged_view'),
        'engaged_duration_ms_avg', round(avg(e.duration_ms) FILTER (WHERE e.event_type = 'engaged_view'), 1),
        'engaged_duration_ms_p50', percentile_cont(0.50) WITHIN GROUP (ORDER BY e.duration_ms)
            FILTER (WHERE e.event_type = 'engaged_view'),
        'engaged_duration_ms_p95', percentile_cont(0.95) WITHIN GROUP (ORDER BY e.duration_ms)
            FILTER (WHERE e.event_type = 'engaged_view'),
        'engaged_duration_ms_per_visible',
            (sum(e.duration_ms) FILTER (WHERE e.event_type = 'engaged_view'))::numeric
            / nullif(count(*) FILTER (WHERE e.event_type = 'visible'), 0),
        'video_completions', count(*) FILTER (WHERE e.event_type = 'video_completion'),
        'video_completion_rate_avg', round(avg(e.completion_rate) FILTER (WHERE e.event_type = 'video_completion'), 4),
        'video_watch_duration_ms_total', sum(e.duration_ms) FILTER (
            WHERE e.event_type IN ('video_completion', 'video_replay')
        )
    ) INTO v_metrics
    FROM windowed e;

    RETURN v_metrics;
END;
$function$;

REVOKE ALL ON FUNCTION public.xera1_feed_v2_watch_metrics(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.xera1_feed_v2_watch_metrics(timestamptz) TO service_role;

COMMIT;
