-- Roll back the metrics RPC after disabling V2 measurement.
BEGIN;

DROP FUNCTION IF EXISTS public.xera1_feed_v2_metrics(timestamptz);

COMMIT;
