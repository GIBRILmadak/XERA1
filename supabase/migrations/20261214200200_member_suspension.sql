-- Suspension d'un compte : elle bloque vraiment les publications.
--
-- Avant, « Bannir un compte » écrivait une date que rien ne lisait : la personne
-- pouvait continuer à publier, commenter, écrire et lancer des lives.
--
-- Une personne suspendue peut toujours lire, récupérer ses données, retirer une
-- de ses publications et supprimer son compte. Elle voit le motif et la date de
-- fin, et elle peut contester.
--
-- Peut être relancée sans risque.

BEGIN;

-- ---------------------------------------------------------------------
-- 1. Historique des suspensions (motif lisible par la personne concernée)
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.account_suspensions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    reason TEXT NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 3 AND 500),
    ends_at TIMESTAMPTZ NOT NULL,
    created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
    lifted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_account_suspensions_user
    ON public.account_suspensions (user_id, created_at DESC);

ALTER TABLE public.account_suspensions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_suspensions FROM anon, authenticated;
GRANT SELECT ON public.account_suspensions TO authenticated;
GRANT ALL ON public.account_suspensions TO service_role;

DROP POLICY IF EXISTS account_suspensions_read_own ON public.account_suspensions;
CREATE POLICY account_suspensions_read_own ON public.account_suspensions
    FOR SELECT TO authenticated
    USING (user_id = auth.uid() OR public.rize_is_super_admin());

-- ---------------------------------------------------------------------
-- 2. Suis-je suspendu ? (ne répond que pour la personne connectée)
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.my_suspension_end()
RETURNS TIMESTAMPTZ
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT u.banned_until
    FROM public.users u
    WHERE u.id = auth.uid()
      AND u.banned_until > now();
$$;

REVOKE ALL ON FUNCTION public.my_suspension_end() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_suspension_end() TO authenticated, service_role;

-- ---------------------------------------------------------------------
-- 3. Suspendre et lever une suspension (super admin seulement)
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.suspend_member(p_user_id UUID, p_hours INTEGER, p_reason TEXT)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_until TIMESTAMPTZ;
    v_notice public.notifications.id%TYPE;
    v_reason TEXT := btrim(COALESCE(p_reason, ''));
BEGIN
    IF NOT public.rize_is_super_admin() THEN
        RAISE EXCEPTION 'NOT_AUTHORIZED' USING ERRCODE = '42501';
    END IF;
    IF p_user_id IS NULL OR p_user_id = auth.uid() THEN
        RAISE EXCEPTION 'SUSPENSION_TARGET_INVALID';
    END IF;
    IF p_hours IS NULL OR p_hours < 1 OR p_hours > 87600 THEN
        RAISE EXCEPTION 'SUSPENSION_DURATION_INVALID';
    END IF;
    IF char_length(v_reason) < 3 OR char_length(v_reason) > 500 THEN
        RAISE EXCEPTION 'SUSPENSION_REASON_REQUIRED';
    END IF;

    v_until := now() + make_interval(hours => p_hours);

    -- Le motif reste hors de la fiche publique : il n'est lisible que par la
    -- personne concernée et par l'équipe (account_suspensions).
    UPDATE public.users
    SET banned_until = v_until,
        banned_reason = NULL,
        banned_by = auth.uid(),
        banned_at = now()
    WHERE id = p_user_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'SUSPENSION_TARGET_INVALID';
    END IF;

    UPDATE public.account_suspensions
    SET lifted_at = now()
    WHERE user_id = p_user_id AND lifted_at IS NULL AND ends_at > now();
    INSERT INTO public.account_suspensions (user_id, reason, ends_at, created_by)
    VALUES (p_user_id, v_reason, v_until, auth.uid());

    -- Un live en cours s'arrête tout de suite.
    UPDATE public.streaming_sessions
    SET status = 'ended', ended_at = now()
    WHERE user_id = p_user_id AND status = 'live';

    -- La personne est prévenue, avec le motif. Si un ancien contrôle refuse ce
    -- type de notification, le bandeau de l'application l'affiche quand même.
    BEGIN
        INSERT INTO public.notifications (user_id, type, message, link, read)
        VALUES (
            p_user_id,
            'moderation',
            'Votre compte est suspendu jusqu''au ' || to_char(v_until AT TIME ZONE 'UTC', 'DD/MM/YYYY') || '. Motif : ' || v_reason,
            '/reglages',
            FALSE
        )
        RETURNING id INTO v_notice;
        -- Un trigger y inscrit l'auteur : la décision vient de XERA1, pas d'une
        -- personne de l'équipe.
        UPDATE public.notifications SET actor_id = NULL WHERE id = v_notice;
    EXCEPTION WHEN OTHERS THEN
        NULL;
    END;

    RETURN v_until;
END;
$$;

CREATE OR REPLACE FUNCTION public.lift_member_suspension(p_user_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF NOT public.rize_is_super_admin() THEN
        RAISE EXCEPTION 'NOT_AUTHORIZED' USING ERRCODE = '42501';
    END IF;
    UPDATE public.users
    SET banned_until = NULL, banned_reason = NULL, banned_by = NULL, banned_at = NULL
    WHERE id = p_user_id;
    UPDATE public.account_suspensions
    SET lifted_at = now()
    WHERE user_id = p_user_id AND lifted_at IS NULL AND ends_at > now();
END;
$$;

REVOKE ALL ON FUNCTION public.suspend_member(UUID, INTEGER, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.lift_member_suspension(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.suspend_member(UUID, INTEGER, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.lift_member_suspension(UUID) TO authenticated;

-- ---------------------------------------------------------------------
-- 4. Ce qu'une personne suspendue ne peut plus faire
-- ---------------------------------------------------------------------

-- SECURITY INVOKER volontaire (voir 20261214200000) : pour une modification,
-- seules les écritures directes de l'application sont contrôlées, pas les
-- compteurs mis à jour par les fonctions de la base.
CREATE OR REPLACE FUNCTION public.refuse_suspended_member()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
    v_until TIMESTAMPTZ;
BEGIN
    IF auth.uid() IS NULL THEN
        RETURN NEW;
    END IF;
    IF TG_OP = 'UPDATE' AND (
        current_user NOT IN ('anon', 'authenticated')
        -- Retirer sa propre publication reste possible.
        OR COALESCE((to_jsonb(NEW) ->> 'is_deleted')::BOOLEAN, FALSE)
    ) THEN
        RETURN NEW;
    END IF;

    v_until := public.my_suspension_end();
    IF v_until IS NOT NULL THEN
        RAISE EXCEPTION 'Votre compte est suspendu jusqu''au %. Vous pouvez lire et contester cette décision depuis les Réglages.',
            to_char(v_until AT TIME ZONE 'UTC', 'DD/MM/YYYY')
            USING ERRCODE = '42501', DETAIL = 'ACCOUNT_SUSPENDED';
    END IF;
    RETURN NEW;
END;
$$;

DO $$
DECLARE
    v_table TEXT;
BEGIN
    -- Nouveau contenu
    FOREACH v_table IN ARRAY ARRAY[
        'content', 'arcs', 'work_items', 'proof_cards', 'content_encouragements',
        'arc_collaborations', 'arc_followers', 'arc_inspirations', 'arc_witnesses',
        'arc_milestone_validations', 'followers', 'page_followers',
        'professional_page_followers', 'professional_pages', 'professional_certifications',
        'professional_cta_leads', 'dm_conversations', 'dm_messages', 'dm_message_reactions',
        'messages', 'streaming_sessions', 'stream_messages'
    ] LOOP
        IF to_regclass(format('public.%I', v_table)) IS NULL THEN
            CONTINUE;
        END IF;
        EXECUTE format('DROP TRIGGER IF EXISTS a_refuse_suspended_insert ON public.%I', v_table);
        EXECUTE format(
            'CREATE TRIGGER a_refuse_suspended_insert BEFORE INSERT ON public.%I FOR EACH ROW EXECUTE FUNCTION public.refuse_suspended_member()',
            v_table
        );
    END LOOP;

    -- Modification de ce qui est déjà publié
    FOREACH v_table IN ARRAY ARRAY['content', 'arcs', 'professional_pages'] LOOP
        IF to_regclass(format('public.%I', v_table)) IS NULL THEN
            CONTINUE;
        END IF;
        EXECUTE format('DROP TRIGGER IF EXISTS a_refuse_suspended_update ON public.%I', v_table);
        EXECUTE format(
            'CREATE TRIGGER a_refuse_suspended_update BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.refuse_suspended_member()',
            v_table
        );
    END LOOP;
END
$$;

-- Fiche publique : nom, photo et présentation restent figés pendant la
-- suspension. Les réglages (confidentialité, rappels) restent modifiables.
CREATE OR REPLACE FUNCTION public.refuse_suspended_profile_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
    v_old JSONB := to_jsonb(OLD);
    v_new JSONB := to_jsonb(NEW);
    v_column TEXT;
BEGIN
    IF current_user NOT IN ('anon', 'authenticated')
       OR auth.uid() IS DISTINCT FROM NEW.id
       OR public.my_suspension_end() IS NULL THEN
        RETURN NEW;
    END IF;
    FOREACH v_column IN ARRAY ARRAY['name', 'username', 'title', 'bio', 'avatar', 'banner', 'social_links'] LOOP
        IF (v_new -> v_column) IS DISTINCT FROM (v_old -> v_column) THEN
            RAISE EXCEPTION 'Votre compte est suspendu jusqu''au %. Vous pouvez lire et contester cette décision depuis les Réglages.',
                to_char(public.my_suspension_end() AT TIME ZONE 'UTC', 'DD/MM/YYYY')
                USING ERRCODE = '42501', DETAIL = 'ACCOUNT_SUSPENDED';
        END IF;
    END LOOP;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS b_refuse_suspended_profile_change ON public.users;
CREATE TRIGGER b_refuse_suspended_profile_change
    BEFORE UPDATE ON public.users
    FOR EACH ROW EXECUTE FUNCTION public.refuse_suspended_profile_change();

-- Fichiers publics et appels : mêmes limites. Ces règles s'ajoutent aux
-- autorisations existantes (RESTRICTIVE), elles n'en accordent aucune.
DROP POLICY IF EXISTS xera_suspended_no_upload ON storage.objects;
CREATE POLICY xera_suspended_no_upload ON storage.objects
    AS RESTRICTIVE FOR INSERT TO authenticated
    WITH CHECK (public.my_suspension_end() IS NULL);

DROP POLICY IF EXISTS xera_suspended_no_dm_broadcast ON realtime.messages;
CREATE POLICY xera_suspended_no_dm_broadcast ON realtime.messages
    AS RESTRICTIVE FOR INSERT TO authenticated
    WITH CHECK (realtime.topic() NOT LIKE 'dm%' OR public.my_suspension_end() IS NULL);

-- ---------------------------------------------------------------------
-- 6. Messages privés signalés : l'équipe peut enfin les lire
-- ---------------------------------------------------------------------

-- La règle du super admin existait, mais aucun droit de lecture : la liste
-- restait invisible dans l'administration. Les autres membres ne voient rien.
DO $$
BEGIN
    IF to_regclass('public.dm_reports') IS NULL THEN
        RETURN;
    END IF;
    GRANT SELECT ON public.dm_reports TO authenticated;
    GRANT UPDATE (status) ON public.dm_reports TO authenticated;
    ALTER TABLE public.dm_reports ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS "xera1_super_admin_all" ON public.dm_reports;
    CREATE POLICY "xera1_super_admin_all" ON public.dm_reports
        FOR ALL TO authenticated
        USING (public.rize_is_super_admin())
        WITH CHECK (public.rize_is_super_admin());
END
$$;

COMMIT;
