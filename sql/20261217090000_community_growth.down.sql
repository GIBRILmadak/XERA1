-- Retour arrière de 20261217090000_community_growth.
-- Attention : efface les parrainages, les témoins, les défis et l'historique des
-- jours offerts. Les plans déjà activés vont jusqu'à leur date de fin.
BEGIN;
DROP TRIGGER IF EXISTS trg_xera1_on_proof_published ON public.content;
DROP FUNCTION IF EXISTS public.xera1_on_proof_published();
DROP FUNCTION IF EXISTS public.xera1_squad_board(TEXT, DATE, INTEGER);
DROP FUNCTION IF EXISTS public.xera1_join_squad(TEXT, TEXT);
DROP FUNCTION IF EXISTS public.xera1_squad_slug(TEXT);
DROP TABLE IF EXISTS public.squad_members;
DROP TABLE IF EXISTS public.squads;
DROP FUNCTION IF EXISTS public.xera1_accept_project_invite(UUID);
DROP FUNCTION IF EXISTS public.xera1_project_invite(UUID);
DROP FUNCTION IF EXISTS public.xera1_project_invite_link(UUID, TEXT, BOOLEAN);
DROP TABLE IF EXISTS public.project_witnesses;
DROP TABLE IF EXISTS public.project_invites;
DROP FUNCTION IF EXISTS public.xera1_referral_count(UUID);
DROP FUNCTION IF EXISTS public.xera1_claim_referral(UUID);
DROP TABLE IF EXISTS public.referrals;
DROP FUNCTION IF EXISTS public.xera1_return_unused_bonus_days(UUID);
DROP FUNCTION IF EXISTS public.xera1_apply_waiting_bonuses();
DROP FUNCTION IF EXISTS public.xera1_grant_plan_bonus(UUID, TEXT, INTEGER, TEXT, TEXT, UUID);
DROP FUNCTION IF EXISTS public.xera1_apply_plan_bonus(UUID);
DROP TABLE IF EXISTS public.plan_bonuses;
COMMIT;
