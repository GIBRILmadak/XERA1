/** Rendez-vous réguliers : bilan du mois, souvenir d'il y a trois mois, avancées de la semaine. */
import { supabase } from './supabase';
import { DEMO, demoContent } from './demo';
import { fetchFeed } from './data';
import { computeRecap, memoryRange, monthRange } from '../lib/recap';

const COLUMNS = 'id, title, type, state, media_url, metadata, views, encouragements_count, created_at';

export const postsBetween = (userId, [since, until], columns = COLUMNS) => supabase
  .from('content')
  .select(columns)
  .eq('user_id', userId)
  .eq('author_type', 'USER')
  .eq('is_deleted', false)
  .gte('created_at', since)
  .lt('created_at', until);

export async function fetchRecap(userId, key) {
  if (DEMO) {
    const mine = demoContent.filter((content) => content.user_id === userId);
    const more = Array.from({ length: 10 }, (_, index) => ({ created_at: `${key}-${String(index * 2 + 2).padStart(2, '0')}T10:00:00Z`, views: 60 + index * 9, encouragements: 4 + index, state: index % 4 ? 'success' : 'failure', title: 'Preuve' }));
    return computeRecap([...mine, ...more], 17);
  }
  const { data, error } = await postsBetween(userId, monthRange(key)).order('created_at', { ascending: true }).limit(500);
  if (error) throw error;
  const ids = (data || []).map((post) => post.id).slice(0, 200);
  let replies = null;
  if (ids.length) {
    const { count, error: failed } = await supabase.from('content_replies').select('id', { count: 'exact', head: true }).in('content_id', ids).neq('user_id', userId);
    replies = failed ? null : count || 0;
  }
  return computeRecap(data || [], replies);
}

/** La preuve la plus encouragée publiée il y a environ trois mois, ou null. */
export async function fetchMemory(userId) {
  if (DEMO) return { id: 'c1', title: 'Première maquette de la caisse', type: 'image', media_url: demoContent[1].media_url };
  const { data } = await postsBetween(userId, memoryRange()).order('encouragements_count', { ascending: false }).limit(1);
  return data?.[0] || null;
}

/** Avancées de la semaine (0) ou de la semaine dernière (-1). */
export async function fetchWeekHighlights(offset = 0) {
  if (DEMO) return offset ? demoContent.slice(3) : demoContent.slice(0, 4);
  const { data, error } = await supabase.rpc('xera1_week_highlights', { p_offset: offset, p_limit: 10 });
  if (error) throw error;
  const ids = (data || []).map((row) => row.content_id);
  if (!ids.length) return [];
  const byId = new Map((await fetchFeed({ ids, limit: ids.length })).map((content) => [content.id, content]));
  return ids.map((id) => byId.get(id)).filter(Boolean);
}
