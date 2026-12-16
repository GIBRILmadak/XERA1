/** « Partagez votre profil » : trois fois au plus, à deux puis trois jours d'écart. */
export const NUDGE_LIMIT = 3;
const GAP_DAYS = [0, 2, 3];
const key = (userId) => `xera1-profile-share:${userId}`;

function read(userId, storage) {
  const state = JSON.parse(storage.getItem(key(userId)) || '{}');
  return { shown: Number(state.shown) || 0, lastAt: Number(state.lastAt) || 0, shared: state.shared === true };
}

export function shouldNudge(userId, now = Date.now(), storage = globalThis.localStorage) {
  try {
    const { shown, lastAt, shared } = read(userId, storage);
    return !shared && shown < NUDGE_LIMIT && now - lastAt >= GAP_DAYS[shown] * 864e5;
  } catch {
    return false; // sans mémoire, on ne pourrait pas s'arrêter à trois
  }
}

function update(userId, change, storage) {
  try {
    const state = read(userId, storage);
    storage.setItem(key(userId), JSON.stringify({ ...state, ...change(state) }));
    return true;
  } catch {
    return false;
  }
}

export const recordNudge = (userId, now = Date.now(), storage = globalThis.localStorage) =>
  update(userId, ({ shown }) => ({ shown: shown + 1, lastAt: now }), storage);

/** Profil partagé : le but est atteint, on n'insiste plus. */
export const recordShared = (userId, storage = globalThis.localStorage) => update(userId, () => ({ shared: true }), storage);
