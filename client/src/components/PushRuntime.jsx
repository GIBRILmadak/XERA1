import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useUi } from '../contexts/UiContext';
import PushInvite from './PushInvite';
import { announceUnreadCountsChanged } from '../lib/unreadEvents';
import { SUPABASE_WRITE_EVENT } from '../services/supabase';
import { DEMO } from '../services/demo';
import { dispatchAfter, syncWebPush } from '../services/webPush';

/** Relie l'application ouverte au service worker qui reçoit les push. */
export default function PushRuntime() {
  const { user } = useAuth();
  const { toast } = useUi();
  const navigate = useNavigate();

  useEffect(() => {
    if (!user?.id || DEMO) return undefined;
    const sync = () => syncWebPush(user.id).catch(() => {});
    const onWrite = ({ detail }) => dispatchAfter(detail.url, detail.method);
    sync();
    window.addEventListener('online', sync);
    window.addEventListener(SUPABASE_WRITE_EVENT, onWrite);
    return () => {
      window.removeEventListener('online', sync);
      window.removeEventListener(SUPABASE_WRITE_EVENT, onWrite);
    };
  }, [user?.id]);

  useEffect(() => {
    const worker = navigator.serviceWorker;
    if (!worker) return undefined;
    const onMessage = (event) => {
      const { type, payload, url } = event.data || {};
      if (type === 'XERA_OPEN') {
        event.ports[0]?.postMessage('ok');
        const target = new URL(url, window.location.origin);
        if (target.origin === window.location.origin) navigate(`${target.pathname}${target.search}${target.hash}`);
      } else if (type === 'XERA_PUSH_RESUBSCRIBE') {
        if (user?.id) syncWebPush(user.id).catch(() => {});
      } else if (type === 'XERA_PUSH') {
        announceUnreadCountsChanged();
        const here = window.location.pathname === String(payload?.url || '').split(/[?#]/)[0];
        if (document.visibilityState === 'visible' && !here && !payload?.test) {
          toast('info', payload?.title || 'XERA1', payload?.body);
        }
      }
    };
    worker.addEventListener('message', onMessage);
    worker.startMessages?.();
    return () => worker.removeEventListener('message', onMessage);
  }, [navigate, toast, user?.id]);

  return user?.id ? <PushInvite key={user.id} userId={user.id} /> : null;
}
