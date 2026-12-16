-- Donner envie de s'abonner, sans pression.
--
-- 1. 7 jours de Medium offerts à la médaille « Artisan » (10 preuves), une seule fois.
-- 2. profile_views : combien de membres voient un profil ; d'où ils viennent
--    avec Medium, Pro ou Elite. Jamais qui ils sont.
-- 3. post_boosts : une preuve mise en avant contre un petit paiement unique.
-- 4. Tableau de suivi de l'arrivée des nouveaux membres (administration).
--
-- Demande 20261217090000_community_growth. Peut être relancée sans risque.

BEGIN;

-- ---------------------------------------------------------------------
-- 1. Médaille Artisan
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.xera1_on_artisan_medal()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
    IF NEW.is_deleted OR NEW.author_type IS DISTINCT FROM 'USER' THEN RETURN NULL; END IF;
    BEGIN
        IF EXISTS (SELECT 1 FROM public.plan_bonuses b WHERE b.user_id = NEW.user_id AND b.reason = 'artisan') THEN RETURN NULL; END IF;
        IF (SELECT count(*) FROM (SELECT 1 FROM public.content c WHERE c.user_id = NEW.user_id AND c.author_type = 'USER' AND c.is_deleted = false LIMIT 10) x) < 10 THEN RETURN NULL; END IF;
        IF EXISTS (SELECT 1 FROM public.users u WHERE u.id = NEW.user_id AND u.is_bot IS TRUE) THEN RETURN NULL; END IF;
        IF public.xera1_grant_plan_bonus(NEW.user_id, 'medium', 7, 'artisan', '') IS NOT NULL THEN
            INSERT INTO public.notifications (user_id, type, message, link, read)
            VALUES (NEW.user_id, 'artisan_reward', 'Médaille Artisan : 7 jours de Medium vous sont offerts. Rien ne vous sera facturé.', '/mon-essai', false);
        END IF;
    EXCEPTION WHEN OTHERS THEN
        -- La preuve reste publiée même si la récompense échoue.
        RAISE WARNING 'xera1_on_artisan_medal: %', SQLERRM;
    END;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.xera1_on_artisan_medal() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_xera1_on_artisan_medal ON public.content;
CREATE TRIGGER trg_xera1_on_artisan_medal AFTER INSERT ON public.content
    FOR EACH ROW EXECUTE FUNCTION public.xera1_on_artisan_medal();

-- ---------------------------------------------------------------------
-- 2. Visites de profil
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.profile_views (
    profile_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    viewer_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    day DATE NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::date,
    source TEXT NOT NULL CHECK (source IN ('feed', 'post', 'explore', 'project', 'community', 'message', 'link', 'other')),
    content_id UUID REFERENCES public.content(id) ON DELETE SET NULL,
    -- Une visite par membre et par jour : la première compte.
    PRIMARY KEY (profile_id, viewer_id, day)
);
CREATE INDEX IF NOT EXISTS idx_profile_views_day ON public.profile_views (day);
-- Personne ne lit cette table directement, pas même le membre concerné.
ALTER TABLE public.profile_views ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.profile_views FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.profile_views TO service_role;

CREATE OR REPLACE FUNCTION public.xera1_record_profile_view(p_profile_id UUID, p_source TEXT DEFAULT 'other', p_content_id UUID DEFAULT NULL)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_viewer UUID := auth.uid();
BEGIN
    IF v_viewer IS NULL OR v_viewer = p_profile_id THEN RETURN; END IF;
    IF (SELECT count(*) FROM public.users u WHERE u.id IN (v_viewer, p_profile_id) AND u.is_bot IS NOT TRUE) < 2 THEN RETURN; END IF;
    INSERT INTO public.profile_views (profile_id, viewer_id, source, content_id)
    VALUES (
        p_profile_id, v_viewer,
        CASE WHEN p_source IN ('feed', 'post', 'explore', 'project', 'community', 'message', 'link') THEN p_source ELSE 'other' END,
        (SELECT c.id FROM public.content c WHERE c.id = p_content_id AND c.user_id = p_profile_id)
    )
    ON CONFLICT DO NOTHING;
END;
$$;
REVOKE ALL ON FUNCTION public.xera1_record_profile_view(UUID, TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.xera1_record_profile_view(UUID, TEXT, UUID) TO authenticated;

-- Les 30 derniers jours du membre connecté. Le détail demande un plan actif.
CREATE OR REPLACE FUNCTION public.xera1_profile_audience()
RETURNS JSONB
LANGUAGE plpgsql STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_me UUID := auth.uid();
    v_today DATE := (now() AT TIME ZONE 'UTC')::date;
    v_detail BOOLEAN;
    v_result JSONB;
BEGIN
    IF v_me IS NULL THEN RAISE EXCEPTION 'Connexion requise.' USING ERRCODE = '42501'; END IF;
    SELECT lower(COALESCE(u.plan, '')) IN ('medium', 'pro', 'elite') AND lower(COALESCE(u.plan_status, '')) = 'active'
           AND (u.plan_ends_at IS NULL OR u.plan_ends_at > now() OR u.subscription_grace_until > now())
      INTO v_detail FROM public.users u WHERE u.id = v_me;

    SELECT jsonb_build_object(
        'viewers', count(DISTINCT v.viewer_id) FILTER (WHERE v.day > v_today - 30),
        'previous', count(DISTINCT v.viewer_id) FILTER (WHERE v.day <= v_today - 30),
        'detailed', COALESCE(v_detail, false)
    ) INTO v_result
      FROM public.profile_views v WHERE v.profile_id = v_me AND v.day > v_today - 60;

    IF v_detail THEN
        v_result := v_result || jsonb_build_object(
            'sources', (SELECT COALESCE(jsonb_agg(jsonb_build_object('source', s.source, 'viewers', s.viewers) ORDER BY s.viewers DESC, s.source), '[]'::jsonb)
                          FROM (SELECT v.source, count(DISTINCT v.viewer_id) AS viewers FROM public.profile_views v
                                 WHERE v.profile_id = v_me AND v.day > v_today - 30 GROUP BY v.source) s),
            'posts', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', p.id, 'title', p.title, 'viewers', p.viewers) ORDER BY p.viewers DESC, p.id), '[]'::jsonb)
                        FROM (SELECT c.id, c.title, count(DISTINCT v.viewer_id) AS viewers
                                FROM public.profile_views v JOIN public.content c ON c.id = v.content_id AND c.is_deleted = false
                               WHERE v.profile_id = v_me AND v.day > v_today - 30 GROUP BY c.id, c.title
                               ORDER BY count(DISTINCT v.viewer_id) DESC, c.id LIMIT 5) p)
        );
    END IF;
    RETURN v_result;
END;
$$;
REVOKE ALL ON FUNCTION public.xera1_profile_audience() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.xera1_profile_audience() TO authenticated;

-- Tâche du jour : les visites sont gardées 90 jours.
CREATE OR REPLACE FUNCTION public.xera1_purge_profile_views()
RETURNS INTEGER
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
    WITH gone AS (DELETE FROM public.profile_views WHERE day < (now() AT TIME ZONE 'UTC')::date - 90 RETURNING 1)
    SELECT count(*)::integer FROM gone;
$$;
REVOKE ALL ON FUNCTION public.xera1_purge_profile_views() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.xera1_purge_profile_views() TO service_role;

-- ---------------------------------------------------------------------
-- 3. Preuves mises en avant
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.post_boosts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    content_id UUID NOT NULL REFERENCES public.content(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    -- Un paiement donne une seule mise en avant.
    transaction_id UUID NOT NULL UNIQUE,
    starts_at TIMESTAMPTZ NOT NULL,
    ends_at TIMESTAMPTZ NOT NULL CHECK (ends_at > starts_at),
    -- Vues de la preuve au départ, pour montrer le vrai résultat.
    views_before INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_post_boosts_active ON public.post_boosts (ends_at, starts_at);
CREATE INDEX IF NOT EXISTS idx_post_boosts_content ON public.post_boosts (content_id, ends_at DESC);
ALTER TABLE public.post_boosts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.post_boosts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.post_boosts TO authenticated;
GRANT ALL ON public.post_boosts TO service_role;
DROP POLICY IF EXISTS post_boosts_read_own ON public.post_boosts;
CREATE POLICY post_boosts_read_own ON public.post_boosts
    FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.rize_is_super_admin());

-- Appelée par le serveur après confirmation du paiement. Si la preuve est déjà
-- mise en avant, les jours s'ajoutent à la suite.
CREATE OR REPLACE FUNCTION public.xera1_start_post_boost(p_transaction_id UUID, p_content_id UUID, p_days INTEGER)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    c RECORD;
    v_start TIMESTAMPTZ;
    v_end TIMESTAMPTZ;
BEGIN
    SELECT x.id, x.user_id, COALESCE(x.views, 0) AS views INTO c FROM public.content x WHERE x.id = p_content_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Publication introuvable.'; END IF;
    SELECT b.ends_at INTO v_end FROM public.post_boosts b WHERE b.transaction_id = p_transaction_id;
    IF FOUND THEN RETURN v_end; END IF;
    SELECT GREATEST(now(), max(b.ends_at)) INTO v_start FROM public.post_boosts b WHERE b.content_id = p_content_id;
    v_end := v_start + make_interval(days => p_days);
    INSERT INTO public.post_boosts (content_id, user_id, transaction_id, starts_at, ends_at, views_before)
    VALUES (c.id, c.user_id, p_transaction_id, v_start, v_end, c.views);
    RETURN v_end;
END;
$$;
REVOKE ALL ON FUNCTION public.xera1_start_post_boost(UUID, UUID, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.xera1_start_post_boost(UUID, UUID, INTEGER) TO service_role;

-- Preuves mises en avant en ce moment, dans un ordre tiré au sort : aucun
-- paiement ne donne une meilleure place qu'un autre.
CREATE OR REPLACE FUNCTION public.xera1_sponsored_posts(p_limit INTEGER DEFAULT 3)
RETURNS TABLE (content_id UUID)
LANGUAGE sql VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
    SELECT c.id
      FROM public.content c
      JOIN public.users u ON u.id = c.user_id
     WHERE EXISTS (SELECT 1 FROM public.post_boosts b WHERE b.content_id = c.id AND b.starts_at <= now() AND b.ends_at > now())
       AND c.is_deleted = false AND c.author_type = 'USER'
       AND c.user_id IS DISTINCT FROM auth.uid()
       AND (u.banned_until IS NULL OR u.banned_until <= now())
       AND COALESCE(u.profile_preferences -> 'privacy' ->> 'visibility', 'public') = 'public'
     ORDER BY random()
     LIMIT LEAST(GREATEST(COALESCE(p_limit, 3), 1), 5);
$$;
REVOKE ALL ON FUNCTION public.xera1_sponsored_posts(INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.xera1_sponsored_posts(INTEGER) TO anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. Suivi de l'arrivée des nouveaux membres
-- ---------------------------------------------------------------------

-- Une ligne par semaine d'inscription. Vide (NULL) tant que la période à
-- mesurer n'est pas terminée pour toute la semaine.
CREATE OR REPLACE FUNCTION public.xera1_growth_report(p_weeks INTEGER DEFAULT 10)
RETURNS TABLE (week DATE, signups INTEGER, invited INTEGER, posted_24h INTEGER, three_in_14_days INTEGER, active_week_4 INTEGER)
LANGUAGE plpgsql STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
    IF public.rize_is_super_admin() IS NOT TRUE THEN RAISE EXCEPTION 'Accès réservé.' USING ERRCODE = '42501'; END IF;
    RETURN QUERY
    WITH members AS (
        SELECT a.id, a.created_at, date_trunc('week', a.created_at AT TIME ZONE 'UTC') AS w
          FROM auth.users a JOIN public.users u ON u.id = a.id
         WHERE u.is_bot IS NOT TRUE
           AND a.created_at >= (date_trunc('week', now() AT TIME ZONE 'UTC') - make_interval(weeks => LEAST(GREATEST(COALESCE(p_weeks, 10), 1), 52) - 1)) AT TIME ZONE 'UTC'
    ), facts AS (
        SELECT m.id, m.w,
               count(c.id) FILTER (WHERE c.created_at < m.created_at + interval '24 hours') >= 1 AS d1,
               count(c.id) FILTER (WHERE c.created_at < m.created_at + interval '14 days') >= 3 AS d14,
               count(c.id) FILTER (WHERE c.created_at >= m.created_at + interval '21 days' AND c.created_at < m.created_at + interval '28 days') >= 1 AS w4,
               EXISTS (SELECT 1 FROM public.referrals r WHERE r.referred_id = m.id) AS inv
          FROM members m
          LEFT JOIN public.content c ON c.user_id = m.id AND c.author_type = 'USER' AND c.created_at < m.created_at + interval '28 days'
         GROUP BY m.id, m.w, m.created_at
    ), ages AS (
        SELECT f.*, (now() AT TIME ZONE 'UTC') - (f.w + interval '7 days') AS age FROM facts f
    )
    SELECT x.w::date, count(*)::integer, (count(*) FILTER (WHERE x.inv))::integer,
           CASE WHEN min(x.age) >= interval '1 day' THEN (count(*) FILTER (WHERE x.d1))::integer END,
           CASE WHEN min(x.age) >= interval '14 days' THEN (count(*) FILTER (WHERE x.d14))::integer END,
           CASE WHEN min(x.age) >= interval '28 days' THEN (count(*) FILTER (WHERE x.w4))::integer END
      FROM ages x GROUP BY x.w ORDER BY x.w DESC;
END;
$$;
REVOKE ALL ON FUNCTION public.xera1_growth_report(INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.xera1_growth_report(INTEGER) TO authenticated;

COMMIT;
