-- Faire grandir la communauté : parrainage, témoins de projet, équipes et défis.
--
-- 1. plan_bonuses : jours d'abonnement offerts (parrainage, puis médailles et cadeaux).
-- 2. referrals : un parrain par nouveau membre, récompensé à la première preuve.
-- 3. project_invites / project_witnesses : liens pour suivre un projet ou rejoindre son équipe.
-- 4. squads : écoles et villes, classement du mois.
-- 5. Déclencheur sur « content » : récompense le parrainage et prévient les témoins.
--
-- L'application marche aussi sans cette migration. Peut être relancée sans risque.

BEGIN;

-- ---------------------------------------------------------------------
-- 1. Jours d'abonnement offerts
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.plan_bonuses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    plan TEXT NOT NULL DEFAULT 'medium' CHECK (plan IN ('standard', 'medium', 'pro')),
    days INTEGER NOT NULL CHECK (days BETWEEN 1 AND 366),
    reason TEXT NOT NULL CHECK (reason IN ('referrer', 'referred', 'artisan', 'gift')),
    -- Ce qui a donné droit au bonus : un même fait ne le donne qu'une fois.
    source_key TEXT NOT NULL DEFAULT '',
    from_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- Vide tant que le bonus attend (membre déjà sur un autre plan).
    starts_at TIMESTAMPTZ,
    ends_at TIMESTAMPTZ,
    -- Badge que le membre avait déjà avant le bonus : il le garde à la fin.
    kept_badge TEXT,
    UNIQUE (user_id, reason, source_key)
);
CREATE INDEX IF NOT EXISTS idx_plan_bonuses_waiting ON public.plan_bonuses (created_at) WHERE starts_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_plan_bonuses_user ON public.plan_bonuses (user_id, created_at DESC);

ALTER TABLE public.plan_bonuses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.plan_bonuses FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.plan_bonuses TO authenticated;
GRANT ALL ON public.plan_bonuses TO service_role;
DROP POLICY IF EXISTS plan_bonuses_read_own ON public.plan_bonuses;
CREATE POLICY plan_bonuses_read_own ON public.plan_bonuses
    FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.rize_is_super_admin());

-- Active un bonus, ou prolonge le plan en cours s'il est le même. Un membre qui
-- a un autre plan ne perd rien : son bonus attend la fin de ce plan.
CREATE OR REPLACE FUNCTION public.xera1_apply_plan_bonus(p_bonus_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    b public.plan_bonuses%ROWTYPE;
    u RECORD;
    v_active BOOLEAN;
    v_start TIMESTAMPTZ;
    v_end TIMESTAMPTZ;
    v_feature TEXT;
BEGIN
    SELECT * INTO b FROM public.plan_bonuses WHERE id = p_bonus_id AND starts_at IS NULL FOR UPDATE;
    IF NOT FOUND THEN RETURN FALSE; END IF;

    SELECT x.id, lower(COALESCE(x.plan, 'free')) AS plan, lower(COALESCE(x.plan_status, '')) AS plan_status,
           x.plan_ends_at::timestamptz AS plan_ends_at, x.subscription_grace_until, x.badge
      INTO u FROM public.users x WHERE x.id = b.user_id FOR UPDATE;
    IF NOT FOUND THEN RETURN FALSE; END IF;

    -- Paiement de renouvellement en cours de confirmation : on ne touche à rien.
    IF u.subscription_grace_until > now() THEN RETURN FALSE; END IF;

    v_active := u.plan <> 'free' AND u.plan_status = 'active' AND (u.plan_ends_at IS NULL OR u.plan_ends_at > now());
    IF v_active AND (u.plan <> b.plan OR u.plan_ends_at IS NULL) THEN RETURN FALSE; END IF;

    v_start := CASE WHEN v_active THEN u.plan_ends_at ELSE now() END;
    v_end := v_start + make_interval(days => b.days);

    IF v_active THEN
        UPDATE public.users SET plan_ends_at = v_end WHERE id = b.user_id;
        UPDATE public.subscriptions SET current_period_end = v_end
         WHERE user_id = b.user_id AND status = 'active' AND current_period_end <= v_end;
    ELSE
        UPDATE public.users
           SET plan = b.plan, plan_status = 'active', plan_ends_at = v_end,
               is_monetized = b.plan IN ('medium', 'pro')
         WHERE id = b.user_id;
        FOR v_feature IN
            SELECT c.column_name FROM information_schema.columns c
             WHERE c.table_schema = 'public' AND c.table_name = 'users' AND c.data_type = 'boolean'
               AND (
                   (b.plan IN ('medium', 'pro') AND c.column_name IN ('advanced_profile_customization', 'priority_recommendations'))
                   OR (b.plan = 'pro' AND c.column_name IN ('full_profile_customization', 'hd_streaming', 'private_live',
                       'advanced_collab_tools', 'realtime_analytics', 'data_export', 'maximum_visibility'))
               )
        LOOP
            EXECUTE format('UPDATE public.users SET %I = true WHERE id = $1', v_feature) USING b.user_id;
        END LOOP;
    END IF;

    UPDATE public.plan_bonuses
       SET starts_at = v_start, ends_at = v_end, kept_badge = CASE WHEN v_active THEN NULL ELSE u.badge END
     WHERE id = b.id;
    RETURN TRUE;
END;
$$;
REVOKE ALL ON FUNCTION public.xera1_apply_plan_bonus(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.xera1_apply_plan_bonus(UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.xera1_grant_plan_bonus(
    p_user_id UUID, p_plan TEXT, p_days INTEGER, p_reason TEXT, p_source_key TEXT, p_from_user_id UUID DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_id UUID;
BEGIN
    INSERT INTO public.plan_bonuses (user_id, plan, days, reason, source_key, from_user_id)
    VALUES (p_user_id, p_plan, p_days, p_reason, COALESCE(p_source_key, ''), p_from_user_id)
    ON CONFLICT (user_id, reason, source_key) DO NOTHING
    RETURNING id INTO v_id;
    IF v_id IS NOT NULL THEN PERFORM public.xera1_apply_plan_bonus(v_id); END IF;
    RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.xera1_grant_plan_bonus(UUID, TEXT, INTEGER, TEXT, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.xera1_grant_plan_bonus(UUID, TEXT, INTEGER, TEXT, TEXT, UUID) TO service_role;

-- Le membre achète un autre plan pendant ses jours offerts : les jours qui
-- restent retournent en réserve et serviront après.
CREATE OR REPLACE FUNCTION public.xera1_return_unused_bonus_days(p_user_id UUID)
RETURNS INTEGER
LANGUAGE sql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
    WITH returned AS (
        UPDATE public.plan_bonuses b
           SET days = LEAST(b.days, ceil(extract(epoch FROM b.ends_at - GREATEST(b.starts_at, now())) / 86400)::integer),
               starts_at = NULL, ends_at = NULL
         WHERE b.user_id = p_user_id AND b.ends_at > now()
        RETURNING b.days
    )
    SELECT COALESCE(sum(days), 0)::integer FROM returned;
$$;
REVOKE ALL ON FUNCTION public.xera1_return_unused_bonus_days(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.xera1_return_unused_bonus_days(UUID) TO service_role;

-- Tâche du jour : les bonus en attente démarrent quand l'autre plan est terminé.
CREATE OR REPLACE FUNCTION public.xera1_apply_waiting_bonuses()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_id UUID;
    v_count INTEGER := 0;
BEGIN
    FOR v_id IN
        SELECT b.id FROM public.plan_bonuses b JOIN public.users x ON x.id = b.user_id
         WHERE b.starts_at IS NULL
           AND (lower(COALESCE(x.plan, 'free')) IN ('free', b.plan)
                OR lower(COALESCE(x.plan_status, '')) <> 'active'
                OR x.plan_ends_at::timestamptz <= now())
         ORDER BY b.created_at LIMIT 500
    LOOP
        IF public.xera1_apply_plan_bonus(v_id) THEN v_count := v_count + 1; END IF;
    END LOOP;
    RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION public.xera1_apply_waiting_bonuses() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.xera1_apply_waiting_bonuses() TO service_role;

-- ---------------------------------------------------------------------
-- 2. Parrainage
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.referrals (
    referred_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
    referrer_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- Date de la première preuve du filleul.
    rewarded_at TIMESTAMPTZ,
    CHECK (referred_id <> referrer_id)
);
CREATE INDEX IF NOT EXISTS idx_referrals_referrer ON public.referrals (referrer_id, rewarded_at);

ALTER TABLE public.referrals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.referrals FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.referrals TO authenticated;
GRANT ALL ON public.referrals TO service_role;
DROP POLICY IF EXISTS referrals_read_own ON public.referrals;
CREATE POLICY referrals_read_own ON public.referrals
    FOR SELECT TO authenticated
    USING (referrer_id = auth.uid() OR referred_id = auth.uid() OR public.rize_is_super_admin());

-- Le nouveau membre déclare qui l'a invité. Seulement dans ses sept premiers
-- jours et avant sa première preuve. Sans paramètre, on lit l'invitation
-- enregistrée à l'inscription (e-mail confirmé depuis un autre appareil).
CREATE OR REPLACE FUNCTION public.xera1_claim_referral(p_referrer UUID DEFAULT NULL)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_me UUID := auth.uid();
    v_referrer UUID := p_referrer;
    v_created TIMESTAMPTZ;
    v_meta TEXT;
BEGIN
    IF v_me IS NULL THEN RETURN FALSE; END IF;
    SELECT a.created_at, a.raw_user_meta_data ->> 'referred_by' INTO v_created, v_meta FROM auth.users a WHERE a.id = v_me;
    IF v_referrer IS NULL AND v_meta ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN v_referrer := v_meta::uuid; END IF;
    IF v_referrer IS NULL OR v_referrer = v_me OR v_created IS NULL OR v_created < now() - interval '7 days' THEN RETURN FALSE; END IF;
    IF EXISTS (SELECT 1 FROM public.content c WHERE c.user_id = v_me) THEN RETURN FALSE; END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.users u
         WHERE u.id = v_referrer AND u.is_bot IS NOT TRUE AND (u.banned_until IS NULL OR u.banned_until <= now())
    ) THEN RETURN FALSE; END IF;
    INSERT INTO public.referrals (referred_id, referrer_id) VALUES (v_me, v_referrer) ON CONFLICT (referred_id) DO NOTHING;
    RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.xera1_claim_referral(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.xera1_claim_referral(UUID) TO authenticated;

-- Filleuls qui ont publié : c'est le compteur de la médaille « Ambassadeur ».
CREATE OR REPLACE FUNCTION public.xera1_referral_count(p_user_id UUID)
RETURNS INTEGER
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
    SELECT count(*)::integer FROM public.referrals r WHERE r.referrer_id = p_user_id AND r.rewarded_at IS NOT NULL;
$$;
REVOKE ALL ON FUNCTION public.xera1_referral_count(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.xera1_referral_count(UUID) TO anon, authenticated;

-- ---------------------------------------------------------------------
-- 3. Témoins et équipes de projet
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.project_invites (
    arc_id UUID NOT NULL REFERENCES public.arcs(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('witness', 'teammate')),
    token UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (arc_id, kind)
);
ALTER TABLE public.project_invites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.project_invites FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.project_invites TO service_role;

CREATE TABLE IF NOT EXISTS public.project_witnesses (
    -- Clé simple exprès : une clé (arc_id, user_id) ferait de cette table un
    -- second lien entre arcs et users, et casserait « arcs(..., users(...)) ».
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    arc_id UUID NOT NULL REFERENCES public.arcs(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (arc_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_project_witnesses_user ON public.project_witnesses (user_id);
ALTER TABLE public.project_witnesses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.project_witnesses FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.project_witnesses TO authenticated;
GRANT ALL ON public.project_witnesses TO service_role;

-- Seuls le témoin et le propriétaire du projet voient cette liste.
DROP POLICY IF EXISTS project_witnesses_read ON public.project_witnesses;
CREATE POLICY project_witnesses_read ON public.project_witnesses
    FOR SELECT TO authenticated
    USING (user_id = auth.uid() OR EXISTS (SELECT 1 FROM public.arcs a WHERE a.id = arc_id AND a.user_id = auth.uid()) OR public.rize_is_super_admin());
DROP POLICY IF EXISTS project_witnesses_leave ON public.project_witnesses;
CREATE POLICY project_witnesses_leave ON public.project_witnesses
    FOR DELETE TO authenticated
    USING (user_id = auth.uid() OR EXISTS (SELECT 1 FROM public.arcs a WHERE a.id = arc_id AND a.user_id = auth.uid()) OR public.rize_is_super_admin());

-- Lien d'invitation du propriétaire. p_renew : l'ancien lien ne marche plus.
CREATE OR REPLACE FUNCTION public.xera1_project_invite_link(p_arc_id UUID, p_kind TEXT, p_renew BOOLEAN DEFAULT FALSE)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_token UUID;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM public.arcs a WHERE a.id = p_arc_id AND a.user_id = auth.uid()) THEN
        RAISE EXCEPTION 'Seul le propriétaire du projet peut inviter.' USING ERRCODE = '42501';
    END IF;
    INSERT INTO public.project_invites AS i (arc_id, kind) VALUES (p_arc_id, p_kind)
    ON CONFLICT (arc_id, kind) DO UPDATE
        SET token = CASE WHEN p_renew THEN gen_random_uuid() ELSE i.token END
    RETURNING i.token INTO v_token;
    RETURN v_token;
END;
$$;
REVOKE ALL ON FUNCTION public.xera1_project_invite_link(UUID, TEXT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.xera1_project_invite_link(UUID, TEXT, BOOLEAN) TO authenticated;

-- Ce que voit la personne invitée, même sans compte.
CREATE OR REPLACE FUNCTION public.xera1_project_invite(p_token UUID)
RETURNS TABLE (arc_id UUID, kind TEXT, title TEXT, goal TEXT, owner_id UUID, owner_name TEXT, owner_avatar TEXT, proofs INTEGER, already BOOLEAN)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
    SELECT a.id, i.kind, a.title::text, a.goal::text, u.id, u.name::text, u.avatar::text,
           (SELECT count(*)::integer FROM public.content c WHERE c.arc_id = a.id AND c.is_deleted = false),
           COALESCE(a.user_id = auth.uid(), false)
               OR (i.kind = 'witness' AND EXISTS (SELECT 1 FROM public.project_witnesses w WHERE w.arc_id = a.id AND w.user_id = auth.uid()))
               OR (i.kind = 'teammate' AND EXISTS (SELECT 1 FROM public.arc_collaborations t WHERE t.arc_id = a.id AND t.collaborator_id = auth.uid() AND t.status = 'accepted'))
      FROM public.project_invites i
      JOIN public.arcs a ON a.id = i.arc_id
      JOIN public.users u ON u.id = a.user_id
     WHERE i.token = p_token;
$$;
REVOKE ALL ON FUNCTION public.xera1_project_invite(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.xera1_project_invite(UUID) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.xera1_accept_project_invite(p_token UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_me UUID := auth.uid();
    v RECORD;
    v_name TEXT;
    v_blocked BOOLEAN := FALSE;
BEGIN
    -- FOR UPDATE : deux acceptations en même temps ne dépassent pas la limite.
    SELECT i.arc_id, i.kind, a.user_id AS owner_id, a.title INTO v
      FROM public.project_invites i JOIN public.arcs a ON a.id = i.arc_id WHERE i.token = p_token FOR UPDATE OF i;
    IF NOT FOUND OR v_me IS NULL THEN
        RAISE EXCEPTION 'Ce lien d’invitation n’est plus valable.' USING ERRCODE = 'P0002';
    END IF;
    IF v.owner_id = v_me THEN RETURN v.arc_id; END IF;
    IF EXISTS (SELECT 1 FROM public.users u WHERE u.id = v_me AND u.banned_until > now()) THEN
        RAISE EXCEPTION 'Votre compte est suspendu.' USING ERRCODE = '42501';
    END IF;
    IF to_regclass('public.user_blocks') IS NOT NULL THEN
        EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.user_blocks b
                  WHERE (b.blocker_id = $1 AND b.blocked_user_id = $2) OR (b.blocker_id = $2 AND b.blocked_user_id = $1))'
        INTO v_blocked USING v.owner_id, v_me;
    END IF;
    IF v_blocked THEN RAISE EXCEPTION 'Ce lien d’invitation n’est plus valable.' USING ERRCODE = 'P0002'; END IF;

    IF v.kind = 'witness' THEN
        IF EXISTS (SELECT 1 FROM public.project_witnesses w WHERE w.arc_id = v.arc_id AND w.user_id = v_me) THEN RETURN v.arc_id; END IF;
        IF (SELECT count(*) FROM public.project_witnesses w WHERE w.arc_id = v.arc_id) >= 100 THEN
            RAISE EXCEPTION 'Ce projet a déjà 100 témoins.' USING ERRCODE = '54000';
        END IF;
        INSERT INTO public.project_witnesses (arc_id, user_id) VALUES (v.arc_id, v_me);
    ELSE
        IF EXISTS (SELECT 1 FROM public.arc_collaborations t WHERE t.arc_id = v.arc_id AND t.collaborator_id = v_me AND t.status = 'accepted') THEN RETURN v.arc_id; END IF;
        IF (SELECT count(*) FROM public.arc_collaborations t WHERE t.arc_id = v.arc_id AND t.status = 'accepted') >= 20 THEN
            RAISE EXCEPTION 'Cette équipe a déjà 20 membres.' USING ERRCODE = '54000';
        END IF;
        -- Une ancienne demande, refusée ou quittée, est remplacée par l'invitation.
        DELETE FROM public.arc_collaborations t WHERE t.arc_id = v.arc_id AND t.collaborator_id = v_me;
        INSERT INTO public.arc_collaborations (arc_id, owner_id, collaborator_id, status) VALUES (v.arc_id, v.owner_id, v_me, 'accepted');
    END IF;

    BEGIN
        SELECT COALESCE(NULLIF(btrim(u.name), ''), 'Un membre') INTO v_name FROM public.users u WHERE u.id = v_me;
        INSERT INTO public.notifications (user_id, type, message, link, read, actor_id)
        VALUES (v.owner_id, CASE v.kind WHEN 'witness' THEN 'witness_joined' ELSE 'team_joined' END,
                v_name || CASE v.kind WHEN 'witness' THEN ' est maintenant témoin de votre projet « ' ELSE ' a rejoint l’équipe de votre projet « ' END || left(btrim(v.title), 80) || ' »',
                '/arc/' || v.arc_id, false, v_me);
    EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'xera1_accept_project_invite: %', SQLERRM;
    END;
    RETURN v.arc_id;
END;
$$;
REVOKE ALL ON FUNCTION public.xera1_accept_project_invite(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.xera1_accept_project_invite(UUID) TO authenticated;

-- ---------------------------------------------------------------------
-- 4. Défis entre écoles et entre villes
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.squads (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    kind TEXT NOT NULL CHECK (kind IN ('school', 'city')),
    name TEXT NOT NULL CHECK (char_length(name) BETWEEN 2 AND 60),
    slug TEXT NOT NULL CHECK (char_length(slug) >= 2),
    created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (kind, slug)
);
ALTER TABLE public.squads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.squads FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, kind, name, slug, created_at) ON public.squads TO anon, authenticated;
GRANT UPDATE (name), DELETE ON public.squads TO authenticated;
GRANT ALL ON public.squads TO service_role;
DROP POLICY IF EXISTS squads_read ON public.squads;
CREATE POLICY squads_read ON public.squads FOR SELECT TO anon, authenticated USING (true);
-- L'équipe XERA1 peut corriger ou retirer un nom.
DROP POLICY IF EXISTS xera1_super_admin_all ON public.squads;
CREATE POLICY xera1_super_admin_all ON public.squads FOR ALL TO authenticated
    USING (public.rize_is_super_admin()) WITH CHECK (public.rize_is_super_admin());

CREATE TABLE IF NOT EXISTS public.squad_members (
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('school', 'city')),
    squad_id UUID NOT NULL REFERENCES public.squads(id) ON DELETE CASCADE,
    joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, kind)
);
CREATE INDEX IF NOT EXISTS idx_squad_members_squad ON public.squad_members (squad_id);
ALTER TABLE public.squad_members ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.squad_members FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.squad_members TO authenticated;
GRANT ALL ON public.squad_members TO service_role;
-- L'école et la ville choisies par un membre ne sont visibles que par lui.
DROP POLICY IF EXISTS squad_members_own ON public.squad_members;
CREATE POLICY squad_members_own ON public.squad_members FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS squad_members_leave ON public.squad_members;
CREATE POLICY squad_members_leave ON public.squad_members FOR DELETE TO authenticated USING (user_id = auth.uid());

-- « Université de Goma » et « UNIVERSITE  DE GOMA » sont la même école.
CREATE OR REPLACE FUNCTION public.xera1_squad_slug(p_name TEXT)
RETURNS TEXT
LANGUAGE sql IMMUTABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
    SELECT btrim(regexp_replace(
        translate(lower(COALESCE(p_name, '')), 'àâäáãåçéèêëíìîïñóòôöõúùûüýÿÀÂÄÁÃÅÇÉÈÊËÍÌÎÏÑÓÒÔÖÕÚÙÛÜÝ', 'aaaaaaceeeeiiiinooooouuuuyyaaaaaaceeeeiiiinooooouuuuy'),
        '[^a-z0-9]+', '-', 'g'), '-');
$$;
REVOKE ALL ON FUNCTION public.xera1_squad_slug(TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.xera1_join_squad(p_kind TEXT, p_name TEXT)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_me UUID := auth.uid();
    v_name TEXT := btrim(regexp_replace(COALESCE(p_name, ''), '\s+', ' ', 'g'));
    v_slug TEXT := public.xera1_squad_slug(p_name);
    v_id UUID;
BEGIN
    IF v_me IS NULL THEN RAISE EXCEPTION 'Connectez-vous pour rejoindre un défi.' USING ERRCODE = '42501'; END IF;
    IF EXISTS (SELECT 1 FROM public.users u WHERE u.id = v_me AND u.banned_until > now()) THEN
        RAISE EXCEPTION 'Votre compte est suspendu.' USING ERRCODE = '42501';
    END IF;
    IF p_kind NOT IN ('school', 'city') OR char_length(v_name) NOT BETWEEN 2 AND 60 OR char_length(v_slug) < 2
       OR v_name ~* '(https?:|www\.|@|\.(com|net|org|xyz|io)\M)' THEN
        RAISE EXCEPTION 'Écrivez un nom entre 2 et 60 caractères, sans lien.' USING ERRCODE = '22023';
    END IF;
    SELECT s.id INTO v_id FROM public.squads s WHERE s.kind = p_kind AND s.slug = v_slug;
    IF v_id IS NULL THEN
        IF (SELECT count(*) FROM public.squads s WHERE s.created_by = v_me AND s.created_at > now() - interval '30 days') >= 3 THEN
            RAISE EXCEPTION 'Vous avez déjà ajouté trois noms ce mois-ci.' USING ERRCODE = '54000';
        END IF;
        INSERT INTO public.squads (kind, name, slug, created_by) VALUES (p_kind, v_name, v_slug, v_me)
        ON CONFLICT (kind, slug) DO UPDATE SET slug = EXCLUDED.slug
        RETURNING id INTO v_id;
    END IF;
    INSERT INTO public.squad_members AS m (user_id, kind, squad_id) VALUES (v_me, p_kind, v_id)
    ON CONFLICT (user_id, kind) DO UPDATE
        SET joined_at = CASE WHEN m.squad_id = EXCLUDED.squad_id THEN m.joined_at ELSE now() END,
            squad_id = EXCLUDED.squad_id;
    RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.xera1_join_squad(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.xera1_join_squad(TEXT, TEXT) TO authenticated;

-- Classement du mois (UTC). Un membre rapporte au plus un point par jour, et
-- seulement depuis le jour où il a rejoint : publier en rafale ou changer de
-- camp à la dernière minute ne sert à rien.
CREATE OR REPLACE FUNCTION public.xera1_squad_board(p_kind TEXT, p_month DATE DEFAULT CURRENT_DATE, p_limit INTEGER DEFAULT 50)
RETURNS TABLE (squad_id UUID, name TEXT, members INTEGER, points INTEGER, rank INTEGER)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
    WITH bounds AS (
        SELECT date_trunc('month', p_month::timestamp) AT TIME ZONE 'UTC' AS since,
               (date_trunc('month', p_month::timestamp) + interval '1 month') AT TIME ZONE 'UTC' AS until
    ), people AS (
        SELECT m.squad_id, m.user_id, date_trunc('day', m.joined_at AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS from_day
          FROM public.squad_members m JOIN public.users u ON u.id = m.user_id
         WHERE m.kind = p_kind AND u.is_bot IS NOT TRUE AND (u.banned_until IS NULL OR u.banned_until <= now())
    ), scored AS (
        SELECT p.squad_id, p.user_id,
               (SELECT count(DISTINCT (c.created_at AT TIME ZONE 'UTC')::date)
                  FROM public.content c, bounds b
                 WHERE c.user_id = p.user_id AND c.is_deleted = false AND c.author_type = 'USER'
                   AND c.created_at >= GREATEST(b.since, p.from_day) AND c.created_at < b.until) AS days
          FROM people p
    ), totals AS (
        SELECT s.squad_id, count(*)::integer AS members, sum(s.days)::integer AS points FROM scored s GROUP BY s.squad_id
    )
    SELECT q.id, q.name, t.members, t.points, rank() OVER (ORDER BY t.points DESC)::integer
      FROM totals t JOIN public.squads q ON q.id = t.squad_id
     ORDER BY t.points DESC, t.members DESC, q.name
     LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
$$;
REVOKE ALL ON FUNCTION public.xera1_squad_board(TEXT, DATE, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.xera1_squad_board(TEXT, DATE, INTEGER) TO anon, authenticated;

-- ---------------------------------------------------------------------
-- 5. À chaque preuve : parrainage et témoins
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.xera1_on_proof_published()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_name TEXT;
    v_referrer UUID;
    v_title TEXT;
    v_rewarded BOOLEAN;
BEGIN
    IF NEW.is_deleted OR NEW.author_type IS DISTINCT FROM 'USER' THEN RETURN NULL; END IF;
    SELECT COALESCE(NULLIF(btrim(u.name), ''), 'Un membre') INTO v_name FROM public.users u WHERE u.id = NEW.user_id;

    -- Première preuve d'un filleul. L'adresse e-mail doit être confirmée.
    BEGIN
        UPDATE public.referrals r SET rewarded_at = now()
         WHERE r.referred_id = NEW.user_id AND r.rewarded_at IS NULL
           AND EXISTS (SELECT 1 FROM auth.users a WHERE a.id = NEW.user_id AND a.email_confirmed_at IS NOT NULL)
        RETURNING r.referrer_id INTO v_referrer;
        IF v_referrer IS NOT NULL THEN
            PERFORM public.xera1_grant_plan_bonus(NEW.user_id, 'medium', 7, 'referred', v_referrer::text, v_referrer);
            -- Au plus cinq récompenses par mois pour un parrain ; sa médaille, elle, continue d'avancer.
            v_rewarded := (SELECT count(*) FROM public.plan_bonuses b
                            WHERE b.user_id = v_referrer AND b.reason = 'referrer' AND b.created_at > now() - interval '30 days') < 5;
            IF v_rewarded THEN
                PERFORM public.xera1_grant_plan_bonus(v_referrer, 'medium', 7, 'referrer', NEW.user_id::text, NEW.user_id);
            END IF;
            INSERT INTO public.notifications (user_id, type, message, link, read, actor_id)
            VALUES (NEW.user_id, 'referral_reward', 'Votre première preuve est en ligne : 7 jours de Medium vous sont offerts.', '/inviter', false, v_referrer),
                   (v_referrer, 'referral_reward',
                    v_name || ' a publié sa première preuve grâce à vous' || CASE WHEN v_rewarded THEN ' : 7 jours de Medium vous sont offerts.' ELSE '.' END,
                    '/inviter', false, NEW.user_id);
        END IF;
    EXCEPTION WHEN OTHERS THEN
        -- La preuve reste publiée même si la récompense échoue.
        RAISE WARNING 'xera1_on_proof_published (parrainage): %', SQLERRM;
    END;

    -- Les témoins reçoivent l'avancée. Une seule notification non lue par projet.
    IF NEW.arc_id IS NOT NULL THEN
        BEGIN
            SELECT left(btrim(a.title), 80) INTO v_title FROM public.arcs a WHERE a.id = NEW.arc_id;
            DELETE FROM public.notifications n USING public.project_witnesses w
             WHERE w.arc_id = NEW.arc_id AND n.user_id = w.user_id AND n.type = 'witness_update' AND n.read = false
               AND n.link IN (SELECT '/share/' || c.id FROM public.content c WHERE c.arc_id = NEW.arc_id);
            INSERT INTO public.notifications (user_id, type, message, link, read, actor_id)
            SELECT w.user_id, 'witness_update', v_name || ' a avancé sur le projet « ' || v_title || ' » dont vous êtes témoin', '/share/' || NEW.id, false, NEW.user_id
              FROM public.project_witnesses w WHERE w.arc_id = NEW.arc_id AND w.user_id <> NEW.user_id;
        EXCEPTION WHEN OTHERS THEN
            RAISE WARNING 'xera1_on_proof_published (témoins): %', SQLERRM;
        END;
    END IF;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.xera1_on_proof_published() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_xera1_on_proof_published ON public.content;
CREATE TRIGGER trg_xera1_on_proof_published AFTER INSERT ON public.content
    FOR EACH ROW EXECUTE FUNCTION public.xera1_on_proof_published();

COMMIT;
