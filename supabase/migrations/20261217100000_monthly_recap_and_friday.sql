-- Rendez-vous réguliers : bilan du mois et « Vendredi, je montre ».
--
-- 1. « Votre bilan de novembre est prêt », envoyé par la tâche du jour en début de mois.
-- 2. Les avancées de la semaine qui ont le plus touché la communauté.
--
-- Demande 20261216120000_community_replies. Peut être relancée sans risque.

BEGIN;

-- Une notification par membre et par mois, du 1er au 3 seulement : un passage
-- manqué est rattrapé, mais personne ne reçoit un bilan trop tard.
CREATE OR REPLACE FUNCTION public.xera1_send_monthly_recaps()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_this TIMESTAMP := date_trunc('month', now() AT TIME ZONE 'UTC');
    v_last TIMESTAMP := v_this - interval '1 month';
    v_months CONSTANT TEXT[] := ARRAY['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'];
    v_link TEXT := '/bilan?mois=' || to_char(v_last, 'YYYY-MM');
    v_sent INTEGER;
BEGIN
    IF extract(day FROM now() AT TIME ZONE 'UTC') > 3 THEN RETURN 0; END IF;
    INSERT INTO public.notifications (user_id, type, message, link, read)
    SELECT c.user_id, 'monthly_recap',
           'Votre bilan ' || CASE WHEN extract(month FROM v_last) IN (4, 8, 10) THEN 'd’' ELSE 'de ' END
               || v_months[extract(month FROM v_last)::integer] || ' est prêt : '
               || count(*) || CASE WHEN count(*) > 1 THEN ' preuves publiées.' ELSE ' preuve publiée.' END,
           v_link, false
      FROM public.content c
      JOIN public.users u ON u.id = c.user_id
     WHERE c.is_deleted = false AND c.author_type = 'USER'
       AND c.created_at >= v_last AT TIME ZONE 'UTC' AND c.created_at < v_this AT TIME ZONE 'UTC'
       AND u.is_bot IS NOT TRUE AND (u.banned_until IS NULL OR u.banned_until <= now())
       AND NOT EXISTS (SELECT 1 FROM public.notifications n WHERE n.user_id = c.user_id AND n.type = 'monthly_recap' AND n.link = v_link)
     GROUP BY c.user_id;
    GET DIAGNOSTICS v_sent = ROW_COUNT;
    RETURN v_sent;
END;
$$;
REVOKE ALL ON FUNCTION public.xera1_send_monthly_recaps() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.xera1_send_monthly_recaps() TO service_role;

-- Semaine du lundi au dimanche (UTC). p_offset : 0 = cette semaine, -1 = la
-- semaine dernière. Une seule preuve par membre. Les encouragements et les
-- réponses comptent, jamais l'abonnement payé.
CREATE OR REPLACE FUNCTION public.xera1_week_highlights(p_offset INTEGER DEFAULT 0, p_limit INTEGER DEFAULT 10)
RETURNS TABLE (content_id UUID, score INTEGER)
LANGUAGE sql STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public, pg_temp
AS $$
    WITH bounds AS (
        SELECT (date_trunc('week', now() AT TIME ZONE 'UTC') + make_interval(weeks => LEAST(GREATEST(COALESCE(p_offset, 0), -8), 0))) AT TIME ZONE 'UTC' AS since
    ), scored AS (
        SELECT c.id, c.user_id, c.created_at,
               (COALESCE(c.encouragements_count, 0)
                + 2 * (SELECT count(DISTINCT r.user_id) FROM public.content_replies r WHERE r.content_id = c.id AND r.user_id <> c.user_id))::integer AS score
          FROM public.content c
          CROSS JOIN bounds b
          JOIN public.users u ON u.id = c.user_id
         WHERE c.is_deleted = false AND c.author_type = 'USER'
           AND c.created_at >= b.since AND c.created_at < b.since + interval '7 days'
           AND u.is_bot IS NOT TRUE AND (u.banned_until IS NULL OR u.banned_until <= now())
           AND COALESCE(u.profile_preferences -> 'privacy' ->> 'discoverable', 'true') <> 'false'
           AND COALESCE(u.profile_preferences -> 'privacy' ->> 'visibility', 'public') = 'public'
    ), best AS (
        SELECT DISTINCT ON (s.user_id) s.* FROM scored s ORDER BY s.user_id, s.score DESC, s.created_at, s.id
    )
    SELECT b.id, b.score FROM best b
     ORDER BY b.score DESC, b.created_at DESC, b.id
     LIMIT LEAST(GREATEST(COALESCE(p_limit, 10), 1), 30);
$$;
REVOKE ALL ON FUNCTION public.xera1_week_highlights(INTEGER, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.xera1_week_highlights(INTEGER, INTEGER) TO anon, authenticated;

COMMIT;
