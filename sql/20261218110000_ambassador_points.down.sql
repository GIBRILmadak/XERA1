-- Retour arrière de 20261218110000_ambassador_points : cinq récompenses par mois.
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
    -- Même limite que la récompense : cinq par période de 30 jours.
    v_full := (SELECT count(*) FROM public.plan_bonuses b
                WHERE b.user_id = NEW.referrer_id AND b.reason = 'referrer' AND b.created_at > now() - interval '30 days') >= 5;
    INSERT INTO public.notifications (user_id, type, message, link, read, actor_id)
    VALUES (NEW.referrer_id, 'referral_joined',
            v_name || ' a rejoint XERA1 grâce à vous.' || CASE WHEN v_full THEN '' ELSE ' Sa première preuve vous donnera 7 jours de Medium.' END,
            '/inviter', false, NEW.referred_id),
           (NEW.referred_id, 'referral_welcome', 'Un cadeau vous attend : 7 jours de Medium dès votre première preuve.', '/creer/preuve', false, NEW.referrer_id);
    RETURN NULL;
EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'xera1_on_referral_joined: %', SQLERRM;
    RETURN NULL;
END;
$$;

COMMIT;
