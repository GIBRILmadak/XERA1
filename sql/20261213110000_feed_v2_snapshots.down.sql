-- Roll back only after disabling V2 and confirming the forward migration ran.
BEGIN;

DO $unschedule$
DECLARE
    v_job_id bigint;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_extension WHERE extname = 'pg_cron') THEN
        BEGIN
            EXECUTE 'SELECT jobid FROM cron.job WHERE jobname = $1 LIMIT 1'
            INTO v_job_id USING 'xera1-purge-feed-v2-snapshots';
            IF v_job_id IS NOT NULL THEN
                EXECUTE 'SELECT cron.unschedule($1)' USING v_job_id;
            END IF;
        EXCEPTION WHEN OTHERS THEN
            RAISE NOTICE 'Could not automatically unschedule feed snapshot cleanup.';
        END;
    END IF;
END;
$unschedule$;

DROP TRIGGER IF EXISTS feed_v2_snapshots_rate_limit ON public.feed_v2_snapshots;
DROP FUNCTION IF EXISTS public.xera1_guard_feed_v2_snapshot_insert();
DROP FUNCTION IF EXISTS public.xera1_purge_feed_v2_snapshots();
DROP FUNCTION IF EXISTS public.xera1_get_feed_v2_page(uuid, text, text, uuid[], integer, integer);
DROP TABLE IF EXISTS public.feed_v2_snapshots;

COMMIT;
