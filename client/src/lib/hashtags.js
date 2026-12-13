const URL_PATTERN = /(?:https?:\/\/|www\.)[^\s<>"']+/giu;
const HASHTAG_PATTERN = /(^|[^\p{L}\p{N}_#])#([\p{L}\p{N}][\p{L}\p{N}_-]{0,49})/gu;

/** Retourne les hashtags visibles, en ignorant les fragments d'URL. */
export function findHashtags(value) {
  const text = String(value ?? '');
  const urls = [];
  URL_PATTERN.lastIndex = 0;
  for (const match of text.matchAll(URL_PATTERN)) {
    urls.push({ start: match.index, end: match.index + match[0].length });
  }

  const found = [];
  HASHTAG_PATTERN.lastIndex = 0;
  for (const match of text.matchAll(HASHTAG_PATTERN)) {
    const start = match.index + match[1].length;
    const end = start + match[0].length - match[1].length;
    if (urls.some((url) => start < url.end && end > url.start)) continue;
    found.push({
      start,
      end,
      text: `#${match[2]}`,
      value: match[2],
      normalized: match[2].toLowerCase(),
    });
  }
  return found;
}

/** Tags normalisés et bornés, prêts à être stockés dans content.tags. */
export function extractHashtags(value) {
  return [...new Set(findHashtags(value).map((tag) => tag.normalized))].slice(0, 20);
}
