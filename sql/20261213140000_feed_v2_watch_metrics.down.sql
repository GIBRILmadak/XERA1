-- Roll back the service_role-only aggregate duration RPC.

BEGIN;

DROP FUNCTION IF EXISTS public.xera1_feed_v2_watch_metrics(timestamptz);

COMMIT;
