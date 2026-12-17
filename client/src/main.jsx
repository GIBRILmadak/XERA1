import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import '@fontsource-variable/inter';
import '@fontsource/outfit/600.css';
import '@fontsource/outfit/700.css';
import '@fontsource/outfit/800.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';
import './styles/layout.css';
import './styles/pages.css';
import './styles/landing.css';
import './styles/feed.css';
import './styles/notifications.css';
import './styles/community.css';
import './styles/rewards.css';
import './styles/growth.css';
import './styles/mobile-app.css';
import './styles/live.css';
import { loadLanguage } from './lib/i18n';

if (Capacitor.isNativePlatform()) {
  document.documentElement.dataset.nativeApp = 'true';
}

// Le site web met en cache l'app shell et les animations déjà consultées.
// Capacitor embarque déjà les fichiers localement et ne dépend pas du SW web.
if (!Capacitor.isNativePlatform() && 'serviceWorker' in navigator) {
  const registerServiceWorker = () => {
    navigator.serviceWorker.register('/sw.js').catch((error) => {
      console.warn('Service worker XERA1 indisponible :', error);
    });
  };
  if (document.readyState === 'complete') registerServiceWorker();
  else window.addEventListener('load', registerServiceWorker, { once: true });
}

// Les textes sont lus à l'import des pages : la langue doit être prête avant.
loadLanguage()
  .then(() => import('./App.jsx'))
  .then(({ default: App }) => {
    createRoot(document.getElementById('root')).render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
  });
