-- Roll back the authenticated feed V2 profile RPC after disabling V2 clients.

BEGIN;

DROP FUNCTION IF EXISTS public.xera1_get_feed_v2_profile(integer);

COMMIT;
