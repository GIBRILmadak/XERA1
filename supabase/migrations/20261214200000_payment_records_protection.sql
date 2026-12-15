-- Preuves de paiement, retraits et avantages payants : protections côté base.
--
-- 1. Supprimer un compte n'efface plus les paiements, les soutiens ni les
--    retraits (preuves à garder 10 ans). Le lien vers le membre devient NULL et
--    son identité est recopiée dans la transaction avant l'effacement.
-- 2. Un membre ne peut plus créer ni modifier lui-même une demande de retrait :
--    seul le serveur le fait, après avoir contrôlé le solde.
-- 3. Un membre ne peut plus modifier son plan, son badge ou sa suspension en
--    écrivant directement dans sa fiche.
--
-- Peut être relancée sans risque. Les tables ou colonnes absentes sont ignorées.

BEGIN;

-- ---------------------------------------------------------------------
-- 1. Les paiements survivent à la suppression du compte
-- ---------------------------------------------------------------------

DO $$
DECLARE
    v_target RECORD;
    v_key RECORD;
BEGIN
    FOR v_target IN
        SELECT *
        FROM (VALUES
            ('transactions', 'from_user_id'),
            ('transactions', 'to_user_id'),
            ('subscriptions', 'user_id'),
            ('withdrawal_requests', 'creator_id'),
            ('video_payouts', 'creator_id'),
            ('payouts', 'user_id'),
            ('payouts', 'creator_id'),
            ('donations', 'donor_id'),
            ('donations', 'creator_id'),
            ('partner_affiliations', 'user_id'),
            ('partner_commissions', 'beneficiary_user_id'),
            ('partner_commissions', 'source_user_id'),
            ('subscription_discount_code_redemptions', 'user_id')
        ) AS t(table_name, column_name)
    LOOP
        FOR v_key IN
            SELECT c.conname,
                   c.conrelid::regclass AS table_ref,
                   c.confrelid::regclass AS parent_ref,
                   child.attname AS child_column,
                   parent.attname AS parent_column
            FROM pg_constraint c
            JOIN pg_attribute child
              ON child.attrelid = c.conrelid AND child.attnum = c.conkey[1]
            JOIN pg_attribute parent
              ON parent.attrelid = c.confrelid AND parent.attnum = c.confkey[1]
            WHERE c.contype = 'f'
              AND array_length(c.conkey, 1) = 1
              AND c.conrelid = to_regclass(format('public.%I', v_target.table_name))
              AND child.attname = v_target.column_name
              AND c.confrelid IN (to_regclass('public.users'), to_regclass('auth.users'))
              AND c.confdeltype <> 'n'
        LOOP
            EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', v_key.table_ref, v_key.conname);
            EXECUTE format('ALTER TABLE %s ALTER COLUMN %I DROP NOT NULL', v_key.table_ref, v_key.child_column);
            EXECUTE format(
                'ALTER TABLE %s ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES %s (%I) ON DELETE SET NULL',
                v_key.table_ref, v_key.conname, v_key.child_column, v_key.parent_ref, v_key.parent_column
            );
        END LOOP;
    END LOOP;
END
$$;

-- Les autres liens facultatifs vers un membre (auteur d'une annonce, d'un code
-- promo…) ne doivent pas non plus empêcher la suppression d'un compte.
DO $$
DECLARE
    v_key RECORD;
BEGIN
    FOR v_key IN
        SELECT c.conname,
               c.conrelid::regclass AS table_ref,
               c.confrelid::regclass AS parent_ref,
               child.attname AS child_column,
               child.attnotnull AS is_required,
               parent.attname AS parent_column
        FROM pg_constraint c
        JOIN pg_class rel ON rel.oid = c.conrelid
        JOIN pg_attribute child
          ON child.attrelid = c.conrelid AND child.attnum = c.conkey[1]
        JOIN pg_attribute parent
          ON parent.attrelid = c.confrelid AND parent.attnum = c.confkey[1]
        WHERE c.contype = 'f'
          AND array_length(c.conkey, 1) = 1
          AND rel.relnamespace = 'public'::regnamespace
          AND c.conrelid <> to_regclass('public.users')
          AND c.confrelid IN (to_regclass('public.users'), to_regclass('auth.users'))
          AND c.confdeltype IN ('a', 'r')
    LOOP
        IF v_key.is_required THEN
            RAISE NOTICE 'À vérifier : % (%) peut empêcher la suppression d''un compte.', v_key.table_ref, v_key.child_column;
            CONTINUE;
        END IF;
        EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', v_key.table_ref, v_key.conname);
        EXECUTE format(
            'ALTER TABLE %s ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES %s (%I) ON DELETE SET NULL',
            v_key.table_ref, v_key.conname, v_key.child_column, v_key.parent_ref, v_key.parent_column
        );
    END LOOP;
END
$$;

-- Avant l'effacement d'un membre, son nom et son e-mail sont recopiés dans ses
-- transactions : sans cela, la pièce comptable n'aurait plus de titulaire.
CREATE OR REPLACE FUNCTION public.keep_payment_identity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_email TEXT;
    v_identity JSONB;
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM public.transactions t
        WHERE t.from_user_id = OLD.id OR t.to_user_id = OLD.id
    ) THEN
        RETURN OLD;
    END IF;

    SELECT u.email INTO v_email FROM auth.users u WHERE u.id = OLD.id;
    v_identity := jsonb_strip_nulls(jsonb_build_object(
        'id', OLD.id,
        'name', OLD.name,
        'email', v_email,
        'account_deleted_at', now()
    ));

    UPDATE public.transactions
    SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('deleted_payer', v_identity)
    WHERE from_user_id = OLD.id;

    UPDATE public.transactions
    SET metadata = COALESCE(metadata, '{}'::jsonb) || jsonb_build_object('deleted_beneficiary', v_identity)
    WHERE to_user_id = OLD.id;

    RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION public.keep_payment_identity() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
    IF to_regclass('public.transactions') IS NOT NULL THEN
        DROP TRIGGER IF EXISTS keep_payment_identity ON public.users;
        CREATE TRIGGER keep_payment_identity
            BEFORE DELETE ON public.users
            FOR EACH ROW EXECUTE FUNCTION public.keep_payment_identity();
    END IF;
END
$$;

-- ---------------------------------------------------------------------
-- 2. Retraits et compte Mobile Money : écriture réservée au serveur
-- ---------------------------------------------------------------------

DO $$
DECLARE
    v_table TEXT;
    v_check RECORD;
BEGIN
    FOREACH v_table IN ARRAY ARRAY['withdrawal_requests', 'creator_payout_settings'] LOOP
        IF to_regclass(format('public.%I', v_table)) IS NULL THEN
            CONTINUE;
        END IF;

        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_table);
        EXECUTE format('REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.%I FROM anon, authenticated', v_table);
        EXECUTE format('REVOKE SELECT ON public.%I FROM anon', v_table);

        -- Ancienne liste de cinq opérateurs : elle refusait les opérateurs que
        -- l'application propose aujourd'hui (VODACOM_MPESA_COD, MTN_MOMO_CMR…).
        FOR v_check IN
            SELECT c.conname
            FROM pg_constraint c
            WHERE c.conrelid = format('public.%I', v_table)::regclass
              AND c.contype = 'c'
              AND pg_get_constraintdef(c.oid) ILIKE '%provider%airtel_money%'
              AND pg_get_constraintdef(c.oid) NOT ILIKE '%VODACOM_MPESA_COD%'
        LOOP
            EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', v_table, v_check.conname);
            EXECUTE format(
                'ALTER TABLE public.%I ADD CONSTRAINT %I CHECK (char_length(btrim(provider)) BETWEEN 2 AND 60)',
                v_table, v_check.conname
            );
        END LOOP;
    END LOOP;

    IF to_regclass('public.withdrawal_requests') IS NOT NULL THEN
        DROP POLICY IF EXISTS "Users can create own withdrawal requests" ON public.withdrawal_requests;
        DROP POLICY IF EXISTS "Users can update own pending withdrawal requests" ON public.withdrawal_requests;
    END IF;
    IF to_regclass('public.creator_payout_settings') IS NOT NULL THEN
        DROP POLICY IF EXISTS "Users can manage own payout settings" ON public.creator_payout_settings;
    END IF;
END
$$;

-- ---------------------------------------------------------------------
-- 3. Fiche membre : plan, badge et suspension ne se modifient pas soi-même
-- ---------------------------------------------------------------------

ALTER TABLE public.users
    ADD COLUMN IF NOT EXISTS banned_until TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS banned_reason TEXT,
    ADD COLUMN IF NOT EXISTS banned_by UUID,
    ADD COLUMN IF NOT EXISTS banned_at TIMESTAMPTZ;

-- SECURITY INVOKER (par défaut) volontaire : current_user vaut « authenticated »
-- seulement quand l'application écrit directement. Le serveur (service_role) et
-- les fonctions SECURITY DEFINER ne sont donc pas concernés.
CREATE OR REPLACE FUNCTION public.guard_member_protected_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
    -- Valeur posée quand un nouveau membre tente de s'attribuer un avantage.
    v_neutral CONSTANT JSONB := '{
        "plan": "free", "plan_status": "inactive", "plan_ends_at": null,
        "subscription_grace_until": null, "is_monetized": false, "badge": null,
        "role": "normal", "is_pro": false, "subscription_tier": "normal",
        "subscription_status": "inactive", "subscription_ends_at": null,
        "banned_until": null, "banned_reason": null, "banned_by": null, "banned_at": null
    }'::jsonb;
    -- Valeurs sans avantage : on ne touche pas aux valeurs par défaut de la table.
    v_harmless CONSTANT TEXT[] := ARRAY['free', 'inactive', 'normal', 'user', 'false', ''];
    v_new JSONB;
    v_old JSONB;
    v_patch JSONB := '{}'::jsonb;
    v_column TEXT;
BEGIN
    IF current_user NOT IN ('anon', 'authenticated') OR public.rize_is_super_admin() THEN
        RETURN NEW;
    END IF;

    v_new := to_jsonb(NEW);
    IF TG_OP = 'UPDATE' THEN
        v_old := to_jsonb(OLD);
    END IF;

    FOR v_column IN SELECT jsonb_object_keys(v_neutral) LOOP
        CONTINUE WHEN NOT v_new ? v_column;
        IF TG_OP = 'UPDATE' THEN
            IF (v_new -> v_column) IS DISTINCT FROM (v_old -> v_column) THEN
                v_patch := v_patch || jsonb_build_object(v_column, v_old -> v_column);
            END IF;
        ELSIF NOT lower(COALESCE(v_new ->> v_column, '')) = ANY (v_harmless) THEN
            v_patch := v_patch || jsonb_build_object(v_column, v_neutral -> v_column);
        END IF;
    END LOOP;

    IF v_patch <> '{}'::jsonb THEN
        NEW := jsonb_populate_record(NEW, v_patch);
    END IF;
    RETURN NEW;
END;
$$;

-- Le nom commence par « a_ » : PostgreSQL lance les triggers par ordre
-- alphabétique, celui-ci doit passer avant ceux qui calculent is_monetized.
DROP TRIGGER IF EXISTS a_guard_member_protected_columns ON public.users;
CREATE TRIGGER a_guard_member_protected_columns
    BEFORE INSERT OR UPDATE ON public.users
    FOR EACH ROW EXECUTE FUNCTION public.guard_member_protected_columns();

COMMIT;
