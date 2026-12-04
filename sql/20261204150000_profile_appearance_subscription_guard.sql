-- Run in Supabase SQL Editor to enforce profile appearance entitlements.

CREATE OR REPLACE FUNCTION public.profile_appearance_has_advanced_settings(p_appearance jsonb)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $$
    SELECT CASE
        WHEN jsonb_typeof(COALESCE(p_appearance, '{}'::jsonb)) <> 'object' THEN false
        WHEN COALESCE(p_appearance ->> 'enabled', 'true') = 'false'
          OR COALESCE(p_appearance ->> 'customizationEnabled', 'true') = 'false' THEN false
        ELSE
            (COALESCE(p_appearance, '{}'::jsonb) - ARRAY[
                'theme',
                'accent',
                'secondary',
                'layout',
                'bannerStyle',
                'panelStyle',
                'githubGraphStyle',
                'enabled',
                'customizationEnabled'
            ]) <> '{}'::jsonb OR
            COALESCE(p_appearance ->> 'theme', 'xera') <> 'xera' OR
            COALESCE(p_appearance ->> 'accent', '#10b981') <> '#10b981' OR
            COALESCE(p_appearance ->> 'secondary', '#f59e0b') <> '#f59e0b' OR
            COALESCE(p_appearance ->> 'layout', 'balanced') <> 'balanced' OR
            COALESCE(p_appearance ->> 'bannerStyle', 'cover') <> 'cover' OR
            COALESCE(p_appearance ->> 'panelStyle', 'glass') <> 'glass' OR
            COALESCE(p_appearance ->> 'githubGraphStyle', 'square') <> 'square'
    END;
$$;

CREATE OR REPLACE FUNCTION public.guard_profile_appearance_subscription()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_appearance jsonb;
    v_appearance_changed boolean;
    v_plan text;
    v_status text;
    v_plan_ends_at timestamptz;
    v_grace_until timestamptz;
    v_eligible boolean;
BEGIN
    v_appearance := NEW.profile_preferences -> 'appearance';

    IF TG_OP = 'INSERT' THEN
        v_appearance_changed := true;
        v_plan := lower(trim(COALESCE(NEW.plan, '')));
        v_status := lower(trim(COALESCE(NEW.plan_status, '')));
        v_plan_ends_at := NEW.plan_ends_at;
        v_grace_until := NEW.subscription_grace_until;
    ELSE
        v_appearance_changed :=
            v_appearance IS DISTINCT FROM (OLD.profile_preferences -> 'appearance');
        v_plan := lower(trim(COALESCE(NEW.plan, '')));
        v_status := lower(trim(COALESCE(NEW.plan_status, '')));
        v_plan_ends_at := NEW.plan_ends_at;
        v_grace_until := NEW.subscription_grace_until;
    END IF;

    IF NOT v_appearance_changed
       OR NOT public.profile_appearance_has_advanced_settings(v_appearance) THEN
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
        RAISE EXCEPTION 'Advanced profile customization requires an active Medium, Pro, or Elite plan.'
            USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_profile_appearance_subscription ON public.users;
CREATE TRIGGER guard_profile_appearance_subscription
    BEFORE INSERT OR UPDATE OF profile_preferences ON public.users
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_profile_appearance_subscription();

REVOKE EXECUTE ON FUNCTION public.guard_profile_appearance_subscription()
    FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.profile_appearance_has_advanced_settings(jsonb)
    FROM PUBLIC, anon, authenticated;
