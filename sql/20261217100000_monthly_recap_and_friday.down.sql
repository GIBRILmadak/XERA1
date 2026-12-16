-- Retour arrière de 20261217100000_monthly_recap_and_friday.
BEGIN;
DROP FUNCTION IF EXISTS public.xera1_week_highlights(INTEGER, INTEGER);
DROP FUNCTION IF EXISTS public.xera1_send_monthly_recaps();
COMMIT;
