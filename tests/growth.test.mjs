import assert from 'node:assert/strict';
import { test } from 'node:test';

const { canClaim, forgetInviter, pendingInviter, rememberInviter } = await import('../client/src/lib/invite.js');
const { computeRecap, isMonthKey, isShowTime, markRecapSeen, memoryRange, monthKey, monthRange, recapIsWaiting } = await import('../client/src/lib/recap.js');

const { BOOST, canSuggestMedium, compareTrial, dismissMedium, GIFT_DAYS, GIFT_PLANS, trialPeriod } = await import('../client/src/lib/offers.js');
const { noteOpenedPost, noteScreen, visitSource } = await import('../client/src/lib/visitSource.js');
const { canUseProStyle } = await import('../client/src/lib/planEntitlements.js');
const { normalizePrefs } = await import('../client/src/lib/profilePrefs.js');
const { notificationMessage } = await import('../client/src/lib/notificationText.mjs');

const { lockScroll } = await import('../client/src/lib/scrollLock.js');

const DAY = 864e5;
const FRIEND = '00000000-0000-4000-8000-000000000001';

function memory() {
  const data = new Map();
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, String(value)), removeItem: (key) => data.delete(key) };
}

test('la personne qui invite est retenue 30 jours, puis oubliée', () => {
  const storage = memory();
  rememberInviter('pas-un-membre', 0, storage);
  assert.equal(pendingInviter(0, storage), null);
  rememberInviter(FRIEND, 0, storage);
  assert.equal(pendingInviter(29 * DAY, storage), FRIEND);
  assert.equal(pendingInviter(31 * DAY, storage), null);
  forgetInviter(storage);
  assert.equal(pendingInviter(0, storage), null);
});

test('seul un compte récent peut déclarer qui l’a invité', () => {
  const now = Date.parse('2026-12-16');
  assert.equal(canClaim({ created_at: '2026-12-12' }, now), true);
  assert.equal(canClaim({ created_at: '2026-12-01' }, now), false);
  assert.equal(canClaim(null, now), false);
});

test('le mois du bilan suit le calendrier, même en janvier', () => {
  const january = Date.parse('2027-01-31T12:00:00Z');
  assert.equal(monthKey(0, january), '2027-01');
  assert.equal(monthKey(-1, january), '2026-12');
  assert.deepEqual(monthRange('2026-12'), ['2026-12-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z']);
  assert.ok(isMonthKey('2026-12'));
  for (const wrong of ['2026-13', '2026-1', null, '2026-12-01']) assert.equal(isMonthKey(wrong), false);
});

test('le bilan additionne le mois et choisit la preuve la plus encouragée', () => {
  const recap = computeRecap([
    { id: 'a', created_at: '2026-11-02T08:00:00Z', views: 10, encouragements_count: 2, state: 'success' },
    { id: 'b', created_at: '2026-11-02T18:00:00Z', views: 5, encouragements_count: 7, state: 'failure' },
    { id: 'c', created_at: '2026-11-09T18:00:00Z', views: null, encouragements_count: null },
  ], 4);
  assert.deepEqual({ ...recap, best: recap.best.id }, { proofs: 3, days: 2, views: 15, fires: 9, obstacles: 1, replies: 4, best: 'b' });
  assert.deepEqual(computeRecap([]).best, null);
});

test('le bilan est proposé la première semaine du mois, une seule fois', () => {
  const storage = memory();
  const start = Date.parse('2026-12-03T10:00:00Z');
  assert.equal(recapIsWaiting('u1', start, storage), true);
  assert.equal(recapIsWaiting('u1', Date.parse('2026-12-09T10:00:00Z'), storage), false);
  markRecapSeen('u1', '2026-11', storage);
  assert.equal(recapIsWaiting('u1', start, storage), false);
  assert.equal(recapIsWaiting('u1', Date.parse('2027-01-02T10:00:00Z'), storage), true);
});

test('le souvenir a environ trois mois, et le rendez-vous dure du vendredi au dimanche', () => {
  const now = Date.parse('2026-12-16');
  const [since, until] = memoryRange(now).map((date) => (now - Date.parse(date)) / DAY);
  assert.deepEqual([since, until], [93, 86]);
  assert.deepEqual([17, 18, 19, 20, 21].map((day) => isShowTime(new Date(2026, 11, day, 12))), [false, true, true, true, false]);
});

test('les prix affichés sont ceux du serveur', async () => {
  const { createRequire } = await import('node:module');
  const { readFileSync } = await import('node:fs');
  const server = createRequire(import.meta.url)('../server/payment/extras.js');
  assert.deepEqual([BOOST.usd, BOOST.days, GIFT_DAYS], [server.BOOST_USD, server.BOOST_DAYS, server.GIFT_DAYS]);
  assert.deepEqual(GIFT_PLANS.map((plan) => plan.id), server.GIFT_PLANS);
  const source = readFileSync(new URL('../server/monetization-server.js', import.meta.url), 'utf8');
  for (const plan of GIFT_PLANS) assert.match(source, new RegExp(`${plan.id}: ${plan.usd},`));
});

test('Medium est proposé après une preuve qui marche, jamais avec insistance', () => {
  const storage = memory();
  const ask = (change) => canSuggestMedium({ userId: 'u1', hasMedium: false, views: 120, now: 100 * DAY, storage, ...change });
  assert.equal(ask(), true);
  assert.equal(ask({ views: 99 }), false);
  assert.equal(ask({ hasMedium: true }), false);
  dismissMedium('u1', 100 * DAY, storage);
  assert.equal(ask({ now: 110 * DAY }), false);
  assert.equal(ask({ now: 115 * DAY }), true);
});

test('les résultats des jours offerts comparent deux périodes de même durée', () => {
  const at = (day) => new Date(day * DAY).toISOString();
  const bonuses = [
    { plan: 'medium', starts_at: at(107), ends_at: at(114) },
    { plan: 'medium', starts_at: at(100), ends_at: at(107) },
    { plan: 'medium', starts_at: null, ends_at: null },
  ];
  assert.equal(trialPeriod([bonuses[2]], 120 * DAY), null);
  // Le second bonus n'a pas commencé, mais il prolonge le premier.
  for (const now of [103, 110]) assert.deepEqual(trialPeriod(bonuses, now * DAY), { plan: 'medium', start: 100 * DAY, end: 114 * DAY, active: true });
  const period = trialPeriod(bonuses, 120 * DAY);
  assert.equal(period.active, false);
  const post = (day, views) => ({ created_at: at(day), views, encouragements_count: 1 });
  assert.deepEqual(compareTrial([post(85, 900), post(90, 10), post(101, 20), post(113, 30), post(115, 900)], period, 120 * DAY), {
    during: { posts: 2, views: 50, fires: 2 },
    before: { posts: 1, views: 10, fires: 1 },
  });
});

test('une visite de profil garde l’écran d’avant et la preuve touchée', () => {
  noteScreen('/u/a');
  assert.deepEqual(visitSource('/u/a'), { source: 'link', contentId: null });
  noteScreen('/');
  noteOpenedPost('c1', 1000);
  noteScreen('/u/b');
  assert.deepEqual(visitSource('/u/b', 2000), { source: 'feed', contentId: 'c1' });
  noteScreen('/explorer');
  // La page du profil peut s'afficher avant que le changement d'écran soit noté.
  assert.deepEqual(visitSource('/u/c'), { source: 'explore', contentId: null });
});

test('un cadre Pro disparaît avec l’abonnement', () => {
  const prefs = { appearance: { frame: 'or' } };
  const frame = (plan) => normalizePrefs(prefs, { allowPro: canUseProStyle({ plan, plan_status: 'active' }) }).appearance.frame;
  assert.deepEqual(['pro', 'elite', 'medium'].map(frame), ['or', 'or', 'none']);
  assert.equal(normalizePrefs({ appearance: { frame: '<b>' } }).appearance.frame, 'none');
});

test('les nouvelles notifications existent en anglais', () => {
  const read = (type, message) => notificationMessage({ type, message }, 'en');
  assert.equal(read('gift_received', 'Ana vous offre 30 jours de Medium.'), 'Ana is giving you 30 days of Medium.');
  assert.equal(read('gift_sent', 'Votre cadeau est arrivé : 30 jours de Medium pour Noé.'), 'Your gift has arrived: 30 days of Medium for Noé.');
  assert.match(read('artisan_reward', 'Médaille Artisan : 7 jours de Medium vous sont offerts. Rien ne vous sera facturé.'), /^Artisan medal: you get 7/);
  assert.match(read('boost_started', "Votre preuve est mise en avant jusqu'au 19/12/2026."), /Dec 19, 2026/);
  assert.equal(read('monthly_recap', 'Votre bilan d’octobre est prêt : 1 preuve publiée.'), 'Your October recap is ready: 1 proof posted.');
});

test('une preuve sponsorisée n’est ni répétée ni collée à une publicité', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../client/src/services/feed.js', import.meta.url), 'utf8');
  const body = source.replace(/\r/g, '').match(/const SPONSORED_FIRST[\s\S]*?\n}\n/)[0].replace('export ', '');
  const interleave = new Function(`${body}; return interleaveSponsored;`)();
  const post = (id) => ({ kind: 'post', content: { id } });
  const rows = Array.from({ length: 30 }, (_, index) => post(index));
  rows.splice(4, 0, { kind: 'ad' });
  const kinds = interleave(rows, [{ id: 3 }, { id: 'x' }, { id: 'y' }, { id: 'z' }, { id: 'w' }]).map((row) => (row.kind === 'sponsored' ? row.content.id : row.kind));
  assert.deepEqual(kinds.filter((kind) => !['post', 'ad'].includes(kind)), ['x', 'y', 'z']);
  assert.deepEqual(kinds.slice(0, 8), ['post', 'post', 'post', 'post', 'ad', 'post', 'x', 'post']);
  assert.equal(interleave(rows, []), rows);
});

test('chaque cadeau est annoncé une seule fois, puis à son démarrage s’il attendait', async () => {
  const { activeBonus, markBonusSeen, newBonuses } = await import('../client/src/lib/bonusNews.js');
  const storage = memory();
  const at = (day) => new Date(day * DAY).toISOString();
  const now = 103 * DAY;
  const gift = { id: 'a', plan: 'medium', created_at: at(102), starts_at: at(102), ends_at: at(109) };
  const kept = { id: 'b', plan: 'medium', created_at: at(101), starts_at: null, ends_at: null };
  const old = { id: 'c', plan: 'medium', created_at: at(40), starts_at: at(40), ends_at: at(47) };
  const ids = (list, day = now) => newBonuses('u1', list, day, storage).map((bonus) => bonus.id);
  assert.deepEqual(ids([gift, kept, old]), ['b', 'a']);
  markBonusSeen('u1', gift, storage);
  markBonusSeen('u1', kept, storage);
  assert.deepEqual(ids([gift, kept]), []);
  assert.deepEqual(ids([{ ...gift, starts_at: null, ends_at: null }]), []);
  assert.deepEqual(ids([{ ...kept, starts_at: at(140), ends_at: at(147) }], 141 * DAY), ['b']);
  assert.deepEqual(activeBonus([gift, kept, old], now), { plan: 'medium', ends_at: at(109), daysLeft: 6 });
  assert.equal(activeBonus([kept, old], now), null);
});

test('les messages d’invitation existent en anglais', () => {
  const read = (message) => notificationMessage({ type: 'referral_joined', message }, 'en');
  assert.equal(read('Ana a rejoint XERA1 grâce à vous. Sa première preuve vous donnera 7 jours de Medium.'), 'Ana joined XERA1 thanks to you. Their first proof will give you 7 days of Medium.');
  assert.equal(read('Ana a rejoint XERA1 grâce à vous.'), 'Ana joined XERA1 thanks to you.');
  assert.equal(read('Un cadeau vous attend : 7 jours de Medium dès votre première preuve.'), 'A gift is waiting for you: 7 days of Medium with your first proof.');
});

test('trois récompenses en jours, puis seulement des points', async () => {
  const { ambassadorPoints, pointsNews, rewardsLeft } = await import('../client/src/lib/ambassador.js');
  const paid = ['a', 'b', 'c'].map((id) => ({ id: `b-${id}`, reason: 'referrer', from_user_id: id }));
  assert.equal(rewardsLeft([]), 3);
  assert.equal(rewardsLeft([paid[0], { reason: 'artisan' }]), 2);
  assert.equal(rewardsLeft([...paid, paid[0]]), 0);
  assert.equal(ambassadorPoints(4), 40);
  assert.equal(ambassadorPoints(null), 0);
  const friends = ['a', 'd', 'e'].map((id) => ({ user: { id }, rewarded_at: id === 'e' ? null : '2026-12-16T00:00:00Z' }));
  assert.deepEqual(pointsNews(friends, paid).map((item) => item.id), ['points-d']);
  const en = (type, message) => notificationMessage({ type, message }, 'en');
  assert.equal(en('referral_joined', 'Ana a rejoint XERA1 grâce à vous. Sa première preuve vous donnera 10 points d’ambassadeur.'), 'Ana joined XERA1 thanks to you. Their first proof will give you 10 ambassador points.');
  assert.equal(en('referral_reward', 'Ana a publié sa première preuve grâce à vous : 7 jours de Medium et 10 points d’ambassadeur pour vous.'), 'Ana published a first proof thanks to you: 7 days of Medium and 10 ambassador points for you.');
  assert.equal(en('referral_reward', 'Ana a publié sa première preuve grâce à vous : 10 points d’ambassadeur pour vous.'), 'Ana published a first proof thanks to you: 10 ambassador points for you.');
});

test('le propriétaire d’un projet est toujours demandé par sa relation exacte', async () => {
  const { readdir, readFile } = await import('node:fs/promises');
  const root = new URL('../', import.meta.url);
  // Une clé (arc_id, user_id) crée un second lien arcs-users et casse le fil (16 décembre 2026).
  for (const name of await readdir(new URL('supabase/migrations/', root))) {
    if (name < '202612') continue;
    const sql = await readFile(new URL(`supabase/migrations/${name}`, root), 'utf8');
    assert.doesNotMatch(sql, /PRIMARY KEY \((arc_id, user_id|user_id, arc_id)\)/, name);
  }
  for (const file of ['client/src/services/data.js', 'server/link-preview.js']) {
    for (const line of (await readFile(new URL(file, root), 'utf8')).split('\n')) {
      if (/from\(['"]arcs['"]\)|goal, (description, )?status, milestones/.test(line)) assert.doesNotMatch(line, /[ ,]users\(/, file);
      assert.doesNotMatch(line, /arcs\([^)]*[ ,]users\(/, file);
    }
  }
});

test('la pastille du menu s’éteint à l’ouverture et revient plus tard', async () => {
  const { hideMenuDot, showMenuDot } = await import('../client/src/lib/menuDot.js');
  const storage = memory();
  assert.equal(showMenuDot(undefined, 0, storage), false);
  assert.equal(showMenuDot('u1', 100 * DAY, storage), true);
  hideMenuDot('u1', false, 100 * DAY, storage);
  assert.equal(showMenuDot('u1', 106 * DAY, storage), false);
  assert.equal(showMenuDot('u1', 107 * DAY, storage), true);
  hideMenuDot('u1', true, 107 * DAY, storage);
  hideMenuDot('u1', false, 108 * DAY, storage);
  assert.equal(showMenuDot('u1', 130 * DAY, storage), false);
  assert.equal(showMenuDot('u1', 137 * DAY, storage), true);
});

test('deux fenêtres qui se chevauchent rendent le défilement, dans tous les ordres de fermeture', () => {
  for (const order of [[0, 1], [1, 0]]) {
    const root = { style: { overflow: '' } };
    const unlock = [lockScroll(root), lockScroll(root)];
    unlock[order[0]]();
    unlock[order[0]]();
    assert.equal(root.style.overflow, 'hidden');
    unlock[order[1]]();
    assert.equal(root.style.overflow, '');
  }
});
