/*
 * Service worker de XERA1 : mode hors connexion et notifications push.
 * Les notifications sont préparées par server/push-service.js.
 */
const SHELL_CACHE = 'xera1-shell-v10';
const SHELL_KEY = '/__application';
const SHELL_MAX_ENTRIES = 300;
const NETWORK_TIMEOUT_MS = 4000;
const PAGE_TIMEOUT_MS = 8000;
const PRECACHE_URLS = ['/manifest.json', '/icons/logo-192x192.png', '/icons/logo-512x512.png'];

// Images Supabase déjà vues : leur nom est unique, elles ne changent jamais.
const MEDIA_CACHE = 'xera1-media-v1';
const MEDIA_MAX_ENTRIES = 400;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    await Promise.allSettled(PRECACHE_URLS.map((url) => cache.add(url)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => /^xera1?-shell-/.test(key) && key !== SHELL_CACHE).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

// ------------------------------------------------------------ Hors connexion

async function trim(cache, max) {
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - max)).map((key) => cache.delete(key)));
}

const after = (ms) => new Promise((_, reject) => { setTimeout(() => reject(new Error('timeout')), ms); });

/** Réseau d'abord ; la copie gardée sert si le réseau échoue ou traîne. */
async function networkFirst(request, { key = request, timeout, keep = (response) => response.ok }) {
  const cache = await caches.open(SHELL_CACHE);
  const copy = await cache.match(key);
  const network = fetch(request).then((response) => {
    if (keep(response)) cache.put(key, response.clone()).catch(() => {});
    return response;
  });
  network.catch(() => {});
  try {
    return copy ? await Promise.race([network, after(timeout)]) : await network;
  } catch {
    return copy || Response.error();
  }
}

/** Copie d'abord, pour les fichiers dont le nom change avec le contenu. */
async function cacheFirst(request, name, max, load) {
  const cache = await caches.open(name);
  const copy = await cache.match(request.url);
  if (copy) return copy;
  let response;
  try {
    response = await load();
  } catch {
    return fetch(request);
  }
  const type = response.headers.get('content-type') || '';
  // Une page HTML à la place d'un fichier signale une version qui n'existe plus.
  if (response.ok && !type.includes('text/html')) {
    cache.put(request.url, response.clone()).then(() => trim(cache, max)).catch(() => {});
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);

  if (url.hostname.endsWith('.supabase.co') && url.pathname.startsWith('/storage/v1/object/public/')) {
    if (request.destination === 'image' || /\.(jpe?g|png|webp|gif|avif)$/i.test(url.pathname)) {
      // Réponse CORS, et non opaque : elle ne gonfle pas l'espace utilisé.
      event.respondWith(cacheFirst(request, MEDIA_CACHE, MEDIA_MAX_ENTRIES, () => fetch(request.url, { mode: 'cors', credentials: 'omit' })));
    }
    return;
  }

  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') {
    // Toutes les adresses rendent la même application : une seule copie suffit.
    event.respondWith(networkFirst(request, {
      key: SHELL_KEY,
      timeout: PAGE_TIMEOUT_MS,
      keep: (response) => response.ok && (response.headers.get('content-type') || '').includes('text/html'),
    }));
  } else if (url.pathname.startsWith('/assets/')) {
    event.respondWith(cacheFirst(request, SHELL_CACHE, SHELL_MAX_ENTRIES, () => fetch(request)));
  } else if (/^\/(icons|animations|avatars)\/.+\.(svg|png|jpe?g|webp|lottie)$/i.test(decodeURI(url.pathname))) {
    event.respondWith(networkFirst(request, { timeout: NETWORK_TIMEOUT_MS }));
  }
});

// ------------------------------------------------------------ Notifications push

/** Safari retire l'autorisation d'un site qui reçoit un push sans rien afficher. */
const MUST_SHOW = /iPad|iPhone|iPod/.test(self.navigator.userAgent)
  || (/Safari/.test(self.navigator.userAgent) && !/Chrome|Chromium|Edg|Android/.test(self.navigator.userAgent));

const windows = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true });

/** Adresse de destination, toujours sur XERA1. */
function destination(raw) {
  try {
    const url = new URL(raw || '/notifications', self.location.origin);
    if (url.origin === self.location.origin) return url.href;
  } catch {
    // adresse illisible
  }
  return `${self.location.origin}/notifications`;
}

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data?.json() || {};
  } catch {
    payload = { body: event.data?.text() || '' };
  }
  event.waitUntil((async () => {
    const open = await windows();
    for (const client of open) client.postMessage({ type: 'XERA_PUSH', payload });
    if (Number.isFinite(payload.unread)) {
      await (payload.unread > 0 ? self.navigator.setAppBadge?.(payload.unread) : self.navigator.clearAppBadge?.())?.catch(() => {});
    }
    // L'application déjà sous les yeux affiche elle-même la nouvelle activité.
    const visible = open.some((client) => client.visibilityState === 'visible');
    if (visible && !payload.test && !MUST_SHOW) return;
    await self.registration.showNotification(payload.title || 'XERA1', {
      body: payload.body || '',
      icon: '/icons/logo-192x192.png',
      badge: '/icons/badge-96x96.png',
      tag: payload.tag || undefined,
      renotify: Boolean(payload.tag && payload.renotify),
      lang: payload.lang || undefined,
      data: { url: payload.url || '/notifications' },
    });
  })());
});

/** Demande à l'onglet d'ouvrir la page sans se recharger ; false s'il ne répond pas. */
function openInside(client, url) {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve(false), 1200);
    channel.port1.onmessage = () => {
      clearTimeout(timer);
      resolve(true);
    };
    client.postMessage({ type: 'XERA_OPEN', url }, [channel.port2]);
  });
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = destination(event.notification.data?.url);
  event.waitUntil((async () => {
    const open = await windows();
    const client = open.find((item) => item.focused) || open.find((item) => item.visibilityState === 'visible') || open[0];
    if (!client) return self.clients.openWindow(url);
    const focused = await client.focus().catch(() => client);
    if (await openInside(focused, url)) return undefined;
    return focused.navigate(url).catch(() => self.clients.openWindow(url));
  })());
});

// Le navigateur a remplacé l'adresse d'envoi : on se réabonne, puis l'application
// l'enregistre (tout de suite si elle est ouverte, sinon à sa prochaine ouverture).
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil((async () => {
    const key = event.oldSubscription?.options?.applicationServerKey;
    if (!event.newSubscription && key) {
      await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    }
    for (const client of await windows()) client.postMessage({ type: 'XERA_PUSH_RESUBSCRIBE' });
  })().catch(() => {}));
});
