-- Tracked reconciliation of the existing Feed V2 schema; safe for its current production shape.
-- XERA1 feed V2 — authenticated viewer preference features.
-- Apply only after 20261213100000_feed_v2_events.sql and live schema review.

BEGIN;

CREATE OR REPLACE FUNCTION public.xera1_get_feed_v2_profile(p_limit integer DEFAULT 500)
RETURNS TABLE(feature_type text, feature_key text, score double precision)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public, pg_temp
AS $function$
WITH caller AS (
    SELECT auth.uid() AS viewer_id
), recent AS MATERIALIZED (
    SELECT e.id, e.event_type, e.content_id, e.target_user_id,
           e.duration_ms, e.completion_rate, e.created_at,
           c.user_id AS content_author_id,
           c.page_id AS content_page_id,
           c.arc_id AS content_arc_id,
           c.type AS content_type,
           c.state AS content_state,
           c.tags AS content_tags
    FROM public.feed_v2_events e
    JOIN caller v ON v.viewer_id = e.viewer_id
    LEFT JOIN public.content c ON c.id = e.content_id
    WHERE v.viewer_id IS NOT NULL
      AND e.created_at >= now() - interval '90 days'
      AND e.event_type IN (
          'engaged_view', 'video_completion', 'open_post', 'open_profile',
          'open_arc', 'encouragement', 'encouragement_removed', 'bookmark',
          'bookmark_removed', 'share', 'follow', 'unfollow', 'search_result_open',
          'quick_skip', 'hide_post', 'hide_author', 'report'
      )
    ORDER BY e.created_at DESC, e.id DESC
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 500), 1), 1000)
), toggle_ranked AS (
    SELECT r.*,
           CASE
               WHEN r.event_type IN ('encouragement', 'encouragement_removed') THEN 'encouragement'
               WHEN r.event_type IN ('bookmark', 'bookmark_removed') THEN 'bookmark'
               ELSE 'follow'
           END AS toggle_kind,
           row_number() OVER (
               PARTITION BY
                   CASE
                       WHEN r.event_type IN ('encouragement', 'encouragement_removed') THEN 'encouragement'
                       WHEN r.event_type IN ('bookmark', 'bookmark_removed') THEN 'bookmark'
                       ELSE 'follow'
                   END,
                   COALESCE(r.content_id, r.target_user_id)
               ORDER BY r.created_at DESC, r.id DESC
           ) AS toggle_rank
    FROM recent r
    WHERE r.event_type IN (
        'encouragement', 'encouragement_removed', 'bookmark', 'bookmark_removed',
        'follow', 'unfollow'
    )
), actions AS (
    SELECT r.*
    FROM recent r
    WHERE r.event_type NOT IN (
        'encouragement', 'encouragement_removed', 'bookmark', 'bookmark_removed',
        'follow', 'unfollow'
    )
    UNION ALL
    SELECT t.id, t.event_type, t.content_id, t.target_user_id,
           t.duration_ms, t.completion_rate, t.created_at,
           t.content_author_id, t.content_page_id, t.content_arc_id,
           t.content_type, t.content_state, t.content_tags
    FROM toggle_ranked t
    WHERE t.toggle_rank = 1
), weighted AS (
    SELECT a.*,
           (CASE a.event_type
               WHEN 'engaged_view' THEN 2.0
               WHEN 'video_completion' THEN 2.0
               WHEN 'open_post' THEN 3.0
               WHEN 'open_profile' THEN 3.0
               WHEN 'open_arc' THEN 3.0
               WHEN 'encouragement' THEN 1.0
               WHEN 'bookmark' THEN 6.0
               WHEN 'share' THEN 6.0
               WHEN 'follow' THEN 8.0
               WHEN 'search_result_open' THEN 3.0
               WHEN 'quick_skip' THEN -2.0
               WHEN 'hide_post' THEN -2.0
               WHEN 'hide_author' THEN -2.0
               WHEN 'report' THEN -2.0
               ELSE 0.0
           END)::double precision
           * power(
               0.5::double precision,
               GREATEST(EXTRACT(epoch FROM (now() - a.created_at)) / 259200.0, 0.0)::double precision
           ) AS event_score
    FROM actions a
), feature_rows AS (
    SELECT 'author'::text AS feature_type,
           COALESCE(w.target_user_id, w.content_author_id)::text AS feature_key,
           w.event_score AS score
    FROM weighted w
    WHERE COALESCE(w.target_user_id, w.content_author_id) IS NOT NULL
    UNION ALL
    SELECT 'page', w.content_page_id::text, w.event_score
    FROM weighted w
    WHERE w.content_page_id IS NOT NULL
    UNION ALL
    SELECT 'arc', w.content_arc_id::text, w.event_score
    FROM weighted w
    WHERE w.content_arc_id IS NOT NULL
    UNION ALL
    SELECT 'type', w.content_type::text, w.event_score
    FROM weighted w
    WHERE w.content_type IS NOT NULL
    UNION ALL
    SELECT 'state', w.content_state::text, w.event_score
    FROM weighted w
    WHERE w.content_state IS NOT NULL
    UNION ALL
    SELECT 'tag', lower(btrim(tag.value)), w.event_score
    FROM weighted w
    CROSS JOIN LATERAL jsonb_array_elements_text(
        COALESCE(to_jsonb(w.content_tags), '[]'::jsonb)
    ) WITH ORDINALITY AS tag(value, ordinal)
    WHERE tag.ordinal <= 20
      AND btrim(tag.value) <> ''
      AND char_length(tag.value) <= 80
), aggregated AS (
    SELECT f.feature_type, f.feature_key,
           LEAST(100.0::double precision, GREATEST(-100.0::double precision, sum(f.score))) AS score
    FROM feature_rows f
    WHERE f.feature_key IS NOT NULL
    GROUP BY f.feature_type, f.feature_key
), ranked_features AS (
    SELECT a.feature_type, a.feature_key, a.score,
           row_number() OVER (
               PARTITION BY a.feature_type
               ORDER BY abs(a.score) DESC, a.feature_key
           ) AS feature_rank
    FROM aggregated a
)
SELECT r.feature_type, r.feature_key, r.score
FROM ranked_features r
WHERE r.feature_rank <= CASE r.feature_type
    WHEN 'author' THEN 150
    WHEN 'page' THEN 100
    WHEN 'arc' THEN 100
    WHEN 'type' THEN 50
    WHEN 'state' THEN 50
    WHEN 'tag' THEN 100
    ELSE 0
END
ORDER BY abs(r.score) DESC, r.feature_type, r.feature_key;
$function$;

REVOKE ALL ON FUNCTION public.xera1_get_feed_v2_profile(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.xera1_get_feed_v2_profile(integer) TO authenticated;

COMMIT;
