/** Achats uniques. Mêmes prix que server/payment/extras.js, qui fait foi. */
export const BOOST = Object.freeze({ usd: 2, days: 3 });
export const GIFT_DAYS = 30;
export const GIFT_PLANS = Object.freeze([
  { id: 'standard', name: 'Standard', usd: 2.99 },
  { id: 'medium', name: 'Medium', usd: 7.99 },
  { id: 'pro', name: 'Pro', usd: 14.99 },
]);

const DAY = 864e5;

// ---------------------------------------------------------------- Proposer Medium au bon moment

export const SUGGEST_VIEWS = 100;
const SUGGEST_PAUSE = 14 * DAY;
const suggestKey = (userId) => `xera1-medium-later:${userId}`;

/** Seulement après une preuve qui a marché, et jamais dans les 14 jours qui suivent un refus. */
export function canSuggestMedium({ userId, hasMedium, views, now = Date.now(), storage = globalThis.localStorage }) {
  if (hasMedium || views < SUGGEST_VIEWS) return false;
  try {
    return now - Number(storage.getItem(suggestKey(userId)) || 0) > SUGGEST_PAUSE;
  } catch {
    return false;
  }
}

export function dismissMedium(userId, now = Date.now(), storage = globalThis.localStorage) {
  try {
    storage.setItem(suggestKey(userId), String(now));
  } catch {
    /* la proposition reviendra */
  }
}

// ---------------------------------------------------------------- Jours offerts : les vrais résultats

/** Derniers jours offerts commencés, bonus qui se suivent réunis. */
export function trialPeriod(bonuses, now = Date.now()) {
  const periods = (bonuses || [])
    .filter((bonus) => bonus.starts_at && bonus.ends_at && Date.parse(bonus.starts_at) <= now)
    .map((bonus) => ({ plan: bonus.plan, start: Date.parse(bonus.starts_at), end: Date.parse(bonus.ends_at) }))
    .sort((a, b) => b.end - a.end);
  if (!periods.length) return null;
  const period = { ...periods[0] };
  for (const earlier of periods.slice(1)) {
    if (earlier.plan === period.plan && period.start - earlier.end < DAY) period.start = Math.min(period.start, earlier.start);
  }
  // Des jours ajoutés à la suite ne sont pas encore commencés, mais font partie de la même période.
  for (const next of (bonuses || []).filter((bonus) => bonus.starts_at && bonus.plan === period.plan)) {
    const start = Date.parse(next.starts_at);
    if (start >= period.end - DAY && start <= period.end + DAY) period.end = Math.max(period.end, Date.parse(next.ends_at));
  }
  return { ...period, active: period.end > now };
}

const sum = (posts) => ({
  posts: posts.length,
  views: posts.reduce((total, post) => total + (Number(post.views) || 0), 0),
  fires: posts.reduce((total, post) => total + (Number(post.encouragements_count ?? post.encouragements) || 0), 0),
});

/** Preuves publiées pendant les jours offerts, et pendant la même durée juste avant. */
export function compareTrial(posts, period, now = Date.now()) {
  const until = Math.min(period.end, now);
  const before = period.start - (until - period.start);
  const at = (post) => Date.parse(post.created_at);
  return {
    during: sum(posts.filter((post) => at(post) >= period.start && at(post) < until)),
    before: sum(posts.filter((post) => at(post) >= before && at(post) < period.start)),
  };
}
