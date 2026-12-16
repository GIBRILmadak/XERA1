/**
 * Récompenses : cinq familles de médailles, calculées à partir de l'activité
 * déjà enregistrée. Rien n'est stocké : les anciens membres ont tout de suite
 * les médailles qu'ils ont méritées.
 */
const WEEK_MS = 7 * 864e5;
const MONDAY = 4 * 864e5; // le 1er janvier 1970 était un jeudi

export const FAMILIES = [
  {
    key: 'parcours',
    title: 'Parcours',
    text: 'Chaque preuve publiée vous fait monter d’un cran.',
    shape: 'hexagon',
    levels: [
      { key: 'spark', label: 'Étincelle', goal: 1, metal: 'copper', icon: 'sparkle' },
      { key: 'launched', label: 'Bâtisseur lancé', goal: 3, metal: 'bronze', icon: 'rocket' },
      { key: 'artisan', label: 'Artisan', goal: 10, metal: 'silver', icon: 'hammer' },
      { key: 'emerging', label: 'Silex', goal: 20, metal: 'gold', icon: 'mountain' },
      { key: 'bronze', label: 'Séquoia', goal: 50, metal: 'emerald', icon: 'tree' },
      { key: 'established', label: 'Forgeron', goal: 50, followers: 500, metal: 'ruby', icon: 'anvil' },
      { key: 'elite', label: 'Ingénieur', goal: 70, followers: 1000, metal: 'sapphire', icon: 'compass' },
      { key: 'legend', label: 'Bâtisseur', goal: 100, followers: 10000, metal: 'amethyst', icon: 'landmark' },
      { key: 'supreme', label: 'Empereur', goal: 200, followers: 100000, metal: 'onyx', icon: 'crown' },
      { key: 'immortal', label: 'Architecte', goal: 300, followers: 1000000, metal: 'diamond', icon: 'gem' },
    ],
  },
  {
    key: 'regularite',
    title: 'Régularité',
    text: 'Une preuve par semaine suffit pour garder votre série. Une fois par mois, un joker sauve une semaine manquée.',
    shape: 'shield',
    levels: [
      { key: 'w2', label: 'Premier rythme', goal: 2, metal: 'bronze', icon: 'flame' },
      { key: 'w4', label: 'Un mois tenu', goal: 4, metal: 'silver', icon: 'flame' },
      { key: 'w8', label: 'Habitude prise', goal: 8, metal: 'gold', icon: 'flame' },
      { key: 'w12', label: 'Trimestre solide', goal: 12, metal: 'emerald', icon: 'flame' },
      { key: 'w26', label: 'Six mois sans faille', goal: 26, metal: 'amethyst', icon: 'flame' },
      { key: 'w52', label: 'Une année entière', goal: 52, metal: 'diamond', icon: 'flame' },
    ],
  },
  {
    key: 'entraide',
    title: 'Entraide',
    text: 'Répondez aux preuves des autres : c’est ce qui les fait continuer.',
    shape: 'rosette',
    levels: [
      { key: 'h1', label: 'Main tendue', goal: 1, metal: 'bronze', icon: 'hand' },
      { key: 'h10', label: 'Bon voisin', goal: 10, metal: 'silver', icon: 'hand' },
      { key: 'h50', label: 'Mentor', goal: 50, metal: 'gold', icon: 'handshake' },
      { key: 'h200', label: 'Pilier', goal: 200, metal: 'sapphire', icon: 'handshake' },
    ],
  },
  {
    key: 'elan',
    title: 'Élan',
    text: 'Les encouragements reçus sur toutes vos preuves.',
    shape: 'octagon',
    levels: [
      { key: 'e10', label: 'Remarqué', goal: 10, metal: 'bronze', icon: 'zap' },
      { key: 'e50', label: 'Soutenu', goal: 50, metal: 'silver', icon: 'zap' },
      { key: 'e250', label: 'Inspirant', goal: 250, metal: 'gold', icon: 'zap' },
      { key: 'e1000', label: 'Moteur', goal: 1000, metal: 'ruby', icon: 'zap' },
      { key: 'e5000', label: 'Phénomène', goal: 5000, metal: 'diamond', icon: 'zap' },
    ],
  },
  {
    key: 'ambassadeur',
    title: 'Ambassadeur',
    text: 'Invitez des gens qui construisent : la médaille avance quand ils publient.',
    shape: 'round',
    levels: [
      { key: 'a1', label: 'Passeur', goal: 1, metal: 'bronze', icon: 'users' },
      { key: 'a3', label: 'Rassembleur', goal: 3, metal: 'silver', icon: 'users' },
      { key: 'a10', label: 'Ambassadeur', goal: 10, metal: 'gold', icon: 'megaphone' },
      { key: 'a25', label: 'Fédérateur', goal: 25, metal: 'sapphire', icon: 'megaphone' },
      { key: 'a100', label: 'Fondateur', goal: 100, metal: 'diamond', icon: 'globe' },
    ],
  },
];

const weekOf = (date) => Math.floor((Date.parse(date) - MONDAY) / WEEK_MS);

const monthOf = (week) => new Date(week * WEEK_MS + MONDAY).toISOString().slice(0, 7);

/**
 * Semaines de suite (du lundi au dimanche, UTC) avec au moins une preuve.
 * Joker : une semaine manquée par mois ne casse pas la série. Elle n'ajoute rien.
 */
export function weeklyStreak(dates, now = Date.now()) {
  const weeks = [...new Set(dates.map(weekOf).filter(Number.isFinite))].sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  let jokers = new Set();
  const saved = (week) => !jokers.has(monthOf(week));
  weeks.forEach((week, index) => {
    const gap = index ? week - weeks[index - 1] : 0;
    if (gap === 2 && saved(week - 1)) {
      jokers.add(monthOf(week - 1));
      run += 1;
    } else if (gap === 1) run += 1;
    else {
      run = 1;
      jokers = new Set();
    }
    best = Math.max(best, run);
  });
  const thisWeek = Math.floor((now - MONDAY) / WEEK_MS);
  const last = weeks.at(-1);
  // La semaine dernière a été manquée, mais le joker du mois tient encore la série.
  const jokerHolds = last === thisWeek - 2 && saved(thisWeek - 1);
  return { best, current: last >= thisWeek - 1 || jokerHolds ? run : 0, doneThisWeek: last >= thisWeek, jokerHolds };
}

/**
 * `stats` : { dates, followers, encouragements, helped, invited }. `helped` ou
 * `invited` vaut null quand la base n'a pas l'information : famille masquée.
 */
export function computeRewards(stats, now = Date.now()) {
  const streak = weeklyStreak(stats.dates, now);
  const followers = Number(stats.followers) || 0;
  // `reached` donne les médailles, `progress` compte vers la suivante (une série interrompue repart de zéro).
  const values = {
    parcours: { reached: stats.dates.length, progress: stats.dates.length },
    regularite: { reached: streak.best, progress: streak.current },
    entraide: { reached: stats.helped, progress: stats.helped },
    elan: { reached: stats.encouragements, progress: stats.encouragements },
    ambassadeur: { reached: stats.invited ?? null, progress: stats.invited },
  };
  const families = FAMILIES.filter((family) => values[family.key].reached !== null).map((family) => {
    const { reached, progress } = values[family.key];
    const levels = family.levels.map((level) => ({ ...level, earned: reached >= level.goal && followers >= (level.followers || 0) }));
    const next = levels.find((level) => !level.earned) || null;
    return {
      ...family,
      levels,
      progress,
      followers,
      current: levels.filter((level) => level.earned).at(-1) || null,
      next,
      missing: next ? Math.max(0, next.goal - progress) : 0,
      missingFollowers: next ? Math.max(0, (next.followers || 0) - followers) : 0,
      ratio: next ? Math.min(1, progress / next.goal, next.followers ? followers / next.followers : 1) : 1,
    };
  });
  return { families, streak };
}

export const earnedKeys = (rewards) =>
  rewards.families.flatMap((family) => family.levels.filter((level) => level.earned).map((level) => `${family.key}:${level.key}`));

/** La médaille la plus proche, celle à mettre en avant. */
export const closestReward = (rewards) =>
  rewards.families.filter((family) => family.next).sort((a, b) => b.ratio - a.ratio)[0] || null;

// ---------------------------------------------------------------- Médailles déjà annoncées

const seenKey = (userId) => `xera1-rewards:${userId}`;

/**
 * Médailles gagnées depuis le dernier passage. Au premier passage sur un
 * appareil, tout est noté sans annonce : on ne fête pas d'anciennes médailles.
 */
export function newRewards(userId, rewards, storage = globalThis.localStorage) {
  try {
    const raw = storage.getItem(seenKey(userId));
    if (raw === null) {
      markRewardsSeen(userId, rewards, storage);
      return [];
    }
    const seen = new Set(JSON.parse(raw));
    return rewards.families.flatMap((family) =>
      family.levels.filter((level) => level.earned && !seen.has(`${family.key}:${level.key}`)).map((level) => ({ family, level })));
  } catch {
    return [];
  }
}

/** Une médaille annoncée le reste, même si un compteur redescend ensuite. */
export function markRewardsSeen(userId, rewards, storage = globalThis.localStorage) {
  try {
    const seen = JSON.parse(storage.getItem(seenKey(userId)) || '[]');
    storage.setItem(seenKey(userId), JSON.stringify([...new Set([...seen, ...earnedKeys(rewards)])]));
  } catch {
    /* sans mémoire, aucune annonce */
  }
}
