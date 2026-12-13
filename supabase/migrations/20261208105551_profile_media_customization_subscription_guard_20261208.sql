-- Restrict profile media changes for free accounts while preserving the eight free avatar presets.
-- Existing OAuth/profile photos remain untouched unless a user tries to replace them.
CREATE OR REPLACE FUNCTION public.guard_profile_media_customization_subscription()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_plan text;
    v_status text;
    v_plan_ends_at timestamptz;
    v_grace_until timestamptz;
    v_avatar_changed boolean := false;
    v_banner_changed boolean := false;
    v_avatar_is_free_preset boolean := false;
    v_pro_catalog_url boolean := false;
    v_eligible boolean;
BEGIN
    IF TG_OP = 'INSERT' THEN
        v_plan := lower(trim(COALESCE(NEW.plan, '')));
        v_status := lower(trim(COALESCE(NEW.plan_status, '')));
        v_plan_ends_at := NEW.plan_ends_at;
        v_grace_until := NEW.subscription_grace_until;
        v_pro_catalog_url :=
            COALESCE(NEW.avatar, '') ~* '(^|/)avatars/openpeep-(0[9]|[1-4][0-9])\.svg([?#].*)?$' OR
            COALESCE(NEW.avatar, '') ~* '^https?://api\.dicebear\.com/11\.x/adventurer/svg([?#].*)?$' OR
            COALESCE(NEW.avatar, '') ~* '^https?://media\.broadside2037\.com/images/1024/free-anime-vrchat-avatar-[a-z0-9-]+\.webp([?#].*)?$';
        v_avatar_changed := v_pro_catalog_url;
        v_banner_changed := COALESCE(trim(NEW.banner), '') <> '';
    ELSE
        v_plan := lower(trim(COALESCE(OLD.plan, '')));
        v_status := lower(trim(COALESCE(OLD.plan_status, '')));
        v_plan_ends_at := OLD.plan_ends_at;
        v_grace_until := OLD.subscription_grace_until;
        v_avatar_changed := NEW.avatar IS DISTINCT FROM OLD.avatar;
        v_banner_changed := NEW.banner IS DISTINCT FROM OLD.banner;
    END IF;

    v_avatar_is_free_preset :=
        COALESCE(NEW.avatar, '') ~* '(^|/)avatars/openpeep-0[1-8]\.svg([?#].*)?$';

    v_eligible :=
        v_plan IN ('medium', 'pro', 'elite') AND
        v_status = 'active' AND (
            v_plan_ends_at IS NULL OR
            v_plan_ends_at > now() OR
            v_grace_until > now()
        );

    IF v_eligible THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'INSERT'
       AND NOT v_avatar_changed
       AND NOT v_banner_changed THEN
        RETURN NEW;
    END IF;

    IF v_avatar_changed
       AND COALESCE(trim(NEW.avatar), '') <> ''
       AND NOT v_avatar_is_free_preset THEN
        RAISE EXCEPTION 'Custom profile avatars require an active Medium, Pro, or Elite plan.'
            USING ERRCODE = '42501';
    END IF;

    IF v_banner_changed AND COALESCE(trim(NEW.banner), '') <> '' THEN
        RAISE EXCEPTION 'Custom profile banners require an active Medium, Pro, or Elite plan.'
            USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_profile_pro_avatar_catalog_subscription ON public.users;
DROP TRIGGER IF EXISTS guard_profile_media_customization_subscription ON public.users;
CREATE TRIGGER guard_profile_media_customization_subscription
    BEFORE INSERT OR UPDATE OF avatar, banner ON public.users
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_profile_media_customization_subscription();

REVOKE EXECUTE ON FUNCTION public.guard_profile_media_customization_subscription()
    FROM PUBLIC, anon, authenticated;
