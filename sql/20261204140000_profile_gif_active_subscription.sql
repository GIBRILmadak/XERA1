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
        v_plan IN ('medium', 'pro', 'elite') AND
        v_status = 'active' AND (
            v_plan_ends_at IS NULL OR
            v_plan_ends_at > now() OR
            v_grace_until > now()
        );

    IF v_eligible IS NOT TRUE THEN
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

CREATE OR REPLACE FUNCTION public.guard_subscription_lifecycle_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
    IF COALESCE(auth.role(), '') IN ('anon', 'authenticated') THEN
        IF TG_OP = 'INSERT' AND (
            NEW.subscription_grace_until IS NOT NULL OR
            NEW.scheduled_plan IS NOT NULL OR
            NEW.scheduled_plan_billing_cycle IS NOT NULL OR
            NEW.scheduled_plan_at IS NOT NULL OR
            lower(trim(COALESCE(NEW.plan, ''))) IN ('medium', 'pro', 'elite') OR
            lower(trim(COALESCE(NEW.plan_status, ''))) = 'active' OR
            NEW.plan_ends_at IS NOT NULL
        ) THEN
            RAISE EXCEPTION 'Subscription fields are server-managed.';
        ELSIF TG_OP = 'UPDATE' AND (
            NEW.subscription_grace_until IS DISTINCT FROM OLD.subscription_grace_until OR
            NEW.scheduled_plan IS DISTINCT FROM OLD.scheduled_plan OR
            NEW.scheduled_plan_billing_cycle IS DISTINCT FROM OLD.scheduled_plan_billing_cycle OR
            NEW.scheduled_plan_at IS DISTINCT FROM OLD.scheduled_plan_at OR
            NEW.plan IS DISTINCT FROM OLD.plan OR
            NEW.plan_status IS DISTINCT FROM OLD.plan_status OR
            NEW.plan_ends_at IS DISTINCT FROM OLD.plan_ends_at
        ) THEN
            RAISE EXCEPTION 'Subscription fields are server-managed.';
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_subscription_lifecycle_fields ON public.users;
CREATE TRIGGER guard_subscription_lifecycle_fields
    BEFORE INSERT OR UPDATE ON public.users
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_subscription_lifecycle_fields();

REVOKE EXECUTE ON FUNCTION public.guard_subscription_lifecycle_fields()
    FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.profile_gif_object_allowed(
    p_bucket text,
    p_name text,
    p_metadata jsonb
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT CASE
        WHEN p_bucket <> 'media'
          OR split_part(p_name, '/', 1) NOT IN ('avatars', 'banners')
          OR (
              p_name !~* '\.gif$'
              AND lower(COALESCE(p_metadata ->> 'mimetype', '')) <> 'image/gif'
          )
        THEN true
        ELSE
            split_part(p_name, '/', 2) = auth.uid()::text
            AND EXISTS (
                SELECT 1
                FROM public.users u
                WHERE u.id = auth.uid()
                  AND lower(trim(COALESCE(u.plan, ''))) IN ('medium', 'pro', 'elite')
                  AND lower(trim(COALESCE(u.plan_status, ''))) = 'active'
                  AND (
                      u.plan_ends_at IS NULL
                      OR u.plan_ends_at > now()
                      OR u.subscription_grace_until > now()
                  )
            )
    END;
$$;

REVOKE ALL ON FUNCTION public.profile_gif_object_allowed(text, text, jsonb)
    FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.profile_gif_object_allowed(text, text, jsonb)
    TO anon, authenticated;

DROP POLICY IF EXISTS profile_gif_requires_active_plan_insert ON storage.objects;
CREATE POLICY profile_gif_requires_active_plan_insert
    ON storage.objects
    AS RESTRICTIVE
    FOR INSERT
    TO anon, authenticated
    WITH CHECK (public.profile_gif_object_allowed(bucket_id, name, metadata));

DROP POLICY IF EXISTS profile_gif_requires_active_plan_update ON storage.objects;
CREATE POLICY profile_gif_requires_active_plan_update
    ON storage.objects
    AS RESTRICTIVE
    FOR UPDATE
    TO anon, authenticated
    USING (public.profile_gif_object_allowed(bucket_id, name, metadata))
    WITH CHECK (public.profile_gif_object_allowed(bucket_id, name, metadata));
