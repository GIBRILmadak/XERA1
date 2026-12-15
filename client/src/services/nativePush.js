import { Capacitor, registerPlugin } from '@capacitor/core';
import { apiFetch } from './api';
import { pushDeviceInfo, readPushChoice } from './webPush';

export const NATIVE_PUSH_ENABLED_KEY = 'xera1-native-push-enabled';
export const NATIVE_PUSH_TOKEN_KEY = 'xera1-native-push-token';
export const NATIVE_PUSH_PENDING_REVOKE_KEY = 'xera1-native-push-pending-revoke';
export const NATIVE_PUSH_SETTING_EVENT = 'xera1:native-push-setting';
export const NATIVE_PUSH_ERROR_EVENT = 'xera1:native-push-error';
export const NATIVE_PUSH_RECEIVED_EVENT = 'xera1:native-push-received';

let activeRegistration = null;
const NativeNotificationSettings = registerPlugin('XeraNotificationSettings');

function emit(name, detail) {
  window.dispatchEvent(new CustomEvent(name, { detail }));
}

export function isNativePushEnabled() {
  try {
    return localStorage.getItem(NATIVE_PUSH_ENABLED_KEY) === 'on';
  } catch {
    return false;
  }
}

function saveEnabled(enabled) {
  try {
    localStorage.setItem(NATIVE_PUSH_ENABLED_KEY, enabled ? 'on' : 'off');
  } catch {
    // Le réglage reste en mémoire jusqu'à la fermeture de l'application.
  }
}

function saveToken(token) {
  try {
    localStorage.setItem(NATIVE_PUSH_TOKEN_KEY, token);
  } catch {
    // L'événement registration pourra fournir le jeton à nouveau au prochain démarrage.
  }
}

function readToken() {
  try {
    return localStorage.getItem(NATIVE_PUSH_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

function readPendingRevocation() {
  try {
    return JSON.parse(localStorage.getItem(NATIVE_PUSH_PENDING_REVOKE_KEY) || 'null');
  } catch {
    return null;
  }
}

export async function flushNativePushRevocation(userId) {
  const pending = readPendingRevocation();
  if (!pending?.token || pending.userId !== userId) return false;
  try {
    await apiFetch('/api/push/register-device', { method: 'DELETE', body: { token: pending.token } });
    localStorage.removeItem(NATIVE_PUSH_PENDING_REVOKE_KEY);
    return true;
  } catch {
    return false;
  }
}

async function removeListeners(registration) {
  if (!registration) return;
  await Promise.allSettled(registration.handles.map((handle) => handle.remove()));
}

export async function stopNativePush() {
  const previous = activeRegistration;
  activeRegistration = null;
  if (previous) await removeListeners(previous);
}

function openNotificationLink(rawLink) {
  const link = String(rawLink || '/notifications');
  try {
    const destination = new URL(link, 'https://xera1.xyz');
    const trustedOrigin = ['https://xera1.xyz', 'https://www.xera1.xyz'].includes(destination.origin);
    const sameApp = destination.origin === window.location.origin;
    if (!trustedOrigin && !sameApp) return;
    window.location.assign(`${destination.pathname}${destination.search}${destination.hash}`);
  } catch {
    window.location.assign('/notifications');
  }
}

async function syncToken(token, userId) {
  const value = String(token || '').trim();
  if (!value) return;
  saveToken(value);
  try {
    await apiFetch('/api/push/register-device', {
      method: 'POST',
      body: { token: value, platform: Capacitor.getPlatform(), ...pushDeviceInfo() },
    });
    emit('xera:native-push-registered', { userId });
  } catch (error) {
    emit(NATIVE_PUSH_ERROR_EVENT, { message: error.message || 'Le serveur n’a pas accepté cet appareil.' });
  }
}

/** Renvoie les réglages de cet appareil au serveur après un changement. */
export async function resyncNativePush(userId) {
  const token = readToken();
  if (isNativePushEnabled() && token) await syncToken(token, userId);
}

export async function startNativePush(userId) {
  if (!Capacitor.isNativePlatform() || !userId || !isNativePushEnabled()) return false;
  if (activeRegistration?.userId === userId) return activeRegistration.starting;
  await stopNativePush();

  const registration = { userId, handles: [], starting: null };
  activeRegistration = registration;
  registration.starting = (async () => {
    const { PushNotifications } = await import('@capacitor/push-notifications');
    const permission = await PushNotifications.checkPermissions();
    if (permission.receive !== 'granted') {
      if (activeRegistration === registration) activeRegistration = null;
      return false;
    }

    registration.handles.push(await PushNotifications.addListener('registration', ({ value }) => {
      void syncToken(value, userId);
    }));
    registration.handles.push(await PushNotifications.addListener('registrationError', (error) => {
      emit(NATIVE_PUSH_ERROR_EVENT, { message: error?.error || 'Inscription push impossible.' });
    }));
    registration.handles.push(await PushNotifications.addListener('pushNotificationReceived', (notification) => {
      emit(NATIVE_PUSH_RECEIVED_EVENT, notification);
    }));
    registration.handles.push(await PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
      const link = action?.notification?.data?.link || action?.notification?.link;
      openNotificationLink(link);
    }));

    if (Capacitor.getPlatform() === 'android') {
      try {
        await PushNotifications.createChannel({
          id: 'xera1_updates',
          name: 'Activité XERA1',
          description: 'Messages et nouvelles activités sur XERA1',
          importance: 4,
          vibration: true,
        });
      } catch {
        // Les anciennes versions Android n'ont pas de canaux de notification.
      }
    }

    const existingToken = readToken();
    if (existingToken) void syncToken(existingToken, userId);
    await PushNotifications.register();
    return true;
  })();

  try {
    return await registration.starting;
  } catch (error) {
    await removeListeners(registration);
    if (activeRegistration === registration) activeRegistration = null;
    throw error;
  }
}

export async function requestNativePush(userId) {
  if (!Capacitor.isNativePlatform()) return { enabled: false, reason: 'unsupported' };
  const { PushNotifications } = await import('@capacitor/push-notifications');
  let permission = await PushNotifications.checkPermissions();
  if (permission.receive === 'prompt' || permission.receive === 'prompt-with-rationale') {
    permission = await PushNotifications.requestPermissions();
  }
  if (permission.receive !== 'granted') {
    if (Capacitor.getPlatform() === 'android') {
      try {
        await NativeNotificationSettings.openNotificationSettings();
        return { enabled: false, reason: 'settings' };
      } catch {
        return { enabled: false, reason: 'denied' };
      }
    }
    return { enabled: false, reason: 'denied' };
  }

  saveEnabled(true);
  emit(NATIVE_PUSH_SETTING_EVENT);
  try {
    const enabled = await startNativePush(userId);
    return { enabled, reason: enabled ? null : 'permission' };
  } catch (error) {
    saveEnabled(false);
    emit(NATIVE_PUSH_SETTING_EVENT);
    throw error;
  }
}

/** Faut-il proposer les notifications ? Déjà autorisées par le téléphone, elles s'activent sans question. */
export async function nativePushInvitation(userId) {
  if (isNativePushEnabled() || readPushChoice(userId) === 'off') return null;
  const { PushNotifications } = await import('@capacitor/push-notifications');
  const { receive } = await PushNotifications.checkPermissions();
  if (receive === 'denied') return readPushChoice(userId) ? null : 'settings';
  if (receive !== 'granted' || localStorage.getItem(NATIVE_PUSH_ENABLED_KEY) === 'off') return readPushChoice(userId) ? null : 'ask';
  await requestNativePush(userId);
  return null;
}

export async function openNativeNotificationSettings() {
  if (Capacitor.getPlatform() !== 'android') return false;
  await NativeNotificationSettings.openNotificationSettings();
  return true;
}

/** `pause` : simple déconnexion, l'appareil sera réactivé au retour du compte. */
export async function disableNativePush(userId, { pause = false } = {}) {
  const wasEnabled = isNativePushEnabled();
  saveEnabled(false);
  if (pause && wasEnabled) localStorage.removeItem(NATIVE_PUSH_ENABLED_KEY);
  if (!Capacitor.isNativePlatform()) return { serverRevoked: true };
  const token = readToken();
  let serverRevoked = !token;

  if (token) {
    try {
      await apiFetch('/api/push/register-device', { method: 'DELETE', body: { token } });
      serverRevoked = true;
    } catch {
      serverRevoked = false;
      try {
        localStorage.setItem(NATIVE_PUSH_PENDING_REVOKE_KEY, JSON.stringify({ token, userId }));
      } catch {
        // Le jeton FCM sera invalidé localement ci-dessous même si la file ne peut pas être sauvée.
      }
    }
  }

  try {
    const { PushNotifications } = await import('@capacitor/push-notifications');
    await PushNotifications.unregister();
  } catch {
    // Le WebView peut avoir été désinscrit par le système.
  }

  try {
    localStorage.removeItem(NATIVE_PUSH_TOKEN_KEY);
    if (serverRevoked) localStorage.removeItem(NATIVE_PUSH_PENDING_REVOKE_KEY);
  } catch {
    // La désinscription native reste prioritaire.
  }
  await stopNativePush();
  emit(NATIVE_PUSH_SETTING_EVENT);
  return { serverRevoked };
}
