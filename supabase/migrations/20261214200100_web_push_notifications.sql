-- Notifications push : langue de l'appareil, envoi unique et déclenchement.
--
-- * Chaque appareil garde sa langue (fr ou en) et le choix d'afficher ou non le
--   contenu des messages privés.
-- * push_deliveries garantit qu'une notification n'est envoyée qu'une fois, même
--   si la base et l'application la demandent toutes les deux.
-- * À chaque nouvelle notification ou nouveau message, la base prévient le
--   serveur avec l'identifiant de la ligne (jamais son contenu). Si l'extension
--   pg_net est absente, rien ne casse : l'application fait aussi la demande.
-- * Un membre ne peut plus créer une notification au nom d'un autre.
--
-- Peut être relancée sans risque.

BEGIN;

-- ---------------------------------------------------------------------
-- 1. Appareils abonnés
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
    endpoint TEXT PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    keys JSONB,
    reminder_timezone TEXT DEFAULT 'UTC',
    reminder_enabled BOOLEAN DEFAULT TRUE,
    last_reminder_slot TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.push_subscriptions
    ADD COLUMN IF NOT EXISTS reminder_timezone TEXT DEFAULT 'UTC',
    ADD COLUMN IF NOT EXISTS reminder_enabled BOOLEAN DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS last_reminder_slot TEXT,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS lang TEXT NOT NULL DEFAULT 'fr',
    ADD COLUMN IF NOT EXISTS show_preview BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE public.device_push_tokens
    ADD COLUMN IF NOT EXISTS reminder_timezone TEXT DEFAULT 'UTC',
    ADD COLUMN IF NOT EXISTS reminder_enabled BOOLEAN DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS last_reminder_slot TEXT,
    ADD COLUMN IF NOT EXISTS lang TEXT NOT NULL DEFAULT 'fr',
    ADD COLUMN IF NOT EXISTS show_preview BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE public.push_subscriptions DROP CONSTRAINT IF EXISTS push_subscriptions_lang_valid;
ALTER TABLE public.push_subscriptions
    ADD CONSTRAINT push_subscriptions_lang_valid CHECK (lang IN ('fr', 'en'));
ALTER TABLE public.device_push_tokens DROP CONSTRAINT IF EXISTS device_push_tokens_lang_valid;
ALTER TABLE public.device_push_tokens
    ADD CONSTRAINT device_push_tokens_lang_valid CHECK (lang IN ('fr', 'en'));

CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user_id
    ON public.push_subscriptions (user_id);

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.push_subscriptions FROM anon, authenticated;
GRANT ALL ON public.push_subscriptions TO service_role;

-- ---------------------------------------------------------------------
-- 2. Une notification = un seul envoi
-- ---------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.push_deliveries (
    kind TEXT NOT NULL CHECK (kind IN ('notification', 'message')),
    ref_id TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (kind, ref_id)
);

CREATE INDEX IF NOT EXISTS idx_push_deliveries_created_at
    ON public.push_deliveries (created_at);

ALTER TABLE public.push_deliveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.push_deliveries FROM anon, authenticated;
GRANT ALL ON public.push_deliveries TO service_role;

-- Le serveur relit les notifications des dernières minutes.
CREATE INDEX IF NOT EXISTS idx_notifications_created_at
    ON public.notifications (created_at DESC);

-- Chiffre affiché sur l'icône de l'application : notifications et messages non
-- lus, sans les conversations en sourdine.
CREATE OR REPLACE FUNCTION public.push_unread_counts(p_user_ids UUID[])
RETURNS TABLE (user_id UUID, unread INTEGER)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT
        person.id,
        (
            (SELECT count(*) FROM public.notifications n
             WHERE n.user_id = person.id AND n.read = FALSE)
            + (SELECT count(*)
               FROM public.dm_participants p
               JOIN public.dm_messages m ON m.conversation_id = p.conversation_id
               WHERE p.user_id = person.id
                 AND COALESCE(p.muted, FALSE) = FALSE
                 AND m.sender_id <> person.id
                 AND m.deleted_at IS NULL
                 AND (p.last_read_at IS NULL OR m.created_at > p.last_read_at)
                 AND (p.hidden_at IS NULL OR m.created_at > p.hidden_at))
        )::INTEGER
    FROM unnest(p_user_ids) AS person(id);
$$;

REVOKE ALL ON FUNCTION public.push_unread_counts(UUID[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.push_unread_counts(UUID[]) TO service_role;

-- ---------------------------------------------------------------------
-- 3. Notifications : plus de création directe par un membre
-- ---------------------------------------------------------------------

-- Les triggers (abonnement, live) et les fonctions de la base continuent
-- d'écrire. Seule l'insertion directe depuis l'API est refusée : elle permettait
-- d'envoyer n'importe quel texte et n'importe quel lien à n'importe qui.
CREATE OR REPLACE FUNCTION public.guard_direct_notification_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
    IF current_user IN ('anon', 'authenticated')
       AND pg_trigger_depth() <= 1
       AND COALESCE(current_setting('request.path', true), '') NOT LIKE '%/rpc/%'
       AND NOT public.rize_is_super_admin() THEN
        RAISE EXCEPTION 'NOTIFICATION_SERVER_ONLY' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS a_guard_direct_notification_insert ON public.notifications;
CREATE TRIGGER a_guard_direct_notification_insert
    BEFORE INSERT ON public.notifications
    FOR EACH ROW EXECUTE FUNCTION public.guard_direct_notification_insert();

-- L'ancienne liste de types refusait sans bruit les notifications d'abonnement,
-- de retrait et de modération.
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications
    ADD CONSTRAINT notifications_type_check
    CHECK (char_length(type::text) BETWEEN 1 AND 60) NOT VALID;

-- ---------------------------------------------------------------------
-- 4. Prévenir le serveur dès qu'une ligne est créée
-- ---------------------------------------------------------------------

DO $$
BEGIN
    CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'Extension pg_net indisponible : l''application demandera elle-même l''envoi des push.';
END
$$;

-- Le serveur relit la ligne, vérifie qu'elle est récente et jamais envoyée :
-- cet appel n'a donc besoin d'aucun secret. Une erreur ici ne doit jamais
-- bloquer un message ou un abonnement.
CREATE OR REPLACE FUNCTION public.request_push_dispatch()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_ids JSONB;
    v_key CONSTANT TEXT := CASE TG_TABLE_NAME WHEN 'dm_messages' THEN 'messageIds' ELSE 'notificationIds' END;
BEGIN
    -- Par paquets de 200 : un live prévient parfois des centaines de personnes.
    FOR v_ids IN
        SELECT jsonb_agg(part.id)
        FROM (SELECT n.id, (row_number() OVER () - 1) / 200 AS pack FROM inserted_rows n) part
        GROUP BY part.pack
    LOOP
        EXECUTE 'SELECT net.http_post(url := $1, body := $2, headers := $3)'
        USING 'https://xera1.xyz/api/push/dispatch',
              jsonb_build_object(v_key, v_ids),
              '{"Content-Type": "application/json"}'::jsonb;
    END LOOP;
    RETURN NULL;
EXCEPTION WHEN OTHERS THEN
    RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.request_push_dispatch() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS z_request_push_dispatch ON public.notifications;
CREATE TRIGGER z_request_push_dispatch
    AFTER INSERT ON public.notifications
    REFERENCING NEW TABLE AS inserted_rows
    FOR EACH STATEMENT EXECUTE FUNCTION public.request_push_dispatch();

DROP TRIGGER IF EXISTS z_request_push_dispatch ON public.dm_messages;
CREATE TRIGGER z_request_push_dispatch
    AFTER INSERT ON public.dm_messages
    REFERENCING NEW TABLE AS inserted_rows
    FOR EACH STATEMENT EXECUTE FUNCTION public.request_push_dispatch();

-- ---------------------------------------------------------------------
-- 5. Messages vocaux : la base n'acceptait que « image » et « video »
-- ---------------------------------------------------------------------

ALTER TABLE public.dm_messages DROP CONSTRAINT IF EXISTS dm_messages_media_type_valid;
ALTER TABLE public.dm_messages
    ADD CONSTRAINT dm_messages_media_type_valid
    CHECK (media_type IS NULL OR media_type IN ('image', 'video', 'audio')) NOT VALID;

COMMIT;
