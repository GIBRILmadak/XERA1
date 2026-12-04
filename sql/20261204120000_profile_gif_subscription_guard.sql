CREATE OR REPLACE FUNCTION public.guard_profile_gif_subscription()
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
    v_gif_requested boolean;
    v_eligible boolean;
BEGIN
    IF TG_OP = 'INSERT' THEN
        v_gif_requested :=
            COALESCE(NEW.avatar, '') ~* '\.gif([?#].*)?$' OR
            COALESCE(NEW.banner, '') ~* '\.gif([?#].*)?$';
        v_plan := lower(trim(COALESCE(NEW.plan, '')));
        v_status := lower(trim(COALESCE(NEW.plan_status, '')));
        v_plan_ends_at := NEW.plan_ends_at;
        v_grace_until := NEW.subscription_grace_until;
    ELSE
        v_gif_requested :=
            (NEW.avatar IS DISTINCT FROM OLD.avatar AND COALESCE(NEW.avatar, '') ~* '\.gif([?#].*)?$') OR
            (NEW.banner IS DISTINCT FROM OLD.banner AND COALESCE(NEW.banner, '') ~* '\.gif([?#].*)?$');
        v_plan := lower(trim(COALESCE(OLD.plan, '')));
        v_status := lower(trim(COALESCE(OLD.plan_status, '')));
        v_plan_ends_at := OLD.plan_ends_at;
        v_grace_until := OLD.subscription_grace_until;
    END IF;

    IF NOT v_gif_requested THEN
        RETURN NEW;
    END IF;

    v_eligible :=
        v_plan IN ('medium', 'pro', 'elite') AND (
            (v_status = 'active' AND (
                v_plan_ends_at IS NULL OR
                v_plan_ends_at > now() OR
                v_grace_until > now()
            )) OR
            (v_plan_ends_at IS NULL AND v_status IN (
                '', 'gifted', 'offered', 'granted', 'admin_granted', 'complimentary'
            ))
        );

    IF NOT v_eligible THEN
        RAISE EXCEPTION 'Profile GIFs require an active Medium, Pro, or Elite plan.'
            USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_profile_gif_subscription ON public.users;
CREATE TRIGGER guard_profile_gif_subscription
    BEFORE INSERT OR UPDATE OF avatar, banner ON public.users
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_profile_gif_subscription();

REVOKE EXECUTE ON FUNCTION public.guard_profile_gif_subscription()
    FROM PUBLIC, anon, authenticated;
