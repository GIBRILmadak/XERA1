/**
 * Invitations : la personne qui a envoyé le lien est gardée sur l'appareil
 * jusqu'à la création du compte (30 jours au plus).
 */
const KEY = 'xera1-invited-by';
const KEEP_MS = 30 * 864e5;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Un compte peut déclarer son parrain pendant ses sept premiers jours. */
export const CLAIM_DAYS = 7;

export const isMemberId = (value) => UUID.test(String(value || ''));

/** Le dernier lien ouvert compte. */
export function rememberInviter(inviterId, now = Date.now(), storage = globalThis.localStorage) {
  if (!isMemberId(inviterId)) return;
  try {
    storage.setItem(KEY, JSON.stringify({ id: inviterId, at: now }));
  } catch {
    /* sans mémoire, l'inscription marche quand même */
  }
}

export function pendingInviter(now = Date.now(), storage = globalThis.localStorage) {
  try {
    const { id, at } = JSON.parse(storage.getItem(KEY) || '{}');
    return isMemberId(id) && now - Number(at) < KEEP_MS ? id : null;
  } catch {
    return null;
  }
}

export function forgetInviter(storage = globalThis.localStorage) {
  try {
    storage.removeItem(KEY);
  } catch {
    /* rien à oublier */
  }
}

/** Compte assez récent pour déclarer son parrain. */
export function canClaim(user, now = Date.now()) {
  const created = Date.parse(user?.created_at || '');
  return Number.isFinite(created) && now - created < CLAIM_DAYS * 864e5;
}
