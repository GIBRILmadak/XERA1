-- Repair legacy financial RPCs against the live production schema.
-- Also pin SECURITY DEFINER search paths so temporary objects cannot shadow tables.
BEGIN;

CREATE OR REPLACE FUNCTION public.sync_creator_wallet(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
    v_income numeric(10, 2) := 0;
    v_withdrawn numeric(10, 2) := 0;
    v_pending numeric(10, 2) := 0;
BEGIN
    SELECT coalesce(sum(t.amount_net_creator), 0) INTO v_income
    FROM public.transactions t
    WHERE t.to_user_id = p_user_id
      AND t.status = 'succeeded'
      AND t.type IN ('support', 'video_rpm');

    SELECT coalesce(sum(w.amount_usd), 0) INTO v_withdrawn
    FROM public.withdrawal_requests w
    WHERE w.creator_id = p_user_id AND w.status = 'paid';

    SELECT coalesce(sum(w.amount_usd), 0) INTO v_pending
    FROM public.withdrawal_requests w
    WHERE w.creator_id = p_user_id AND w.status IN ('pending', 'processing');

    INSERT INTO public.creator_wallets (
        user_id, available_balance, pending_withdrawals, updated_at
    ) VALUES (
        p_user_id, v_income - v_withdrawn - v_pending, v_pending, now()
    )
    ON CONFLICT (user_id) DO UPDATE SET
        available_balance = excluded.available_balance,
        pending_withdrawals = excluded.pending_withdrawals,
        updated_at = now();
END;
$function$;

CREATE OR REPLACE FUNCTION public.request_automatic_withdrawal(
    p_user_id uuid,
    p_amount numeric
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
    v_wallet public.creator_wallets%ROWTYPE;
    v_payout_settings public.creator_payout_settings%ROWTYPE;
    v_withdrawal_request public.withdrawal_requests%ROWTYPE;
    v_min_withdrawal_amount numeric := 5.00;
BEGIN
    IF p_user_id IS NULL OR p_amount IS NULL OR p_amount < v_min_withdrawal_amount THEN
        RAISE EXCEPTION 'Le montant minimum de retrait est de % USD.',
            v_min_withdrawal_amount;
    END IF;

    -- Serialize this user's balance refresh and debit across concurrent requests.
    PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 814732));
    PERFORM public.sync_creator_wallet(p_user_id);

    SELECT w.* INTO v_wallet
    FROM public.creator_wallets w
    WHERE w.user_id = p_user_id
    FOR UPDATE;

    SELECT s.* INTO v_payout_settings
    FROM public.creator_payout_settings s
    WHERE s.user_id = p_user_id
    FOR UPDATE;

    IF v_payout_settings IS NULL OR v_payout_settings.status <> 'active' THEN
        RAISE EXCEPTION 'Paramètres de paiement non configurés ou inactifs.';
    END IF;

    IF coalesce(v_wallet.available_balance, 0) < p_amount THEN
        RAISE EXCEPTION 'Solde insuffisant (% USD disponible).',
            coalesce(v_wallet.available_balance, 0);
    END IF;

    UPDATE public.creator_wallets
    SET available_balance = coalesce(available_balance, 0) - p_amount,
        pending_withdrawals = coalesce(pending_withdrawals, 0) + p_amount,
        updated_at = now()
    WHERE user_id = p_user_id;

    INSERT INTO public.withdrawal_requests (
        creator_id, payout_setting_id, amount_usd, requested_amount,
        requested_currency, channel, provider, wallet_number, account_name,
        provider_country, note, status
    ) VALUES (
        p_user_id, v_payout_settings.id, p_amount, p_amount, 'USD',
        v_payout_settings.channel, v_payout_settings.provider,
        v_payout_settings.wallet_number, v_payout_settings.account_name,
        v_payout_settings.country_code, 'Retrait automatique initié', 'processing'
    ) RETURNING * INTO v_withdrawal_request;

    RETURN json_build_object(
        'withdrawal_id', v_withdrawal_request.id,
        'amount', v_withdrawal_request.amount_usd,
        'wallet_number', v_payout_settings.wallet_number,
        'provider', v_payout_settings.provider
    );
END;
$function$;

CREATE OR REPLACE FUNCTION public.redeem_subscription_discount_code(
    p_code text,
    p_user_id uuid
)
RETURNS TABLE(plan text, benefit_expires_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
    code_row public.subscription_discount_codes%ROWTYPE;
    v_benefit_expires_at timestamptz;
BEGIN
    IF p_user_id IS NULL OR nullif(trim(p_code), '') IS NULL THEN
        RAISE EXCEPTION 'INVALID_DISCOUNT_CODE';
    END IF;

    SELECT c.* INTO code_row
    FROM public.subscription_discount_codes c
    WHERE c.code = upper(trim(p_code))
      AND c.active = true
      AND c.valid_from <= now()
      AND (c.valid_until IS NULL OR c.valid_until >= now())
      AND (c.max_uses IS NULL OR c.uses_count < c.max_uses)
    FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'INVALID_DISCOUNT_CODE';
    END IF;

    v_benefit_expires_at := now() + make_interval(
        days => code_row.benefit_duration_days
    );

    BEGIN
        INSERT INTO public.subscription_discount_code_redemptions (
            discount_code_id, user_id, plan, benefit_expires_at
        ) VALUES (
            code_row.id, p_user_id, code_row.plan, v_benefit_expires_at
        );
    EXCEPTION WHEN unique_violation THEN
        RAISE EXCEPTION 'DISCOUNT_CODE_ALREADY_USED';
    END;

    UPDATE public.subscription_discount_codes c
    SET uses_count = c.uses_count + 1,
        updated_at = now()
    WHERE c.id = code_row.id;

    RETURN QUERY SELECT code_row.plan, v_benefit_expires_at;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.sync_creator_wallet(uuid)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_creator_wallet(uuid) TO service_role;
REVOKE EXECUTE ON FUNCTION public.request_automatic_withdrawal(uuid, numeric)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_automatic_withdrawal(uuid, numeric)
    TO service_role;
REVOKE EXECUTE ON FUNCTION public.redeem_subscription_discount_code(text, uuid)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.redeem_subscription_discount_code(text, uuid)
    TO service_role;

COMMIT;
