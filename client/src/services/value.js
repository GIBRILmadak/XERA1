/**
 * Visites du profil, preuves mises en avant, jours offerts et suivi des arrivées.
 * Migration : 20261217110000_subscription_value. Sans elle, tout ceci reste masqué.
 */
import { supabase } from './supabase';
import { DEMO, demoContent } from './demo';
import { fetchFeed } from './data';
import { fetchPlanBonuses } from './growth';
import { postsBetween } from './moments';
import { compareTrial, trialPeriod } from '../lib/offers';
import { visitSource } from '../lib/visitSource';

/** Une visite par membre et par jour. Les visites sans compte ne sont pas enregistrées. */
export function recordProfileView(viewerId, profileId, screen) {
  const { source, contentId } = visitSource(screen);
  if (DEMO || !viewerId || viewerId === profileId) return;
  supabase.rpc('xera1_record_profile_view', { p_profile_id: profileId, p_source: source, p_content_id: contentId }).then(() => {});
}

/** Null : indisponible. */
export async function fetchProfileAudience(detailed) {
  if (DEMO) {
    const audience = { viewers: 48, previous: 31, detailed };
    return detailed ? { ...audience, sources: [{ source: 'feed', viewers: 27 }, { source: 'explore', viewers: 12 }, { source: 'link', viewers: 9 }], posts: [{ id: 'c1', title: demoContent[0].title, viewers: 19 }, { id: 'c4', title: 'Première vente réelle', viewers: 6 }] } : audience;
  }
  const { data, error } = await supabase.rpc('xera1_profile_audience');
  return error ? null : data;
}

// ---------------------------------------------------------------- Preuves mises en avant

/** Mise en avant la plus récente de ma preuve. `undefined` : fonction indisponible, `null` : aucune. */
export async function fetchBoost(contentId) {
  if (DEMO) return null;
  const { data, error } = await supabase.from('post_boosts').select('starts_at, ends_at, views_before').eq('content_id', contentId).order('ends_at', { ascending: false }).limit(1);
  return error ? undefined : data?.[0] || null;
}

export async function fetchSponsoredPosts() {
  if (DEMO) return demoContent.filter((content) => content.id === 'c4');
  const { data, error } = await supabase.rpc('xera1_sponsored_posts', { p_limit: 3 });
  const ids = error ? [] : (data || []).map((row) => row.content_id);
  return ids.length ? fetchFeed({ ids, limit: ids.length }) : [];
}

// ---------------------------------------------------------------- Jours offerts

/** Null : aucun jour offert commencé. */
export async function fetchTrial(userId) {
  const period = trialPeriod(await fetchPlanBonuses(userId));
  if (!period) return null;
  if (DEMO) return { ...period, during: { posts: 3, views: 412, fires: 37 }, before: { posts: 2, views: 180, fires: 14 } };
  const length = Math.min(period.end, Date.now()) - period.start;
  const { data, error } = await postsBetween(userId, [new Date(period.start - length).toISOString(), new Date(period.end).toISOString()]).limit(500);
  if (error) throw error;
  return { ...period, ...compareTrial(data || [], period) };
}

// ---------------------------------------------------------------- Administration

export async function fetchGrowthReport() {
  if (DEMO) {
    return [[41, 9, null, null, null], [63, 14, 31, null, null], [58, 8, 24, 15, null], [49, 3, 18, 10, null], [52, 0, 17, 9, 8], [44, 0, 13, 7, 5]].map(([signups, invited, first, three, stay], index) => ({
      week: new Date(Date.UTC(2026, 11, 14 - index * 7)).toISOString().slice(0, 10), signups, invited, posted_24h: first, three_in_14_days: three, active_week_4: stay,
    }));
  }
  const { data, error } = await supabase.rpc('xera1_growth_report', { p_weeks: 12 });
  if (error) throw error;
  return data || [];
}
