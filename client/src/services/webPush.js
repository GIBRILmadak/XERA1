import { Capacitor } from '@capacitor/core';
import { lang } from '../lib/i18n';
import { apiFetch } from './api';
import { DEMO } from './demo';

/*
 * Notifications push du navigateur. L'affichage se passe dans public/sw.js,
 * l'envoi dans server/push-service.js. L'application Android / iOS passe par
 * nativePush.js ; les deux partagent les réglages de cet appareil.
 */

/** Compte pour lequel les push sont voulus sur ce navigateur. */
const OWNER_KEY = 'xera1-web-push-user';
const OPTIONS_KEY = 'xera1-push-options';
const CHOICE_KEY = 'xera1-push-choice';
/** L'état des notifications a changé sur cet appareil. */
export const PUSH_CHANGED_EVENT = 'xera1:push-changed';

const read = (key) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key, value) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Réglage non mémorisé : il sera demandé à nouveau.
  }
};

/** Sur cet appareil : 'asked' = déjà proposé, 'off' = refusé ou coupé. */
export const readPushChoice = (userId) => read(`${CHOICE_KEY}:${userId}`);
export const savePushChoice = (userId, choice) => write(`${CHOICE_KEY}:${userId}`, choice);

/** Réglages de cet appareil : contenu des messages affiché, rappels reçus. */
export function readPushOptions() {
  try {
    return { showPreview: true, reminders: true, ...JSON.parse(read(OPTIONS_KEY) || '{}') };
  } catch {
    return { showPreview: true, reminders: true };
  }
}

export function savePushOptions(options) {
  write(OPTIONS_KEY, JSON.stringify(options));
}

/** Ce que le serveur doit savoir de cet appareil pour écrire la notification. */
export function pushDeviceInfo() {
  return {
    ...readPushOptions(),
    lang,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  };
}

/** 'ok', 'install' (iPhone : à ajouter à l'écran d'accueil d'abord) ou 'unsupported'. */
export function webPushSupport() {
  if (Capacitor.isNativePlatform()) return 'unsupported';
  if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) return 'ok';
  const iOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  return iOS ? 'install' : 'unsupported';
}

export const webPushPermission = () => ('Notification' in window ? Notification.permission : 'denied');

export const isWebPushEnabled = (userId) =>
  Boolean(userId) && webPushSupport() === 'ok' && webPushPermission() === 'granted' && read(OWNER_KEY) === userId;

async function registration() {
  const timeout = new Promise((_, reject) => {
    setTimeout(() => reject(new Error('XERA1 n’est pas encore prêt sur ce navigateur. Rechargez la page puis réessayez.')), 10000);
  });
  return Promise.race([navigator.serviceWorker.ready, timeout]);
}

function keyBytes(base64url) {
  const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')), (c) => c.charCodeAt(0));
}

const sameKey = (subscription, key) => {
  const current = subscription.options?.applicationServerKey;
  if (!current) return true;
  const bytes = new Uint8Array(current);
  return bytes.length === key.length && bytes.every((value, index) => value === key[index]);
};

/** Abonne ce navigateur si besoin, puis l'enregistre sur le serveur. */
async function register() {
  if (DEMO) return; // démonstration : pas de serveur
  const { enabled, publicKey } = await apiFetch('/api/push/config', { auth: false });
  if (!enabled || !publicKey) throw new Error('Les notifications push ne sont pas encore activées sur XERA1.');
  const key = keyBytes(publicKey);
  const { pushManager } = await registration();
  let subscription = await pushManager.getSubscription();
  if (subscription && !sameKey(subscription, key)) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ||= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await apiFetch('/api/push/subscribe', { method: 'POST', body: { subscription: subscription.toJSON(), ...pushDeviceInfo() } });
}

/** À appeler directement depuis un appui : le navigateur l'exige pour demander l'accord. */
export async function enableWebPush(userId) {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return { enabled: false, reason: permission };
  await register();
  write(OWNER_KEY, userId);
  return { enabled: true };
}

async function forgetDevice() {
  if (DEMO) return;
  const { pushManager } = await registration();
  const subscription = await pushManager.getSubscription();
  if (!subscription) return;
  try {
    await apiFetch('/api/push/subscribe', { method: 'DELETE', body: { endpoint: subscription.endpoint }, timeout: 5000 });
  } catch {
    // Le serveur oubliera l'appareil au premier envoi refusé.
  }
  await subscription.unsubscribe();
}

export async function disableWebPush() {
  write(OWNER_KEY, null);
  await forgetDevice();
}

/** À la déconnexion : plus rien n'arrive ici, mais le choix est retrouvé au retour du compte. */
export async function pauseWebPush() {
  if (webPushSupport() === 'ok' && read(OWNER_KEY)) await forgetDevice();
}

/**
 * À l'ouverture : les notifications sont actives par défaut dès que le navigateur
 * les autorise, sauf si la personne les a coupées.
 */
export async function syncWebPush(userId) {
  if (webPushSupport() !== 'ok' || webPushPermission() !== 'granted') return;
  if (readPushChoice(userId) === 'off') {
    if (read(OWNER_KEY)) await disableWebPush();
    return;
  }
  await register();
  if (read(OWNER_KEY) === userId) return;
  write(OWNER_KEY, userId);
  window.dispatchEvent(new Event(PUSH_CHANGED_EVENT));
}

/** Faut-il proposer les notifications ? 'ask', 'install' (iPhone) ou null. */
export async function webPushInvitation(userId) {
  const support = webPushSupport();
  if (support === 'unsupported' || readPushChoice(userId)) return null;
  if (support === 'ok' && webPushPermission() !== 'default') return null;
  if (!DEMO && !(await apiFetch('/api/push/config', { auth: false })).enabled) return null;
  return support === 'install' ? 'install' : 'ask';
}

/** Retire de l'écran les notifications déjà lues dans l'application. */
export async function clearShownNotifications(tagPrefix) {
  if (webPushSupport() !== 'ok') return;
  try {
    const current = await navigator.serviceWorker.getRegistration();
    const shown = (await current?.getNotifications()) || [];
    shown.filter((item) => item.tag.startsWith(tagPrefix)).forEach((item) => item.close());
  } catch {
    // simple confort
  }
}

// Actions qui préviennent quelqu'un. La base de données appelle déjà le serveur ;
// cet appel fait partir le push même si cet envoi-là est indisponible.
const NOTIFYING = /\/rest\/v1\/(dm_messages|followers|page_followers|streaming_sessions|content|arc_[a-z_]+|rpc\/(toggle_courage|xera1_claim_referral|xera1_accept_project_invite|send_dm[a-z_]*))(\?|$)/;
let dispatchTimer = null;

export function dispatchAfter(url, method = 'GET') {
  if (method === 'GET' || !NOTIFYING.test(String(url))) return;
  clearTimeout(dispatchTimer);
  dispatchTimer = setTimeout(() => {
    apiFetch('/api/push/dispatch', { method: 'POST', body: {} }).catch(() => {});
  }, 2500);
}
