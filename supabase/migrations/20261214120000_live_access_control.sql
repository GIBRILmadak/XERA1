BEGIN;

-- Centralizes access to a live session so the session, chat, viewer list, and
-- Realtime signaling use the same public/private rule.
CREATE OR REPLACE FUNCTION public.stream_access_allowed(p_stream_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.streaming_sessions AS s
        WHERE s.id = p_stream_id
          AND (
              COALESCE(s.is_private, FALSE) = FALSE
              OR s.user_id = auth.uid()
              OR (
                  auth.uid() IS NOT NULL
                  AND EXISTS (
                      SELECT 1
                      FROM public.followers AS f
                      WHERE f.follower_id = auth.uid()
                        AND f.following_id = s.user_id
                  )
              )
          )
    );
$$;

REVOKE ALL ON FUNCTION public.stream_access_allowed(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.stream_access_allowed(UUID) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.stream_realtime_topic_allowed(p_topic TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_stream_id UUID;
BEGIN
    IF p_topic IS NULL OR p_topic !~
        '^stream-signal-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN
        RETURN FALSE;
    END IF;

    v_stream_id := substring(p_topic FROM '^stream-signal-([0-9a-f-]{36})$')::UUID;
    RETURN public.stream_access_allowed(v_stream_id)
       AND EXISTS (
           SELECT 1
           FROM public.streaming_sessions AS s
           WHERE s.id = v_stream_id
             AND s.status = 'live'
       );
END;
$$;

REVOKE ALL ON FUNCTION public.stream_realtime_topic_allowed(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.stream_realtime_topic_allowed(TEXT) TO anon, authenticated;

-- Remove the broad policies that exposed private session details and their
-- chat. Admin policies are separate and remain in place.
DROP POLICY IF EXISTS "Les sessions publiques sont visibles par tous"
    ON public.streaming_sessions;
CREATE POLICY xera_stream_sessions_read_allowed
    ON public.streaming_sessions
    FOR SELECT TO anon, authenticated
    USING (public.stream_access_allowed(id));

DROP POLICY IF EXISTS "Les messages sont visibles par tous"
    ON public.stream_messages;
CREATE POLICY xera_stream_messages_read_allowed
    ON public.stream_messages
    FOR SELECT TO anon, authenticated
    USING (public.stream_access_allowed(stream_id));

DROP POLICY IF EXISTS "Les utilisateurs authentifiés peuvent envoyer des messages"
    ON public.stream_messages;
CREATE POLICY xera_stream_messages_insert_allowed
    ON public.stream_messages
    FOR INSERT TO authenticated
    WITH CHECK (
        auth.uid() = user_id
        AND public.stream_access_allowed(stream_id)
        AND EXISTS (
            SELECT 1
            FROM public.streaming_sessions AS s
            WHERE s.id = stream_id
              AND s.status = 'live'
        )
    );

DROP POLICY IF EXISTS "Les viewers sont visibles par tous"
    ON public.stream_viewers;
CREATE POLICY xera_stream_viewers_read_allowed
    ON public.stream_viewers
    FOR SELECT TO anon, authenticated
    USING (
        public.stream_access_allowed(stream_id)
        AND last_seen >= now() - interval '30 seconds'
    );

DROP POLICY IF EXISTS "Les utilisateurs peuvent rejoindre un stream"
    ON public.stream_viewers;
CREATE POLICY xera_stream_viewers_insert_allowed
    ON public.stream_viewers
    FOR INSERT TO authenticated
    WITH CHECK (
        auth.uid() = user_id
        AND public.stream_access_allowed(stream_id)
        AND EXISTS (
            SELECT 1
            FROM public.streaming_sessions AS s
            WHERE s.id = stream_id
              AND s.status = 'live'
        )
    );

DROP POLICY IF EXISTS "Les utilisateurs peuvent mettre à jour leur présence"
    ON public.stream_viewers;
CREATE POLICY xera_stream_viewers_update_allowed
    ON public.stream_viewers
    FOR UPDATE TO authenticated
    USING (
        auth.uid() = user_id
        AND public.stream_access_allowed(stream_id)
    )
    WITH CHECK (
        auth.uid() = user_id
        AND public.stream_access_allowed(stream_id)
        AND EXISTS (
            SELECT 1
            FROM public.streaming_sessions AS s
            WHERE s.id = stream_id
              AND s.status = 'live'
        )
    );

-- Private Realtime signaling is only available to the host and current
-- followers. Public streams remain viewable without a signed-in account.
DROP POLICY IF EXISTS xera_stream_broadcast_read ON realtime.messages;
CREATE POLICY xera_stream_broadcast_read
    ON realtime.messages
    FOR SELECT TO anon, authenticated
    USING (
        extension = 'broadcast'
        AND public.stream_realtime_topic_allowed(realtime.topic())
    );

DROP POLICY IF EXISTS xera_stream_broadcast_write ON realtime.messages;
CREATE POLICY xera_stream_broadcast_write
    ON realtime.messages
    FOR INSERT TO anon, authenticated
    WITH CHECK (
        extension = 'broadcast'
        AND public.stream_realtime_topic_allowed(realtime.topic())
    );

COMMIT;
