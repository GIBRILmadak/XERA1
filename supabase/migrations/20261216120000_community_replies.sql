-- Réponses sous les publications, mise en avant des nouveaux bâtisseurs et
-- retour chiffré après une publication.
--
-- 1. content_replies : réponses, avec notification à l'auteur.
-- 2. Trois premières publications des nouveaux membres (fil et page « À encourager »).
-- 3. Bâtisseurs actifs proposés à l'arrivée.
-- 4. « Votre preuve a été vue 34 fois… », envoyé par la tâche du jour.
--
-- L'application marche aussi sans cette migration. Peut être relancée sans risque.

BEGIN;

-- ---------------------------------------------------------------------
-- 1. Réponses
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.content_replies (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    content_id UUID NOT NULL REFERENCES public.content(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    body TEXT NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 1000 AND char_length(body) <= 1000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_content_replies_content ON public.content_replies (content_id, created_at);
CREATE INDEX IF NOT EXISTS idx_content_replies_user ON public.content_replies (user_id, created_at DESC);

ALTER TABLE public.content_replies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.content_replies FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.content_replies TO anon, authenticated;
-- La date et l'identifiant sont toujours donnés par la base.
GRANT INSERT (content_id, user_id, body) ON public.content_replies TO authenticated;
GRANT DELETE ON public.content_replies TO authenticated;
GRANT ALL ON public.content_replies TO service_role;

DROP POLICY IF EXISTS content_replies_read ON public.content_replies;
CREATE POLICY content_replies_read ON public.content_replies
    FOR SELECT TO anon, authenticated
    USING (EXISTS (SELECT 1 FROM public.content c WHERE c.id = content_id AND c.is_deleted = false));

DROP POLICY IF EXISTS content_replies_write_own ON public.content_replies;
CREATE POLICY content_replies_write_own ON public.content_replies
    FOR INSERT TO authenticated
    WITH CHECK (
        user_id = auth.uid()
        AND EXISTS (SELECT 1 FROM public.content c WHERE c.id = content_id AND c.is_deleted = false)
    );

-- L'auteur de la réponse, l'auteur de la publication et l'équipe peuvent la retirer.
DROP POLICY IF EXISTS content_replies_remove ON public.content_replies;
CREATE POLICY content_replies_remove ON public.content_replies
    FOR DELETE TO authenticated
    USING (
        user_id = auth.uid()
        OR EXISTS (SELECT 1 FROM public.content c WHERE c.id = content_id AND c.user_id = auth.uid())
        OR public.rize_is_super_admin()
    );

DO $$
BEGIN
    IF to_regprocedure('public.refuse_suspended_member()') IS NOT NULL THEN
        DROP TRIGGER IF EXISTS a_refuse_suspended_insert ON public.content_replies;
        CREATE TRIGGER a_refuse_suspended_insert BEFORE INSERT ON public.content_replies
            FOR EACH ROW EXECUTE FUNCTION public.refuse_suspended_member();
    END IF;
END
$$;

-- Anti-abus : pas de rafale, et pas de réponse entre deux membres dont l'un a bloqué l'autre.
CREATE OR REPLACE FUNCTION public.content_replies_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_owner UUID;
    v_blocked BOOLEAN := FALSE;
BEGIN
    NEW.body := btrim(NEW.body);
    SELECT c.user_id INTO v_owner FROM public.content c WHERE c.id = NEW.content_id;
    IF to_regclass('public.user_blocks') IS NOT NULL THEN
        EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.user_blocks b
                  WHERE (b.blocker_id = $1 AND b.blocked_user_id = $2)
                     OR (b.blocker_id = $2 AND b.blocked_user_id = $1))'
        INTO v_blocked USING v_owner, NEW.user_id;
    END IF;
    IF v_blocked THEN
        RAISE EXCEPTION 'Vous ne pouvez pas répondre à cette publication.' USING ERRCODE = '42501';
    END IF;
    IF (SELECT count(*) FROM public.content_replies r
         WHERE r.user_id = NEW.user_id AND r.created_at > now() - interval '1 minute') >= 6
       OR (SELECT count(*) FROM public.content_replies r
         WHERE r.user_id = NEW.user_id AND r.created_at > now() - interval '1 day') >= 200 THEN
        RAISE EXCEPTION 'Vous répondez très vite. Attendez une minute puis réessayez.' USING ERRCODE = '54000';
    END IF;
    RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.content_replies_guard() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS b_content_replies_guard ON public.content_replies;
CREATE TRIGGER b_content_replies_guard BEFORE INSERT ON public.content_replies
    FOR EACH ROW EXECUTE FUNCTION public.content_replies_guard();

-- Une réponse prévient l'auteur de la publication. Quand l'auteur répond à son
-- tour, les personnes qui attendaient sa réponse sont prévenues.
CREATE OR REPLACE FUNCTION public.content_replies_notify()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_owner UUID;
    v_title TEXT;
    v_name TEXT;
    v_link TEXT := '/share/' || NEW.content_id;
    v_since TIMESTAMPTZ;
BEGIN
    SELECT c.user_id, btrim(COALESCE(c.title, '')) INTO v_owner, v_title FROM public.content c WHERE c.id = NEW.content_id;
    SELECT COALESCE(NULLIF(btrim(u.name), ''), 'Un membre') INTO v_name FROM public.users u WHERE u.id = NEW.user_id;

    IF v_owner IS DISTINCT FROM NEW.user_id THEN
        -- Plusieurs réponses à la suite : une seule notification non lue.
        DELETE FROM public.notifications n
         WHERE n.user_id = v_owner AND n.type = 'comment' AND n.link = v_link
           AND n.actor_id = NEW.user_id AND n.read = false;
        INSERT INTO public.notifications (user_id, type, message, link, read, actor_id)
        VALUES (v_owner, 'comment', v_name || ' a répondu à votre preuve « ' || left(v_title, 80) || ' »', v_link, false, NEW.user_id);
    ELSE
        SELECT max(r.created_at) INTO v_since FROM public.content_replies r
         WHERE r.content_id = NEW.content_id AND r.user_id = v_owner AND r.id <> NEW.id;
        INSERT INTO public.notifications (user_id, type, message, link, read, actor_id)
        SELECT waiting.user_id, 'comment', v_name || ' vous a répondu sous « ' || left(v_title, 80) || ' »', v_link, false, NEW.user_id
          FROM (
            SELECT r.user_id, max(r.created_at) AS last_reply
              FROM public.content_replies r
             WHERE r.content_id = NEW.content_id AND r.user_id <> v_owner
               AND r.created_at > COALESCE(v_since, '-infinity'::timestamptz)
             GROUP BY r.user_id
             ORDER BY last_reply DESC
             LIMIT 10
          ) waiting;
    END IF;
    RETURN NULL;
EXCEPTION WHEN OTHERS THEN
    -- La réponse reste publiée même si la notification échoue.
    RAISE WARNING 'content_replies_notify: %', SQLERRM;
    RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.content_replies_notify() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_content_replies_notify ON public.content_replies;
CREATE TRIGGER trg_content_replies_notify AFTER INSERT ON public.content_replies
    FOR EACH ROW EXECUTE FUNCTION public.content_replies_notify();

CREATE OR REPLACE FUNCTION public.xera1_reply_counts(p_content_ids UUID[])
RETURNS TABLE(content_id UUID, replies INTEGER)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public, pg_temp
AS $$
    SELECT r.content_id, count(*)::integer
    FROM public.content_replies r
    WHERE r.content_id = ANY (p_content_ids[1:200])
    GROUP BY r.content_id;
$$;
REVOKE ALL ON FUNCTION public.xera1_reply_counts(UUID[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.xera1_reply_counts(UUID[]) TO anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. Trois premières publications des nouveaux bâtisseurs
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.xera1_newcomer_posts(p_days INTEGER DEFAULT 14, p_limit INTEGER DEFAULT 40)
RETURNS TABLE(content_id UUID, post_rank INTEGER, replies INTEGER)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public, pg_temp
AS $$
    WITH bounds AS (
        SELECT now() - make_interval(days => LEAST(GREATEST(COALESCE(p_days, 14), 1), 60)) AS since
    ), recent_authors AS (
        SELECT DISTINCT c.user_id
        FROM public.content c, bounds b
        WHERE c.created_at >= b.since AND c.is_deleted = false AND c.author_type = 'USER'
    ), ranked AS (
        SELECT c.id, c.user_id, c.created_at,
               row_number() OVER (PARTITION BY c.user_id ORDER BY c.created_at, c.id) AS position
        FROM public.content c
        JOIN recent_authors a ON a.user_id = c.user_id
        WHERE c.is_deleted = false AND c.author_type = 'USER'
    )
    SELECT r.id, r.position::integer, COALESCE(answers.total, 0)::integer
    FROM ranked r
    CROSS JOIN bounds b
    JOIN public.users u ON u.id = r.user_id
    LEFT JOIN LATERAL (
        SELECT count(*) AS total FROM public.content_replies x
        WHERE x.content_id = r.id AND x.user_id <> r.user_id
    ) answers ON TRUE
    WHERE r.position <= 3
      AND r.created_at >= b.since
      AND r.user_id IS DISTINCT FROM auth.uid()
      AND u.is_bot IS NOT TRUE
      AND (u.banned_until IS NULL OR u.banned_until <= now())
      AND COALESCE(u.profile_preferences -> 'privacy' ->> 'discoverable', 'true') <> 'false'
      AND COALESCE(u.profile_preferences -> 'privacy' ->> 'visibility', 'public') = 'public'
    ORDER BY (COALESCE(answers.total, 0) > 0), r.created_at DESC, r.id
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 40), 1), 100);
$$;
REVOKE ALL ON FUNCTION public.xera1_newcomer_posts(INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.xera1_newcomer_posts(INTEGER, INTEGER) TO authenticated;

-- ---------------------------------------------------------------------
-- 3. Bâtisseurs actifs à suivre (accueil)
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.xera1_active_builders(p_domain TEXT DEFAULT NULL, p_keywords TEXT[] DEFAULT '{}', p_limit INTEGER DEFAULT 12)
RETURNS TABLE(user_id UUID, same_domain BOOLEAN, posts INTEGER)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = pg_catalog, public, pg_temp
AS $$
    WITH active AS (
        SELECT c.user_id, count(*) AS posts, max(c.created_at) AS last_post
        FROM public.content c
        WHERE c.is_deleted = false AND c.author_type = 'USER' AND c.created_at >= now() - interval '90 days'
        GROUP BY c.user_id
    ), candidates AS (
        SELECT a.user_id, a.posts, a.last_post,
               (u.profile_preferences ->> 'domain' IS NOT DISTINCT FROM p_domain AND p_domain IS NOT NULL)
               OR EXISTS (
                   SELECT 1 FROM unnest(p_keywords[1:20]) AS k(word)
                   WHERE char_length(btrim(k.word)) >= 3
                     AND position(lower(btrim(k.word)) IN lower(COALESCE(u.title, '') || ' ' || COALESCE(u.bio, ''))) > 0
               ) AS same_domain
        FROM active a
        JOIN public.users u ON u.id = a.user_id
        WHERE a.user_id IS DISTINCT FROM auth.uid()
          AND u.is_bot IS NOT TRUE
          AND (u.banned_until IS NULL OR u.banned_until <= now())
          AND COALESCE(u.profile_preferences -> 'privacy' ->> 'discoverable', 'true') <> 'false'
          AND COALESCE(u.profile_preferences -> 'privacy' ->> 'visibility', 'public') = 'public'
          AND NOT EXISTS (
              SELECT 1 FROM public.followers f WHERE f.follower_id = auth.uid() AND f.following_id = a.user_id
          )
    )
    SELECT c.user_id, c.same_domain, c.posts::integer
    FROM candidates c
    ORDER BY c.same_domain DESC, (c.last_post >= now() - interval '14 days') DESC, c.posts DESC, c.user_id
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 12), 1), 30);
$$;
REVOKE ALL ON FUNCTION public.xera1_active_builders(TEXT, TEXT[], INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.xera1_active_builders(TEXT, TEXT[], INTEGER) TO authenticated;

-- ---------------------------------------------------------------------
-- 4. Retour chiffré après une publication (tâche du jour)
-- ---------------------------------------------------------------------

-- Une seule notification par membre et par passage. Les cinq premières
-- publications en reçoivent toutes une ; ensuite, au plus une par semaine.
CREATE OR REPLACE FUNCTION public.xera1_send_post_results()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
    v_sent INTEGER;
BEGIN
    INSERT INTO public.notifications (user_id, type, message, link, read)
    SELECT DISTINCT ON (c.user_id)
           c.user_id,
           'post_result',
           'Votre preuve « ' || left(btrim(COALESCE(c.title, '')), 80) || ' » : '
               || c.views || ' vues, '
               || COALESCE(c.encouragements_count, 0) || ' encouragement' || CASE WHEN COALESCE(c.encouragements_count, 0) > 1 THEN 's' ELSE '' END || ', '
               || answers.total || ' réponse' || CASE WHEN answers.total > 1 THEN 's' ELSE '' END || '.',
           '/share/' || c.id,
           false
    FROM public.content c
    JOIN public.users u ON u.id = c.user_id
    CROSS JOIN LATERAL (
        SELECT count(*) AS total FROM public.content_replies r WHERE r.content_id = c.id AND r.user_id <> c.user_id
    ) answers
    WHERE c.is_deleted = false
      AND c.author_type = 'USER'
      AND c.created_at BETWEEN now() - interval '72 hours' AND now() - interval '20 hours'
      AND COALESCE(c.views, 0) >= 5
      AND u.is_bot IS NOT TRUE
      AND (u.banned_until IS NULL OR u.banned_until <= now())
      AND NOT EXISTS (
          SELECT 1 FROM public.notifications n
          WHERE n.user_id = c.user_id AND n.type = 'post_result'
            AND (n.link = '/share/' || c.id OR n.created_at > now() - interval '20 hours')
      )
      AND (
          (SELECT count(*) FROM public.content mine WHERE mine.user_id = c.user_id AND mine.is_deleted = false) <= 5
          OR NOT EXISTS (
              SELECT 1 FROM public.notifications n
              WHERE n.user_id = c.user_id AND n.type = 'post_result' AND n.created_at > now() - interval '7 days'
          )
      )
    ORDER BY c.user_id, c.views DESC, c.id;
    GET DIAGNOSTICS v_sent = ROW_COUNT;
    RETURN v_sent;
END;
$$;
REVOKE ALL ON FUNCTION public.xera1_send_post_results() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.xera1_send_post_results() TO service_role;

COMMIT;
