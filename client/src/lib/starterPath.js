/** Parcours « Mes 3 premières preuves », domaines et débuts de phrases. */
export const STARTER_GOAL = 3;
const DAY_MS = 864e5;

export const STARTER_STEPS = [
  { question: 'Sur quoi travaillez-vous ?', hint: 'Une photo et une phrase suffisent, même si rien n’est fini.', placeholder: 'Ex. Je prépare l’ouverture de mon atelier de couture.', waitDays: 0 },
  { question: 'Qu’est-ce qui a avancé ou bloqué ?', hint: 'Un obstacle intéresse autant qu’une réussite.', placeholder: 'Ex. La machine est arrivée, mais il me manque encore le tissu.', waitDays: 2 },
  { question: 'Montrez l’avant et l’après', hint: 'Comparez avec votre première preuve : le chemin parcouru se voit.', placeholder: 'Ex. Il y a une semaine la pièce était vide, aujourd’hui je reçois ma première cliente.', waitDays: 4 },
];

/**
 * Où en est le membre. `posts` : ses publications, de la plus ancienne à la plus
 * récente. `readyInDays` : jours conseillés avant l'étape suivante (0 : maintenant).
 */
export function starterProgress(posts, now = Date.now()) {
  const done = Math.min(STARTER_GOAL, posts?.length || 0);
  if (done >= STARTER_GOAL) return { done, step: null, readyInDays: 0 };
  const step = { ...STARTER_STEPS[done], number: done + 1 };
  const last = Date.parse(posts?.[done - 1]?.created_at || '');
  const wait = Number.isFinite(last) ? Math.ceil((last + step.waitDays * DAY_MS - now) / DAY_MS) : 0;
  return { done, step, readyInDays: Math.max(0, wait) };
}

/** `keywords` : mots cherchés dans le titre et la présentation des membres déjà inscrits. */
export const DOMAINS = [
  { key: 'tech', label: 'Tech et applis', icon: 'code', keywords: ['développ', 'logiciel', 'informatique', 'data', 'mobile', 'web', 'software', 'developer', 'tech'] },
  { key: 'design', label: 'Design et image', icon: 'palette', keywords: ['design', 'graphis', 'photo', 'vidéo', 'illustrat', 'motion'] },
  { key: 'business', label: 'Commerce et services', icon: 'store', keywords: ['commerce', 'entrepreneur', 'business', 'vente', 'boutique', 'marketing', 'startup'] },
  { key: 'craft', label: 'Artisanat et mode', icon: 'scissors', keywords: ['artisan', 'couture', 'bijou', 'menuis', 'styliste', 'fashion'] },
  { key: 'food', label: 'Agriculture et cuisine', icon: 'sprout', keywords: ['agricult', 'agritech', 'cuisine', 'restaurant', 'élevage', 'traiteur', 'food'] },
  { key: 'engineering', label: 'Construction et énergie', icon: 'hardhat', keywords: ['ingénieur', 'énergie', 'solaire', 'architect', 'hardware', 'électr', 'construction'] },
  { key: 'education', label: 'Études et formation', icon: 'graduation', keywords: ['étudiant', 'formation', 'enseign', 'professeur', 'éducation', 'student', 'recherche'] },
  { key: 'arts', label: 'Musique et écriture', icon: 'music', keywords: ['musique', 'artiste', 'écriv', 'auteur', 'chanteu', 'podcast', 'beatmaker'] },
  { key: 'social', label: 'Santé et associations', icon: 'handshake', keywords: ['santé', 'associat', 'infirm', 'médecin', 'social', 'communaut'] },
  { key: 'other', label: 'Autre chose', icon: 'shapes', keywords: [] },
];

export const domainOf = (user) => DOMAINS.find((domain) => domain.key === user?.profile_preferences?.domain) || null;

const COMMON_STARTERS = {
  success: ['Aujourd’hui j’ai terminé', 'Pour la première fois,', 'Avant / après :'],
  failure: ['Je bloque sur', 'J’ai essayé, mais', 'Il me manque'],
  pause: ['Je fais une pause parce que', 'Je reprendrai quand', 'En attendant,'],
};
const DOMAIN_STARTERS = {
  tech: { success: ['La nouvelle fonction marche :'], failure: ['Le bug du jour :'] },
  design: { success: ['Nouvelle version du visuel :'], failure: ['J’hésite entre deux versions :'] },
  business: { success: ['Première vente de la semaine :'], failure: ['Mes clients me disent que'] },
  craft: { success: ['La pièce est finie :'], failure: ['La matière me pose problème :'] },
  food: { success: ['La récolte ou la recette du jour :'], failure: ['Cette fois, ça n’a pas pris :'] },
  engineering: { success: ['Le montage tient :'], failure: ['Le test n’a pas passé :'] },
  education: { success: ['J’ai enfin compris'], failure: ['Je ne comprends pas encore'] },
  arts: { success: ['Nouveau morceau ou texte :'], failure: ['Je cherche encore la fin de'] },
  social: { success: ['Cette semaine, nous avons aidé'], failure: ['Nous cherchons des bénévoles pour'] },
};

/** Débuts de phrases selon l'état choisi et le domaine du membre. */
export function sentenceStarters(state, domainKey) {
  const key = COMMON_STARTERS[state] ? state : 'success';
  return [...(DOMAIN_STARTERS[domainKey]?.[key] || []), ...COMMON_STARTERS[key]];
}

// ---------------------------------------------------------------- Accueil des nouveaux

const WELCOME_WINDOW_MS = 3 * DAY_MS;
const welcomeKey = (userId) => `xera1-welcome:${userId}`;

/** Accueil proposé une seule fois, aux comptes créés depuis moins de trois jours. */
export function needsWelcome(user, now = Date.now(), storage = globalThis.localStorage) {
  const createdAt = Date.parse(user?.created_at || '');
  if (!user?.id || !Number.isFinite(createdAt) || now - createdAt > WELCOME_WINDOW_MS || domainOf(user)) return false;
  try {
    return !storage.getItem(welcomeKey(user.id));
  } catch {
    return false;
  }
}

export function markWelcomed(userId, storage = globalThis.localStorage) {
  try {
    storage.setItem(welcomeKey(userId), '1');
  } catch {
    /* sans stockage, needsWelcome ne propose rien */
  }
}
