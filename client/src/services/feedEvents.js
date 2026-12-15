import { supabase } from './supabase';
import { DEMO } from './demo';
import {
  acknowledgeFeedOutbox,
  enqueueFeedOutbox,
  nextFeedOutboxDelay,
  readFeedOutbox,
  retryFeedOutbox,
} from './feedEventOutbox';

export const FEED_ALGO_V2_ENABLED = !DEMO && String(import.meta.env?.VITE_FEED_ALGO_V2 || '').toLowerCase() === 'true';

const RPC_NAME = 'xera1_record_feed_events_v2';
const MAX_BATCH = 50;
const MAX_CACHED_SESSIONS = 50;
const MAX_CACHED_EVENT_IDS = 1200;
const FLUSH_AFTER_MS = 1200;
const FEED_SESSION_TTL_MS = 12 * 3600000;
const TRANSITION_EVENTS = new Set(['encouragement', 'encouragement_removed', 'bookmark', 'bookmark_removed', 'follow', 'unfollow']);
const ALLOWED_EVENTS = new Set([
  'delivered', 'visible', 'engaged_view', 'video_completion', 'video_replay',
  'open_post', 'open_profile', 'open_arc', 'encouragement', 'encouragement_removed',
  'bookmark', 'bookmark_removed', 'share', 'follow', 'unfollow', 'search',
  'search_result_open', 'quick_skip', 'hide_post', 'hide_author', 'report',
  'candidate_fetch', 'snapshot_page', 'feed_load', 'feed_fallback',
]);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const sessionIds = new Map();
const eventIds = new Map();
let flushTimer = null;
let flushing = false;
let fallbackCounter = 0;

function newUuid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  if (globalThis.crypto?.getRandomValues) {
    const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = [...bytes].map((n) => n.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  fallbackCounter += 1;
  return `00000000-0000-4000-8000-${String(Date.now() + fallbackCounter).padStart(12, '0').slice(-12)}`;
}

/** One stable id per authenticated user, feed mode and filter in this tab. */
export function getFeedSessionId(userId, mode = 'for_you', filter = 'all') {
  const scope = `${userId || 'guest'}:${mode}:${filter}`;
  const storageKey = `xera1-feed-session:${scope}`;
  const createdKey = `${storageKey}:created-at`;
  const cached = sessionIds.get(scope);
  if (cached && Date.now() - cached.createdAt < FEED_SESSION_TTL_MS) return cached.id;
  sessionIds.delete(scope);
  let id = null;
  let createdAt = Date.now();
  try {
    id = sessionStorage.getItem(storageKey);
    const storedAt = Number(sessionStorage.getItem(createdKey));
    if (!UUID_RE.test(id || '') || !Number.isFinite(storedAt) || Date.now() - storedAt >= FEED_SESSION_TTL_MS) {
      id = newUuid();
      createdAt = Date.now();
      sessionStorage.setItem(storageKey, id);
      sessionStorage.setItem(createdKey, String(createdAt));
    } else {
      createdAt = storedAt;
    }
  } catch {
    id = newUuid();
    createdAt = Date.now();
  }
  if (sessionIds.size >= MAX_CACHED_SESSIONS) {
    const oldestScope = sessionIds.keys().next().value;
    const oldest = sessionIds.get(oldestScope);
    sessionIds.delete(oldestScope);
    try {
      sessionStorage.removeItem(oldest.storageKey);
      sessionStorage.removeItem(oldest.createdKey);
    } catch {
      /* session cache eviction is best effort */
    }
  }
  sessionIds.set(scope, { id, createdAt, storageKey, createdKey });
  return id;
}

/** Nouvelle session : chaque chargement du fil est reclassé avec les derniers signaux. */
export function startFeedSession(userId, mode = 'for_you', filter = 'all') {
  const scope = `${userId || 'guest'}:${mode}:${filter}`;
  sessionIds.delete(scope);
  try {
    sessionStorage.removeItem(`xera1-feed-session:${scope}`);
    sessionStorage.removeItem(`xera1-feed-session:${scope}:created-at`);
  } catch {
    /* stockage indisponible : la session reste en mémoire */
  }
  return getFeedSessionId(userId, mode, filter);
}

/** Stable id for a session-scoped signal, persisted only for this browser tab. */
export function getFeedEventId(viewerId, sessionId, eventType, referenceId) {
  const scope = `${viewerId}:${sessionId}:${eventType}:${referenceId || ''}`;
  if (eventIds.has(scope)) return eventIds.get(scope);
  const storageKey = `xera1-feed-event:${scope}`;
  let id = null;
  try {
    id = sessionStorage.getItem(storageKey);
    if (!UUID_RE.test(id || '')) {
      id = newUuid();
      sessionStorage.setItem(storageKey, id);
    }
  } catch {
    id = newUuid();
  }
  if (eventIds.size >= MAX_CACHED_EVENT_IDS) {
    const oldestScope = eventIds.keys().next().value;
    eventIds.delete(oldestScope);
    try {
      sessionStorage.removeItem(`xera1-feed-event:${oldestScope}`);
    } catch {
      /* session cache eviction is best effort */
    }
  }
  eventIds.set(scope, id);
  return id;
}

function scheduleFlush(delay = FLUSH_AFTER_MS) {
  if (flushTimer || flushing || typeof window === 'undefined') return;
  flushTimer = window.setTimeout(() => {
    flushTimer = null;
    void flushFeedEvents();
  }, Math.max(0, delay));
}

function localStorageOrNull() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

function validOutboxEntry(entry) {
  const payload = entry?.payload;
  if (!payload || !UUID_RE.test(payload.event_id || '') || !UUID_RE.test(payload.session_id || '') || !ALLOWED_EVENTS.has(payload.event_type)) return false;
  if (payload.content_id && !UUID_RE.test(payload.content_id)) return false;
  if (payload.target_user_id && !UUID_RE.test(payload.target_user_id)) return false;
  if (payload.duration_ms !== null && (!Number.isInteger(payload.duration_ms) || payload.duration_ms < 0 || payload.duration_ms > 3600000)) return false;
  if (payload.completion_rate !== null && (!Number.isFinite(payload.completion_rate) || payload.completion_rate < 0 || payload.completion_rate > 1)) return false;
  return true;
}

function outbox(viewerId) {
  return readFeedOutbox(localStorageOrNull(), viewerId, { validate: validOutboxEntry });
}

/**
 * Queue a small, allow-listed event. Viewer identity is never sent in the
 * payload; the SQL RPC derives it from auth.uid().
 */
export function queueFeedEvent(viewerId, event) {
  if (!FEED_ALGO_V2_ENABLED || !viewerId || !event || !ALLOWED_EVENTS.has(event.event_type)) return false;
  const contentId = event.content_id || null;
  const targetUserId = event.target_user_id || null;
  if (contentId && !UUID_RE.test(contentId)) return false;
  if (targetUserId && !UUID_RE.test(targetUserId)) return false;
  const sessionId = event.session_id || getFeedSessionId(viewerId);
  if (!UUID_RE.test(sessionId)) return false;
  const referenceId = event.idempotency_scope || contentId || targetUserId || 'session';
  const id = UUID_RE.test(event.event_id || '')
    ? event.event_id
    : TRANSITION_EVENTS.has(event.event_type)
      ? newUuid()
      : getFeedEventId(viewerId, sessionId, event.event_type, referenceId);
  const payload = {
    event_id: id,
    session_id: sessionId,
    event_type: event.event_type,
    content_id: contentId,
    target_user_id: targetUserId,
    duration_ms: event.duration_ms != null && event.duration_ms !== '' && Number.isFinite(Number(event.duration_ms))
      ? Math.max(0, Math.min(3600000, Math.trunc(Number(event.duration_ms)))) : null,
    completion_rate: event.completion_rate != null && event.completion_rate !== '' && Number.isFinite(Number(event.completion_rate))
      ? Math.max(0, Math.min(1, Number(event.completion_rate))) : null,
  };
  const result = enqueueFeedOutbox(localStorageOrNull(), viewerId, {
    payload,
    enqueuedAt: Date.now(),
    attempts: 0,
    nextAttemptAt: 0,
  }, { validate: validOutboxEntry });
  if (!result.queued) return false;
  if (result.entries.length >= MAX_BATCH) void flushFeedEvents();
  else scheduleFlush();
  return true;
}

/** Flushes bounded batches, removing events only after the RPC acknowledges them. */
export async function flushFeedEvents() {
  if (!FEED_ALGO_V2_ENABLED || flushing) return;
  flushing = true;
  if (flushTimer && typeof window !== 'undefined') window.clearTimeout(flushTimer);
  flushTimer = null;
  let viewerId = null;
  let batch = [];
  let nextDelay = null;
  try {
    const { data: { session } = {} } = await supabase.auth.getSession();
    viewerId = session?.user?.id || null;
    if (!viewerId) return;
    const storage = localStorageOrNull();
    const entries = outbox(viewerId);
    const now = Date.now();
    batch = entries.filter((entry) => Number(entry.nextAttemptAt) <= now).slice(0, MAX_BATCH);
    if (!batch.length) {
      nextDelay = nextFeedOutboxDelay(entries, now, FLUSH_AFTER_MS);
      return;
    }
    const { data: { session: currentSession } = {} } = await supabase.auth.getSession();
    if (currentSession?.user?.id !== viewerId || !currentSession.access_token) return;
    const { error } = await supabase
      .rpc(RPC_NAME, { p_events: batch.map((entry) => entry.payload) })
      .setHeader('Authorization', `Bearer ${currentSession.access_token}`);
    const eventIdsToAck = batch.map((entry) => entry.payload.event_id);
    if (error) {
      const retried = retryFeedOutbox(storage, viewerId, eventIdsToAck, { validate: validOutboxEntry });
      nextDelay = Math.max(FLUSH_AFTER_MS, nextFeedOutboxDelay(retried.entries, Date.now(), FLUSH_AFTER_MS) || 0);
      console.warn('Feed event batch will be retried:', error.message || 'RPC unavailable');
    } else {
      const remaining = acknowledgeFeedOutbox(storage, viewerId, eventIdsToAck, { validate: validOutboxEntry });
      nextDelay = nextFeedOutboxDelay(remaining, Date.now(), 0);
    }
  } catch (error) {
    if (viewerId && batch.length) {
      const retried = retryFeedOutbox(localStorageOrNull(), viewerId, batch.map((entry) => entry.payload.event_id), { validate: validOutboxEntry });
      nextDelay = Math.max(FLUSH_AFTER_MS, nextFeedOutboxDelay(retried.entries, Date.now(), FLUSH_AFTER_MS) || 0);
    }
    console.warn('Feed event batch remains queued:', error?.message || 'network unavailable');
  } finally {
    flushing = false;
    if (nextDelay !== null) scheduleFlush(nextDelay);
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => { void flushFeedEvents(); });
  supabase.auth.onAuthStateChange((_event, session) => {
    if (session?.user?.id) scheduleFlush(0);
  });
  supabase.auth.getSession().then(({ data: { session } = {} }) => {
    if (session?.user?.id) scheduleFlush(0);
  }).catch(() => {});
}
