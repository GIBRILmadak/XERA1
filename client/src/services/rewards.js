/** Activité d'un membre et médailles qui en découlent (règles : lib/rewards.js). */
import { supabase } from './supabase';
import { DEMO, demoContent, demoReplies } from './demo';
import { fetchFollowCounts } from './data';
import { fetchReferralCount } from './growth';
import { computeRewards } from '../lib/rewards';

const CACHE_MS = 60_000;
const cache = new Map();

/** Une preuve vient d'être publiée : les médailles sont à revérifier. */
export const PROOF_PUBLISHED = 'xera1-proof-published';

export function announceProof() {
  cache.clear();
  window.dispatchEvent(new Event(PROOF_PUBLISHED));
}

async function loadHelped(userId) {
  // Plusieurs réponses sous la même preuve comptent une fois ; ses propres preuves ne comptent pas.
  const { data, error } = await supabase
    .from('content_replies')
    .select('content_id, content!inner(user_id)')
    .eq('user_id', userId)
    .neq('content.user_id', userId)
    .order('created_at', { ascending: false })
    .limit(1000);
  return error ? null : new Set((data || []).map((row) => row.content_id)).size;
}

function demoStats(userId) {
  const mine = demoContent.filter((content) => content.user_id === userId);
  const past = userId === 'u1' ? 18 : 6;
  const dates = Array.from({ length: past }, (_, index) => new Date(Date.now() - (2 + index * 2.4) * 864e5).toISOString());
  const helped = demoReplies.filter((reply) => reply.user_id === userId && !mine.some((content) => content.id === reply.content_id)).length;
  return { dates: [...dates, ...mine.map((content) => content.created_at)], followers: 1284, encouragements: 182, helped: helped + (userId === 'u1' ? 0 : 12), invited: userId === 'u1' ? 2 : 0 };
}

async function load(userId) {
  if (DEMO) return computeRewards(demoStats(userId));
  const [{ data, error }, counts, helped, invited] = await Promise.all([
    supabase.from('content').select('created_at, encouragements_count').eq('user_id', userId).eq('is_deleted', false).order('created_at', { ascending: false }).limit(1000),
    fetchFollowCounts(userId),
    loadHelped(userId),
    fetchReferralCount(userId),
  ]);
  if (error) throw error;
  return computeRewards({
    dates: (data || []).map((row) => row.created_at),
    followers: counts.followers,
    encouragements: (data || []).reduce((total, row) => total + (Number(row.encouragements_count) || 0), 0),
    helped,
    invited,
  });
}

export function fetchRewards(userId, { fresh = false } = {}) {
  const cached = cache.get(userId);
  if (!fresh && cached && Date.now() - cached.at < CACHE_MS) return cached.promise;
  const promise = load(userId);
  cache.set(userId, { at: Date.now(), promise });
  promise.catch(() => cache.delete(userId));
  return promise;
}
