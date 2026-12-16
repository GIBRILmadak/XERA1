/** Publication en une phrase : le titre, demandé par le reste de l'application, en est tiré. */
const MAX_TITLE = 90;

export function titleFromText(text) {
  const clean = String(text || '')
    .replace(/(?:https?:\/\/|www\.)\S+/gi, ' ')
    .replace(/#[\p{L}\p{N}_]+/gu, ' ');
  const line = clean.split(/\n/).map((part) => part.replace(/\s+/g, ' ').trim()).find(Boolean) || '';
  const sentence = line.match(/^.{8,}?[.!?…](?=\s|$)/u)?.[0] || line;
  const title = sentence.replace(/[.\s]+$/, '');
  if (title.length <= MAX_TITLE) return title;
  return `${title.slice(0, MAX_TITLE - 1).replace(/\s+\S*$/, '')}…`;
}

/** Titre tiré du texte : inutile de l'afficher au-dessus de la même phrase. */
export const hasAutoTitle = (content) => content?.metadata?.auto_title === true && Boolean(String(content.description || '').trim());
