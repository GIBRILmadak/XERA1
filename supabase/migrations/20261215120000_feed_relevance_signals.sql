-- Fil « Pour vous » : signaux de pertinence.
--
-- 1. Profil du membre : le temps passé compte, une simple apparition presque pas,
--    et les goûts s'estompent en une semaine au lieu de trois jours.
-- 2. Réactions de l'audience par publication.
-- 3. Publications appréciées par des membres aux goûts proches.
--
-- Nécessite feed_v2_events (20261213140001). L'application marche aussi sans
-- cette migration. Peut être relancée sans risque.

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
          'engaged_view', 'video_completion', 'video_replay', 'open_post', 'open_profile',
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
               -- 0,25 pour une simple vue, jusqu'à 3,25 pour 15 secondes et plus.
               WHEN 'engaged_view' THEN 0.25 + 3.0 * LEAST(GREATEST(
                   (COALESCE(a.duration_ms, 0) - 3000) / 12000.0, 0.0), 1.0)
               WHEN 'video_completion' THEN 4.0
               WHEN 'video_replay' THEN 3.0
               WHEN 'open_post' THEN 3.0
               WHEN 'open_profile' THEN 3.0
               WHEN 'open_arc' THEN 3.0
               WHEN 'encouragement' THEN 4.0
               WHEN 'bookmark' THEN 6.0
               WHEN 'share' THEN 7.0
               WHEN 'follow' THEN 8.0
               WHEN 'search_result_open' THEN 3.0
               WHEN 'quick_skip' THEN -1.5
               WHEN 'hide_post' THEN -6.0
               WHEN 'hide_author' THEN -8.0
               WHEN 'report' THEN -8.0
               ELSE 0.0
           END)::double precision
           * power(
               0.5::double precision,
               GREATEST(EXTRACT(epoch FROM (now() - a.created_at)) / 604800.0, 0.0)::double precision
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

-- Réactions de l'audience sur 30 jours. Rien n'est renvoyé sous 5 membres, pour
-- qu'on ne puisse pas deviner ce qu'une personne a regardé.
CREATE OR REPLACE FUNCTION public.xera1_feed_audience_stats(p_content_ids uuid[])
RETURNS TABLE(content_id uuid, viewers integer, retained integer, completed integer, positive integer, negative integer)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'AUTHENTICATION_REQUIRED' USING ERRCODE = '42501';
    END IF;
    IF cardinality(p_content_ids) > 200 THEN
        RAISE EXCEPTION 'FEED_CANDIDATE_LIMIT_EXCEEDED' USING ERRCODE = '22023';
    END IF;

    RETURN QUERY
    WITH reactions AS (
        -- Une ligne par membre : personne ne pèse plus qu'un autre.
        SELECT e.content_id AS cid, e.viewer_id,
               bool_or((e.event_type = 'engaged_view' AND e.duration_ms >= 4000)
                   OR e.event_type IN ('video_completion', 'open_post')) AS has_retained,
               bool_or(e.event_type = 'video_completion') AS has_completed,
               bool_or(e.event_type IN ('encouragement', 'bookmark', 'share')) AS has_positive,
               bool_or(e.event_type IN ('hide_post', 'report')) AS has_negative
        FROM public.feed_v2_events e
        WHERE e.content_id = ANY (p_content_ids)
          AND e.created_at >= now() - interval '30 days'
          AND e.event_type IN ('engaged_view', 'quick_skip', 'video_completion', 'open_post',
                               'encouragement', 'bookmark', 'share', 'hide_post', 'report')
        GROUP BY e.content_id, e.viewer_id
    )
    SELECT r.cid, count(*)::integer,
           (count(*) FILTER (WHERE r.has_retained))::integer,
           (count(*) FILTER (WHERE r.has_completed))::integer,
           (count(*) FILTER (WHERE r.has_positive))::integer,
           (count(*) FILTER (WHERE r.has_negative))::integer
    FROM reactions r
    GROUP BY r.cid
    HAVING count(*) >= 5;
END;
$function$;

REVOKE ALL ON FUNCTION public.xera1_feed_audience_stats(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.xera1_feed_audience_stats(uuid[]) TO authenticated;

-- « Ceux qui ont aimé ceci ont aussi aimé… ». Il faut au moins deux membres aux
-- goûts proches. Ne renvoie que des identifiants : l'application relit ensuite
-- les publications avec les droits du membre.
CREATE OR REPLACE FUNCTION public.xera1_feed_similar_taste(p_limit integer DEFAULT 40)
RETURNS TABLE(content_id uuid, score double precision)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
    v_viewer uuid := auth.uid();
BEGIN
    IF v_viewer IS NULL THEN
        RAISE EXCEPTION 'AUTHENTICATION_REQUIRED' USING ERRCODE = '42501';
    END IF;

    RETURN QUERY
    WITH mine AS MATERIALIZED (
        SELECT e.content_id AS cid, max(e.created_at) AS liked_at
        FROM public.feed_v2_events e
        WHERE e.viewer_id = v_viewer
          AND e.content_id IS NOT NULL
          AND e.created_at >= now() - interval '60 days'
          AND e.event_type IN ('encouragement', 'bookmark', 'share', 'video_completion')
        GROUP BY e.content_id
        ORDER BY liked_at DESC
        LIMIT 60
    ), neighbours AS MATERIALIZED (
        SELECT e.viewer_id AS vid, count(DISTINCT e.content_id)::double precision AS shared
        FROM mine m
        JOIN public.feed_v2_events e ON e.content_id = m.cid
        WHERE e.viewer_id <> v_viewer
          AND e.created_at >= now() - interval '60 days'
          AND e.event_type IN ('encouragement', 'bookmark', 'share', 'video_completion')
        GROUP BY e.viewer_id
        ORDER BY shared DESC, e.viewer_id
        LIMIT 50
    ), liked AS (
        SELECT DISTINCT e.viewer_id AS vid, n.shared, e.content_id AS cid
        FROM neighbours n
        JOIN public.feed_v2_events e ON e.viewer_id = n.vid
        WHERE e.content_id IS NOT NULL
          AND e.created_at >= now() - interval '30 days'
          AND e.event_type IN ('encouragement', 'bookmark', 'share', 'video_completion')
    )
    SELECT l.cid, sum(ln(1 + l.shared))::double precision AS total
    FROM liked l
    JOIN public.content c ON c.id = l.cid AND c.is_deleted = false AND c.user_id <> v_viewer
    WHERE NOT EXISTS (
        SELECT 1 FROM public.feed_v2_events seen
        WHERE seen.viewer_id = v_viewer
          AND seen.content_id = l.cid
          AND seen.event_type IN ('engaged_view', 'quick_skip', 'hide_post', 'report',
                                  'encouragement', 'bookmark', 'share', 'video_completion')
    )
    GROUP BY l.cid
    HAVING count(*) >= 2
    ORDER BY total DESC, l.cid
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 40), 1), 100);
END;
$function$;

REVOKE ALL ON FUNCTION public.xera1_feed_similar_taste(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.xera1_feed_similar_taste(integer) TO authenticated;

COMMIT;
