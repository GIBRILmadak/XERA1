-- Support manual renewals, scheduled downgrades, payment-pending grace, and
-- idempotent subscription reminder notifications.

ALTER TABLE public.subscriptions
    ADD COLUMN IF NOT EXISTS billing_cycle text NOT NULL DEFAULT 'monthly';

ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS subscription_grace_until timestamptz,
    ADD COLUMN IF NOT EXISTS scheduled_plan text,
    ADD COLUMN IF NOT EXISTS scheduled_plan_billing_cycle text,
    ADD COLUMN IF NOT EXISTS scheduled_plan_at timestamptz;

ALTER TABLE public.notifications
    ADD COLUMN IF NOT EXISTS dedupe_key text;

CREATE UNIQUE INDEX IF NOT EXISTS notifications_user_dedupe_key_uidx
    ON public.notifications (user_id, dedupe_key)
    WHERE dedupe_key IS NOT NULL;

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
            NEW.scheduled_plan_at IS NOT NULL
        ) THEN
            RAISE EXCEPTION 'Subscription lifecycle fields are server-managed.';
        ELSIF TG_OP = 'UPDATE' AND (
            NEW.subscription_grace_until IS DISTINCT FROM OLD.subscription_grace_until OR
            NEW.scheduled_plan IS DISTINCT FROM OLD.scheduled_plan OR
            NEW.scheduled_plan_billing_cycle IS DISTINCT FROM OLD.scheduled_plan_billing_cycle OR
            NEW.scheduled_plan_at IS DISTINCT FROM OLD.scheduled_plan_at
        ) THEN
            RAISE EXCEPTION 'Subscription lifecycle fields are server-managed.';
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
