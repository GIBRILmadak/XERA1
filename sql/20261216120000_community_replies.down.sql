-- Annule 20261216120000_community_replies. ATTENTION : efface toutes les réponses publiées.
BEGIN;
DROP FUNCTION IF EXISTS public.xera1_send_post_results();
DROP FUNCTION IF EXISTS public.xera1_active_builders(TEXT, TEXT[], INTEGER);
DROP FUNCTION IF EXISTS public.xera1_newcomer_posts(INTEGER, INTEGER);
DROP FUNCTION IF EXISTS public.xera1_reply_counts(UUID[]);
DROP TABLE IF EXISTS public.content_replies;
DROP FUNCTION IF EXISTS public.content_replies_notify();
DROP FUNCTION IF EXISTS public.content_replies_guard();
COMMIT;
