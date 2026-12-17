import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';

/** Barres système, orientation et veille dans l'APK (XeraLiveScreenPlugin.java). */
const NativeScreen = registerPlugin('XeraLiveScreen');
const native = Capacitor.isNativePlatform();

/**
 * Plein écran du live. `root` contient la vidéo et le chat, qui restent donc
 * utilisables en plein écran. L'APK et l'iPhone n'ont pas l'API plein écran du
 * navigateur : la page y occupe déjà tout l'écran, on masque le reste.
 */
export function useFullscreen(root, video) {
  const [active, setActive] = useState(false);
  const activeRef = useRef(false);
  activeRef.current = active;

  useEffect(() => {
    const onChange = () => setActive(Boolean(document.fullscreenElement));
    if (!native) document.addEventListener('fullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      if (native && activeRef.current) NativeScreen.setFullscreen({ enabled: false }).catch(() => {});
    };
  }, []);

  const exit = useCallback(async () => {
    if (native) {
      setActive(false);
      await NativeScreen.setFullscreen({ enabled: false }).catch(() => {});
    } else if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {});
    } else setActive(false);
  }, []);

  const enter = useCallback(async () => {
    const landscape = (video.current?.videoWidth || 16) >= (video.current?.videoHeight || 9);
    if (native) {
      setActive(true);
      await NativeScreen.setFullscreen({ enabled: true, landscape }).catch(() => {});
      return;
    }
    if (root.current?.requestFullscreen) {
      try {
        await root.current.requestFullscreen();
        if (landscape) await window.screen.orientation?.lock?.('landscape').catch(() => {});
      } catch {
        /* refusé par le navigateur : on reste dans la page */
      }
    } else video.current?.webkitEnterFullscreen?.();
  }, [root, video]);

  const toggle = useCallback(() => (activeRef.current ? exit() : enter()), [enter, exit]);
  return { active, toggle, exit };
}

/** Garde l'écran allumé pendant le live. */
export function useKeepAwake(enabled) {
  useEffect(() => {
    if (!enabled) return undefined;
    if (native) {
      NativeScreen.setKeepAwake({ enabled: true }).catch(() => {});
      return () => { NativeScreen.setKeepAwake({ enabled: false }).catch(() => {}); };
    }
    let lock = null;
    let active = true;
    const request = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const next = await navigator.wakeLock?.request('screen');
        if (active) lock = next;
        else next?.release();
      } catch {
        /* batterie faible ou navigateur sans cette fonction */
      }
    };
    request();
    document.addEventListener('visibilitychange', request);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', request);
      lock?.release().catch(() => {});
    };
  }, [enabled]);
}

/**
 * Clavier du téléphone : la page du live garde exactement la hauteur visible,
 * pour que la vidéo reste en haut et le champ du chat au-dessus du clavier.
 */
export function useKeyboardFit(root) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return undefined;
    let tallest = { width: window.innerWidth, height: window.innerHeight };
    const fit = () => {
      const el = root.current;
      if (!el) return;
      if (tallest.width !== window.innerWidth) tallest = { width: window.innerWidth, height: window.innerHeight };
      else tallest.height = Math.max(tallest.height, window.innerHeight);
      const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '');
      const zoomed = Math.abs(view.scale - 1) > 0.01;
      // Navigateur : seule la zone visible rétrécit. APK : la page entière rétrécit.
      const covered = !zoomed && window.innerHeight - view.height > 100;
      setOpen(!zoomed && typing && tallest.height - view.height > 100);
      if (covered) {
        el.style.setProperty('--lv-height', `${view.height}px`);
        el.style.setProperty('--lv-top', `${view.offsetTop}px`);
      } else {
        el.style.removeProperty('--lv-height');
        el.style.removeProperty('--lv-top');
      }
    };
    view.addEventListener('resize', fit);
    view.addEventListener('scroll', fit);
    return () => {
      view.removeEventListener('resize', fit);
      view.removeEventListener('scroll', fit);
    };
  }, [root]);
  return open;
}
