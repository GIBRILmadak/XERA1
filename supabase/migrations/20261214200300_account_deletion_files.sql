-- Suppression d'un compte : effacer aussi les fichiers envoyés.
--
-- Le serveur note la demande ici avant d'effacer le compte, puis supprime les
-- fichiers. Si l'effacement échoue ou dure trop longtemps, la tâche quotidienne
-- le termine. La ligne disparaît quand il ne reste plus aucun fichier.
--
-- Peut être relancée sans risque.

BEGIN;

CREATE TABLE IF NOT EXISTS public.account_deletion_jobs (
    -- Volontairement sans clé étrangère : le membre n'existe déjà plus.
    user_id UUID PRIMARY KEY,
    requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT
);

ALTER TABLE public.account_deletion_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_deletion_jobs FROM anon, authenticated;
GRANT ALL ON public.account_deletion_jobs TO service_role;

-- Tous les fichiers d'un membre, quel que soit le bucket : propriétaire
-- enregistré par Supabase, ou identifiant présent comme dossier du chemin
-- (<dossier>/<membre>/… aujourd'hui, <membre>/<dossier>/… dans l'ancienne appli).
CREATE OR REPLACE FUNCTION public.member_storage_files(p_user_id UUID, p_limit INTEGER DEFAULT 1000)
RETURNS TABLE (bucket_id TEXT, name TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT o.bucket_id::TEXT, o.name::TEXT
    FROM storage.objects o
    WHERE to_jsonb(o) ->> 'owner' = p_user_id::TEXT
       OR to_jsonb(o) ->> 'owner_id' = p_user_id::TEXT
       OR (o.bucket_id = 'media' AND p_user_id::TEXT = ANY (string_to_array(o.name, '/')))
       OR (o.bucket_id = 'dm-media' AND split_part(o.name, '/', 2) = p_user_id::TEXT)
    ORDER BY o.bucket_id, o.name
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 1000), 1), 1000);
$$;

REVOKE ALL ON FUNCTION public.member_storage_files(UUID, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.member_storage_files(UUID, INTEGER) TO service_role;

COMMIT;
