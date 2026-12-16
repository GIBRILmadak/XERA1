'use strict';

/**
 * server/payment/orchestrator.js
 *
 * Orchestrateur de paiement XERA (MaishaPay Mobile Money).
 * Branche : feat/maishapay-provider
 *
 * RÈGLES CRITIQUES :
 *  - uncertain:true => NE JAMAIS marquer la transaction failed et NE JAMAIS
 *    rappeler initiatePayment avec la même référence : seulement checkStatus.
 *  - Les clés, tokens et numéros de téléphone complets ne sont JAMAIS loggés.
 *  - Seul le suffixe (3 derniers chiffres) du numéro est conservé en base (phone_last3).
 *  - canApply guard : deux appelants simultanés (webhook + polling) ne jouent les effets qu'une fois.
 *  - effects_applied_at est posé APRÈS un appel réussi, jamais avant.
 */

const crypto = require('crypto');
const maishapayDefault = require('./providers/maishapay');

/**
 * Finalise une transaction de manière atomique via la procédure claim_transaction_result.
 * Si le statut est 'succeeded' et que canApply est vrai, applique les effets métier.
 *
 * canApply = claimed || (!tx.effects_applied_at && confirmedAgeMs > 120000)
 * → Protège contre les doubles appels simultanés (webhook + polling).
 *
 * @param {object} params
 * @param {string} params.transactionId
 * @param {'succeeded'|'failed'} params.status
 * @param {string} [params.providerTxId]
 * @param {string} [params.reason]
 * @param {object} [params.deps]
 * @returns {Promise<{ claimed: boolean, status: string, effectsApplied: boolean, transaction: object }>}
 */
async function finalizePayment({
  transactionId,
  status,
  providerTxId = null,
  reason = null,
  deps = {},
}) {
  if (!['succeeded', 'failed'].includes(status)) {
    throw new Error(`[Orchestrator] finalizePayment: statut invalide (${status}). 'succeeded' ou 'failed' attendu.`);
  }

  const supabase = deps.supabase;
  if (!supabase) {
    throw new Error('[Orchestrator] finalizePayment: client supabase obligatoire.');
  }

  // 1. Réclamation atomique en base via claim_transaction_result
  const { data: claimData, error: claimError } = await supabase.rpc('claim_transaction_result', {
    p_transaction_id: transactionId,
    p_new_status: status,
    p_provider_tx: providerTxId || null,
  });

  if (claimError) {
    deps.logger?.error?.(`[Orchestrator] claim_transaction_result error: ${claimError.message}`);
    throw claimError;
  }

  const row = Array.isArray(claimData) ? claimData[0] : claimData;
  const claimed = Boolean(row?.claimed);
  const tx = row?.transaction || null;

  if (!tx) {
    throw new Error(`[Orchestrator] Transaction ${transactionId} introuvable après réclamation.`);
  }

  let effectsApplied = false;

  // 2. Application des effets métier si le statut est 'succeeded'
  if (status === 'succeeded') {
    const confirmedAgeMs = tx.confirmed_at
      ? Date.now() - new Date(tx.confirmed_at).getTime()
      : 0;

    // canApply : claimed atomiquement OU effets pas encore appliqués ET confirmation ancienne (>2 min)
    const canApply = claimed || (!tx.effects_applied_at && confirmedAgeMs > 120000);

    if (canApply && !tx.effects_applied_at) {
      const nowIso = new Date().toISOString();

      if (tx.metadata?.purpose) {
        // Achat unique (preuve mise en avant, abonnement offert) : pas un abonnement du payeur.
        if (typeof deps.deliverExtra !== 'function') {
          throw new Error('[Orchestrator] finalizePayment: deps.deliverExtra doit être une fonction.');
        }
        await deps.deliverExtra(tx);

      } else if (tx.type === 'subscription') {
        // Pour un abonnement, le bénéficiaire est to_user_id (avec repli sur from_user_id)
        const subscriberId = tx.to_user_id || tx.from_user_id;
        if (!subscriberId) {
          throw new Error(`[Orchestrator] finalizePayment: aucun utilisateur trouvé pour l'abonnement ${tx.id}.`);
        }
        if (typeof deps.activateSubscription !== 'function') {
          throw new Error('[Orchestrator] finalizePayment: deps.activateSubscription doit être une fonction.');
        }

        await deps.activateSubscription({
          pendingTransactionId: tx.id,
          userId: subscriberId,
          plan: tx.metadata?.plan,
          billingCycle: tx.metadata?.billing_cycle,
          currency: tx.currency,
          amount: tx.amount_gross,
          transactionRefId: tx.metadata?.checkout_ref_id,
          operatorRefId: providerTxId || tx.provider_transaction_id,
          alreadyClaimed: claimed,
          confirmationSource: 'maishapay',
        });

      } else if (tx.type === 'support') {
        if (typeof deps.confirmSupportPayment !== 'function') {
          throw new Error('[Orchestrator] finalizePayment: deps.confirmSupportPayment doit être une fonction.');
        }

        await deps.confirmSupportPayment({
          pendingTransactionId: tx.id,
          fromUserId: tx.from_user_id,
          toUserId: tx.to_user_id,
          amountUsd: tx.amount_gross,
          checkoutCurrency: tx.metadata?.checkout_currency || tx.currency,
          checkoutAmount: tx.metadata?.checkout_amount || tx.amount_gross,
          description: tx.description,
          transactionRefId: tx.metadata?.checkout_ref_id,
          operatorRefId: providerTxId || tx.provider_transaction_id,
          alreadyClaimed: claimed,
          confirmationSource: 'maishapay',
        });
      }

      // Marquer effects_applied_at APRÈS l'appel réussi, de manière idempotente
      await supabase
        .from('transactions')
        .update({
          effects_applied_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', tx.id)
        .is('effects_applied_at', null);

      effectsApplied = true;
    }
  } else if (status === 'failed') {
    if (tx.type === 'subscription' && typeof deps.clearSubscriptionPaymentGrace === 'function') {
      try {
        await deps.clearSubscriptionPaymentGrace({
          userId: tx.to_user_id || tx.from_user_id,
          transactionId: tx.id,
          graceUntil: tx.metadata?.subscription_quote?.graceUntil || null,
        });
      } catch (graceError) {
        deps.logger?.warn?.(`[Orchestrator] Subscription grace cleanup failed: ${graceError.message}`);
      }
    }
    if (claimed && reason) {
      const { data: latestRow } = await supabase
        .from('transactions')
        .select('metadata')
        .eq('id', tx.id)
        .maybeSingle();

      const currentMetadata = (latestRow?.metadata && typeof latestRow.metadata === 'object')
        ? latestRow.metadata
        : (tx.metadata && typeof tx.metadata === 'object' ? tx.metadata : {});

      await supabase
        .from('transactions')
        .update({
          metadata: {
            ...currentMetadata,
            failure_reason: reason,
            failed_at: new Date().toISOString(),
          },
        })
        .eq('id', tx.id);
    }
  }

  return {
    claimed,
    status,
    effectsApplied,
    transaction: tx,
  };
}

/**
 * Vérifie atomiquement l'éligibilité au rate-limiting (touch_status_check),
 * puis interroge MaishaPay (checkStatus) et finalise la transaction si un résultat définitif est obtenu.
 *
 * ORDRE CORRIGÉ :
 *  1. Charge la transaction (SELECT)
 *  2. Vérifie payment_provider et type (retourne not_maishapay si incompatible)
 *  3. Vérifie statuts terminaux
 *  4. touch_status_check (rate-limit)
 *  5. checkStatus + finalizePayment
 *
 * @param {object} params
 * @param {string} params.transactionId
 * @param {number} [params.minIntervalSeconds=10]
 * @param {object} [params.deps]
 * @returns {Promise<object>}
 */
async function touchThenFinalize({
  transactionId,
  minIntervalSeconds = 10,
  deps = {},
}) {
  if (!transactionId) {
    throw new Error('[Orchestrator] touchThenFinalize: transactionId obligatoire.');
  }

  const supabase = deps.supabase;
  const maishapay = deps.maishapay || maishapayDefault;

  // 1. Charger la transaction AVANT le touch_status_check
  const { data: tx, error: txError } = await supabase
    .from('transactions')
    .select('*')
    .eq('id', transactionId)
    .maybeSingle();

  if (txError || !tx) {
    return {
      checked: false,
      error: 'Transaction introuvable',
      transactionId,
    };
  }

  // 2. Vérifier que c'est bien une transaction MaishaPay valide
  const isMaishaPay = tx.metadata?.payment_provider === 'maishapay';
  const isValidType = ['subscription', 'support'].includes(tx.type);
  if (!isMaishaPay || !isValidType) {
    return {
      checked: false,
      skipped: true,
      reason: 'not_maishapay',
      transactionId,
    };
  }

  // 3. Statuts terminaux non modifiables
  if (['refunded', 'canceled'].includes(tx.status)) {
    return {
      checked: false,
      skipped: true,
      status: tx.status,
      reason: 'terminal_status',
      transaction: tx,
    };
  }

  // Si déjà 'succeeded' : s'assurer que les effets sont appliqués si manquants
  if (tx.status === 'succeeded') {
    if (!tx.effects_applied_at) {
      await finalizePayment({
        transactionId: tx.id,
        status: 'succeeded',
        providerTxId: tx.provider_transaction_id,
        deps,
      });
    }
    return {
      checked: false,
      skipped: true,
      status: 'succeeded',
      reason: 'already_succeeded',
      transaction: tx,
    };
  }

  // 4. Rate-limiting côté base via touch_status_check (APRÈS vérification du type)
  if (minIntervalSeconds > 0) {
    const { data: allowed, error: touchError } = await supabase.rpc('touch_status_check', {
      p_transaction_id: transactionId,
      p_min_interval_seconds: minIntervalSeconds,
    });

    if (touchError) {
      deps.logger?.warn?.(`[Orchestrator] touch_status_check warning: ${touchError.message}`);
    } else if (allowed === false) {
      return {
        checked: false,
        skipped: true,
        reason: 'rate_limited',
        transactionId,
      };
    }
  }

  // 5. Interroger MaishaPay
  const reference = maishapay.buildReference(transactionId);
  let checkResult;
  try {
    checkResult = await maishapay.checkStatus(reference);
  } catch (checkErr) {
    deps.logger?.warn?.(`[Orchestrator] checkStatus error pour ${reference}: ${checkErr.message}`);
    return {
      checked: true,
      status: tx.status,
      error: checkErr.message,
    };
  }

  // 6. Traiter le statut retourné
  if (checkResult.status === 'succeeded') {
    const finalized = await finalizePayment({
      transactionId,
      status: 'succeeded',
      providerTxId: checkResult.providerTransactionId || null,
      deps,
    });
    return {
      checked: true,
      status: 'succeeded',
      finalized,
      checkResult,
    };
  }

  if (checkResult.status === 'failed') {
    const finalized = await finalizePayment({
      transactionId,
      status: 'failed',
      providerTxId: checkResult.providerTransactionId || null,
      reason: 'Paiement non confirmé ou rejeté par MaishaPay',
      deps,
    });
    return {
      checked: true,
      status: 'failed',
      finalized,
      checkResult,
    };
  }

  return {
    checked: true,
    status: 'pending',
    checkResult,
  };
}

/**
 * Démarre un paiement Mobile Money avec MaishaPay :
 *  - Valide téléphone, opérateur, devise (CDF/USD uniquement)
 *  - Anti double-clic 90s
 *  - Rate-limit : 5 initiations/user/10min + 3/numéro/10min
 *  - Crée la transaction pending en base
 *  - Stocke phone_hash (HMAC-SHA256) + phone_last3 uniquement
 *  - Appelle initiatePayment
 *  - Traite les réponses (ok, uncertain, rejection explicite)
 *
 * @param {object} params
 * @param {string} params.userId
 * @param {'subscription'|'support'} params.type
 * @param {object} params.details
 * @param {object} [params.deps]
 * @returns {Promise<object>}
 */
async function startPayment({
  userId,
  type,
  details = {},
  deps = {},
}) {
  const maishapay = deps.maishapay || maishapayDefault;
  const supabase = deps.supabase;

  if (!supabase) {
    throw new Error('[Orchestrator] startPayment: client supabase obligatoire.');
  }
  if (!['subscription', 'support', 'extra'].includes(type)) {
    return {
      ok: false,
      uncertain: false,
      code: 'INVALID_TYPE',
      message: 'Type de paiement invalide (subscription ou support requis).',
    };
  }

  const method = String(details.method || 'mobile_money').trim().toLowerCase() === 'card'
    ? 'card'
    : 'mobile_money';
  const isCard = method === 'card';

  let normalizedPhone = null;
  let providerCode = null;
  let cardBrand = null;
  let customerInfo = null;

  if (isCard) {
    const mapCardBrandFn = maishapay.mapCardBrand || maishapayDefault.mapCardBrand;
    cardBrand = mapCardBrandFn(details.card_brand || details.provider || 'VISA');
    if (!cardBrand) {
      return {
        ok: false,
        uncertain: false,
        code: 'UNSUPPORTED_PROVIDER',
        message: 'Réseau de carte non supporté. Réseaux acceptés : Visa, Mastercard.',
      };
    }

    const email = String(
      details.customer_email || details.email || details.authUser?.email || ''
    ).trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return {
        ok: false,
        uncertain: false,
        code: 'INVALID_EMAIL',
        message: 'Adresse e-mail valide requise pour le paiement par carte bancaire.',
      };
    }

    const fullName = String(
      details.customer_name ||
      details.sender_name ||
      details.authUser?.user_metadata?.full_name ||
      details.authUser?.user_metadata?.name ||
      email.split('@')[0] ||
      'Client XERA1'
    ).trim();
    const parts = fullName.split(/\s+/).filter(Boolean);
    const rawCardPhone = String(
      details.phone || details.customer_phone || details.authUser?.phone || ''
    ).replace(/[\s\-().]/g, '').trim();
    const normalizePhoneFn = maishapay.normalizePhone || maishapayDefault.normalizePhone;
    const drcNormalized = normalizePhoneFn(rawCardPhone);
    const intlPhone = /^\+[1-9]\d{7,14}$/.test(rawCardPhone) && !/0{7,}$/.test(rawCardPhone)
      ? rawCardPhone
      : null;
    normalizedPhone = drcNormalized || intlPhone;
    if (!normalizedPhone) {
      return {
        ok: false,
        uncertain: false,
        code: 'INVALID_PHONE',
        message: 'Numéro de téléphone valide requis (ex: +243 974 000 123) pour la vérification 3D Secure.',
      };
    }
    customerInfo = {
      email,
      fullName,
      firstName: parts[0] || 'Client',
      lastName: parts.length > 1 ? parts.slice(1).join(' ') : 'XERA1',
      phone: normalizedPhone,
    };
  } else {
    // 1. Validation du téléphone (Mobile Money)
    normalizedPhone = maishapay.normalizePhone(details.phone);
    if (!normalizedPhone) {
      return {
        ok: false,
        uncertain: false,
        code: 'INVALID_PHONE',
        message: 'Numéro de téléphone invalide. Seuls les numéros RDC (+243...) sont supportés.',
      };
    }

    // 2. Validation de l'opérateur (Mobile Money)
    providerCode = maishapay.mapProvider(details.provider);
    if (!providerCode) {
      return {
        ok: false,
        uncertain: false,
        code: 'UNSUPPORTED_PROVIDER',
        message: 'Opérateur Mobile Money non supporté. Opérateurs acceptés : Airtel Money, Orange Money, M-Pesa.',
      };
    }
  }

  // 3. Validation de la devise (CDF ou USD pour Mobile Money, USD ou EUR pour carte)
  const defaultCurrency = isCard ? 'USD' : 'CDF';
  const requestedCurrency = String(details.currency || defaultCurrency).toUpperCase();
  const allowedCurrencies = isCard ? ['USD', 'EUR', 'CDF'] : ['CDF', 'USD'];
  if (!allowedCurrencies.includes(requestedCurrency)) {
    return {
      ok: false,
      uncertain: false,
      code: 'INVALID_CURRENCY',
      message: isCard
        ? 'Devise non supportée pour la carte. Utilisez USD, EUR ou CDF.'
        : 'Devise non supportée. Utilisez CDF ou USD.',
    };
  }

  // HMAC-SHA256 du numéro normalisé pour le rate-limiting par numéro (Mobile Money)
  const webhookSecret = deps.webhookToken || process.env.MAISHAPAY_WEBHOOK_TOKEN || 'xera_phone_hash_salt';
  const phoneHash = isCard
    ? null
    : crypto.createHmac('sha256', webhookSecret).update(normalizedPhone).digest('hex');

  const nowMs = Date.now();
  const antiDoubleClickCutoff = new Date(nowMs - 90 * 1000).toISOString();
  const tenMinAgo = new Date(nowMs - 10 * 60 * 1000).toISOString();

  // 4. Contrôles en base AVANT de créer la transaction
  // a) Anti double-clic (90s)
  if (type === 'subscription') {
    const plan = String(details.plan || '').toLowerCase();
    const billingCycle = String(details.billing_cycle || 'monthly').toLowerCase() === 'annual' ? 'annual' : 'monthly';
    let subDedupQuery = supabase
      .from('transactions')
      .select('id, metadata, created_at, status, currency')
      .eq('status', 'pending')
      .eq('to_user_id', userId)
      .eq('type', 'subscription')
      .eq('currency', requestedCurrency)
      .eq('metadata->>payment_provider', 'maishapay')
      .eq('metadata->>plan', plan)
      .eq('metadata->>billing_cycle', billingCycle);

    const requestedDiscountCode = String(details.discount_code || '').trim().toUpperCase().replace(/\s+/g, '');
    subDedupQuery = requestedDiscountCode
      ? subDedupQuery.eq('metadata->>discount_code', requestedDiscountCode)
      : subDedupQuery.is('metadata->>discount_code', null);

    subDedupQuery = isCard
      ? subDedupQuery.eq('metadata->>method', 'card')
      : subDedupQuery.eq('metadata->>phone_hash', phoneHash);

    const { data: recentPendingSub } = await subDedupQuery
      .gte('created_at', antiDoubleClickCutoff)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (recentPendingSub && (!isCard || recentPendingSub.metadata?.payment_page)) {
      const reference = maishapay.buildReference(recentPendingSub.id);
      return {
        ok: true,
        deduplicated: true,
        method,
        transactionId: recentPendingSub.id,
        reference,
        providerTransactionId: recentPendingSub.metadata?.provider_transaction_id || null,
        paymentPage: recentPendingSub.metadata?.payment_page || null,
        graceUntil: recentPendingSub.metadata?.subscription_quote?.graceUntil || null,
        message: isCard
          ? 'Session de paiement par carte déjà prête. Redirection…'
          : (recentPendingSub.metadata?.plan === plan
            ? 'Votre demande de paiement est toujours en cours. Vérifiez votre téléphone ou patientez pendant sa confirmation.'
            : 'Un autre paiement d’abonnement est déjà en cours. Patientez jusqu’à sa confirmation avant de choisir un autre plan.'),
      };
    }
  } else if (type === 'extra') {
    let extraDedupQuery = supabase
      .from('transactions')
      .select('id, metadata, created_at, status')
      .eq('status', 'pending')
      .eq('from_user_id', userId)
      .eq('type', 'subscription')
      .eq('currency', requestedCurrency)
      .eq('metadata->>payment_provider', 'maishapay')
      .eq('metadata->>purpose', String(details.extra || ''))
      .eq('metadata->>purpose_target', String(details.content_id || details.to_user_id || ''));
    if (details.extra === 'gift') extraDedupQuery = extraDedupQuery.eq('metadata->>gift_plan', String(details.plan || '').toLowerCase());
    extraDedupQuery = isCard
      ? extraDedupQuery.eq('metadata->>method', 'card')
      : extraDedupQuery.eq('metadata->>phone_hash', phoneHash);
    const { data: recentPendingExtra } = await extraDedupQuery
      .gte('created_at', antiDoubleClickCutoff)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (recentPendingExtra && (!isCard || recentPendingExtra.metadata?.payment_page)) {
      return {
        ok: true,
        deduplicated: true,
        method,
        transactionId: recentPendingExtra.id,
        reference: maishapay.buildReference(recentPendingExtra.id),
        providerTransactionId: recentPendingExtra.metadata?.provider_transaction_id || null,
        paymentPage: recentPendingExtra.metadata?.payment_page || null,
        message: isCard
          ? 'Session de paiement par carte déjà prête. Redirection…'
          : 'Demande de paiement déjà envoyée. Veuillez valider le message PIN sur votre téléphone.',
      };
    }
  } else if (type === 'support') {
    const toUserId = details.to_user_id;
    const amountUsd = Number(details.amount_usd);
    if (toUserId && Number.isFinite(amountUsd)) {
      let supDedupQuery = supabase
        .from('transactions')
        .select('id, metadata, created_at, status, amount_gross')
        .eq('status', 'pending')
        .eq('from_user_id', userId)
        .eq('to_user_id', toUserId)
        .eq('type', 'support')
        .eq('amount_gross', amountUsd)
        .eq('metadata->>payment_provider', 'maishapay');

      supDedupQuery = isCard
        ? supDedupQuery.eq('metadata->>method', 'card')
        : supDedupQuery.eq('metadata->>phone_hash', phoneHash);

      const { data: recentPendingSupport } = await supDedupQuery
        .gte('created_at', antiDoubleClickCutoff)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (recentPendingSupport && (!isCard || recentPendingSupport.metadata?.payment_page)) {
        const reference = maishapay.buildReference(recentPendingSupport.id);
        return {
          ok: true,
          deduplicated: true,
          method,
          transactionId: recentPendingSupport.id,
          reference,
          providerTransactionId: recentPendingSupport.metadata?.provider_transaction_id || null,
          paymentPage: recentPendingSupport.metadata?.payment_page || null,
          message: isCard
            ? 'Session de paiement par carte déjà prête. Redirection…'
            : 'Demande de paiement déjà envoyée. Veuillez valider le message PIN sur votre téléphone.',
        };
      }
    }
  }

  // b) Maximum 5 initiations par utilisateur sur 10 minutes (support + subscription confondus)
  const { count: supportUserCount } = await supabase
    .from('transactions')
    .select('id', { count: 'exact', head: true })
    .eq('type', 'support')
    .eq('from_user_id', userId)
    .eq('metadata->>payment_provider', 'maishapay')
    .gte('created_at', tenMinAgo);

  const { count: subUserCount } = await supabase
    .from('transactions')
    .select('id', { count: 'exact', head: true })
    .eq('type', 'subscription')
    .eq('to_user_id', userId)
    .eq('metadata->>payment_provider', 'maishapay')
    .gte('created_at', tenMinAgo);

  const totalUserAttempts = (supportUserCount || 0) + (subUserCount || 0);
  if (totalUserAttempts >= 5) {
    return {
      ok: false,
      uncertain: false,
      code: 'TOO_MANY_ATTEMPTS',
      message: 'Trop de tentatives de paiement. Veuillez patienter avant de réessayer.',
    };
  }

  // c) Maximum 3 initiations par numéro sur 10 minutes (Mobile Money uniquement)
  if (!isCard && phoneHash) {
    const { count: phoneAttempts } = await supabase
      .from('transactions')
      .select('id', { count: 'exact', head: true })
      .eq('metadata->>payment_provider', 'maishapay')
      .eq('metadata->>phone_hash', phoneHash)
      .gte('created_at', tenMinAgo);

    if ((phoneAttempts || 0) >= 3) {
      return {
        ok: false,
        uncertain: false,
        code: 'TOO_MANY_ATTEMPTS',
        message: 'Trop de tentatives avec ce numéro de téléphone. Veuillez patienter avant de réessayer.',
      };
    }
  }

  let checkoutAmount = null;
  let checkoutCurrency = requestedCurrency;
  let pendingTx = null;
  let subscriptionQuote = null;

  // 5. Validation métier selon le type et création de la transaction pending
  if (type === 'subscription') {
    const plan = String(details.plan || '').toLowerCase();
    const billingCycle = String(details.billing_cycle || 'monthly').toLowerCase() === 'annual' ? 'annual' : 'monthly';

    if (typeof deps.quoteSubscriptionPayment === 'function') {
      subscriptionQuote = await deps.quoteSubscriptionPayment({
        userId,
        plan,
        billingCycle,
        currency: checkoutCurrency,
        discountCode: details.discount_code,
      });
      if (!subscriptionQuote || subscriptionQuote.ok === false) {
        return {
          ok: false,
          uncertain: false,
          code: subscriptionQuote?.code || 'INVALID_PLAN',
          message: subscriptionQuote?.message || 'Impossible de calculer le montant de l’abonnement.',
        };
      }
      if (subscriptionQuote.action === 'scheduled_downgrade') {
        return {
          ok: false,
          uncertain: false,
          code: 'SCHEDULE_CHANGE_REQUIRED',
          message: 'Un déclassement se programme depuis la gestion de votre abonnement.',
        };
      }
      checkoutAmount = Number(subscriptionQuote.amount);
    } else {
      if (String(details.discount_code || '').trim()) {
        return {
          ok: false,
          uncertain: false,
          code: 'PROMO_VALIDATION_UNAVAILABLE',
          message: 'Le code partenaire ne peut pas être vérifié pour le moment. Aucun paiement n’a été lancé.',
        };
      }
      if (typeof deps.computeSubscriptionAmount !== 'function') {
        throw new Error('[Orchestrator] computeSubscriptionAmount non fourni.');
      }
      checkoutAmount = await deps.computeSubscriptionAmount(plan, billingCycle, checkoutCurrency);
      subscriptionQuote = {
        action: 'new',
        amount: checkoutAmount,
        currency: checkoutCurrency,
      };
    }
    if (!checkoutAmount) {
      return {
        ok: false,
        uncertain: false,
        code: 'INVALID_PLAN',
        message: 'Plan ou montant d\'abonnement invalide.',
      };
    }

    if (typeof deps.createPendingSubscriptionPayment !== 'function') {
      throw new Error('[Orchestrator] createPendingSubscriptionPayment non fourni.');
    }

    pendingTx = await deps.createPendingSubscriptionPayment({
      userId,
      plan,
      billingCycle,
      currency: checkoutCurrency,
      amount: checkoutAmount,
      originalAmount: subscriptionQuote.originalAmount,
      discountCode: subscriptionQuote.discountCode,
      discountPercent: subscriptionQuote.discountPercent,
      partnerId: subscriptionQuote.partnerId,
      partnerDiscountCodeId: subscriptionQuote.partnerDiscountCodeId,
      method,
      provider: isCard ? cardBrand : details.provider,
      returnPath: isCard ? (details.return_path || '/') : null,
      callbackEnabled: isCard,
      paymentProvider: 'maishapay',
      subscriptionQuote,
    });

  } else if (type === 'extra') {
    if (typeof deps.quoteExtra !== 'function' || typeof deps.createPendingExtraPayment !== 'function') {
      throw new Error('[Orchestrator] quoteExtra et createPendingExtraPayment non fournis.');
    }
    const quote = await deps.quoteExtra({ userId, details, currency: checkoutCurrency });
    if (!quote.ok) return quote;
    checkoutAmount = quote.amount;
    pendingTx = await deps.createPendingExtraPayment({
      userId,
      quote,
      currency: checkoutCurrency,
      method,
      provider: isCard ? cardBrand : details.provider,
      returnPath: isCard ? (details.return_path || '/') : null,
      callbackEnabled: isCard,
    });

  } else if (type === 'support') {
    const toUserId = details.to_user_id;
    if (!toUserId) {
      return {
        ok: false,
        uncertain: false,
        code: 'MISSING_RECIPIENT',
        message: 'Destinataire du soutien obligatoire.',
      };
    }

    if (typeof deps.getUserProfile === 'function') {
      const recipient = await deps.getUserProfile(toUserId);
      if (!recipient) {
        return { ok: false, uncertain: false, code: 'RECIPIENT_NOT_FOUND', message: 'Créateur destinataire introuvable.' };
      }
      if (typeof deps.canUserReceiveSupport === 'function' && !deps.canUserReceiveSupport(recipient)) {
        return { ok: false, uncertain: false, code: 'SUPPORT_NOT_ALLOWED', message: 'Ce créateur ne peut pas recevoir de soutien actuellement.' };
      }
    }

    const amountUsd = Number(details.amount_usd);
    if (typeof deps.computeSupportCheckoutAmount !== 'function') {
      throw new Error('[Orchestrator] computeSupportCheckoutAmount non fourni.');
    }

    checkoutAmount = deps.computeSupportCheckoutAmount(amountUsd, checkoutCurrency);
    if (!checkoutAmount) {
      return { ok: false, uncertain: false, code: 'INVALID_AMOUNT', message: 'Montant de soutien invalide (min $1, max $1000).' };
    }

    if (typeof deps.createPendingSupportPayment !== 'function') {
      throw new Error('[Orchestrator] createPendingSupportPayment non fourni.');
    }

    pendingTx = await deps.createPendingSupportPayment({
      fromUserId: userId,
      toUserId,
      amountUsd,
      checkoutAmount,
      checkoutCurrency,
      method,
      provider: isCard ? cardBrand : details.provider,
      description: details.description,
      senderName: details.sender_name || customerInfo?.fullName,
      supportMessage: details.message || details.support_message || '',
      returnPath: isCard ? (details.return_path || '/') : null,
      callbackEnabled: isCard,
      paymentProvider: 'maishapay',
    });
  }

  const transactionId = pendingTx.id;
  const reference = maishapay.buildReference(transactionId);

  const preInitMetadata = {
    ...(pendingTx.metadata || {}),
    method,
    ...(isCard
      ? { card_brand: cardBrand, callback_return_path: details.return_path || '/' }
      : { phone_hash: phoneHash, phone_last3: normalizedPhone.slice(-3) }),
  };

  // Stocker metadata (phone_hash/phone_last3 ou infos carte) juste après création et AVANT l'appel MaishaPay
  await supabase
    .from('transactions')
    .update({
      metadata: preInitMetadata,
    })
    .eq('id', transactionId);

  // Relire metadata immédiatement depuis la base pour que toutes les mises à jour ultérieures partent de cette base
  const { data: refreshedRow } = await supabase
    .from('transactions')
    .select('metadata')
    .eq('id', transactionId)
    .single();

  const currentMetadata = (refreshedRow?.metadata && typeof refreshedRow.metadata === 'object')
    ? refreshedRow.metadata
    : preInitMetadata;

  // 6. Appel MaishaPay (Carte v3 ou Mobile Money v2)
  let initResult;
  try {
    if (isCard) {
      const appBaseUrl = (
        deps.appBaseUrl ||
        process.env.APP_BASE_URL ||
        (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'https://xera1.xyz')
      ).replace(/\/+$/, '');
      const cardCallbackToken = deps.webhookToken || process.env.MAISHAPAY_WEBHOOK_TOKEN || process.env.MAISHAPAY_WEBHOOK_SECRET || '';
      const signCardCallbackFn = maishapay.signCardCallback || maishapayDefault.signCardCallback;
      const cardSig = signCardCallbackFn(transactionId, cardCallbackToken);
      const cardCallbackUrl = `${appBaseUrl}/api/maishapay/card-callback?tx=${encodeURIComponent(transactionId)}&sig=${encodeURIComponent(cardSig)}&mp=1`;
      const initiateCardFn = maishapay.initiateCardPayment || maishapayDefault.initiateCardPayment;
      initResult = await initiateCardFn({
        reference,
        amount: checkoutAmount,
        currency: checkoutCurrency,
        cardBrand,
        customer: customerInfo,
        callbackUrl: cardCallbackUrl,
      });
    } else {
      initResult = await maishapay.initiatePayment({
        reference,
        amount: checkoutAmount,
        currency: checkoutCurrency,
        phone: normalizedPhone,
        provider: providerCode,
      });
    }
  } catch (err) {
    initResult = {
      ok: false,
      uncertain: true,
      code: 'NETWORK_ERROR',
      message: err.message,
    };
  }

  // 7. Gestion des réponses
  if (initResult.ok === true) {
    await supabase
      .from('transactions')
      .update({
        provider_transaction_id: initResult.providerTransactionId || null,
        metadata: {
          ...currentMetadata,
          provider_transaction_id: initResult.providerTransactionId || null,
          ...(initResult.paymentPage ? { payment_page: initResult.paymentPage } : {}),
          init_status: 'ok',
        },
      })
      .eq('id', transactionId);

    return {
      ok: true,
      method,
      transactionId,
      reference,
      providerTransactionId: initResult.providerTransactionId || null,
      ...(initResult.paymentPage ? { paymentPage: initResult.paymentPage } : {}),
      graceUntil: subscriptionQuote?.graceUntil || null,
      message: isCard
        ? 'Session de paiement par carte prête. Redirection vers MaishaPay…'
        : 'Demande de paiement envoyée. Veuillez valider le message PIN sur votre téléphone.',
    };
  }

  if (initResult.uncertain === true) {
    // RÈGLE CRITIQUE : NE JAMAIS marquer failed sur uncertain:true.
    await supabase
      .from('transactions')
      .update({
        metadata: {
          ...currentMetadata,
          uncertain_init: true,
          uncertain_code: initResult.code,
        },
      })
      .eq('id', transactionId);

    return {
      ok: false,
      uncertain: true,
      transactionId,
      reference,
      graceUntil: subscriptionQuote?.graceUntil || null,
      code: initResult.code,
      message: initResult.message || 'La demande est en cours de traitement. Vérifiez votre téléphone.',
    };
  }

  // ok === false et uncertain === false : rejet explicite documenté (ex: 4xx non-429)
  await finalizePayment({
    transactionId,
    status: 'failed',
    reason: initResult.message,
    deps,
  });

  return {
    ok: false,
    uncertain: false,
    transactionId,
    code: initResult.code,
    message: initResult.message,
  };
}

/**
 * Réconcilie les paiements MaishaPay en attente ou échoués (destiné aux crons).
 *
 * 3 catégories traitées :
 *  (a) pending entre 2 min et 24 h
 *  (b) failed depuis moins de 3 h (paiement tardif possible)
 *  (c) succeeded sans effects_applied_at et confirmed_at > 2 min
 *
 * Déduplication par Map (un seul passage par transaction_id).
 * Pause 700 ms entre chaque appel MaishaPay pour éviter le rate-limiting.
 *
 * @param {object} params
 * @param {number} [params.limit=20]
 * @param {number} [params.minIntervalSeconds=60]
 * @param {object} [params.deps]
 * @returns {Promise<{ reconciledCount: number, results: Array }>}
 */
async function reconcilePayments({
  limit = 20,
  minIntervalSeconds = 60,
  deps = {},
} = {}) {
  const supabase = deps.supabase;
  if (!supabase) {
    throw new Error('[Orchestrator] reconcilePayments: client supabase obligatoire.');
  }

  const now = new Date();
  const twoMinAgo = new Date(now - 2 * 60 * 1000).toISOString();
  const twentyFourHAgo = new Date(now - 24 * 60 * 60 * 1000).toISOString();
  const threeHAgo = new Date(now - 3 * 60 * 60 * 1000).toISOString();

  // (a) pending entre 2 min et 24 h
  const { data: pendingRows, error: pendingErr } = await supabase
    .from('transactions')
    .select('id, created_at')
    .eq('status', 'pending')
    .eq('metadata->>payment_provider', 'maishapay')
    .gte('created_at', twentyFourHAgo)
    .lte('created_at', twoMinAgo)
    .order('created_at', { ascending: true })
    .limit(limit);

  if (pendingErr) {
    deps.logger?.error?.(`[Orchestrator] reconcilePayments error fetching pending: ${pendingErr.message}`);
  }

  // (b) failed depuis moins de 3 h (paiement tardif)
  const { data: failedRows, error: failedErr } = await supabase
    .from('transactions')
    .select('id, created_at')
    .eq('status', 'failed')
    .eq('metadata->>payment_provider', 'maishapay')
    .gte('created_at', threeHAgo)
    .order('created_at', { ascending: true })
    .limit(limit);

  if (failedErr) {
    deps.logger?.error?.(`[Orchestrator] reconcilePayments error fetching failed: ${failedErr.message}`);
  }

  // (c) succeeded : effects_applied_at NULL et confirmed_at > 2 min
  const { data: succRows, error: succErr } = await supabase
    .from('transactions')
    .select('id, confirmed_at')
    .eq('status', 'succeeded')
    .eq('metadata->>payment_provider', 'maishapay')
    .is('effects_applied_at', null)
    .lte('confirmed_at', twoMinAgo)
    .order('confirmed_at', { ascending: true })
    .limit(limit);

  if (succErr) {
    deps.logger?.error?.(`[Orchestrator] reconcilePayments error fetching succeeded: ${succErr.message}`);
  }

  // Déduplication par Map (preserve first occurrence)
  const seen = new Map();
  for (const r of [...(pendingRows || []), ...(failedRows || []), ...(succRows || [])]) {
    if (!seen.has(r.id)) seen.set(r.id, r);
  }

  const toProcess = Array.from(seen.values()).slice(0, limit);
  const results = [];

  for (const row of toProcess) {
    try {
      const res = await touchThenFinalize({
        transactionId: row.id,
        minIntervalSeconds,
        deps,
      });
      results.push({ id: row.id, ...res });
    } catch (err) {
      results.push({ id: row.id, error: err.message });
    }
    // Pause entre appels pour éviter le rate-limiting MaishaPay
    if (toProcess.indexOf(row) < toProcess.length - 1) {
      await new Promise(r => setTimeout(r, 700));
    }
  }

  return {
    reconciledCount: results.length,
    results,
  };
}

/**
 * Factory pour instancier l'orchestrateur avec ses dépendances liées par défaut.
 */
function createPaymentOrchestrator(defaultDeps = {}) {
  return {
    finalizePayment: (params) => finalizePayment({ ...params, deps: { ...defaultDeps, ...params?.deps } }),
    touchThenFinalize: (params) => touchThenFinalize({ ...params, deps: { ...defaultDeps, ...params?.deps } }),
    startPayment: (params) => startPayment({ ...params, deps: { ...defaultDeps, ...params?.deps } }),
    reconcilePayments: (params) => reconcilePayments({ ...params, deps: { ...defaultDeps, ...params?.deps } }),
  };
}

module.exports = {
  finalizePayment,
  touchThenFinalize,
  startPayment,
  reconcilePayments,
  createPaymentOrchestrator,
};
