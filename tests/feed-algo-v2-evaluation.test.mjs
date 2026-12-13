import test from 'node:test';
import assert from 'node:assert/strict';
import { distributeFeed, rankFeedDetailed, recordInteraction } from '../client/src/services/feedAlgo.js';

const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
};

function dcg(relevances) {
  return relevances.reduce((sum, relevance, index) =>
    sum + ((2 ** relevance - 1) / Math.log2(index + 2)), 0);
}

function evaluate(items, orderedItems, relevanceById, now, k = 10) {
  const top = orderedItems.slice(0, k);
  const topLabels = top.map((item) => relevanceById.get(item.id) || 0);
  const idealLabels = [...relevanceById.values()].sort((a, b) => b - a).slice(0, k);
  const creatorKey = (item) => item.author_type === 'PAGE_PRO'
    ? item.page_id || item.author_id || item.user_id
    : item.user_id;
  const catalogCreators = new Set(items.map(creatorKey).filter(Boolean));
  const topCreators = new Set(top.map(creatorKey).filter(Boolean));
  const relevantCount = [...relevanceById.values()].filter((value) => value > 0).length;
  const hitCount = topLabels.filter((value) => value > 0).length;
  const topAgeHours = top.map((item) => Math.max(0, (now - Date.parse(item.created_at)) / 3600000));

  return {
    k,
    ndcg: dcg(topLabels) / (dcg(idealLabels) || 1),
    precision: hitCount / k,
    recall: relevantCount ? hitCount / relevantCount : 0,
    itemCoverage: new Set(top.map((item) => item.id)).size / items.length,
    creatorCoverage: catalogCreators.size ? topCreators.size / catalogCreators.size : 0,
    freshness7d: topAgeHours.filter((hours) => hours <= 168).length / k,
    meanAgeHours: topAgeHours.reduce((sum, hours) => sum + hours, 0) / k,
    distinctTypes: new Set(top.map((item) => item.type).filter(Boolean)).size,
    creatorCount: topCreators.size,
    negativeInTopK: top.some((item) => item.id === 'negative-seed'),
    proPageExposure: top.filter((item) => item.author_type === 'PAGE_PRO' || item.page_id).length / k,
  };
}

test('offline labeled feed fixture reports relevance, freshness, diversity, negative feedback, and pro exposure', () => {
  const viewerId = 'offline-evaluation-viewer';
  const now = Date.parse('2026-12-13T12:00:00.000Z');
  recordInteraction(viewerId, {
    id: 'positive-seed', user_id: 'favorite-creator', page_id: 'favorite-page',
    author_type: 'PAGE_PRO', type: 'video', state: 'success', arc_id: 'education-arc',
    tags: ['robotique'],
  }, 'bookmark', { eventId: 'evaluation-bookmark' });
  recordInteraction(viewerId, {
    id: 'negative-seed', user_id: 'negative-creator', type: 'text', state: 'failure', tags: ['casino'],
  }, 'quick_skip', { eventId: 'evaluation-skip' });
  recordInteraction(viewerId, {
    id: 'followed-page', page_id: 'followed-page', author_type: 'PAGE_PRO', type: 'page', tags: [],
  }, 'follow', { eventId: 'evaluation-page-follow' });

  const items = [];
  const relevanceById = new Map();
  const add = (content, relevance = 0) => {
    items.push(content);
    relevanceById.set(content.id, relevance);
  };

  for (let index = 0; index < 8; index += 1) {
    const id = `topic-${index}`;
    add({
      id,
      user_id: `topic-creator-${index}`,
      ...(index < 2 ? { page_id: 'favorite-page', author_type: 'PAGE_PRO' } : {}),
      type: 'video', state: 'success', arc_id: 'education-arc', tags: ['robotique'],
      title: 'Projet de robotique éducative', description: 'Une démonstration du projet.',
      views: 400, encouragements_count: 60,
      created_at: new Date(now - (index + 1) * 4 * 3600000).toISOString(),
    }, 3);
  }

  for (let index = 0; index < 5; index += 1) {
    add({
      id: `followed-page-${index}`, user_id: `page-owner-${index}`, page_id: 'followed-page',
      author_type: 'PAGE_PRO', type: 'image', state: 'success', tags: ['innovation'],
      views: 160, encouragements_count: 20,
      created_at: new Date(now - (24 + index * 18) * 3600000).toISOString(),
    }, 2);
  }

  for (let index = 0; index < 5; index += 1) {
    add({
      id: `investor-intent-${index}`, user_id: `investment-creator-${index}`,
      type: 'text', state: 'success', arc_id: `investment-arc-${index}`, tags: ['capital'],
      arcs: { opportunity_intents: ['cherche_investissement'] },
      views: 120, encouragements_count: 8,
      created_at: new Date(now - (48 + index * 24) * 3600000).toISOString(),
    }, 1);
  }

  add({
    id: 'negative-seed', user_id: 'negative-creator', type: 'text', state: 'failure', tags: ['casino'],
    views: 9000, encouragements_count: 700,
    created_at: new Date(now - 36 * 3600000).toISOString(),
  });

  for (let index = 0; index < 21; index += 1) {
    const views = 12000 - index * 100;
    add({
      id: `popular-unrelated-${index}`, user_id: `popular-creator-${index}`,
      type: ['text', 'video', 'image'][index % 3], state: 'pause', tags: [`unrelated-${index}`],
      views, encouragements_count: Math.floor(views * 0.06),
      created_at: new Date(now - (10 + index) * 86400000).toISOString(),
    });
  }

  const context = {
    user: { id: viewerId, account_subtype: 'investor' },
    followedPageIds: new Set(['followed-page']),
    now,
  };
  const ranked = rankFeedDetailed(items, context);
  const distributed = distributeFeed(ranked.items, ranked.details, { sessionId: 'offline-eval-session' });
  const v2 = evaluate(items, distributed.items, relevanceById, now);
  const popularityOrder = [...items].sort((a, b) => b.views - a.views
    || String(a.id).localeCompare(String(b.id)));
  const popularity = evaluate(items, popularityOrder, relevanceById, now);
  const report = {
    v2,
    popularityBaseline: popularity,
    top10: distributed.items.slice(0, 10).map((item, index) => ({
      rank: index + 1,
      id: item.id,
      relevance: relevanceById.get(item.id) || 0,
      score: distributed.details[index]?.finalScore,
    })),
  };

  console.log(`FEED_V2_OFFLINE_EVAL=${JSON.stringify(report)}`);
  assert.ok(v2.ndcg >= 0.75, `expected NDCG@10 >= 0.75, got ${v2.ndcg}`);
  assert.ok(v2.precision >= 0.7, `expected precision@10 >= 0.70, got ${v2.precision}`);
  assert.ok(v2.ndcg > popularity.ndcg, 'personalized ranking should beat the fixture popularity baseline');
  assert.ok(v2.creatorCount >= 6, 'top 10 should include a diverse set of creators/pages');
  assert.ok(v2.freshness7d >= 0.7, 'most top 10 recommendations should be less than seven days old');
  assert.equal(v2.negativeInTopK, false, 'the explicitly skipped item should not appear in the top 10');
  assert.ok(v2.proPageExposure > 0, 'the top 10 should include professional page content');
});
