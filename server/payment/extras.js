'use strict';

/**
 * server/payment/extras.js
 *
 * Achats uniques : mettre une preuve en avant, offrir un abonnement.
 *
 * Ils sont enregistrés comme des transactions « subscription » dont le payeur est
 * le membre, avec metadata.purpose ('boost' ou 'gift'). Ce marqueur les sépare
 * des vrais abonnements : sans lui, rien de ce fichier ne s'applique.
 * Les prix viennent toujours du serveur, jamais de la demande.
 */

const crypto = require('crypto');

const BOOST_USD = 2;
const BOOST_DAYS = 3;
const GIFT_DAYS = 30;
const GIFT_PLANS = ['standard', 'medium', 'pro'];
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const refuse = (code, message) => ({ ok: false, uncertain: false, code, message });
const planLabel = (plan) => plan.charAt(0).toUpperCase() + plan.slice(1);

/**
 * @param {object} deps
 * @param {import('@supabase/supabase-js').SupabaseClient} deps.supabase
 * @param {Record<string, number>} deps.plans - Prix mensuels en USD
 * @param {(usd: number, currency: string) => number|null} deps.convertAmount
 * @param {(notification: object) => Promise<unknown>} [deps.notify] - Envoi push, facultatif
 */
function createPaymentExtras({ supabase, plans, convertAmount, notify, logger = console }) {
  async function quoteBoost(userId, contentId) {
    if (!UUID_REGEX.test(String(contentId || ''))) return refuse('CONTENT_NOT_FOUND', 'Publication introuvable.');
    const { data: content, error } = await supabase
      .from('content')
      .select('id, user_id, title, author_type, is_deleted')
      .eq('id', contentId)
      .maybeSingle();
    if (error) throw error;
    if (!content || content.is_deleted || content.user_id !== userId || content.author_type !== 'USER') {
      return refuse('CONTENT_NOT_FOUND', 'Vous pouvez mettre en avant uniquement vos propres preuves.');
    }
    const { data: owner } = await supabase.from('users').select('profile_preferences').eq('id', userId).maybeSingle();
    if ((owner?.profile_preferences?.privacy?.visibility || 'public') !== 'public') {
      return refuse('PROFILE_NOT_PUBLIC', 'Rendez votre profil public pour mettre une preuve en avant.');
    }
    // La table n'existe pas encore : on refuse avant de débiter.
    const { error: missing } = await supabase.from('post_boosts').select('id').limit(1);
    if (missing) return refuse('NOT_AVAILABLE', 'Cette fonction arrive bientôt. Aucun paiement n’a été lancé.');
    return {
      ok: true,
      purpose: 'boost',
      target: content.id,
      amountUsd: BOOST_USD,
      metadata: { content_id: content.id, boost_days: BOOST_DAYS },
      description: `Preuve mise en avant pendant ${BOOST_DAYS} jours`,
    };
  }

  async function quoteGift(userId, recipientId, requestedPlan) {
    const plan = String(requestedPlan || '').toLowerCase();
    if (!GIFT_PLANS.includes(plan) || !plans[plan]) return refuse('INVALID_PLAN', 'Choisissez Standard, Medium ou Pro.');
    if (!UUID_REGEX.test(String(recipientId || ''))) return refuse('RECIPIENT_NOT_FOUND', 'Membre introuvable.');
    if (recipientId === userId) return refuse('SELF_GIFT', 'Pour vous-même, passez par la page Abonnements.');
    const { data: recipient, error } = await supabase
      .from('users')
      .select('id, name, plan, plan_status, plan_ends_at, is_bot, banned_until')
      .eq('id', recipientId)
      .maybeSingle();
    if (error) throw error;
    if (!recipient || recipient.is_bot || Date.parse(recipient.banned_until || '') > Date.now()) {
      return refuse('RECIPIENT_NOT_FOUND', 'Ce membre ne peut pas recevoir d’abonnement.');
    }
    const current = String(recipient.plan || 'free').toLowerCase();
    const active = current !== 'free'
      && String(recipient.plan_status || '').toLowerCase() === 'active'
      && (!recipient.plan_ends_at || Date.parse(recipient.plan_ends_at) > Date.now());
    // Un cadeau qui attendrait sans date de début ne servirait à rien.
    if (active && (!recipient.plan_ends_at || current !== plan)) {
      return refuse('RECIPIENT_HAS_PLAN', recipient.plan_ends_at && GIFT_PLANS.includes(current)
        ? `Ce membre a déjà ${planLabel(current)}. Offrez-lui le même abonnement : ses jours s’ajouteront.`
        : 'Ce membre a déjà un abonnement qui couvre ce cadeau.');
    }
    const { error: missing } = await supabase.from('plan_bonuses').select('id').limit(1);
    if (missing) return refuse('NOT_AVAILABLE', 'Cette fonction arrive bientôt. Aucun paiement n’a été lancé.');
    return {
      ok: true,
      purpose: 'gift',
      target: recipient.id,
      amountUsd: plans[plan],
      metadata: { gift_plan: plan, gift_days: GIFT_DAYS, beneficiary_id: recipient.id },
      description: `${planLabel(plan)} offert pendant ${GIFT_DAYS} jours`,
    };
  }

  /** Vérifie l'achat et calcule son prix. */
  async function quoteExtra({ userId, details = {}, currency }) {
    const quote = details.extra === 'boost'
      ? await quoteBoost(userId, details.content_id)
      : details.extra === 'gift'
        ? await quoteGift(userId, details.to_user_id, details.plan)
        : refuse('INVALID_TYPE', 'Achat inconnu.');
    if (!quote.ok) return quote;
    const amount = convertAmount(quote.amountUsd, currency);
    return amount ? { ...quote, amount } : refuse('INVALID_CURRENCY', 'Devise non supportée.');
  }

  async function createPendingExtraPayment({ userId, quote, currency, method, provider, returnPath, callbackEnabled = false }) {
    const metadata = {
      payment_provider: 'maishapay',
      checkout_ref_id: crypto.randomUUID(),
      purpose: quote.purpose,
      purpose_target: quote.target,
      // Libellé lu par l'administration. Ce n'est pas un identifiant de plan.
      plan: quote.purpose,
      ...quote.metadata,
      amount_usd: quote.amountUsd,
      method,
      provider: provider || null,
      callback_return_path: returnPath || null,
      callback_enabled: callbackEnabled,
      checkout_started_at: new Date().toISOString(),
    };
    const { data, error } = await supabase
      .from('transactions')
      .insert({
        from_user_id: userId,
        to_user_id: userId,
        type: 'subscription',
        amount_gross: quote.amount,
        amount_net_creator: 0,
        amount_commission_xera: 0,
        currency,
        status: 'pending',
        description: `${quote.description} (paiement en attente)`,
        metadata,
      })
      .select('id, metadata, created_at')
      .single();
    if (error) throw error;
    return { id: data.id, metadata: data.metadata || metadata, createdAt: data.created_at };
  }

  async function tell(row) {
    const { data, error } = await supabase.from('notifications').insert({ ...row, read: false }).select().maybeSingle();
    if (error) logger.warn?.(`[Extras] notification: ${error.message}`);
    else if (data && notify) await notify(data).catch((err) => logger.warn?.(`[Extras] push: ${err.message}`));
  }

  async function deliverBoost(tx) {
    const { content_id: contentId, boost_days: days } = tx.metadata;
    const { data: endsAt, error } = await supabase.rpc('xera1_start_post_boost', {
      p_transaction_id: tx.id,
      p_content_id: contentId,
      p_days: Number(days) || BOOST_DAYS,
    });
    if (error) throw error;
    return {
      endsAt,
      notices: [{
        user_id: tx.from_user_id,
        type: 'boost_started',
        message: `Votre preuve est mise en avant jusqu'au ${new Date(endsAt).toLocaleDateString('fr-FR')}.`,
        link: `/share/${contentId}`,
      }],
    };
  }

  async function deliverGift(tx) {
    const { gift_plan: plan, gift_days: days, beneficiary_id: beneficiary } = tx.metadata;
    const { data: bonusId, error } = await supabase.rpc('xera1_grant_plan_bonus', {
      p_user_id: beneficiary,
      p_plan: plan,
      p_days: Number(days) || GIFT_DAYS,
      p_reason: 'gift',
      p_source_key: tx.id,
      p_from_user_id: tx.from_user_id,
    });
    if (error) throw error;
    // Déjà livré lors d'un passage précédent : on ne prévient pas deux fois.
    if (!bonusId) return { notices: [] };
    const { data: people } = await supabase.from('users').select('id, name').in('id', [beneficiary, tx.from_user_id]);
    const nameOf = (id) => people?.find((person) => person.id === id)?.name?.trim() || 'Un membre';
    return {
      notices: [
        { user_id: beneficiary, actor_id: tx.from_user_id, type: 'gift_received', message: `${nameOf(tx.from_user_id)} vous offre ${days} jours de ${planLabel(plan)}.`, link: '/mon-essai' },
        { user_id: tx.from_user_id, actor_id: beneficiary, type: 'gift_sent', message: `Votre cadeau est arrivé : ${days} jours de ${planLabel(plan)} pour ${nameOf(beneficiary)}.`, link: `/u/${beneficiary}` },
      ],
    };
  }

  /** Livre l'achat confirmé. Peut être rappelée : un paiement n'est livré qu'une fois. */
  async function deliverExtra(tx) {
    const purpose = tx.metadata?.purpose;
    if (purpose !== 'boost' && purpose !== 'gift') throw new Error(`[Extras] Achat inconnu : ${purpose}`);
    const { notices } = purpose === 'boost' ? await deliverBoost(tx) : await deliverGift(tx);
    for (const notice of notices) await tell(notice);
    await supabase
      .from('transactions')
      .update({ description: purpose === 'boost' ? `Preuve mise en avant pendant ${tx.metadata.boost_days} jours` : `${planLabel(tx.metadata.gift_plan)} offert pendant ${tx.metadata.gift_days} jours` })
      .eq('id', tx.id);
  }

  return { quoteExtra, createPendingExtraPayment, deliverExtra };
}

module.exports = { createPaymentExtras, BOOST_USD, BOOST_DAYS, GIFT_DAYS, GIFT_PLANS };
