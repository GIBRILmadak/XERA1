import assert from 'node:assert/strict';
import test from 'node:test';
import { canUseProfileGifs, isGifProfileMediaUrl } from '../client/src/lib/planEntitlements.js';
import { fetchGiphyGifs, fetchGiphyStickers, normalizeGiphyGif, normalizeGiphySticker } from '../client/src/services/giphy.js';

test('profile GIF entitlement requires an active qualifying plan', () => {
  assert.equal(canUseProfileGifs({ plan: 'medium', plan_status: 'active' }), true);
  assert.equal(canUseProfileGifs({ plan: 'medium', plan_status: 'active', plan_ends_at: '2099-01-01' }), true);
  assert.equal(canUseProfileGifs({
    plan: 'medium',
    plan_status: 'active',
    plan_ends_at: '2000-01-01',
    subscription_grace_until: '2099-01-01',
  }), true);
  assert.equal(canUseProfileGifs({ plan: 'elite', plan_status: 'gifted' }), false);
  assert.equal(canUseProfileGifs({ plan: 'elite', plan_status: 'offered' }), false);
  assert.equal(canUseProfileGifs({ plan: 'pro', plan_status: 'active', plan_ends_at: '2000-01-01' }), false);
  assert.equal(canUseProfileGifs({ plan: 'standard', plan_status: 'active' }), false);
  assert.equal(canUseProfileGifs(null), false);
});

test('recognizes GIF URLs with query strings for profile display gating', () => {
  assert.equal(isGifProfileMediaUrl('https://media.giphy.com/profile.gif?token=x'), true);
  assert.equal(isGifProfileMediaUrl({ url: 'https://storage.example/avatar.png' }), false);
  assert.equal(isGifProfileMediaUrl('https://storage.example/avatar.gif.webp'), false);
});

test('normalizes GIF results and rejects untrusted or non-GIF media URLs', () => {
  const gif = normalizeGiphyGif({
    id: 'abc123',
    title: 'Build success',
    images: {
      downsized_large: { url: 'https://media1.giphy.com/media/abc123/giphy.gif?x=1' },
      fixed_width_small_still: { url: 'https://media1.giphy.com/media/abc123/200_s.gif' },
    },
  });
  assert.equal(gif.gifUrl, 'https://media1.giphy.com/media/abc123/giphy.gif?x=1');
  assert.equal(gif.previewUrl, 'https://media1.giphy.com/media/abc123/200_s.gif');
  assert.equal(normalizeGiphyGif({ images: { original: { url: 'http://media.giphy.com/x.gif' } } }), null);
  assert.equal(normalizeGiphyGif({ images: { original: { url: 'https://media.giphy.com/x.jpg' } } }), null);
  assert.equal(normalizeGiphyGif({ images: { original: { url: 'https://giphy.com.example/x.gif' } } }), null);
});

test('search requests use GIPHY search parameters and return normalized results', async () => {
  let requestUrl;
  const gifs = await fetchGiphyGifs('  victoire  ', {
    apiKey: 'public-test-key',
    fetchImpl: async (url) => {
      requestUrl = new URL(url);
      return {
        ok: true,
        json: async () => ({
          data: [{
            id: 'abc123',
            images: { original: { url: 'https://media.giphy.com/media/abc123/giphy.gif' } },
          }],
        }),
      };
    },
  });

  assert.equal(requestUrl.pathname, '/v1/gifs/search');
  assert.equal(requestUrl.searchParams.get('q'), 'victoire');
  assert.equal(requestUrl.searchParams.get('api_key'), 'public-test-key');
  assert.equal(requestUrl.searchParams.get('rating'), 'g');
  assert.equal(requestUrl.searchParams.get('lang'), 'fr');
  assert.equal(requestUrl.searchParams.get('limit'), '24');
  assert.equal(gifs.length, 1);
  assert.equal(gifs[0].gifUrl, 'https://media.giphy.com/media/abc123/giphy.gif');
});

test('empty query loads trending GIFs and API failures remain explicit', async () => {
  let requestUrl;
  await fetchGiphyGifs('', {
    apiKey: 'public-test-key',
    fetchImpl: async (url) => {
      requestUrl = new URL(url);
      return { ok: true, json: async () => ({ data: [] }) };
    },
  });
  assert.equal(requestUrl.pathname, '/v1/gifs/trending');

  await assert.rejects(
    fetchGiphyGifs('hello', {
      apiKey: 'public-test-key',
      fetchImpl: async () => ({ ok: false, status: 429 }),
    }),
    /temporairement limitée/,
  );
});

test('normalizes sticker media and uses the GIPHY stickers API', async () => {
  const sticker = normalizeGiphySticker({
    id: 'sticker-1',
    title: 'Rocket',
    images: {
      fixed_height: { url: 'https://media2.giphy.com/media/sticker-1/giphy.webp?x=1' },
      fixed_width_small: { url: 'https://media2.giphy.com/media/sticker-1/100w.webp' },
    },
  });
  assert.equal(sticker.gifUrl, 'https://media2.giphy.com/media/sticker-1/giphy.webp?x=1');
  assert.equal(sticker.previewUrl, 'https://media2.giphy.com/media/sticker-1/100w.webp');
  assert.equal(normalizeGiphySticker({ images: { original: { url: 'https://cdn.example/sticker.png' } } }), null);

  let requestUrl;
  const stickers = await fetchGiphyStickers('fusée', {
    apiKey: 'public-test-key',
    fetchImpl: async (url) => {
      requestUrl = new URL(url);
      return { ok: true, json: async () => ({ data: [{ id: 'sticker-1', images: { original: { url: 'https://media.giphy.com/media/sticker-1/giphy.gif' } } }] }) };
    },
  });
  assert.equal(requestUrl.pathname, '/v1/stickers/search');
  assert.equal(requestUrl.searchParams.get('q'), 'fusée');
  assert.equal(stickers.length, 1);
});

test('uses the public app key when no environment override is set', async () => {
  let requestUrl;
  await fetchGiphyGifs('hello', {
    apiKey: undefined,
    fetchImpl: async (url) => {
      requestUrl = new URL(url);
      return { ok: true, json: async () => ({ data: [] }) };
    },
  });
  assert.ok(requestUrl.searchParams.get('api_key'));
});
