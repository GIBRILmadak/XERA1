import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  FEED_RANKING_CONFIG,
  FATA_BOOST,
  PLAN_BOOST,
  getFeedInterestSeeds,
  loadPrefs,
  mergeFeedCandidates,
  rankFeedDetailed,
  recordInteraction,
} from '../client/src/services/feedAlgo.js';

const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
};

const viewer = 'viewer-1';
const post = { id: 'post-1', user_id: 'author-1', type: 'video', state: 'success', tags: ['ARC', 'build'] };

test('records the same interaction only once and fully reverses a removed encouragement', () => {
  assert.equal(recordInteraction(viewer, post, 'like', { eventId: 'encouragement:post-1' }), true);
  assert.equal(recordInteraction(viewer, post, 'like', { eventId: 'encouragement:post-1' }), false);
  assert.equal(loadPrefs(viewer).users['author-1'], 1);

  assert.equal(recordInteraction(viewer, post, 'unlike', { reverseEventId: 'encouragement:post-1' }), true);
  assert.equal(recordInteraction(viewer, post, 'unlike', { reverseEventId: 'encouragement:post-1' }), false);
  const prefs = loadPrefs(viewer);
  assert.equal(prefs.users['author-1'], undefined);
  assert.equal(prefs.tags.arc, undefined);
  assert.equal(prefs.interactionCount, 0);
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
  assert.equal(loadPrefs(viewer).users['author-1'], 2);
});

test('rejects invalid preference values loaded from local storage', () => {
  storage.set('immersive_prefs_v1:invalid', JSON.stringify({ types: { video: 'oops', text: Infinity }, users: ['bad'], tags: { build: 10000 } }));
  const prefs = loadPrefs('invalid');
  assert.deepEqual(prefs.types, {});
  assert.deepEqual(prefs.users, {});
  assert.equal(prefs.tags.build, 100);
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

test('uses a deterministic 72-hour freshness half-life and preserves Fata and plan multipliers', () => {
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
  assert.equal(details['fata-pro'].fataMultiplier, FATA_BOOST);
  assert.equal(details['fata-pro'].planMultiplier, 5);
  assert.equal(details['fata-pro'].finalScore, details['fata-pro'].baseScore * 25);
  assert.equal(Object.values(details.fresh.contributions).reduce((sum, value) => sum + value, 0), details.fresh.baseScore);
  assert.equal(FEED_RANKING_CONFIG.freshnessHalfLifeHours, 72);
  assert.deepEqual(PLAN_BOOST, { pro: 5, medium: 1.5, standard: 1.125 });
});

test('personalizes by positive interests and lowers a quickly skipped post', () => {
  const now = Date.now();
  const preferred = { ...post, id: 'preferred', created_at: new Date(now).toISOString() };
  const other = { ...preferred, id: 'other', user_id: 'author-2', type: 'text', state: 'pause', tags: ['unrelated'] };
  recordInteraction(viewer, preferred, 'bookmark', { eventId: 'rank-bookmark:preferred' });
  const personalized = rankFeedDetailed([other, preferred], { user: { id: viewer }, now });
  assert.equal(personalized.items[0].id, 'preferred');
  const ordinaryScore = personalized.details.find((detail) => detail.contentId === 'preferred').finalScore;

  const skipped = { ...preferred, id: 'skipped' };
  recordInteraction(viewer, skipped, 'quick_skip', { eventId: 'rank-skip:skipped' });
  const withNegative = rankFeedDetailed([preferred, skipped], { user: { id: viewer }, now });
  const skippedDetail = withNegative.details.find((detail) => detail.contentId === 'skipped');
  const preferredDetail = withNegative.details.find((detail) => detail.contentId === 'preferred');
  assert.ok(skippedDetail.penalties > preferredDetail.penalties);
  assert.ok(skippedDetail.factors.negativeSignalPenalty > 0);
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

test('event migration enforces auth identity, bounded batches, idempotency and 90-day retention', () => {
  const sql = fs.readFileSync(new URL('../sql/20261213100000_feed_v2_events.sql', import.meta.url), 'utf8');
  assert.match(sql, /v_viewer uuid := auth\.uid\(\)/i);
  assert.match(sql, /UNIQUE \(viewer_id, event_id\)/i);
  assert.match(sql, /v_batch_size > 50/i);
  assert.match(sql, /v_existing_recent \+ v_new_count > 120/i);
  assert.match(sql, /interval '90 days'/i);
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/i);
  assert.match(sql, /FORCE ROW LEVEL SECURITY/i);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.xera1_record_feed_events_v2\(jsonb\) TO authenticated/i);
});

test('event migration has a matching rollback that drops only its own objects', () => {
  const sql = fs.readFileSync(new URL('../sql/20261213100000_feed_v2_events.down.sql', import.meta.url), 'utf8');
  assert.match(sql, /DROP FUNCTION IF EXISTS public\.xera1_purge_feed_events_v2/i);
  assert.match(sql, /DROP FUNCTION IF EXISTS public\.xera1_record_feed_events_v2/i);
  assert.match(sql, /DROP TABLE IF EXISTS public\.feed_v2_events/i);
});
