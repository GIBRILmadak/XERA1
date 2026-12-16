/** Annonce des jours offerts : chaque cadeau est fêté une fois, puis une fois quand il démarre s'il attendait. */
const KEEP_MS = 30 * 864e5;
const keyOf = (userId) => `xera1-bonus-seen:${userId}`;
const stateOf = (bonus) => `${bonus.id}:${bonus.starts_at ? 'on' : 'wait'}`;

function seen(userId, storage) {
  try {
    return new Set(JSON.parse(storage.getItem(keyOf(userId)) || '[]'));
  } catch {
    return new Set();
  }
}

/** Du plus ancien au plus récent. Un cadeau de plus de 30 jours n'est plus annoncé. */
export function newBonuses(userId, bonuses, now = Date.now(), storage = globalThis.localStorage) {
  const known = seen(userId, storage);
  return (bonuses || [])
    .filter((bonus) => !known.has(stateOf(bonus)) && now - Date.parse(bonus.starts_at || bonus.created_at) < KEEP_MS && !(bonus.ends_at && Date.parse(bonus.ends_at) <= now))
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
}

export function markBonusSeen(userId, bonus, storage = globalThis.localStorage) {
  const known = seen(userId, storage);
  known.add(`${bonus.id}:wait`);
  known.add(stateOf(bonus));
  try {
    storage.setItem(keyOf(userId), JSON.stringify([...known].slice(-80)));
  } catch {
    /* l'annonce reviendra à la prochaine ouverture */
  }
}

/** Jours offerts en cours : fin de la période et jours restants, ou null. */
export function activeBonus(bonuses, now = Date.now()) {
  const started = (bonuses || []).filter((bonus) => bonus.starts_at && Date.parse(bonus.ends_at) > now);
  if (!started.some((bonus) => Date.parse(bonus.starts_at) <= now)) return null;
  const last = started.reduce((a, b) => (Date.parse(a.ends_at) > Date.parse(b.ends_at) ? a : b));
  return { plan: last.plan, ends_at: last.ends_at, daysLeft: Math.ceil((Date.parse(last.ends_at) - now) / 864e5) };
}

const INVITE_PAUSE = 30 * 864e5;
const inviteKey = (userId) => `xera1-invite-later:${userId}`;

export function canShowInvite(userId, now = Date.now(), storage = globalThis.localStorage) {
  try {
    return now - Number(storage.getItem(inviteKey(userId)) || 0) > INVITE_PAUSE;
  } catch {
    return false;
  }
}

export function hideInvite(userId, now = Date.now(), storage = globalThis.localStorage) {
  try {
    storage.setItem(inviteKey(userId), String(now));
  } catch {
    /* le rappel reviendra */
  }
}
