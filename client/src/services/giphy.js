const GIPHY_API_URL = 'https://api.giphy.com/v1/gifs';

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

export async function fetchGiphyGifs(query = '', { signal, apiKey = import.meta.env?.VITE_GIPHY_API_KEY, fetchImpl = globalThis.fetch } = {}) {
  const key = String(apiKey || '').trim();
  if (!key) throw new Error('La recherche GIPHY n’est pas configurée. Ajoutez VITE_GIPHY_API_KEY à client/.env.local.');

  const term = String(query || '').trim();
  if (term.length > 50) throw new Error('La recherche GIPHY est limitée à 50 caractères.');

  const params = new URLSearchParams({
    api_key: key,
    limit: '24',
    rating: 'g',
    lang: 'fr',
  });
  const endpoint = term ? 'search' : 'trending';
  if (term) params.set('q', term);

  const response = await fetchImpl(`${GIPHY_API_URL}/${endpoint}?${params}`, {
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
  return payload.data.map(normalizeGiphyGif).filter(Boolean);
}
