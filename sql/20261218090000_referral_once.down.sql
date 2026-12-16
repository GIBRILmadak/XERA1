-- Retour arrière de 20261218090000_referral_once.
BEGIN;
DROP TRIGGER IF EXISTS trg_xera1_on_referral_joined ON public.referrals;
DROP TRIGGER IF EXISTS trg_xera1_referral_guard ON public.referrals;
DROP FUNCTION IF EXISTS public.xera1_on_referral_joined();
DROP FUNCTION IF EXISTS public.xera1_referral_guard();
DROP TABLE IF EXISTS public.referral_rewarded_emails;
DROP FUNCTION IF EXISTS public.xera1_email_key(TEXT);
COMMIT;
