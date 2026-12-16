/** Bilan du mois : calculé à partir des preuves publiées, rien n'est stocké. */

const pad = (value) => String(value).padStart(2, '0');

/** 'AAAA-MM' du mois courant (UTC), décalé de `offset` mois. */
export function monthKey(offset = 0, now = Date.now()) {
  const date = new Date(now);
  const month = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset, 1));
  return `${month.getUTCFullYear()}-${pad(month.getUTCMonth() + 1)}`;
}

export const isMonthKey = (value) => /^20\d\d-(0[1-9]|1[0-2])$/.test(String(value || ''));

/** Début et fin (exclue) du mois. */
export function monthRange(key) {
  const [year, month] = key.split('-').map(Number);
  return [new Date(Date.UTC(year, month - 1, 1)).toISOString(), new Date(Date.UTC(year, month, 1)).toISOString()];
}

const firesOf = (post) => Number(post.encouragements_count ?? post.encouragements) || 0;

/** `posts` : preuves du mois. `replies` : réponses reçues, null si indisponible. */
export function computeRecap(posts, replies = null) {
  const best = [...posts].sort((a, b) => firesOf(b) - firesOf(a) || (Number(b.views) || 0) - (Number(a.views) || 0))[0] || null;
  return {
    proofs: posts.length,
    days: new Set(posts.map((post) => String(post.created_at).slice(0, 10))).size,
    views: posts.reduce((total, post) => total + (Number(post.views) || 0), 0),
    fires: posts.reduce((total, post) => total + firesOf(post), 0),
    obstacles: posts.filter((post) => post.state === 'failure').length,
    replies,
    best,
  };
}

// ---------------------------------------------------------------- Moments mis en avant sur l'accueil

const DAY = 864e5;
export const MEMORY_DAYS = 90;

/** Preuves publiées il y a environ trois mois : une semaine pour revoir chaque souvenir. */
export const memoryRange = (now = Date.now()) => [new Date(now - (MEMORY_DAYS + 3) * DAY).toISOString(), new Date(now - (MEMORY_DAYS - 4) * DAY).toISOString()];

/** Du vendredi au dimanche. */
export const isShowTime = (date = new Date()) => [5, 6, 0].includes(date.getDay());

const seenKey = (userId) => `xera1-recap-seen:${userId}`;

/** Le bilan est proposé sur l'accueil pendant la première semaine du mois, jusqu'à ce qu'il soit ouvert. */
export function recapIsWaiting(userId, now = Date.now(), storage = globalThis.localStorage) {
  if (new Date(now).getUTCDate() > 7) return false;
  try {
    return storage.getItem(seenKey(userId)) !== monthKey(-1, now);
  } catch {
    return false;
  }
}

export function markRecapSeen(userId, key, storage = globalThis.localStorage) {
  try {
    storage.setItem(seenKey(userId), key);
  } catch {
    /* le rappel disparaîtra seul après une semaine */
  }
}
