import { useEffect, useRef, useState } from 'react';
import { countUnreadNotifications, fetchInbox } from '../services/data';
import { UNREAD_COUNTS_CHANGED } from '../lib/unreadEvents';
import { playMobileNotificationFeedback } from '../services/mobileFeedback';

/** Compteurs de non-lus (notifications et messages), rafraîchis toutes les 60 s. */
export function useUnread(user) {
  const [state, setState] = useState({ notifications: 0, messages: 0 });
  const previousCounts = useRef(null);
  useEffect(() => {
    if (!user?.id) return undefined;
    let alive = true;
    let requestId = 0;
    previousCounts.current = null;
    const load = async () => {
      const currentRequestId = ++requestId;
      try {
        const [notifications, inbox] = await Promise.all([
          countUnreadNotifications(user.id),
          fetchInbox(user.id).catch(() => []),
        ]);
        const messages = inbox.reduce((n, c) => n + (c.muted ? 0 : c.unreadCount), 0);
        if (alive && currentRequestId === requestId) {
          const next = { notifications, messages };
          const previous = previousCounts.current;
          if (previous && messages > previous.messages) playMobileNotificationFeedback('incoming-message');
          else if (previous && notifications > previous.notifications) playMobileNotificationFeedback('notification');
          const total = messages + notifications;
          (total ? navigator.setAppBadge?.(total) : navigator.clearAppBadge?.())?.catch(() => {});
          previousCounts.current = next;
          setState(next);
        }
      } catch {
        /* compteurs facultatifs */
      }
    };
    load();
    window.addEventListener(UNREAD_COUNTS_CHANGED, load);
    const timer = setInterval(() => document.visibilityState === 'visible' && load(), 60000);
    return () => {
      alive = false;
      window.removeEventListener(UNREAD_COUNTS_CHANGED, load);
      clearInterval(timer);
    };
  }, [user?.id]);
  return state;
}
