// In-memory state for client-side navigation. It is intentionally not persisted
// to storage because a feed snapshot can contain private content.
const feedViews = new Map();
const feedScrollPositions = new Map();
let feedScrollTracking = true;

function userKey(userId) {
  return userId ? String(userId) : 'guest';
}

export function readFeedView(userId) {
  return feedViews.get(userKey(userId)) || null;
}

export function saveFeedView(userId, view) {
  if (!Array.isArray(view?.items)) return;
  feedViews.set(userKey(userId), view);
}

export function readFeedScrollPosition(userId) {
  return feedScrollPositions.get(userKey(userId)) || 0;
}

export function saveFeedScrollPosition(userId, position) {
  const y = Number(position);
  if (Number.isFinite(y) && y >= 0) feedScrollPositions.set(userKey(userId), y);
}

export function pauseFeedScrollTracking(userId, position) {
  saveFeedScrollPosition(userId, position);
  feedScrollTracking = false;
}

export function resumeFeedScrollTracking() {
  feedScrollTracking = true;
}

export function isFeedScrollTrackingActive() {
  return feedScrollTracking;
}
