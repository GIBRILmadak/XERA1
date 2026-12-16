import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

function memory() {
  const data = new Map();
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, String(value)), removeItem: (key) => data.delete(key) };
}
globalThis.localStorage = memory();

const { clearDraft, readDraft, saveDraft } = await import('../client/src/lib/proofDraft.js');
const { hasAutoTitle, titleFromText } = await import('../client/src/lib/proofText.js');
const { recordNudge, recordShared, shouldNudge } = await import('../client/src/lib/profileShareNudge.js');
const { DOMAINS, markWelcomed, needsWelcome, sentenceStarters, starterProgress } = await import('../client/src/lib/starterPath.js');
const { distributeFeed, rankFeedDetailed } = await import('../client/src/services/feedAlgo.js');

const DAY = 864e5;
const NOW = Date.parse('2026-12-16T10:00:00Z');

test('l’invitation à partager son profil s’affiche trois fois au plus, à quelques jours d’écart', () => {
  const storage = memory();
  const shown = [];
  // Le membre ouvre son profil deux fois par jour pendant trois mois.
  for (let visit = 0; visit < 180; visit += 1) {
    const now = NOW + (visit * DAY) / 2;
    if (!shouldNudge('u1', now, storage)) continue;
    recordNudge('u1', now, storage);
    shown.push((now - NOW) / DAY);
  }
  assert.deepEqual(shown, [0, 2, 5]);
  assert.equal(shouldNudge('u2', NOW, storage), true);
});

test('après un partage, ou sans mémoire, l’invitation ne revient pas', () => {
  const storage = memory();
  recordNudge('u1', NOW, storage);
  recordShared('u1', storage);
  assert.equal(shouldNudge('u1', NOW + 30 * DAY, storage), false);
  assert.equal(shouldNudge('u1', NOW, { getItem() { throw new Error('bloqué'); } }), false);
});

test('le brouillon est gardé, retrouvé puis effacé', () => {
  const storage = memory();
  const media = { url: 'https://exemple.com/a.webp', type: 'image' };
  assert.equal(saveDraft('u1', { description: 'Je bloque', state: 'failure', media }, NOW, storage), true);
  assert.deepEqual(readDraft('u1', NOW, storage), { description: 'Je bloque', state: 'failure', media, savedAt: NOW });
  assert.equal(readDraft('u2', NOW, storage), null);
  assert.equal(readDraft('u1', NOW + 61 * DAY, storage), null);
  assert.equal(saveDraft('u1', { description: '  ', state: 'failure' }, NOW, storage), false);
  assert.equal(readDraft('u1', NOW, storage), null);
  // L'aperçu local d'une photo ne survit pas à la page.
  assert.equal(saveDraft('u1', { media: { url: 'blob:1' } }, NOW, storage), false);
  saveDraft('u1', { description: 'x' }, NOW, storage);
  clearDraft('u1', storage);
  assert.equal(readDraft('u1', NOW, storage), null);
});

test('le titre vient de la première phrase', () => {
  assert.equal(titleFromText('Le four chauffe enfin ! Demain, premier pain.'), 'Le four chauffe enfin !');
  assert.equal(titleFromText('#pain Le four chauffe. https://exemple.com/x'), 'Le four chauffe');
  assert.equal(titleFromText('Ok. Le four chauffe.'), 'Ok. Le four chauffe');
  assert.equal(titleFromText('#pain'), '');
  const long = titleFromText('mot '.repeat(60));
  assert.ok(long.length <= 90 && long.endsWith('…'));
  assert.equal(hasAutoTitle({ metadata: { auto_title: true }, description: 'x' }), true);
  assert.equal(hasAutoTitle({ metadata: {}, description: 'x' }), false);
});

test('le parcours avance d’une étape par preuve et conseille un délai', () => {
  const at = (days) => ({ created_at: new Date(NOW - days * DAY).toISOString() });
  assert.equal(starterProgress([], NOW).step.number, 1);
  assert.equal(starterProgress([at(0)], NOW).readyInDays, 2);
  assert.equal(starterProgress([at(3)], NOW).readyInDays, 0);
  assert.equal(starterProgress([at(6), at(1)], NOW).readyInDays, 3);
  assert.deepEqual(starterProgress([at(9), at(6), at(1)], NOW), { done: 3, step: null, readyInDays: 0 });
});

test('l’accueil est proposé une seule fois aux nouveaux comptes', () => {
  const storage = memory();
  const user = { id: 'u1', created_at: new Date(NOW - DAY).toISOString() };
  assert.equal(needsWelcome(user, NOW, storage), true);
  assert.equal(needsWelcome({ ...user, profile_preferences: { domain: 'tech' } }, NOW, storage), false);
  assert.equal(needsWelcome({ ...user, created_at: '2026-01-01' }, NOW, storage), false);
  markWelcomed('u1', storage);
  assert.equal(needsWelcome(user, NOW, storage), false);
  for (const { key } of DOMAINS) assert.ok(sentenceStarters('success', key).length >= 3);
});

test('les premières preuves d’un nouveau membre sont remontées dans le fil', () => {
  const items = Array.from({ length: 60 }, (_, index) => ({
    id: `p${index}`, user_id: `a${index}`, type: 'image', state: 'success', title: 'Titre', description: 'Une description assez longue pour compter.',
    media_url: 'x.webp', views: index % 2 ? 200 : 2, encouragements_count: index % 2 ? 20 : 0, created_at: new Date(NOW - (index % 10) * 36e5).toISOString(),
  }));
  const place = (newcomerIds) => {
    let total = 0;
    for (let session = 0; session < 40; session += 1) {
      const ranked = rankFeedDetailed(items, { user: { id: 'moi' }, newcomerIds, now: NOW });
      total += distributeFeed(ranked.items, ranked.details, { sessionId: `s${session}`, now: NOW }).items.findIndex((item) => item.id === 'p38');
    }
    return total / 40;
  };
  const before = place(undefined);
  const after = place(new Set(['p38']));
  assert.ok(after < 10 && after < before / 2, `${before} → ${after}`);
  const own = rankFeedDetailed(items, { user: { id: 'a38' }, newcomerIds: new Set(['p38']), now: NOW }).details.find((detail) => detail.contentId === 'p38');
  assert.equal(own.newcomer, false);
});

test('la règle des nouveaux membres est écrite dans les CGU', () => {
  assert.match(readFileSync('client/src/lib/legal/cgu.js', 'utf8'), /trois premières preuves d’un nouveau membre sont remontées pendant 14 jours/);
  assert.match(readFileSync('client/src/services/community.js', 'utf8'), /p_days: 14/);
});
