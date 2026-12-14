import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import Icon from '../components/Icon';
import MotionIllustration from '../components/MotionIllustration';

const UiContext = createContext(null);
// Même clé que l'ancien site : le thème choisi est conservé.
const THEME_KEY = 'rize-theme';

function readTheme() {
  try {
    const value = localStorage.getItem(THEME_KEY);
    return ['dark', 'light', 'system'].includes(value) ? value : 'dark';
  } catch {
    return 'dark';
  }
}

function resolveTheme(preference) {
  if (preference === 'light' || preference === 'dark') return preference;
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches
    ? 'light'
    : 'dark';
}

const TOAST_ICONS = { success: 'check_circle', error: 'error', info: 'info' };

export function UiProvider({ children }) {
  const [themePreference, setThemePreference] = useState(readTheme);
  const [theme, setThemeState] = useState(() => resolveTheme(readTheme()));
  const [toasts, setToasts] = useState([]);

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: light)');
    const updateTheme = () => setThemeState(resolveTheme(themePreference));
    updateTheme();
    if (themePreference !== 'system' || !media) return undefined;
    media.addEventListener?.('change', updateTheme);
    return () => media.removeEventListener?.('change', updateTheme);
  }, [themePreference]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    const nativeBackground = Capacitor.isNativePlatform() ? '#1b1d21' : '#050505';
    const themeBackground = theme === 'light' ? '#ffffff' : nativeBackground;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', themeBackground);

    if (Capacitor.isNativePlatform()) {
      import('@capacitor/status-bar').then(({ StatusBar, Style }) => Promise.all([
        StatusBar.setStyle({ style: theme === 'light' ? Style.Light : Style.Dark }),
        StatusBar.setBackgroundColor({ color: themeBackground }),
      ])).catch(() => {});
    }
  }, [theme]);

  const setTheme = useCallback((value) => {
    const next = ['dark', 'light', 'system'].includes(value) ? value : 'dark';
    setThemePreference(next);
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch {
      /* préférence non mémorisée */
    }
  }, []);

  const toast = useCallback((type, title, text) => {
    const id = Math.random().toString(36).slice(2);
    setToasts((list) => [...list.slice(-2), { id, type, title, text }]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), type === 'error' ? 6500 : 4000);
  }, []);

  const value = useMemo(() => ({ theme, themePreference, setTheme, toast }), [theme, themePreference, setTheme, toast]);

  return (
    <UiContext.Provider value={value}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast--${t.type}`}>
            {t.type === 'success' || t.type === 'error' ? (
              <MotionIllustration name={t.type} size={30} className="toast-motion" decorative />
            ) : (
              <Icon name={TOAST_ICONS[t.type] || 'info'} filled />
            )}
            <div>
              <strong>{t.title}</strong>
              {t.text && <span>{t.text}</span>}
            </div>
          </div>
        ))}
      </div>
    </UiContext.Provider>
  );
}

export function useUi() {
  return useContext(UiContext);
}
