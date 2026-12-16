'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createPaymentExtras, BOOST_USD } = require('../server/payment/extras');
const { finalizePayment, startPayment } = require('../server/payment/orchestrator');

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const PLANS = { standard: 2.99, medium: 7.99, pro: 14.99 };
const DAY = 864e5;

/** Base en mémoire : tables, filtres d'égalité et fonctions nommées. */
function fakeDb(tables, rpcs = {}) {
  const calls = [];
  const path = (row, column) => (column.startsWith('metadata->>') ? row.metadata?.[column.slice(11)] : row[column]);
  function from(name) {
    const missing = !tables[name];
    const filters = [];
    let change = null;
    const rows = () => (tables[name] || []).filter((row) => filters.every((keep) => keep(row)));
    const run = () => {
      if (missing) return { data: null, error: { code: '42P01', message: 'absente' }, count: 0 };
      if (change?.insert) {
        const row = { id: id(900 + tables[name].length), created_at: new Date().toISOString(), ...change.insert };
        tables[name].push(row);
        return { data: [row], error: null };
      }
      const found = rows();
      if (change?.update) found.forEach((row) => Object.assign(row, change.update));
      return { data: found, error: null, count: found.length };
    };
    const one = async () => {
      const { data, error } = run();
      return { data: data?.[0] || null, error };
    };
    const chain = {
      select: () => chain,
      insert: (row) => ((change = { insert: row }), chain),
      update: (values) => ((change = { update: values }), chain),
      eq: (column, value) => (filters.push((row) => path(row, column) === value), chain),
      in: (column, values) => (filters.push((row) => values.includes(path(row, column))), chain),
      is: (column, value) => (filters.push((row) => (path(row, column) ?? null) === value), chain),
      gte: (column, value) => (filters.push((row) => row[column] >= value), chain),
      order: () => chain,
      limit: () => chain,
      maybeSingle: one,
      single: one,
      then: (resolve) => resolve(run()),
    };
    return chain;
  }
  return { tables, calls, from, rpc: async (name, args) => (calls.push([name, args]), rpcs[name](args)) };
}

function setup(change = {}, rpcs = {}) {
  const supabase = fakeDb({
    users: [{ id: id(1), name: 'Ana' }, { id: id(2), name: 'Noé', plan: 'free' }],
    content: [{ id: id(10), user_id: id(1), author_type: 'USER', is_deleted: false, title: 'Caisse' }],
    transactions: [],
    notifications: [],
    post_boosts: [],
    plan_bonuses: [],
    ...change,
  }, rpcs);
  return { supabase, extras: createPaymentExtras({ supabase, plans: PLANS, convertAmount: (usd, currency) => (currency === 'CDF' ? Math.round(usd * 2300) : Math.ceil(usd)), logger: {} }) };
}
const quote = (extras, details) => extras.quoteExtra({ userId: id(1), details, currency: 'USD' });

test('une preuve mise en avant : la sienne seulement, au prix du serveur', async () => {
  const { extras } = setup();
  const ok = await quote(extras, { extra: 'boost', content_id: id(10), amount_usd: 0.01 });
  assert.deepEqual([ok.ok, ok.amount, ok.amountUsd], [true, BOOST_USD, BOOST_USD]);
  const other = setup({ content: [{ id: id(10), user_id: id(2), author_type: 'USER', is_deleted: false }] });
  assert.equal((await quote(other.extras, { extra: 'boost', content_id: id(10) })).code, 'CONTENT_NOT_FOUND');
  assert.equal((await quote(extras, { extra: 'boost', content_id: 'x' })).code, 'CONTENT_NOT_FOUND');
  assert.equal((await quote(extras, { extra: 'autre' })).code, 'INVALID_TYPE');
});

test('sans les tables, aucun paiement n’est lancé', async () => {
  const { extras } = setup({ post_boosts: undefined, plan_bonuses: undefined });
  assert.equal((await quote(extras, { extra: 'boost', content_id: id(10) })).code, 'NOT_AVAILABLE');
  assert.equal((await quote(extras, { extra: 'gift', to_user_id: id(2), plan: 'medium' })).code, 'NOT_AVAILABLE');
});

test('un abonnement offert : refusé quand il ne servirait à rien', async () => {
  const later = new Date(Date.now() + 10 * DAY).toISOString();
  const giftTo = async (person, plan = 'medium') => {
    const { extras } = setup({ users: [{ id: id(1) }, { id: id(2), ...person }] });
    const result = await quote(extras, { extra: 'gift', to_user_id: id(2), plan });
    return result.ok ? result.amountUsd : result.code;
  };
  assert.equal(await giftTo({ plan: 'free' }), 7.99);
  assert.equal(await giftTo({ plan: 'medium', plan_status: 'active', plan_ends_at: later }), 7.99);
  assert.equal(await giftTo({ plan: 'pro', plan_status: 'active', plan_ends_at: later }), 'RECIPIENT_HAS_PLAN');
  assert.equal(await giftTo({ plan: 'medium', plan_status: 'active', plan_ends_at: null }), 'RECIPIENT_HAS_PLAN');
  assert.equal(await giftTo({ plan: 'pro', plan_status: 'active', plan_ends_at: '2026-01-01' }), 7.99);
  assert.equal(await giftTo({ is_bot: true }), 'RECIPIENT_NOT_FOUND');
  assert.equal(await giftTo({}, 'elite'), 'INVALID_PLAN');
  const { extras } = setup();
  assert.equal((await quote(extras, { extra: 'gift', to_user_id: id(1), plan: 'pro' })).code, 'SELF_GIFT');
});

test('payer puis livrer un cadeau n’abonne jamais le payeur', async () => {
  const { supabase, extras } = setup({}, {
    xera1_grant_plan_bonus: async () => ({ data: id(50), error: null }),
    claim_transaction_result: async ({ p_transaction_id: txId }) => {
      const tx = supabase.tables.transactions.find((row) => row.id === txId);
      tx.status = 'succeeded';
      return { data: [{ claimed: true, transaction: { ...tx } }], error: null };
    },
  });
  const maishapay = {
    normalizePhone: () => '+243990000000',
    mapProvider: () => 'AIRTEL',
    buildReference: (txId) => `xera_${txId}`,
    initiatePayment: async ({ amount, currency }) => ({ ok: true, providerTransactionId: 'p1', amount, currency }),
  };
  const deps = { supabase, maishapay, ...extras, activateSubscription: async () => assert.fail('aucun abonnement pour le payeur'), webhookToken: 'secret' };
  const details = { extra: 'gift', to_user_id: id(2), plan: 'medium', phone: '0990000000', provider: 'airtel', currency: 'CDF' };
  const started = await startPayment({ userId: id(1), type: 'extra', details, deps });
  assert.equal(started.ok, true);
  const [tx] = supabase.tables.transactions;
  assert.deepEqual([tx.amount_gross, tx.currency, tx.metadata.plan, tx.to_user_id], [18377, 'CDF', 'gift', id(1)]);
  // Double clic : la même demande est reprise.
  assert.equal((await startPayment({ userId: id(1), type: 'extra', details, deps })).deduplicated, true);
  await finalizePayment({ transactionId: tx.id, status: 'succeeded', deps });
  const grant = supabase.calls.find(([name]) => name === 'xera1_grant_plan_bonus')[1];
  assert.deepEqual([grant.p_user_id, grant.p_plan, grant.p_days, grant.p_source_key], [id(2), 'medium', 30, tx.id]);
  assert.deepEqual(supabase.tables.notifications.map((row) => [row.user_id, row.message]), [
    [id(2), 'Ana vous offre 30 jours de Medium.'],
    [id(1), 'Votre cadeau est arrivé : 30 jours de Medium pour Noé.'],
  ]);
  assert.ok(tx.effects_applied_at);
});

test('un cadeau déjà livré ne prévient pas deux fois', async () => {
  const { supabase, extras } = setup({}, { xera1_grant_plan_bonus: async () => ({ data: null, error: null }) });
  await extras.deliverExtra({ id: id(60), from_user_id: id(1), metadata: { purpose: 'gift', gift_plan: 'pro', gift_days: 30, beneficiary_id: id(2) } });
  assert.equal(supabase.tables.notifications.length, 0);
});
