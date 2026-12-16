/** Brouillon de publication, gardé sur l'appareil jusqu'à l'envoi. */
const key = (userId) => `xera1-proof-draft:${userId}`;
const MAX_AGE_MS = 60 * 864e5;

const isEmpty = (draft) => !draft?.description?.trim() && !draft?.title?.trim() && !draft?.question?.trim() && !draft?.media?.url;

export function readDraft(userId, now = Date.now(), storage = globalThis.localStorage) {
  try {
    const draft = JSON.parse(storage.getItem(key(userId)) || 'null');
    if (!draft || typeof draft !== 'object' || isEmpty(draft) || !(now - draft.savedAt < MAX_AGE_MS)) return null;
    return draft;
  } catch {
    return null;
  }
}

/** Renvoie vrai si quelque chose est gardé. */
export function saveDraft(userId, draft, now = Date.now(), storage = globalThis.localStorage) {
  try {
    // Une adresse blob: disparaît avec la page : seule une photo déjà envoyée est gardée.
    const kept = { ...draft, media: /^https?:/.test(draft.media?.url || '') ? draft.media : null, savedAt: now };
    if (isEmpty(kept)) {
      storage.removeItem(key(userId));
      return false;
    }
    storage.setItem(key(userId), JSON.stringify(kept));
    return true;
  } catch {
    return false;
  }
}

export function clearDraft(userId, storage = globalThis.localStorage) {
  try {
    storage.removeItem(key(userId));
  } catch {
    /* rien à effacer */
  }
}
