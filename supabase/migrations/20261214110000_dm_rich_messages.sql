-- Rich direct messages: GIPHY/stickers, location pins, voice notes and reactions.
-- Call signaling is intentionally kept separate from the durable message stream.

BEGIN;

ALTER TABLE public.dm_messages
    ADD COLUMN IF NOT EXISTS message_kind TEXT NOT NULL DEFAULT 'text',
    ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

UPDATE public.dm_messages
SET message_kind = 'media'
WHERE message_kind = 'text'
  AND (media_path IS NOT NULL OR media_url IS NOT NULL);

ALTER TABLE public.dm_messages DROP CONSTRAINT IF EXISTS dm_messages_content_required;
ALTER TABLE public.dm_messages
    ADD CONSTRAINT dm_messages_content_required CHECK (
        deleted_at IS NOT NULL
        OR (message_kind = 'text' AND char_length(btrim(COALESCE(body, ''))) > 0)
        OR (message_kind = 'media' AND (media_path IS NOT NULL OR media_url IS NOT NULL))
        OR (message_kind = 'voice' AND media_path IS NOT NULL)
        OR (message_kind IN ('gif', 'sticker', 'location') AND metadata <> '{}'::jsonb)
    ) NOT VALID;

ALTER TABLE public.dm_messages DROP CONSTRAINT IF EXISTS dm_messages_kind_valid;
ALTER TABLE public.dm_messages
    ADD CONSTRAINT dm_messages_kind_valid
    CHECK (message_kind IN ('text', 'media', 'gif', 'sticker', 'location', 'voice')) NOT VALID;

UPDATE storage.buckets
SET allowed_mime_types = ARRAY(
    SELECT DISTINCT mime_type
    FROM unnest(COALESCE(allowed_mime_types, ARRAY[]::TEXT[]) || ARRAY[
        'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/heic', 'image/heif',
        'video/mp4', 'video/quicktime', 'video/webm',
        'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/aac', 'audio/mpeg', 'audio/wav'
    ]) AS mime_type
),
file_size_limit = GREATEST(COALESCE(file_size_limit, 0), 15728640)
WHERE id = 'dm-media';

CREATE OR REPLACE FUNCTION public.dm_messages_guard_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_me UUID := auth.uid();
    v_other UUID;
    v_recent INTEGER;
    v_lat NUMERIC;
    v_lng NUMERIC;
    v_media_url TEXT;
BEGIN
    NEW.created_at := NOW();
    NEW.edited_at := NULL;
    NEW.deleted_at := NULL;
    NEW.body := NULLIF(btrim(COALESCE(NEW.body, '')), '');
    NEW.message_kind := COALESCE(NULLIF(NEW.message_kind, ''), 'text');
    NEW.metadata := COALESCE(NEW.metadata, '{}'::jsonb);

    IF jsonb_typeof(NEW.metadata) <> 'object' OR pg_column_size(NEW.metadata) > 12000 THEN
        RAISE EXCEPTION 'DM_METADATA_INVALID';
    END IF;
    IF char_length(COALESCE(NEW.body, '')) > 4000 THEN
        RAISE EXCEPTION 'DM_MESSAGE_TOO_LONG';
    END IF;

    -- Service-role jobs may insert system messages; client inserts always use
    -- the participant, privacy, block and rate-limit checks below.
    IF v_me IS NULL THEN
        RETURN NEW;
    END IF;

    IF NEW.sender_id IS DISTINCT FROM v_me THEN
        RAISE EXCEPTION 'DM_SENDER_MISMATCH';
    END IF;
    IF NOT public.dm_is_member(NEW.conversation_id, v_me) THEN
        RAISE EXCEPTION 'DM_NOT_PARTICIPANT';
    END IF;

    v_other := public.dm_other_participant(NEW.conversation_id, v_me);
    IF v_other IS NOT NULL AND public.is_dm_blocked_between(v_me, v_other) THEN
        RAISE EXCEPTION 'DM_BLOCKED';
    END IF;
    IF v_other IS NOT NULL AND NOT public.dm_can_message(v_me, v_other, NEW.conversation_id) THEN
        RAISE EXCEPTION 'DM_PRIVACY_RESTRICTED';
    END IF;

    IF NEW.media_url IS NOT NULL THEN
        RAISE EXCEPTION 'DM_MEDIA_URL_FORBIDDEN';
    END IF;

    IF NEW.media_path IS NOT NULL THEN
        IF NOT public.dm_media_path_matches(NEW.media_path, NEW.conversation_id, v_me) THEN
            RAISE EXCEPTION 'DM_MEDIA_PATH_INVALID';
        END IF;
        IF NOT EXISTS (
            SELECT 1 FROM storage.objects o
            WHERE o.bucket_id = 'dm-media' AND o.name = NEW.media_path
        ) THEN
            RAISE EXCEPTION 'DM_MEDIA_NOT_FOUND';
        END IF;
        NEW.media_name := left(NEW.media_name, 200);
    ELSE
        NEW.media_type := NULL;
        NEW.media_name := NULL;
        NEW.media_size_bytes := NULL;
    END IF;

    CASE NEW.message_kind
        WHEN 'text' THEN
            IF NEW.body IS NULL OR NEW.media_path IS NOT NULL OR NEW.metadata <> '{}'::jsonb THEN
                RAISE EXCEPTION 'DM_MESSAGE_CONTENT_INVALID';
            END IF;
        WHEN 'media' THEN
            IF NEW.media_path IS NULL OR NEW.media_type NOT IN ('image', 'video') THEN
                RAISE EXCEPTION 'DM_MEDIA_TYPE_INVALID';
            END IF;
        WHEN 'voice' THEN
            IF NEW.media_path IS NULL OR NEW.media_type <> 'audio' THEN
                RAISE EXCEPTION 'DM_MEDIA_TYPE_INVALID';
            END IF;
            IF NEW.media_size_bytes IS NULL OR NEW.media_size_bytes > 15728640 THEN
                RAISE EXCEPTION 'DM_VOICE_SIZE_INVALID';
            END IF;
            IF jsonb_typeof(NEW.metadata->'duration_seconds') IS DISTINCT FROM 'number'
               OR (NEW.metadata->>'duration_seconds')::NUMERIC < 1
               OR (NEW.metadata->>'duration_seconds')::NUMERIC > 180 THEN
                RAISE EXCEPTION 'DM_VOICE_DURATION_INVALID';
            END IF;
        WHEN 'gif', 'sticker' THEN
            v_media_url := NEW.metadata->>'url';
            IF NEW.media_path IS NOT NULL
               OR NULLIF(NEW.metadata->>'giphy_id', '') IS NULL
               OR v_media_url IS NULL
               OR v_media_url !~ '^https://(media[0-9]*|i)\.giphy\.com/media/[A-Za-z0-9_-]+/.+\.(gif|webp|png)(\?.*)?$' THEN
                RAISE EXCEPTION 'DM_GIPHY_CONTENT_INVALID';
            END IF;
        WHEN 'location' THEN
            IF NEW.media_path IS NOT NULL
               OR jsonb_typeof(NEW.metadata->'latitude') IS DISTINCT FROM 'number'
               OR jsonb_typeof(NEW.metadata->'longitude') IS DISTINCT FROM 'number' THEN
                RAISE EXCEPTION 'DM_LOCATION_INVALID';
            END IF;
            v_lat := (NEW.metadata->>'latitude')::NUMERIC;
            v_lng := (NEW.metadata->>'longitude')::NUMERIC;
            IF v_lat < -90 OR v_lat > 90 OR v_lng < -180 OR v_lng > 180
               OR char_length(COALESCE(NEW.metadata->>'label', '')) > 160 THEN
                RAISE EXCEPTION 'DM_LOCATION_INVALID';
            END IF;
    END CASE;

    IF NEW.reply_to_id IS NOT NULL AND NOT EXISTS (
        SELECT 1 FROM public.dm_messages r
        WHERE r.id = NEW.reply_to_id
          AND r.conversation_id = NEW.conversation_id
          AND r.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'DM_REPLY_INVALID';
    END IF;

    SELECT count(*) INTO v_recent
    FROM public.dm_messages m
    WHERE m.sender_id = v_me AND m.created_at > NOW() - INTERVAL '1 minute';
    IF v_recent >= 40 THEN
        RAISE EXCEPTION 'DM_RATE_LIMIT';
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.dm_messages_guard_insert() FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.dm_message_reactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id UUID NOT NULL REFERENCES public.dm_conversations(id) ON DELETE CASCADE,
    message_id UUID NOT NULL REFERENCES public.dm_messages(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    emoji TEXT NOT NULL CHECK (emoji IN ('👍', '❤️', '😂', '🎉', '🔥', '😮', '😢', '🙏', '✨', '👏', '👀', '💜')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (message_id, user_id, emoji)
);

CREATE INDEX IF NOT EXISTS idx_dm_message_reactions_conversation
    ON public.dm_message_reactions (conversation_id, message_id, created_at);

ALTER TABLE public.dm_message_reactions REPLICA IDENTITY FULL;

ALTER TABLE public.dm_message_reactions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.dm_message_reactions FROM anon, authenticated;
GRANT SELECT ON public.dm_message_reactions TO authenticated;

DROP POLICY IF EXISTS dm_message_reactions_select_participants ON public.dm_message_reactions;
CREATE POLICY dm_message_reactions_select_participants
ON public.dm_message_reactions
FOR SELECT TO authenticated
USING (public.is_dm_participant(conversation_id));

CREATE OR REPLACE FUNCTION public.toggle_dm_message_reaction(p_message_id UUID, p_emoji TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_me UUID := auth.uid();
    v_conversation_id UUID;
    v_other UUID;
    v_deleted UUID;
BEGIN
    IF v_me IS NULL THEN RAISE EXCEPTION 'NOT_AUTHENTICATED'; END IF;
    IF p_emoji IS NULL OR p_emoji NOT IN ('👍', '❤️', '😂', '🎉', '🔥', '😮', '😢', '🙏', '✨', '👏', '👀', '💜') THEN
        RAISE EXCEPTION 'DM_REACTION_INVALID';
    END IF;

    SELECT conversation_id INTO v_conversation_id
    FROM public.dm_messages
    WHERE id = p_message_id AND deleted_at IS NULL;
    IF v_conversation_id IS NULL OR NOT public.dm_is_member(v_conversation_id, v_me) THEN
        RAISE EXCEPTION 'DM_MESSAGE_NOT_FOUND';
    END IF;

    v_other := public.dm_other_participant(v_conversation_id, v_me);
    IF v_other IS NOT NULL AND public.is_dm_blocked_between(v_me, v_other) THEN
        RAISE EXCEPTION 'DM_BLOCKED';
    END IF;

    DELETE FROM public.dm_message_reactions
    WHERE message_id = p_message_id AND user_id = v_me AND emoji = p_emoji
    RETURNING id INTO v_deleted;
    IF v_deleted IS NOT NULL THEN RETURN FALSE; END IF;

    INSERT INTO public.dm_message_reactions (conversation_id, message_id, user_id, emoji)
    VALUES (v_conversation_id, p_message_id, v_me, p_emoji)
    ON CONFLICT (message_id, user_id, emoji) DO NOTHING;
    RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public.toggle_dm_message_reaction(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.toggle_dm_message_reaction(UUID, TEXT) TO authenticated;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
       AND NOT EXISTS (
           SELECT 1 FROM pg_publication_tables
           WHERE pubname = 'supabase_realtime'
             AND schemaname = 'public'
             AND tablename = 'dm_message_reactions'
       ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.dm_message_reactions;
    END IF;
END
$$;

-- Private signaling topic used only by the two participants in a DM.
-- No call media, SDP, or ICE data is persisted in the message history.
CREATE OR REPLACE FUNCTION public.dm_realtime_topic_allowed(p_topic TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_me UUID := auth.uid();
    v_conversation_id UUID;
    v_other UUID;
BEGIN
    IF v_me IS NULL OR p_topic IS NULL OR p_topic !~
        '^dm(-call)?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN
        RETURN FALSE;
    END IF;

    v_conversation_id := split_part(p_topic, ':', 2)::UUID;
    IF NOT public.dm_is_member(v_conversation_id, v_me) THEN
        RETURN FALSE;
    END IF;

    v_other := public.dm_other_participant(v_conversation_id, v_me);
    RETURN v_other IS NULL OR NOT public.is_dm_blocked_between(v_me, v_other);
END;
$$;

REVOKE ALL ON FUNCTION public.dm_realtime_topic_allowed(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dm_realtime_topic_allowed(TEXT) TO authenticated;

COMMIT;
