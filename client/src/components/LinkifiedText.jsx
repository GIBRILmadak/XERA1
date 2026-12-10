import { Link } from 'react-router-dom';

const URL_PATTERN = /(?:https?:\/\/|www\.)[^\s<>"']+/gi;

function splitTrailingPunctuation(value) {
  let url = value;
  let suffix = '';

  while (/[.,!?;:]$/.test(url) || (url.endsWith(')') && (url.match(/\(/g) || []).length < (url.match(/\)/g) || []).length)) {
    suffix = url.slice(-1) + suffix;
    url = url.slice(0, -1);
  }

  return { url, suffix };
}

function urlRanges(text) {
  const ranges = [];
  URL_PATTERN.lastIndex = 0;
  let match;
  while ((match = URL_PATTERN.exec(text))) {
    const { url } = splitTrailingPunctuation(match[0]);
    if (!url) continue;
    const href = /^www\./i.test(url) ? `https://${url}` : url;
    try {
      const parsed = new URL(href);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;
    } catch {
      continue;
    }
    ranges.push({ start: match.index, end: match.index + url.length, kind: 'url', href, text: url });
  }
  return ranges;
}

function mentionRanges(text, mentions, occupiedRanges) {
  const groups = new Map();
  for (const mention of Array.isArray(mentions) ? mentions : []) {
    const token = String(mention?.token || '').trim();
    const id = String(mention?.id || '').trim();
    if (!token.startsWith('@') || !id || !['user', 'page'].includes(mention.type)) continue;
    if (!groups.has(token)) groups.set(token, []);
    groups.get(token).push(mention);
  }

  const ranges = [];
  for (const [token, targets] of groups) {
    let cursor = 0;
    let occurrence = 0;
    while (cursor < text.length) {
      const start = text.indexOf(token, cursor);
      if (start < 0) break;
      const end = start + token.length;
      const before = start > 0 ? text[start - 1] : '';
      const after = text[end] || '';
      const validBoundary = !/[\p{L}\p{N}_.@]/u.test(before) && !/[\p{L}\p{N}_]/u.test(after);
      const overlaps = occupiedRanges.some((range) => start < range.end && end > range.start);
      cursor = end;
      if (!validBoundary || overlaps) continue;
      const target = targets[Math.min(occurrence, targets.length - 1)];
      occurrence += 1;
      ranges.push({ start, end, kind: 'mention', target, text: token });
    }
  }
  return ranges;
}

/** Rend les URL externes et les mentions enregistrées comme des liens sûrs. */
export default function LinkifiedText({ children, mentions = [], className = 'post-text-link' }) {
  const text = String(children ?? '');
  const parts = [];
  let cursor = 0;
  const urls = urlRanges(text);
  const ranges = [...urls, ...mentionRanges(text, mentions, urls)]
    .sort((a, b) => a.start - b.start || b.end - a.end);

  for (const range of ranges) {
    if (range.start < cursor) continue;
    if (range.start > cursor) parts.push(text.slice(cursor, range.start));
    if (range.kind === 'url') {
      parts.push(
        <a key={`url-${range.start}`} className={className} href={range.href} target="_blank" rel="noopener noreferrer">
          {range.text}
        </a>,
      );
    } else {
      const href = range.target.type === 'page'
        ? `/page/${encodeURIComponent(range.target.slug || range.target.id)}`
        : `/u/${encodeURIComponent(range.target.id)}`;
      parts.push(
        <Link key={`mention-${range.start}`} className="post-mention-link" to={href} title={range.target.label || range.target.name}>
          {range.text}
        </Link>,
      );
    }
    cursor = range.end;
  }

  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts.length ? parts : text;
}
