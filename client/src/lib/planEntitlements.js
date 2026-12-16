export function isPlanActive(user) {
  if (!user) return false;
  if (String(user.plan_status || '').trim().toLowerCase() !== 'active') return false;
  if (!user.plan_ends_at) return true;
  const end = Date.parse(user.plan_ends_at);
  if (!Number.isFinite(end)) return true;
  const grace = Date.parse(user.subscription_grace_until || user.subscriptionGraceUntil || '');
  return Math.max(end, Number.isFinite(grace) ? grace : 0) > Date.now();
}

const GIFT_STATUSES = new Set(['', 'active', 'gifted', 'offered', 'granted', 'admin_granted', 'complimentary']);

/**
 * Un créateur peut-il recevoir des soutiens ?
 * Même règle que canUserReceiveSupport (server/monetization-server.js).
 */
export function canReceiveSupport(user) {
  if (!user) return false;
  const plan = String(user.plan || '').trim().toLowerCase();
  const activePlan = ['medium', 'pro', 'elite'].includes(plan) && isPlanActive(user);
  const giftedIndefinite =
    ['medium', 'pro'].includes(plan) && !user.plan_ends_at && GIFT_STATUSES.has(String(user.plan_status || '').trim().toLowerCase());
  if (!activePlan && !giftedIndefinite) return false;
  if (['medium', 'pro'].includes(plan)) return true;
  if (!user.plan_ends_at) return true; // Elite offert, sans date de fin
  const monetized = user.is_monetized === true || String(user.is_monetized || '').toLowerCase() === 'true';
  return monetized || (Number.parseInt(user.followers_count ?? 0, 10) || 0) >= 1000;
}

export function canUseProfileGifs(user) {
  if (!['medium', 'pro', 'elite'].includes(String(user?.plan || '').trim().toLowerCase())) return false;
  return isPlanActive(user);
}

export function canUseAdvancedProfileCustomization(user) {
  return canUseProfileGifs(user);
}

/** Cadres de photo réservés à Pro et Elite. Vérifié à l'affichage, sur le plan du membre regardé. */
export function canUseProStyle(user) {
  return ['pro', 'elite'].includes(String(user?.plan || '').trim().toLowerCase()) && isPlanActive(user);
}

export function canUseProfileCustomization(user) {
  return canUseAdvancedProfileCustomization(user);
}

export function isGifProfileMediaUrl(value) {
  const url = typeof value === 'string' ? value : value?.url;
  return /\.gif(?:[?#].*)?$/i.test(String(url || ''));
}
