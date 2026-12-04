export function isPlanActive(user) {
  if (!user) return false;
  if (String(user.plan_status || '').trim().toLowerCase() !== 'active') return false;
  if (!user.plan_ends_at) return true;
  const end = Date.parse(user.plan_ends_at);
  if (!Number.isFinite(end)) return true;
  const grace = Date.parse(user.subscription_grace_until || user.subscriptionGraceUntil || '');
  return Math.max(end, Number.isFinite(grace) ? grace : 0) > Date.now();
}

export function canUseProfileGifs(user) {
  if (!['medium', 'pro', 'elite'].includes(String(user?.plan || '').trim().toLowerCase())) return false;
  return isPlanActive(user);
}

export function canUseAdvancedProfileCustomization(user) {
  return canUseProfileGifs(user);
}

export function canUseProfileCustomization(user) {
  return canUseAdvancedProfileCustomization(user);
}

export function isGifProfileMediaUrl(value) {
  const url = typeof value === 'string' ? value : value?.url;
  return /\.gif(?:[?#].*)?$/i.test(String(url || ''));
}
