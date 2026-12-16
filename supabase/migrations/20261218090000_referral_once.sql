-- Parrainage : une seule récompense par personne invitée, et des messages clairs.
--
-- 1. Une même adresse e-mail ne donne la récompense qu'une fois, même si le
--    compte est supprimé puis recréé. On garde une empreinte, jamais l'adresse.
-- 2. La personne qui invite est prévenue dès l'inscription de son ami, et le
--    nouveau membre apprend ce qui l'attend.
--
-- Demande 20261217090000_community_growth. Peut être relancée sans risque.

BEGIN;

CREATE TABLE IF NOT EXISTS public.referral_rewarded_emails (
    email_key BYTEA PRIMARY KEY,
    rewarded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.referral_rewarded_emails ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.referral_rewarded_emails FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.referral_rewarded_emails TO service_role;

-- « ana+2@gmail.com » et « a.na@gmail.com » sont la même boîte que « ana@gmail.com ».
CREATE OR REPLACE FUNCTION public.xera1_email_key(p_email TEXT)
RETURNS BYTEA
LANGUAGE sql IMMUTABLE
SET search_path = pg_catalog, pg_temp
AS $$
    SELECT CASE WHEN p_email LIKE '%_@_%' THEN sha256(convert_to(
        CASE WHEN x.host IN ('gmail.com', 'googlemail.com') THEN replace(x.name, '.', '') || '@gmail.com' ELSE x.name || '@' || x.host END, 'UTF8')) END
      FROM (SELECT split_part(split_part(lower(btrim(p_email)), '@', 1), '+', 1) AS name, split_part(lower(btrim(p_email)), '@', 2) AS host) x;
$$;
REVOKE ALL ON FUNCTION public.xera1_email_key(TEXT) FROM PUBLIC, anon, authenticated;

-- Récompenses déjà données.
INSERT INTO public.referral_rewarded_emails (email_key, rewarded_at)
SELECT DISTINCT ON (public.xera1_email_key(a.email::text)) public.xera1_email_key(a.email::text), r.rewarded_at
  FROM public.referrals r JOIN auth.users a ON a.id = r.referred_id
 WHERE r.rewarded_at IS NOT NULL AND public.xera1_email_key(a.email::text) IS NOT NULL
 ORDER BY public.xera1_email_key(a.email::text), r.rewarded_at DESC
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION public.xera1_referral_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_key BYTEA;
BEGIN
    SELECT public.xera1_email_key(a.email::text) INTO v_key FROM auth.users a WHERE a.id = NEW.referred_id;
    IF v_key IS NULL THEN RETURN NEW; END IF;

    IF TG_OP = 'INSERT' THEN
        -- Cette personne a déjà été récompensée : pas de seconde invitation.
        IF EXISTS (SELECT 1 FROM public.referral_rewarded_emails e WHERE e.email_key = v_key AND e.rewarded_at > now() - interval '1 year') THEN RETURN NULL; END IF;
        RETURN NEW;
    END IF;

    IF OLD.rewarded_at IS NULL AND NEW.rewarded_at IS NOT NULL THEN
        -- Une empreinte est gardée un an.
        DELETE FROM public.referral_rewarded_emails WHERE rewarded_at <= now() - interval '1 year';
        INSERT INTO public.referral_rewarded_emails (email_key) VALUES (v_key) ON CONFLICT DO NOTHING;
        IF NOT FOUND THEN RETURN NULL; END IF;
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.xera1_referral_guard() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_xera1_referral_guard ON public.referrals;
CREATE TRIGGER trg_xera1_referral_guard BEFORE INSERT OR UPDATE OF rewarded_at ON public.referrals
    FOR EACH ROW EXECUTE FUNCTION public.xera1_referral_guard();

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
REVOKE ALL ON FUNCTION public.xera1_on_referral_joined() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_xera1_on_referral_joined ON public.referrals;
CREATE TRIGGER trg_xera1_on_referral_joined AFTER INSERT ON public.referrals
    FOR EACH ROW EXECUTE FUNCTION public.xera1_on_referral_joined();

COMMIT;
