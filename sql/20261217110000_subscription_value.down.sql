-- Retour arrière de 20261217110000_subscription_value.
-- Attention : supprime l'historique des visites de profil et des mises en avant.
BEGIN;
DROP TRIGGER IF EXISTS trg_xera1_on_artisan_medal ON public.content;
DROP FUNCTION IF EXISTS public.xera1_on_artisan_medal();
DROP FUNCTION IF EXISTS public.xera1_growth_report(INTEGER);
DROP FUNCTION IF EXISTS public.xera1_sponsored_posts(INTEGER);
DROP FUNCTION IF EXISTS public.xera1_start_post_boost(UUID, UUID, INTEGER);
DROP FUNCTION IF EXISTS public.xera1_purge_profile_views();
DROP FUNCTION IF EXISTS public.xera1_profile_audience();
DROP FUNCTION IF EXISTS public.xera1_record_profile_view(UUID, TEXT, UUID);
DROP TABLE IF EXISTS public.post_boosts;
DROP TABLE IF EXISTS public.profile_views;
COMMIT;
