import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { useUi } from '../contexts/UiContext';
import { disableNativePush, isNativePushEnabled, openNativeNotificationSettings, requestNativePush, resyncNativePush } from '../services/nativePush';
import {
  disableWebPush,
  enableWebPush,
  isWebPushEnabled,
  PUSH_CHANGED_EVENT,
  readPushOptions,
  savePushChoice,
  savePushOptions,
  syncWebPush,
  webPushPermission,
  webPushSupport,
} from '../services/webPush';

/** Notifications push de cet appareil, navigateur ou application installée. */
export function usePush(userId) {
  const { toast } = useUi();
  const native = Capacitor.isNativePlatform();
  const support = native ? 'ok' : webPushSupport();
  const current = () => (native ? isNativePushEnabled() : isWebPushEnabled(userId));
  const [enabled, setEnabled] = useState(current);
  const [options, setOptions] = useState(readPushOptions);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const update = () => setEnabled(current());
    update();
    window.addEventListener(PUSH_CHANGED_EVENT, update);
    return () => window.removeEventListener(PUSH_CHANGED_EVENT, update);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const run = async (action) => {
    if (busy || !userId) return undefined;
    setBusy(true);
    try {
      return await action();
    } catch (error) {
      toast('error', 'Notifications indisponibles', error.message || 'Réessayez dans un instant.');
      return undefined;
    } finally {
      window.dispatchEvent(new Event(PUSH_CHANGED_EVENT));
      setBusy(false);
    }
  };

  /** Renvoie { enabled }, ou undefined après une erreur déjà annoncée. */
  const enable = () => run(async () => {
    const result = native ? await requestNativePush(userId) : await enableWebPush(userId);
    if (result.enabled) {
      savePushChoice(userId, 'asked');
      toast('success', 'Notifications activées', 'Vous serez prévenu même quand XERA1 est fermé.');
    }
    return result;
  });

  const disable = () => run(async () => {
    savePushChoice(userId, 'off');
    const result = native ? await disableNativePush(userId) : await disableWebPush();
    toast('success', 'Notifications désactivées', result?.serverRevoked === false
      ? 'Le retrait sur le serveur sera terminé au retour du réseau.'
      : 'Cet appareil ne recevra plus rien.');
  });

  const toggle = async () => {
    if (enabled) return disable();
    const result = await enable();
    if (!result || result.enabled) return undefined;
    if (native && result.reason === 'settings') {
      return toast('info', 'Autorisation nécessaire', 'Activez les notifications XERA1 dans les réglages Android, puis revenez ici.');
    }
    return toast('info', 'Autorisation nécessaire', native
      ? 'Autorisez les notifications de XERA1 dans les réglages du téléphone.'
      : 'Autorisez les notifications de ce site dans les réglages du navigateur.');
  };

  const setOption = (name, value) => run(async () => {
    const next = { ...options, [name]: value };
    setOptions(next);
    savePushOptions(next);
    await (native ? resyncNativePush(userId) : syncWebPush(userId));
  });

  return { native, support, enabled, busy, options, enable, toggle, openNativeNotificationSettings, setOption, blocked: !native && support === 'ok' && webPushPermission() === 'denied' };
}
