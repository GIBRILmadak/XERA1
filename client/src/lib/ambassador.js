/** Parrainage : jours de Medium pour les trois premiers amis, points pour chacun. Même règle que la migration 20261218110000. */
export const REWARDED_FRIENDS = 3;
export const POINTS_PER_FRIEND = 10;

export const ambassadorPoints = (friends) => Math.max(0, Number(friends) || 0) * POINTS_PER_FRIEND;

/** Récompenses en jours qu'il reste à gagner. */
export const rewardsLeft = (bonuses) => Math.max(0, REWARDED_FRIENDS - (bonuses || []).filter((bonus) => bonus.reason === 'referrer').length);

/**
 * Amis qui ont publié sans donner de jours : leurs points ont droit à leur annonce.
 * Même forme qu'un jour offert, pour passer par la même mémoire « déjà annoncé ».
 */
export function pointsNews(friends, bonuses) {
  const paid = new Set((bonuses || []).filter((bonus) => bonus.reason === 'referrer').map((bonus) => bonus.from_user_id || bonus.source_key));
  return (friends || [])
    .filter((row) => row.user && row.rewarded_at && !paid.has(row.user.id))
    .map((row) => ({ id: `points-${row.user.id}`, reason: 'points', from_user_id: row.user.id, created_at: row.rewarded_at, starts_at: row.rewarded_at }));
}
