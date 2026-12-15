import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { useUi } from '../contexts/UiContext';
import { disableNativePush, isNativePushEnabled, requestNativePush, resyncNativePush } from '../services/nativePush';
import {
  disableWebPush,
  enableWebPush,
  isWebPushEnabled,
  readPushOptions,
  savePushOptions,
  sendTestPush,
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
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => setEnabled(current()), [userId]);

  const run = async (action) => {
    if (busy || !userId) return;
    setBusy(true);
    try {
      await action();
    } catch (error) {
      toast('error', 'Notifications indisponibles', error.message || 'Réessayez dans un instant.');
    } finally {
      setEnabled(current());
      setBusy(false);
    }
  };

  const toggle = () => run(async () => {
    if (enabled) {
      const result = native ? await disableNativePush(userId) : await disableWebPush();
      toast('success', 'Notifications désactivées', result?.serverRevoked === false
        ? 'Le retrait sur le serveur sera terminé au retour du réseau.'
        : 'Cet appareil ne recevra plus rien.');
      return;
    }
    const result = native ? await requestNativePush(userId) : await enableWebPush(userId);
    if (result.enabled) toast('success', 'Notifications activées', 'Vous serez prévenu même quand XERA1 est fermé.');
    else if (native) toast('info', 'Autorisation nécessaire', 'Autorisez les notifications de XERA1 dans les réglages du téléphone.');
    else toast('info', 'Autorisation nécessaire', 'Autorisez les notifications de ce site dans les réglages du navigateur.');
  });

  const setOption = (name, value) => run(async () => {
    const next = { ...options, [name]: value };
    setOptions(next);
    savePushOptions(next);
    await (native ? resyncNativePush(userId) : syncWebPush(userId));
  });

  const test = () => run(async () => {
    const { sent } = await sendTestPush();
    if (sent) toast('success', 'Essai envoyé', 'La notification arrive dans quelques secondes.');
    else toast('error', 'Aucun appareil joint', 'Désactivez puis réactivez les notifications.');
  });

  return { native, support, enabled, busy, options, toggle, setOption, test, blocked: !native && support === 'ok' && webPushPermission() === 'denied' };
}
