export const FEED_OUTBOX_MAX_EVENTS = 1200;
export const FEED_OUTBOX_RETENTION_MS = 90 * 864e5;
export const FEED_OUTBOX_MAX_ATTEMPTS = 8;

const STORAGE_PREFIX = 'xera1-feed-v2-outbox:';
const RETRY_BASE_MS = 2000;
const RETRY_MAX_MS = 5 * 60 * 1000;

export function feedOutboxStorageKey(viewerId) {
  return `${STORAGE_PREFIX}${viewerId}`;
}

function write(storage, viewerId, entries) {
  if (!storage || !viewerId) return false;
  try {
    if (entries.length) storage.setItem(feedOutboxStorageKey(viewerId), JSON.stringify(entries));
    else storage.removeItem(feedOutboxStorageKey(viewerId));
    return true;
  } catch {
    return false;
  }
}

export function readFeedOutbox(storage, viewerId, { now = Date.now(), validate = () => true } = {}) {
  if (!storage || !viewerId) return [];
  let parsed;
  try {
    parsed = JSON.parse(storage.getItem(feedOutboxStorageKey(viewerId)) || '[]');
  } catch {
    write(storage, viewerId, []);
    return [];
  }
  if (!Array.isArray(parsed)) {
    write(storage, viewerId, []);
    return [];
  }
  const entries = parsed.filter((entry) =>
    entry && Number.isFinite(Number(entry.enqueuedAt)) &&
    Number(entry.enqueuedAt) <= now + 60000 &&
    now - Number(entry.enqueuedAt) <= FEED_OUTBOX_RETENTION_MS &&
    Number.isInteger(Number(entry.attempts)) && Number(entry.attempts) >= 0 &&
    Number.isFinite(Number(entry.nextAttemptAt)) &&
    entry.payload && typeof entry.payload === 'object' && !Array.isArray(entry.payload) && validate(entry),
  );
  if (entries.length !== parsed.length) write(storage, viewerId, entries);
  return entries;
}

export function enqueueFeedOutbox(storage, viewerId, entry, { maxEvents = FEED_OUTBOX_MAX_EVENTS, validate = () => true, now = Date.now() } = {}) {
  if (!storage || !viewerId || !entry?.payload || !validate(entry)) return { queued: false, reason: 'invalid' };
  const entries = readFeedOutbox(storage, viewerId, { now, validate });
  if (entries.some((queued) => queued.payload.event_id === entry.payload.event_id)) return { queued: false, reason: 'duplicate' };
  if (entries.length >= maxEvents) return { queued: false, reason: 'full' };
  const next = [...entries, entry];
  return write(storage, viewerId, next)
    ? { queued: true, entries: next }
    : { queued: false, reason: 'storage' };
}

export function acknowledgeFeedOutbox(storage, viewerId, eventIds, options = {}) {
  const acknowledged = new Set(eventIds || []);
  const entries = readFeedOutbox(storage, viewerId, options);
  const remaining = entries.filter((entry) => !acknowledged.has(entry.payload.event_id));
  write(storage, viewerId, remaining);
  return remaining;
}

export function retryFeedOutbox(storage, viewerId, eventIds, { now = Date.now(), validate = () => true } = {}) {
  const retryIds = new Set(eventIds || []);
  const entries = readFeedOutbox(storage, viewerId, { now, validate });
  let dropped = 0;
  const remaining = [];
  for (const entry of entries) {
    if (!retryIds.has(entry.payload.event_id)) {
      remaining.push(entry);
      continue;
    }
    const attempts = Number(entry.attempts) + 1;
    if (attempts >= FEED_OUTBOX_MAX_ATTEMPTS) {
      dropped += 1;
      continue;
    }
    const delay = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** (attempts - 1));
    remaining.push({ ...entry, attempts, nextAttemptAt: now + delay });
  }
  write(storage, viewerId, remaining);
  return { entries: remaining, dropped };
}

export function nextFeedOutboxDelay(entries, now = Date.now(), dueDelay = 0) {
  if (!entries?.length) return null;
  const nextAttempt = Math.min(...entries.map((entry) => Number(entry.nextAttemptAt) || 0));
  return nextAttempt <= now ? dueDelay : nextAttempt - now;
}
