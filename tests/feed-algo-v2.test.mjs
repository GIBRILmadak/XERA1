import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { getFeedInterestSeeds, loadPrefs, mergeFeedCandidates, recordInteraction } from '../client/src/services/feedAlgo.js';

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
