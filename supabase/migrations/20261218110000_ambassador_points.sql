-- Parrainage : 7 jours de Medium pour les trois premiers amis, en tout.
-- Ensuite, chaque ami qui publie rapporte 10 points d'ambassadeur.
--
-- Les points ne sont pas enregistrés : 10 x le nombre d'amis qui ont publié
-- (xera1_referral_count). L'ami invité reçoit toujours ses 7 jours.
--
-- Demande 20261218090000_referral_once. Peut être relancée sans risque.

BEGIN;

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
            -- Trois récompenses en tout pour un parrain, puis des points d'ambassadeur.
            -- Le verrou évite d'en donner quatre si deux amis publient en même temps.
            PERFORM 1 FROM public.users u WHERE u.id = v_referrer FOR UPDATE;
            v_rewarded := (SELECT count(*) FROM public.plan_bonuses b WHERE b.user_id = v_referrer AND b.reason = 'referrer') < 3;
            IF v_rewarded THEN
                PERFORM public.xera1_grant_plan_bonus(v_referrer, 'medium', 7, 'referrer', NEW.user_id::text, NEW.user_id);
            END IF;
            INSERT INTO public.notifications (user_id, type, message, link, read, actor_id)
            VALUES (NEW.user_id, 'referral_reward', 'Votre première preuve est en ligne : 7 jours de Medium vous sont offerts.', '/inviter', false, v_referrer),
                   (v_referrer, 'referral_reward',
                    v_name || ' a publié sa première preuve grâce à vous' || CASE WHEN v_rewarded THEN ' : 7 jours de Medium et 10 points d’ambassadeur pour vous.' ELSE ' : 10 points d’ambassadeur pour vous.' END,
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

CREATE OR REPLACE FUNCTION public.xera1_on_referral_joined()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_name TEXT;
    v_full BOOLEAN;
BEGIN
    SELECT COALESCE(NULLIF(btrim(u.name), ''), 'Un membre') INTO v_name FROM public.users u WHERE u.id = NEW.referred_id;
    -- On ne promet les jours que s'il reste une récompense, amis en attente compris.
    v_full := (SELECT count(*) FROM public.plan_bonuses b WHERE b.user_id = NEW.referrer_id AND b.reason = 'referrer')
            + (SELECT count(*) FROM public.referrals r WHERE r.referrer_id = NEW.referrer_id AND r.rewarded_at IS NULL AND r.referred_id <> NEW.referred_id) >= 3;
    INSERT INTO public.notifications (user_id, type, message, link, read, actor_id)
    VALUES (NEW.referrer_id, 'referral_joined',
            v_name || ' a rejoint XERA1 grâce à vous.' || CASE WHEN v_full THEN ' Sa première preuve vous donnera 10 points d’ambassadeur.' ELSE ' Sa première preuve vous donnera 7 jours de Medium.' END,
            '/inviter', false, NEW.referred_id),
           (NEW.referred_id, 'referral_welcome', 'Un cadeau vous attend : 7 jours de Medium dès votre première preuve.', '/creer/preuve', false, NEW.referrer_id);
    RETURN NULL;
EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'xera1_on_referral_joined: %', SQLERRM;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.xera1_on_referral_joined() FROM PUBLIC, anon, authenticated;

COMMIT;
