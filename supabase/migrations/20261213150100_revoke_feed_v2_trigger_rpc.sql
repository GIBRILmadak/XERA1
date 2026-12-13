-- Trigger functions are database internals and must not be callable as RPCs.
BEGIN;

REVOKE ALL ON FUNCTION public.xera1_guard_feed_v2_snapshot_insert()
    FROM PUBLIC, anon, authenticated;

COMMIT;
