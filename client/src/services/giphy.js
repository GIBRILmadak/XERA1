import { lang } from '../lib/i18n.js';

const GIPHY_API_URL = 'https://api.giphy.com/v1/gifs';
const PUBLIC_GIPHY_API_KEY = 'sGKfDJdooijPd6kTaze6iZaQgQWvggz2';

function giphyUrl(value, gifOnly = false) {
  try {
    const url = new URL(String(value || ''));
    const isGiphyHost = url.hostname === 'giphy.com' || url.hostname.endsWith('.giphy.com');
    if (url.protocol !== 'https:' || !isGiphyHost || (gifOnly && !/\.gif$/i.test(url.pathname))) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function normalizeGiphyGif(gif) {
  const images = gif?.images || {};
  const gifUrl = giphyUrl(images.downsized_large?.url, true) || giphyUrl(images.original?.url, true);
  if (!gifUrl) return null;

  const previewUrl = giphyUrl(images.fixed_width_small_still?.url)
    || giphyUrl(images.fixed_width_still?.url)
    || giphyUrl(images.fixed_width?.url)
    || gifUrl;

  return {
    id: String(gif.id || gifUrl),
    title: String(gif.title || 'GIF'),
    gifUrl,
    previewUrl,
  };
}

export function normalizeGiphySticker(sticker) {
  const images = sticker?.images || {};
  const stickerUrl = [
    images.fixed_height?.url,
    images.downsized_medium?.url,
    images.original?.url,
  ].map((value) => giphyUrl(value)).find((value) => value && /\.(gif|webp|png)(\?|$)/i.test(value));
  if (!stickerUrl) return null;
  const previewUrl = giphyUrl(images.fixed_width_small?.url)
    || giphyUrl(images.fixed_height_small?.url)
    || stickerUrl;
  return {
    id: String(sticker.id || stickerUrl),
    title: String(sticker.title || 'Sticker'),
    gifUrl: stickerUrl,
    previewUrl,
  };
}

async function fetchGiphyContent(query, { signal, apiKey = import.meta.env?.VITE_GIPHY_API_KEY || PUBLIC_GIPHY_API_KEY, fetchImpl = globalThis.fetch } = {}, { kind = 'gifs', normalize = normalizeGiphyGif } = {}) {
  const key = String(apiKey || '').trim();

  const term = String(query || '').trim();
  if (term.length > 50) throw new Error('La recherche GIPHY est limitée à 50 caractères.');

  const params = new URLSearchParams({
    api_key: key,
    limit: '24',
    rating: 'g',
    lang,
  });
  const endpoint = `${term ? 'search' : 'trending'}`;
  if (term) params.set('q', term);

  const response = await fetchImpl(`${GIPHY_API_URL.replace(/\/gifs$/, `/${kind}`)}/${endpoint}?${params}`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    const message = response.status === 429
      ? 'La recherche GIPHY est temporairement limitée. Réessayez dans un instant.'
      : response.status === 403
        ? 'La clé GIPHY a été refusée. Vérifiez la configuration de l’application.'
        : `La recherche GIPHY a échoué (HTTP ${response.status}).`;
    throw new Error(message);
  }

  const payload = await response.json();
  if (!Array.isArray(payload?.data)) throw new Error('La réponse de GIPHY est invalide.');
  return payload.data.map(normalize).filter(Boolean);
}

export function fetchGiphyGifs(query = '', options = {}) {
  return fetchGiphyContent(query, options, { kind: 'gifs', normalize: normalizeGiphyGif });
}

export function fetchGiphyStickers(query = '', options = {}) {
  return fetchGiphyContent(query, options, { kind: 'stickers', normalize: normalizeGiphySticker });
}
