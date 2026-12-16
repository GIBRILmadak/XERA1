/**
 * Pastille rouge du menu : elle mène à « Inviter des amis ». Elle s'éteint à
 * l'ouverture du menu et revient plus tard, pour rester remarquée.
 */
const DAY_MS = 864e5;
const AFTER_MENU_DAYS = 7;
const AFTER_INVITE_DAYS = 30;
const keyOf = (userId) => `xera1-menu-dot:${userId}`;

export function showMenuDot(userId, now = Date.now(), storage = globalThis.localStorage) {
  try {
    return Boolean(userId) && now >= Number(storage.getItem(keyOf(userId)) || 0);
  } catch {
    return false;
  }
}

/** `invited` : la page d'invitation a été vue, on laisse la personne tranquille plus longtemps. */
export function hideMenuDot(userId, invited = false, now = Date.now(), storage = globalThis.localStorage) {
  try {
    const until = now + (invited ? AFTER_INVITE_DAYS : AFTER_MENU_DAYS) * DAY_MS;
    storage.setItem(keyOf(userId), String(Math.max(until, Number(storage.getItem(keyOf(userId))) || 0)));
  } catch {
    /* la pastille reviendra */
  }
}
