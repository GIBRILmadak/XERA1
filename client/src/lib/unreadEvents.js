export const UNREAD_COUNTS_CHANGED = 'xera:unread-counts-changed';

export function announceUnreadCountsChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(UNREAD_COUNTS_CHANGED));
  }
}
