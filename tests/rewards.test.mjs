import assert from 'node:assert/strict';
import { test } from 'node:test';

const { closestReward, computeRewards, FAMILIES, newRewards, weeklyStreak } = await import('../client/src/lib/rewards.js');

const WEEK = 7 * 864e5;
const NOW = Date.parse('2026-12-16T10:00:00Z'); // mercredi
const weeksAgo = (count) => new Date(NOW - count * WEEK).toISOString();
const posts = (count) => Array.from({ length: count }, () => weeksAgo(0));
const stats = (change = {}) => ({ dates: [], followers: 0, encouragements: 0, helped: 0, ...change });
const family = (rewards, key) => rewards.families.find((item) => item.key === key);

function memory() {
  const data = new Map();
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, String(value)) };
}

test('la série compte des semaines du lundi au dimanche, pas des jours', () => {
  assert.deepEqual(weeklyStreak([], NOW), { best: 0, current: 0, doneThisWeek: false });
  assert.deepEqual(weeklyStreak([weeksAgo(0), weeksAgo(0), weeksAgo(1), weeksAgo(2)], NOW), { best: 3, current: 3, doneThisWeek: true });
  // Dimanche soir puis lundi matin : deux semaines différentes.
  assert.equal(weeklyStreak(['2026-12-13T23:00:00Z', '2026-12-14T01:00:00Z'], NOW).current, 2);
});

test('la série reste ouverte jusqu’à la fin de la semaine, puis repart de zéro sans retirer la médaille', () => {
  assert.deepEqual(weeklyStreak([weeksAgo(1), weeksAgo(2)], NOW), { best: 2, current: 2, doneThisWeek: false });
  const rhythm = family(computeRewards(stats({ dates: [2, 3, 4, 5].map(weeksAgo) }), NOW), 'regularite');
  assert.equal(rhythm.current.key, 'w4');
  assert.equal(rhythm.missing, 8);
});

test('les paliers de preuves et d’abonnés existants sont conservés', () => {
  const level = (count, followers) => family(computeRewards(stats({ dates: posts(count), followers }), NOW), 'parcours').current?.key;
  assert.equal(level(0, 0), undefined);
  assert.equal(level(3, 0), 'launched');
  assert.equal(level(20, 0), 'emerging');
  assert.equal(level(60, 499), 'bronze');
  assert.equal(level(50, 500), 'established');
  assert.equal(level(300, 1000000), 'immortal');
});

test('la prochaine médaille dit ce qu’il manque, preuves et abonnés', () => {
  const path = family(computeRewards(stats({ dates: posts(60), followers: 400 }), NOW), 'parcours');
  assert.deepEqual([path.next.key, path.missing, path.missingFollowers], ['established', 0, 100]);
  assert.equal(closestReward(computeRewards(stats({ dates: posts(2) }), NOW)).next.key, 'launched');
});

test('sans la table des réponses, la famille Entraide est masquée', () => {
  assert.equal(family(computeRewards(stats({ helped: null }), NOW), 'entraide'), undefined);
});

test('une médaille est annoncée une fois, et jamais les anciennes', async () => {
  const { markRewardsSeen } = await import('../client/src/lib/rewards.js');
  const storage = memory();
  const before = computeRewards(stats({ dates: posts(9) }), NOW);
  assert.deepEqual(newRewards('u1', before, storage), []);
  const after = computeRewards(stats({ dates: posts(10) }), NOW);
  assert.deepEqual(newRewards('u1', after, storage).map((won) => won.level.key), ['artisan']);
  markRewardsSeen('u1', after, storage);
  // Une preuve supprimée puis remplacée ne relance pas la fête.
  markRewardsSeen('u1', before, storage);
  assert.deepEqual(newRewards('u1', after, storage), []);
});

test('chaque famille monte toujours', () => {
  for (const { levels } of FAMILIES) {
    levels.slice(1).forEach((level, index) => assert.ok(level.goal >= levels[index].goal && (level.followers || 0) >= (levels[index].followers || 0)));
    assert.equal(new Set(levels.map((level) => level.key)).size, levels.length);
  }
});
