-- Reject direct reuse of catalog Pro avatar URLs from accounts without an active eligible plan.
-- Custom uploaded photos are left unchanged; the guard only covers the catalog's source URLs.
CREATE OR REPLACE FUNCTION public.guard_profile_pro_avatar_catalog_subscription()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_avatar text;
    v_plan text;
    v_status text;
    v_plan_ends_at timestamptz;
    v_grace_until timestamptz;
    v_catalog_avatar boolean;
    v_eligible boolean;
BEGIN
    IF TG_OP = 'INSERT' THEN
        v_avatar := COALESCE(NEW.avatar, '');
        v_plan := lower(trim(COALESCE(NEW.plan, '')));
        v_status := lower(trim(COALESCE(NEW.plan_status, '')));
        v_plan_ends_at := NEW.plan_ends_at;
        v_grace_until := NEW.subscription_grace_until;
    ELSE
        IF NEW.avatar IS NOT DISTINCT FROM OLD.avatar THEN
            RETURN NEW;
        END IF;
        v_avatar := COALESCE(NEW.avatar, '');
        v_plan := lower(trim(COALESCE(OLD.plan, '')));
        v_status := lower(trim(COALESCE(OLD.plan_status, '')));
        v_plan_ends_at := OLD.plan_ends_at;
        v_grace_until := OLD.subscription_grace_until;
    END IF;

    v_catalog_avatar :=
        v_avatar ~* '(^|/)avatars/openpeep-(0[9]|[1-4][0-9])\.svg([?#].*)?$' OR
        v_avatar ~* '^https?://api\.dicebear\.com/11\.x/adventurer/svg([?#].*)?$' OR
        v_avatar ~* '^https?://media\.broadside2037\.com/images/1024/free-anime-vrchat-avatar-[a-z0-9-]+\.webp([?#].*)?$';

    IF NOT v_catalog_avatar THEN
        RETURN NEW;
    END IF;

    v_eligible :=
        v_plan IN ('medium', 'pro', 'elite') AND
        v_status = 'active' AND (
            v_plan_ends_at IS NULL OR
            v_plan_ends_at > now() OR
            v_grace_until > now()
        );

    IF v_eligible IS NOT TRUE THEN
        RAISE EXCEPTION 'Pro avatar catalog requires an active Medium, Pro, or Elite plan.'
            USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_profile_pro_avatar_catalog_subscription ON public.users;
CREATE TRIGGER guard_profile_pro_avatar_catalog_subscription
    BEFORE INSERT OR UPDATE OF avatar ON public.users
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_profile_pro_avatar_catalog_subscription();

REVOKE EXECUTE ON FUNCTION public.guard_profile_pro_avatar_catalog_subscription()
    FROM PUBLIC, anon, authenticated;
