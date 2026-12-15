import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { runFeedWithFallback } from '../client/src/services/feedFallback.js';
import { restoreSnapshotOrder } from '../client/src/services/feedOrder.js';
import {
  FEED_OUTBOX_MAX_ATTEMPTS,
  FEED_OUTBOX_RETENTION_MS,
  acknowledgeFeedOutbox,
  enqueueFeedOutbox,
  feedOutboxStorageKey,
  nextFeedOutboxDelay,
  readFeedOutbox,
  retryFeedOutbox,
} from '../client/src/services/feedEventOutbox.js';
import {
  FEED_RANKING_CONFIG,
  FATA_BOOST,
  FEED_SIGNAL_WEIGHTS,
  PLAN_BOOST,
  getFeedInterestSeeds,
  loadPrefs,
  mergeFeedCandidates,
  mergeFeedPreferenceProfile,
  distributeFeed,
  dwellStrength,
  rankFeedDetailed,
  recordInteraction,
  recordSearch,
} from '../client/src/services/feedAlgo.js';

const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
};

const viewer = 'viewer-1';
const post = { id: 'post-1', user_id: 'author-1', type: 'video', state: 'success', tags: ['ARC', 'build'] };
const outboxStorage = new Map();
const localOutboxStorage = {
  getItem: (key) => outboxStorage.get(key) ?? null,
  setItem: (key, value) => outboxStorage.set(key, String(value)),
  removeItem: (key) => outboxStorage.delete(key),
};

test('records the same interaction only once and fully reverses a removed encouragement', () => {
  assert.equal(recordInteraction(viewer, post, 'like', { eventId: 'encouragement:post-1' }), true);
  assert.equal(recordInteraction(viewer, post, 'like', { eventId: 'encouragement:post-1' }), false);
  assert.equal(loadPrefs(viewer).users['author-1'], FEED_SIGNAL_WEIGHTS.like);

  assert.equal(recordInteraction(viewer, post, 'unlike', { reverseEventId: 'encouragement:post-1' }), true);
  assert.equal(recordInteraction(viewer, post, 'unlike', { reverseEventId: 'encouragement:post-1' }), false);
  const prefs = loadPrefs(viewer);
  assert.equal(prefs.users['author-1'], undefined);
  assert.equal(prefs.tags.arc, undefined);
  assert.equal(prefs.interactionCount, 0);
});

test('ignores self engagement and prunes local event details after 90 days', () => {
  const selfPost = { ...post, id: 'self-post', user_id: 'self-viewer' };
  assert.equal(recordInteraction('self-viewer', selfPost, 'view', { eventId: 'self-view' }), false);
  assert.equal(recordInteraction('self-viewer', selfPost, 'like', { eventId: 'self-like' }), false);
  assert.equal(loadPrefs('self-viewer').interactionCount, 0);

  const now = Date.now();
  storage.set('immersive_prefs_v1:old-events', JSON.stringify({
    updatedAt: now,
    events: {
      recent: { active: true, weight: 1, at: now, dimensions: { content: 'recent', tags: [] } },
      expired: { active: true, weight: 1, at: now - 91 * 864e5, dimensions: { content: 'expired', tags: [] } },
    },
  }));
  assert.deepEqual(Object.keys(loadPrefs('old-events').events), ['recent']);
});

test('bookmark and follow removal reverse their weights; repeated views with a session key do not accumulate', () => {
  const followedProfile = { id: 'author-2', user_id: 'author-2', type: 'profile', tags: [] };
  assert.equal(recordInteraction(viewer, followedProfile, 'follow', { eventId: 'follow:author-2' }), true);
  assert.equal(loadPrefs(viewer).users['author-2'], 8);
  assert.equal(recordInteraction(viewer, followedProfile, 'unfollow', { reverseEventId: 'follow:author-2' }), true);

  assert.equal(recordInteraction(viewer, post, 'bookmark', { eventId: 'bookmark:post-1' }), true);
  assert.equal(loadPrefs(viewer).users['author-1'], 6);
  assert.equal(recordInteraction(viewer, post, 'unbookmark', { reverseEventId: 'bookmark:post-1' }), true);

  assert.equal(recordInteraction(viewer, post, 'view', { eventId: 'view:tab-1:post-1' }), true);
  assert.equal(recordInteraction(viewer, post, 'view', { eventId: 'view:tab-1:post-1' }), false);
  assert.equal(loadPrefs(viewer).users['author-1'], FEED_SIGNAL_WEIGHTS.view);
});

test('rejects invalid preference values loaded from local storage', () => {
  storage.set('immersive_prefs_v1:invalid', JSON.stringify({ types: { video: 'oops', text: Infinity }, users: ['bad'], tags: { build: 10000 } }));
  const prefs = loadPrefs('invalid');
  assert.deepEqual(prefs.types, {});
  assert.deepEqual(prefs.users, {});
  assert.equal(prefs.tags.build, 100);
});

test('event signals decay once and upgrades previously double-decayed local events', () => {
  const now = Date.now();
  const event = { active: true, weight: 4, at: now - 72 * 3600000, dimensions: { content: 'decay-target', tags: [] } };
  storage.set('immersive_prefs_v1:legacy-decay', JSON.stringify({
    updatedAt: now,
    interactionCount: 1,
    events: { legacy: event },
  }));
  const upgraded = loadPrefs('legacy-decay');
  assert.equal(upgraded.eventDecayVersion, 2);
  assert.equal(upgraded.events.legacy.weight, 8);
  const ranked = rankFeedDetailed([{ ...post, id: 'decay-target', created_at: new Date(now).toISOString() }], {
    user: { id: 'legacy-decay' },
    now,
  });
  const decay = 0.5 ** (72 / FEED_RANKING_CONFIG.preferenceHalfLifeHours);
  const closeTo = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.01, `${actual} != ${expected}`);
  closeTo(ranked.details[0].signals.recentContentInteractionNet, 8 * decay);

  storage.set('immersive_prefs_v1:single-decay', JSON.stringify({
    updatedAt: now,
    eventDecayVersion: 2,
    interactionCount: 1,
    events: { current: { ...event, weight: 6, dimensions: { content: 'single-decay-target', tags: [] } } },
  }));
  const current = loadPrefs('single-decay');
  assert.equal(current.events.current.weight, 6);
  const currentRank = rankFeedDetailed([{ ...post, id: 'single-decay-target' }], { user: { id: 'single-decay' }, now });
  closeTo(currentRank.details[0].signals.recentContentInteractionNet, 6 * decay);
});

test('page preferences decay at the configured half-life', () => {
  const now = Date.now();
  storage.set('immersive_prefs_v1:page-decay', JSON.stringify({
    updatedAt: now - FEED_RANKING_CONFIG.preferenceHalfLifeHours * 3600000,
    eventDecayVersion: 2,
    pages: { 'old-page': 16 },
  }));
  assert.ok(Math.abs(loadPrefs('page-decay').pages['old-page'] - 8) < 0.01);
});

test('keeps strong negative interests during pruning and combines search and tag weights', () => {
  const now = Date.now();
  const tags = Object.fromEntries(Array.from({ length: 199 }, (_, index) => [`positive-${index}`, index + 1]));
  tags['negative-strong'] = -50;
  storage.set('immersive_prefs_v1:negative-prune', JSON.stringify({ updatedAt: now, tags }));
  recordInteraction('negative-prune', { ...post, tags: ['new-positive'] }, 'bookmark', { eventId: 'negative-prune-bookmark' });
  assert.equal(loadPrefs('negative-prune').tags['negative-strong'], -50);

  storage.set('immersive_prefs_v1:combined-seeds', JSON.stringify({
    updatedAt: now,
    tags: { alpha: 2 },
    queries: { alpha: 3, beta: 4 },
  }));
  assert.deepEqual(getFeedInterestSeeds('combined-seeds', { tags: 2 }).tags, ['alpha', 'beta']);
});

test('event outbox isolates viewers, deduplicates, acknowledges, and expires old entries', () => {
  outboxStorage.clear();
  const now = Date.now();
  const entry = (eventId, enqueuedAt = now) => ({
    payload: { event_id: eventId },
    enqueuedAt,
    attempts: 0,
    nextAttemptAt: 0,
  });
  assert.equal(enqueueFeedOutbox(localOutboxStorage, 'viewer-a', entry('event-a'), { now }).queued, true);
  assert.equal(enqueueFeedOutbox(localOutboxStorage, 'viewer-a', entry('event-a'), { now }).reason, 'duplicate');
  assert.equal(enqueueFeedOutbox(localOutboxStorage, 'viewer-b', entry('event-a'), { now }).queued, true);
  assert.equal(readFeedOutbox(localOutboxStorage, 'viewer-a', { now }).length, 1);
  assert.equal(acknowledgeFeedOutbox(localOutboxStorage, 'viewer-a', ['event-a'], { now }).length, 0);
  assert.equal(readFeedOutbox(localOutboxStorage, 'viewer-b', { now }).length, 1);

  enqueueFeedOutbox(localOutboxStorage, 'viewer-a', entry('expired', now - FEED_OUTBOX_RETENTION_MS - 1), { now });
  assert.deepEqual(readFeedOutbox(localOutboxStorage, 'viewer-a', { now }), []);
  assert.equal(outboxStorage.has(feedOutboxStorageKey('viewer-a')), false);
});

test('event outbox retries with bounded backoff and drops after its retry ceiling', () => {
  outboxStorage.clear();
  const now = Date.now();
  const entries = ['retry-a', 'retry-b'].map((eventId) => ({
    payload: { event_id: eventId },
    enqueuedAt: now,
    attempts: 0,
    nextAttemptAt: 0,
  }));
  entries.forEach((entry) => enqueueFeedOutbox(localOutboxStorage, 'retry-viewer', entry, { now }));
  let state = retryFeedOutbox(localOutboxStorage, 'retry-viewer', ['retry-a'], { now });
  assert.equal(state.entries.find((entry) => entry.payload.event_id === 'retry-a').attempts, 1);
  assert.equal(nextFeedOutboxDelay(state.entries.filter((entry) => entry.payload.event_id === 'retry-a'), now), 2000);
  for (let attempt = 1; attempt < FEED_OUTBOX_MAX_ATTEMPTS; attempt += 1) {
    const retryAt = Math.max(...state.entries.map((entry) => entry.nextAttemptAt));
    state = retryFeedOutbox(localOutboxStorage, 'retry-viewer', ['retry-a'], { now: retryAt });
  }
  assert.equal(state.dropped, 1);
  assert.deepEqual(state.entries.map((entry) => entry.payload.event_id), ['retry-b']);
});

test('learns page affinity and reverses a page follow without confusing it with its owner', () => {
  const pageViewer = 'page-viewer';
  const now = Date.now() + 2000;
  const pagePost = {
    ...post,
    id: 'page-post',
    user_id: 'owner-one',
    page_id: 'page-one',
    author_type: 'PAGE_PRO',
    created_at: new Date(now).toISOString(),
  };
  const otherPagePost = {
    ...pagePost,
    id: 'other-page-post',
    user_id: 'owner-two',
    page_id: 'page-two',
  };

  assert.equal(recordInteraction(pageViewer, pagePost, 'bookmark', { eventId: 'page-bookmark' }), true);
  let ranked = rankFeedDetailed([otherPagePost, pagePost], { user: { id: pageViewer }, now });
  assert.equal(ranked.items[0].id, 'page-post');
  assert.ok(ranked.details.find((detail) => detail.contentId === 'page-post').signals.pageAffinity > 0.5);

  const pageTarget = { id: 'page:page-two', page_id: 'page-two', author_type: 'PAGE_PRO', type: 'page', tags: [] };
  assert.equal(recordInteraction(pageViewer, pageTarget, 'follow', { eventId: 'page-follow:page-two' }), true);
  assert.equal(loadPrefs(pageViewer).pages['page-two'], 8);
  ranked = rankFeedDetailed([pagePost, otherPagePost], {
    user: { id: pageViewer },
    followedPageIds: new Set(['page-two']),
    now,
  });
  assert.equal(ranked.details.find((detail) => detail.contentId === 'other-page-post').signals.followedPage, true);
  assert.equal(recordInteraction(pageViewer, pageTarget, 'unfollow', { reverseEventId: 'page-follow:page-two' }), true);
  assert.equal(loadPrefs(pageViewer).pages['page-two'], undefined);
});

test('uses server event features across devices while honoring server-side reversals', () => {
  const profileViewer = 'server-profile-viewer';
  const now = Date.now() + 3000;
  const localPost = { ...post, id: 'local-profile-post', user_id: 'shared-author', tags: ['shared-topic'] };
  recordInteraction(profileViewer, localPost, 'bookmark', { eventId: 'local-profile-bookmark' });
  recordSearch(profileViewer, 'local query');
  const localPrefs = loadPrefs(profileViewer);
  const serverProfile = {
    authors: { 'shared-author': 0, 'server-author': 8 },
    tags: { 'shared-topic': 0, 'server-topic': 5 },
    pages: { 'server-page': 7 },
    arcs: {},
    types: { video: 4 },
    states: {},
  };
  const merged = mergeFeedPreferenceProfile(localPrefs, serverProfile);
  assert.equal(merged.users['shared-author'], 0);
  assert.equal(merged.users['server-author'], 8);
  assert.ok(merged.queries.local > 0);

  const ranked = rankFeedDetailed([
    { ...post, id: 'shared-author-post', user_id: 'shared-author', created_at: new Date(now).toISOString() },
    { ...post, id: 'server-author-post', user_id: 'server-author', created_at: new Date(now).toISOString() },
  ], { user: { id: profileViewer }, serverProfile, now });
  const details = Object.fromEntries(ranked.details.map((detail) => [detail.contentId, detail]));
  assert.ok(details['server-author-post'].signals.authorAffinity > details['shared-author-post'].signals.authorAffinity);

  const seeds = getFeedInterestSeeds(profileViewer, { serverProfile, tags: 4 });
  assert.equal(seeds.tags[0], 'server-topic');
  assert.ok(seeds.tags.includes('local'));
  assert.deepEqual(seeds.pageIds, ['server-page']);
});

test('retains ARC interests and returns a bounded, deduplicated candidate pool in source order', () => {
  const arcPost = { ...post, id: 'arc-post', arc_id: 'arc-1' };
  assert.equal(recordInteraction(viewer, arcPost, 'bookmark', { eventId: 'bookmark:arc-post' }), true);
  assert.deepEqual(getFeedInterestSeeds(viewer).arcIds, ['arc-1']);

  const recent = Array.from({ length: 120 }, (_, i) => ({ id: `recent-${i}` }));
  const related = [{ id: 'recent-0' }, ...Array.from({ length: 120 }, (_, i) => ({ id: `related-${i}` }))];
  const merged = mergeFeedCandidates([recent, related], 200);
  assert.equal(merged.length, 200);
  assert.equal(merged[0].id, 'recent-0');
  assert.equal(merged.filter((item) => item.id === 'recent-0').length, 1);
});

test('uses age-aware engagement confidence and preserves Fata and plan multipliers', () => {
  const now = Date.parse('2026-12-13T12:00:00.000Z');
  const fresh = { ...post, id: 'fresh', created_at: new Date(now).toISOString(), views: 10, encouragements_count: 2 };
  const old = { ...fresh, id: 'old', created_at: new Date(now - 72 * 3600000).toISOString() };
  const fataPro = { ...fresh, id: 'fata-pro', user_id: 'author-2', users: { plan: 'pro', plan_status: 'active' } };
  const context = { user: { id: viewer }, now, badgeSets: { fata: new Set(['author-2']) } };
  const first = rankFeedDetailed([old, fataPro, fresh], context);
  const second = rankFeedDetailed([old, fataPro, fresh], context);
  assert.deepEqual(first.items.map((item) => item.id), second.items.map((item) => item.id));
  const details = Object.fromEntries(first.details.map((detail) => [detail.contentId, detail]));
  assert.equal(details.fresh.freshness, 1);
  assert.equal(details.old.freshness, 0.5);
  assert.ok(details.old.engagement < details.fresh.engagement);
  assert.equal(details['fata-pro'].fataMultiplier, FATA_BOOST);
  assert.equal(details['fata-pro'].planMultiplier, 3);
  assert.ok(Math.abs(details['fata-pro'].finalScore - details['fata-pro'].baseScore * 15) < 1e-9);
  assert.equal(Object.values(details.fresh.contributions).reduce((sum, value) => sum + value, 0), details.fresh.baseScore);
  assert.equal(FEED_RANKING_CONFIG.freshnessHalfLifeHours, 72);
  assert.equal(FEED_RANKING_CONFIG.engagementEvidenceHalfLifeHours, 168);
  assert.deepEqual(PLAN_BOOST, { pro: 3, medium: 1.5, standard: 1.125 });

  const counters = rankFeedDetailed([
    { ...fresh, id: 'capped', encouragements_count: 10 },
    { ...fresh, id: 'inflated', encouragements_count: 1000 },
  ], { user: { id: viewer }, now });
  assert.equal(counters.details[0].engagement, counters.details[1].engagement);
});

test('personalizes by positive interests and lowers a quickly skipped post', () => {
  const personalizationViewer = 'personalization-test';
  const now = Date.now() + 5000;
  const preferred = { ...post, id: 'preferred', created_at: new Date(now).toISOString() };
  const other = { ...preferred, id: 'other', user_id: 'author-2', type: 'text', state: 'pause', tags: ['unrelated'] };
  recordInteraction(personalizationViewer, preferred, 'bookmark', { eventId: 'rank-bookmark:preferred' });
  const personalized = rankFeedDetailed([other, preferred], { user: { id: personalizationViewer }, now });
  assert.equal(personalized.items[0].id, 'preferred');
  const ordinaryScore = personalized.details.find((detail) => detail.contentId === 'preferred').finalScore;

  const skipped = { ...preferred, id: 'skipped' };
  recordInteraction(personalizationViewer, skipped, 'quick_skip', { eventId: 'rank-skip:skipped' });
  const withNegative = rankFeedDetailed([preferred, skipped], { user: { id: personalizationViewer }, now });
  const skippedDetail = withNegative.details.find((detail) => detail.contentId === 'skipped');
  const preferredDetail = withNegative.details.find((detail) => detail.contentId === 'preferred');
  assert.ok(skippedDetail.penalties > preferredDetail.penalties);
  assert.ok(skippedDetail.factors.negativeSignalPenalty > 0);
  assert.ok(skippedDetail.factors.quickSkipPenalty > 0);
  assert.ok(skippedDetail.finalScore < ordinaryScore);
});

test('handles invalid and absent content fields with finite normalized score details', () => {
  const invalid = {
    id: 'invalid-content',
    user_id: 'author-invalid',
    created_at: 'not-a-date',
    views: 'NaN',
    encouragements_count: -100,
    tags: 'not-an-array',
    media_urls: 'not-an-array',
    users: { momentum_score: 'Infinity' },
  };
  const result = rankFeedDetailed([invalid], { user: { id: viewer } });
  assert.equal(result.items.length, 1);
  const [detail] = result.details;
  for (const value of [detail.affinity, detail.engagement, detail.proofQuality, detail.freshness, detail.regularity, detail.penalties, detail.finalScore]) {
    assert.ok(Number.isFinite(value));
    assert.ok(value >= 0 || value === detail.finalScore);
  }
  for (const name of ['affinity', 'engagement', 'proofQuality', 'freshness', 'regularity']) {
    assert.ok(detail[name] >= 0 && detail[name] <= 1);
  }
});

test('distribution is stable per session and exposes a deterministic 15 percent exploration set', () => {
  const candidates = Array.from({ length: 100 }, (_, index) => ({
    id: `explore-${index}`,
    user_id: `author-${index}`,
    type: index % 2 ? 'video' : 'image',
  }));
  const details = candidates.map((content, index) => ({ contentId: content.id, finalScore: 100 - index }));
  const first = distributeFeed(candidates, details, { sessionId: 'session-a' });
  const repeat = distributeFeed(candidates, details, { sessionId: 'session-a' });
  const otherSession = distributeFeed(candidates, details, { sessionId: 'session-b' });

  assert.deepEqual(first.items.map((content) => content.id), repeat.items.map((content) => content.id));
  assert.deepEqual(first.exploratoryIds, repeat.exploratoryIds);
  assert.equal(first.exploratoryIds.length, 15);
  assert.notDeepEqual(first.exploratoryIds, otherSession.exploratoryIds);
  assert.equal(first.details.filter((detail) => detail.exploratory).length, 15);
});

test('distribution caps every rolling ten-card window at two posts per author and avoids long type runs', () => {
  const candidates = Array.from({ length: 80 }, (_, index) => ({
    id: `post-${index}`,
    user_id: `author-${index}`,
    type: ['video', 'image', 'text'][Math.floor(index / 4) % 3],
    state: ['success', 'pause', 'failure'][Math.floor(index / 8) % 3],
    arc_id: `arc-${Math.floor(index / 12) % 3}`,
  }));
  const distributed = distributeFeed(candidates, [], { sessionId: 'diverse-session' });

  assert.equal(distributed.items.length, candidates.length);
  const repeatedAuthors = Array.from({ length: 80 }, (_, index) => ({ id: `repeat-${index}`, user_id: `repeat-author-${index % 20}` }));
  const authorLimited = distributeFeed(repeatedAuthors, [], { sessionId: 'author-cap-session' }).items;
  assert.ok(authorLimited.length >= 10);
  for (let index = 0; index + 10 <= authorLimited.length; index += 1) {
    const counts = new Map();
    for (const content of authorLimited.slice(index, index + 10)) {
      counts.set(content.user_id, (counts.get(content.user_id) || 0) + 1);
    }
    assert.ok(Math.max(...counts.values()) <= 2);
  }
  // Des preuves de pertinence proche, comme dans un vrai fil : la variété doit tenir
  // pour toutes les sessions, tant qu'il reste d'autres formats à proposer.
  const closeScores = candidates.map((content, index) => ({ contentId: content.id, finalScore: 20 - index * 0.02 }));
  for (let session = 0; session < 50; session += 1) {
    const types = distributeFeed(candidates, closeScores, { sessionId: `variety-${session}` }).items.slice(0, 60).map((content) => content.type);
    assert.ok(types.every((type, index) => index < 3 || types.slice(index - 3, index).some((previous) => previous !== type)));
  }
  assert.ok(new Set(distributed.items.slice(0, 20).map((content) => content.state)).size > 1);
  assert.ok(new Set(distributed.items.slice(0, 20).map((content) => content.arc_id)).size > 1);

  const pagePosts = Array.from({ length: 3 }, (_, index) => ({
    id: `page-${index}`,
    user_id: `page-owner-${index}`,
    page_id: 'same-page',
    author_type: 'PAGE_PRO',
  }));
  const pageMix = [pagePosts[0], ...Array.from({ length: 8 }, (_, index) => ({ id: `regular-${index}`, user_id: `regular-author-${index}` })), ...pagePosts.slice(1)];
  const pageDistributed = distributeFeed(pageMix, [], { sessionId: 'page-author-cap', explorationRate: 0 });
  assert.ok(pageDistributed.items.slice(0, 10).filter((item) => item.page_id === 'same-page').length <= 2);
});

test('event migration enforces auth identity, bounded batches, idempotency and 90-day retention', () => {
  const sql = fs.readFileSync(new URL('../sql/20261213100000_feed_v2_events.sql', import.meta.url), 'utf8');
  const client = fs.readFileSync(new URL('../client/src/services/feedEvents.js', import.meta.url), 'utf8');
  assert.match(sql, /v_viewer uuid := auth\.uid\(\)/i);
  assert.match(sql, /UNIQUE \(viewer_id, event_id\)/i);
  assert.match(sql, /v_batch_size > 50/i);
  assert.match(sql, /v_existing_recent \+ v_new_count > 120/i);
  assert.match(sql, /interval '90 days'/i);
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/i);
  assert.match(sql, /FORCE ROW LEVEL SECURITY/i);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.xera1_record_feed_events_v2\(jsonb\) TO authenticated/i);
  assert.match(sql, /SECURITY DEFINER/i);
  assert.doesNotMatch(sql, /GRANT SELECT, INSERT ON TABLE public\.feed_v2_events TO authenticated/i);
  assert.match(sql, /c\.user_id = v_viewer/i);
  assert.match(client, /VITE_FEED_ALGO_V2 \|\| ''\)\.toLowerCase\(\) === 'true'/i);
  const outbox = fs.readFileSync(new URL('../client/src/services/feedEventOutbox.js', import.meta.url), 'utf8');
  assert.match(outbox, /FEED_OUTBOX_MAX_EVENTS = 1200/i);
  assert.match(client, /enqueueFeedOutbox\(/i);
  assert.match(client, /acknowledgeFeedOutbox\(/i);
  assert.match(client, /retryFeedOutbox\(/i);
  assert.match(client, /MAX_CACHED_SESSIONS = 50/i);
  assert.match(client, /MAX_CACHED_EVENT_IDS = 1200/i);
});

test('event migration has a matching rollback that drops only its own objects', () => {
  const sql = fs.readFileSync(new URL('../sql/20261213100000_feed_v2_events.down.sql', import.meta.url), 'utf8');
  assert.match(sql, /DROP FUNCTION IF EXISTS public\.xera1_purge_feed_events_v2/i);
  assert.match(sql, /DROP FUNCTION IF EXISTS public\.xera1_record_feed_events_v2/i);
  assert.match(sql, /DROP TABLE IF EXISTS public\.feed_v2_events/i);
});

test('snapshot migration isolates immutable orders by authenticated viewer and paginates in saved order', () => {
  const sql = fs.readFileSync(new URL('../sql/20261213110000_feed_v2_snapshots.sql', import.meta.url), 'utf8');
  assert.match(sql, /SECURITY INVOKER/i);
  assert.match(sql, /auth\.uid\(\)/i);
  assert.match(sql, /UNIQUE \(viewer_id, session_id, feed_mode, filter_key\)/i);
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/i);
  assert.match(sql, /FORCE ROW LEVEL SECURITY/i);
  assert.match(sql, /USING \(viewer_id = auth\.uid\(\)\)/i);
  assert.match(sql, /WITH ORDINALITY/i);
  assert.match(sql, /v_snapshot\.content_ids\[p_offset \+ 1:v_page_end\]/i);
  assert.match(sql, /expires_at <= now\(\)/i);
  assert.match(sql, /cardinality\(p_candidate_ids\) > 200/i);
  assert.match(sql, /p_limit < 1 OR p_limit > 20/i);
  assert.match(sql, /feed_v2_snapshots_rate_limit/i);
  assert.match(sql, /v_recent_creations >= 10 OR v_existing_snapshots >= 100/i);
  assert.match(sql, /GRANT INSERT \(viewer_id, session_id, feed_mode, filter_key, content_ids\)/i);

  const rollback = fs.readFileSync(new URL('../sql/20261213110000_feed_v2_snapshots.down.sql', import.meta.url), 'utf8');
  assert.match(rollback, /DROP FUNCTION IF EXISTS public\.xera1_get_feed_v2_page/i);
  assert.match(rollback, /DROP TABLE IF EXISTS public\.feed_v2_snapshots/i);
});

test('measurement RPC returns bounded aggregate diagnostics to service_role only', () => {
  const metrics = fs.readFileSync(new URL('../sql/20261213120000_feed_v2_metrics.sql', import.meta.url), 'utf8');
  const events = fs.readFileSync(new URL('../sql/20261213100000_feed_v2_events.sql', import.meta.url), 'utf8');
  const home = fs.readFileSync(new URL('../client/src/pages/Home.jsx', import.meta.url), 'utf8');

  assert.match(metrics, /SECURITY DEFINER/i);
  assert.match(metrics, /now\(\) - interval '90 days'/i);
  assert.match(metrics, /GRANT EXECUTE ON FUNCTION public\.xera1_feed_v2_metrics\(timestamptz\) TO service_role/i);
  assert.match(metrics, /REVOKE ALL ON FUNCTION public\.xera1_feed_v2_metrics\(timestamptz\) FROM PUBLIC, anon, authenticated/i);
  assert.match(metrics, /delivered_authors/i);
  assert.match(metrics, /new_content_delivered/i);
  assert.match(metrics, /creators_returned_within_7d/i);
  assert.match(metrics, /mutual_exchange_pairs_10plus/i);
  assert.match(metrics, /near_rate_limit_minutes_100plus/i);
  assert.match(events, /'candidate_fetch', 'snapshot_page',\s*'feed_load', 'feed_fallback'/i);
  assert.match(home, /recordFeedTiming\(userId, sessionId, 'candidate_fetch'/i);
  assert.match(home, /recordFeedTiming\(userId, snapshot\.sessionId, 'snapshot_page'/i);
  assert.match(home, /recordFeedTiming\(userId, sessionId, 'feed_fallback'/i);

  const rollback = fs.readFileSync(new URL('../sql/20261213120000_feed_v2_metrics.down.sql', import.meta.url), 'utf8');
  assert.match(rollback, /DROP FUNCTION IF EXISTS public\.xera1_feed_v2_metrics\(timestamptz\)/i);
});

test('viewer profile RPC derives private cross-device features under caller RLS', () => {
  const profile = fs.readFileSync(new URL('../sql/20261213130000_feed_v2_profile.sql', import.meta.url), 'utf8');
  const client = fs.readFileSync(new URL('../client/src/services/feed.js', import.meta.url), 'utf8');
  assert.match(profile, /RETURNS TABLE\(feature_type text, feature_key text, score double precision\)/i);
  assert.match(profile, /SECURITY INVOKER/i);
  assert.match(profile, /auth\.uid\(\)/i);
  assert.match(profile, /v\.viewer_id = e\.viewer_id/i);
  assert.match(profile, /interval '90 days'/i);
  assert.match(profile, /LIMIT LEAST\(GREATEST\(COALESCE\(p_limit, 500\), 1\), 1000\)/i);
  assert.match(profile, /row_number\(\) OVER/i);
  assert.match(profile, /PARTITION BY a\.feature_type/i);
  assert.match(profile, /WHEN 'author' THEN 150[\s\S]*WHEN 'tag' THEN 100/i);
  assert.match(profile, /GRANT EXECUTE ON FUNCTION public\.xera1_get_feed_v2_profile\(integer\) TO authenticated/i);
  assert.match(client, /supabase\.rpc\('xera1_get_feed_v2_profile'/i);
  assert.match(client, /profileResult\.status === 'rejected'/i);

  const rollback = fs.readFileSync(new URL('../sql/20261213130000_feed_v2_profile.down.sql', import.meta.url), 'utf8');
  assert.match(rollback, /DROP FUNCTION IF EXISTS public\.xera1_get_feed_v2_profile\(integer\)/i);
});

test('watch-time diagnostics are aggregate-only, bounded to 90 days, and service_role-only', () => {
  const metrics = fs.readFileSync(new URL('../sql/20261213140000_feed_v2_watch_metrics.sql', import.meta.url), 'utf8');
  assert.match(metrics, /RETURNS jsonb/i);
  assert.match(metrics, /SECURITY DEFINER/i);
  assert.match(metrics, /now\(\) - interval '90 days'/i);
  assert.match(metrics, /engaged_duration_ms_per_visible/i);
  assert.match(metrics, /engaged_duration_ms_p50/i);
  assert.match(metrics, /engaged_duration_ms_p95/i);
  assert.match(metrics, /video_completion_rate_avg/i);
  assert.doesNotMatch(metrics, /e\.(viewer_id|content_id|target_user_id)/i);
  assert.match(metrics, /GRANT EXECUTE ON FUNCTION public\.xera1_feed_v2_watch_metrics\(timestamptz\) TO service_role/i);
  assert.match(metrics, /FROM PUBLIC, anon, authenticated/i);
  assert.doesNotMatch(metrics, /GRANT EXECUTE ON FUNCTION public\.xera1_feed_v2_watch_metrics\(timestamptz\) TO authenticated/i);

  const rollback = fs.readFileSync(new URL('../sql/20261213140000_feed_v2_watch_metrics.down.sql', import.meta.url), 'utf8');
  assert.match(rollback, /DROP FUNCTION IF EXISTS public\.xera1_feed_v2_watch_metrics\(timestamptz\)/i);
});

test('the V2 loader invokes the legacy loader on failure and surfaces fallback errors', async () => {
  const failure = new Error('snapshot RPC unavailable');
  let loggedError = null;
  let legacyCalls = 0;
  const result = await runFeedWithFallback(
    async () => { throw failure; },
    async () => { legacyCalls += 1; return ['recent-post']; },
    (error) => { loggedError = error; },
  );
  assert.equal(result.usedFallback, true);
  assert.deepEqual(result.value, ['recent-post']);
  assert.equal(legacyCalls, 1);
  assert.equal(loggedError, failure);

  const primary = await runFeedWithFallback(async () => 'v2-page', async () => { throw new Error('must not run'); });
  assert.equal(primary.usedFallback, false);
  assert.equal(primary.value, 'v2-page');
  await assert.rejects(runFeedWithFallback(async () => { throw failure; }, async () => { throw new Error('legacy unavailable'); }), /legacy unavailable/);
});

test('snapshot card fetching restores page order while tolerating content hidden by RLS', () => {
  const pageOneIds = ['a', 'b'];
  const pageTwoIds = ['c', 'd'];
  const pageOneRows = [{ id: 'b' }, { id: 'a' }];
  const pageTwoRows = [{ id: 'd' }, { id: 'c' }];
  const combined = [
    ...restoreSnapshotOrder(pageOneIds, pageOneRows),
    ...restoreSnapshotOrder(pageTwoIds, pageTwoRows),
  ];
  assert.deepEqual(combined.map((content) => content.id), ['a', 'b', 'c', 'd']);
  assert.deepEqual(restoreSnapshotOrder(['a', 'hidden', 'a'], [{ id: 'a' }]).map((content) => content.id), ['a']);
});

test('time spent is compared to reading time, and a flick followed by a real read is forgiven', () => {
  const short = { description: 'Court.' };
  const long = { description: 'x'.repeat(600) };
  assert.equal(dwellStrength(short, 500), 0);
  assert.equal(dwellStrength(short, 60000), 1);
  assert.ok(dwellStrength(short, 4000) > 0);
  assert.equal(dwellStrength(long, 4000), 0);
  assert.equal(dwellStrength(short, NaN), 0);

  const reader = 'dwell-viewer';
  const read = { ...post, id: 'dwell-read', user_id: 'dwell-author' };
  assert.equal(recordInteraction(reader, read, 'dwell', { eventId: 'dwell-none', strength: 0 }), false);
  recordInteraction(reader, read, 'quick_skip', { eventId: 'dwell-skip' });
  const penalty = () => rankFeedDetailed([read], { user: { id: reader }, now: Date.now() + 10 }).details[0].factors.quickSkipPenalty;
  assert.ok(penalty() > 1);
  recordInteraction(reader, read, 'dwell', { eventId: 'dwell-full', strength: 1 });
  assert.equal(penalty(), 0);
});

test('already seen, own and skipped posts come after unseen ones, whatever their boost', () => {
  const me = 'seen-viewer';
  const now = Date.now() + 1000;
  const make = (id, extra) => ({ ...post, id, user_id: `${id}-author`, created_at: new Date(now - 48 * 3600000).toISOString(), ...extra });
  const seen = make('seen-here', { user_id: 'fata-author' });
  const seenElsewhere = make('seen-elsewhere', { user_id: 'fata-author-2' });
  const own = make('own', { user_id: me, users: { plan: 'pro', plan_status: 'active' } });
  const skipped = make('skipped');
  recordInteraction(me, seen, 'view', { eventId: 'seen-view' });
  recordInteraction(me, skipped, 'quick_skip', { eventId: 'seen-skip' });
  const ranked = rankFeedDetailed([seen, seenElsewhere, own, skipped, make('unseen-a'), make('unseen-b')], {
    user: { id: me },
    now,
    badgeSets: { fata: new Set(['fata-author', 'fata-author-2']) },
    seenAtById: new Map([['seen-elsewhere', now - 3600000]]),
  });
  const order = distributeFeed(ranked.items, ranked.details, { now }).items.map((content) => content.id);
  assert.deepEqual(order.slice(0, 2).sort(), ['unseen-a', 'unseen-b']);
  assert.equal(order.at(-1), 'skipped');
  assert.equal(order.length, 6);
});

test('a small community keeps its whole feed and alternates authors', () => {
  const items = Array.from({ length: 30 }, (_, index) => ({ id: `small-${index}`, user_id: `small-author-${index % 3}` }));
  const { items: feed } = distributeFeed(items, [], { sessionId: 'small' });
  assert.equal(new Set(feed.map((content) => content.id)).size, 30);
  const repeats = feed.slice(0, 20).filter((content, index) => index && feed[index - 1].user_id === content.user_id).length;
  assert.equal(repeats, 0);
});

test('audience reactions move the score, with more weight as the audience grows', () => {
  const now = Date.now();
  const items = ['loved', 'rejected', 'barely-tested', 'unknown'].map((id) => ({ ...post, id, created_at: new Date(now).toISOString() }));
  const audienceById = new Map([
    ['loved', { viewers: 200, retained: 180, completed: 120, positive: 40, negative: 0 }],
    ['rejected', { viewers: 200, retained: 20, completed: 2, positive: 0, negative: 20 }],
    ['barely-tested', { viewers: 5, retained: 5, completed: 3, positive: 1, negative: 0 }],
  ]);
  const { details } = rankFeedDetailed(items, { user: { id: 'audience-viewer' }, audienceById, now });
  const engagement = Object.fromEntries(details.map((detail) => [detail.contentId, detail.engagement]));
  assert.ok(engagement.loved > engagement['barely-tested']);
  assert.ok(engagement['barely-tested'] > engagement.unknown);
  assert.ok(engagement.unknown > engagement.rejected);
});

test('discovery slots favour recent posts that few people have seen', () => {
  const now = Date.now();
  const items = Array.from({ length: 100 }, (_, index) => ({
    id: `novel-${index}`,
    user_id: `novel-author-${index}`,
    views: index % 2 ? 5000 : 0,
    created_at: new Date(now - 3600000).toISOString(),
  }));
  const { exploratoryIds } = distributeFeed(items, [], { sessionId: 'novelty', now });
  assert.equal(exploratoryIds.length, 15);
  assert.ok(exploratoryIds.filter((id) => Number(id.split('-')[1]) % 2 === 0).length >= 13);
});

test('relevance migration protects privacy, matches client weights and has a rollback', () => {
  const sql = fs.readFileSync(new URL('../supabase/migrations/20261215120000_feed_relevance_signals.sql', import.meta.url), 'utf8');
  assert.match(sql, /HAVING count\(\*\) >= 5/);
  assert.match(sql, /HAVING count\(\*\) >= 2/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.xera1_feed_audience_stats\(uuid\[\]\) FROM PUBLIC, anon/);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.xera1_feed_similar_taste\(integer\) FROM PUBLIC, anon/);
  const names = { encouragement: 'like', bookmark: 'bookmark', share: 'share', follow: 'follow', video_completion: 'completion', video_replay: 'replay', quick_skip: 'quick_skip', hide_post: 'hide_post', hide_author: 'hide_author' };
  for (const [event, signal] of Object.entries(names)) {
    const weight = Number(sql.match(new RegExp(`WHEN '${event}' THEN (-?[\\d.]+)`))[1]);
    assert.equal(weight, FEED_SIGNAL_WEIGHTS[signal], event);
  }
  assert.match(sql, new RegExp(`/ ${FEED_RANKING_CONFIG.preferenceHalfLifeHours * 3600}\\.0`));
  const rollback = fs.readFileSync(new URL('../sql/20261215120000_feed_relevance_signals.down.sql', import.meta.url), 'utf8');
  assert.match(rollback, /DROP FUNCTION IF EXISTS public\.xera1_feed_similar_taste/);
  assert.match(rollback, /DROP FUNCTION IF EXISTS public\.xera1_feed_audience_stats/);
});

test('strong boosts take at most five of any ten places while other posts remain', () => {
  const now = Date.now();
  const make = (kind, count) => Array.from({ length: count }, (_, index) => ({
    ...post, id: `${kind}-${index}`, user_id: `${kind}-author-${index}`, created_at: new Date(now - index * 60000).toISOString(),
  }));
  const isBoosted = (content) => content.id.startsWith('boosted');
  const compose = (items, sessionId) => {
    const badgeSets = { fata: new Set(items.filter(isBoosted).map((content) => content.user_id)) };
    const ranked = rankFeedDetailed(items, { user: { id: 'cap-viewer' }, badgeSets, now });
    return distributeFeed(ranked.items, ranked.details, { sessionId, now }).items;
  };
  for (let session = 0; session < 20; session += 1) {
    const feed = compose([...make('boosted', 60), ...make('regular', 60)], `cap-${session}`);
    assert.equal(feed.length, 120);
    assert.ok(feed.slice(0, 10).filter(isBoosted).length >= 4, 'boosts keep a clear advantage');
    for (let index = 0; index + 10 <= 100; index += 1) {
      assert.ok(feed.slice(index, index + 10).filter(isBoosted).length <= 5);
    }
  }
  assert.equal(compose(make('boosted', 30), 'only-boosted').length, 30);
  const terms = fs.readFileSync(new URL('../client/src/lib/legal/cgu.js', import.meta.url), 'utf8');
  assert.match(terms, new RegExp(`multiplié par ${FEED_RANKING_CONFIG.strongBoostMultiplier} ou plus occupent au plus ${FEED_RANKING_CONFIG.maxBoostedPostsPerWindow} places sur ${FEED_RANKING_CONFIG.authorWindowSize}`));
});
