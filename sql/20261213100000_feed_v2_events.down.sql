-- XERA1 feed V2 events rollback. Run manually only if the forward migration
-- was applied and the V2 feature flag has been disabled.
BEGIN;

DO $unschedule$
DECLARE
    v_job_id bigint;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_extension WHERE extname = 'pg_cron') THEN
        BEGIN
            EXECUTE 'SELECT jobid FROM cron.job WHERE jobname = $1 LIMIT 1'
            INTO v_job_id USING 'xera1-purge-feed-events-v2';
            IF v_job_id IS NOT NULL THEN
                EXECUTE 'SELECT cron.unschedule($1)' USING v_job_id;
            END IF;
        EXCEPTION WHEN OTHERS THEN
            RAISE NOTICE 'Could not automatically unschedule the feed event retention job.';
        END;
    END IF;
END;
$unschedule$;

DROP FUNCTION IF EXISTS public.xera1_purge_feed_events_v2();
DROP FUNCTION IF EXISTS public.xera1_record_feed_events_v2(jsonb);
DROP TABLE IF EXISTS public.feed_v2_events;

COMMIT;
