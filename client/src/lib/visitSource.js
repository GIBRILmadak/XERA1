/** D'où vient une visite de profil : l'écran ouvert juste avant, et la preuve touchée. */
let previous = null;
let current = null;
let opened = null;

/** À chaque changement d'écran. */
export function noteScreen(path) {
  if (path === current) return;
  previous = current;
  current = path;
}

/** Le membre a touché le nom de l'auteur d'une preuve. */
export function noteOpenedPost(contentId, now = Date.now()) {
  opened = { contentId, at: now };
}

const SOURCES = [
  [/^\/(accueil)?$/, 'feed'],
  [/^\/(share|post)\//, 'post'],
  [/^\/(explorer|talents|encourager)/, 'explore'],
  [/^\/(arc|invitation|page)\//, 'project'],
  [/^\/(defis|vendredi|notifications|u)/, 'community'],
  [/^\/messages/, 'message'],
];

/** `screen` : l'adresse du profil visité. Sans écran précédent, la personne vient d'un lien. */
export function visitSource(screen, now = Date.now()) {
  const from = current === screen ? previous : current;
  const contentId = opened && now - opened.at < 30_000 ? opened.contentId : null;
  opened = null;
  if (!from) return { source: 'link', contentId };
  return { source: SOURCES.find(([pattern]) => pattern.test(from))?.[1] || 'other', contentId };
}
