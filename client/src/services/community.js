/**
 * Réponses sous les publications, nouveaux bâtisseurs et premiers pas.
 * Migration : 20261216120000_community_replies. Sans elle, l'application garde
 * son fonctionnement précédent : les réponses ne sont simplement pas proposées.
 */
import { supabase } from './supabase';
import { DEMO, demoContent, demoReplies, demoUsers } from './demo';
import { USER_BADGE_COLUMNS } from './badges';
import { recordInteraction } from './feedAlgo';
import { fetchFeed, fetchSuggestedUsers } from './data';

/** Table ou fonction absente de la base : la migration n'est pas encore passée. */
const isMissing = (error) => ['PGRST202', 'PGRST205', '42P01', '42883'].includes(error?.code);

let repliesAvailable = true;

export const REPLIES_CHANGED = 'xera1-replies-changed';
const announce = (contentId, change) => window.dispatchEvent(new CustomEvent(REPLIES_CHANGED, { detail: { contentId, change } }));

const withDemoUser = (reply) => ({ ...reply, user: demoUsers.find((member) => member.id === reply.user_id) });

const REPLY_COLUMNS = `id, content_id, user_id, body, created_at, user:users!content_replies_user_id_fkey(${USER_BADGE_COLUMNS})`;

/** Les 200 réponses les plus récentes, dans l'ordre de la discussion. Null : indisponible. */
export async function fetchReplies(contentId) {
  if (DEMO) return demoReplies.filter((reply) => reply.content_id === contentId).map(withDemoUser);
  if (!repliesAvailable) return null;
  const { data, error } = await supabase.from('content_replies').select(REPLY_COLUMNS).eq('content_id', contentId).order('created_at', { ascending: false }).limit(200);
  if (isMissing(error)) {
    repliesAvailable = false;
    return null;
  }
  if (error) throw error;
  return (data || []).reverse();
}

export async function addReply(user, content, body) {
  const text = body.trim();
  let reply;
  if (DEMO) {
    reply = { id: `r-${Date.now()}`, content_id: content.id, user_id: user.id, body: text, created_at: new Date().toISOString() };
    demoReplies.push(reply);
    reply = withDemoUser(reply);
  } else {
    const { data, error } = await supabase.from('content_replies').insert({ content_id: content.id, user_id: user.id, body: text }).select(REPLY_COLUMNS).single();
    if (error) throw error;
    reply = data;
  }
  if (user.id !== content.user_id) recordInteraction(user.id, content, 'comment', { eventId: `reply:${reply.id}` });
  announce(content.id, 1);
  return reply;
}

export async function deleteReply(reply) {
  if (DEMO) demoReplies.splice(demoReplies.findIndex((item) => item.id === reply.id), 1);
  else {
    const { error } = await supabase.from('content_replies').delete().eq('id', reply.id);
    if (error) throw error;
  }
  announce(reply.content_id, -1);
}

// Nombre de réponses, chargé par lots pour toutes les cartes visibles.
const countQueue = new Map();
let countTimer = null;

/** Null quand les réponses ne sont pas disponibles. */
export function replyCount(contentId) {
  if (DEMO) return Promise.resolve(demoReplies.filter((reply) => reply.content_id === contentId).length);
  if (!repliesAvailable) return Promise.resolve(null);
  return new Promise((resolve) => {
    countQueue.set(contentId, [...(countQueue.get(contentId) || []), resolve]);
    clearTimeout(countTimer);
    countTimer = setTimeout(async () => {
      const batch = new Map(countQueue);
      countQueue.clear();
      let counts = new Map();
      try {
        const { data, error } = await supabase.rpc('xera1_reply_counts', { p_content_ids: [...batch.keys()] });
        if (isMissing(error)) repliesAvailable = false;
        counts = new Map((data || []).map((row) => [row.content_id, row.replies]));
      } catch {
        /* réseau coupé : on peut quand même ouvrir les réponses */
      }
      batch.forEach((resolvers, id) => resolvers.forEach((done) => done(repliesAvailable ? counts.get(id) || 0 : null)));
    }, 40);
  });
}

// ---------------------------------------------------------------- Nouveaux bâtisseurs

/** Premières publications des nouveaux : [{ content_id, post_rank, replies }]. */
export async function fetchNewcomerRows({ limit = 40 } = {}) {
  if (DEMO) return demoContent.filter((content) => ['u5', 'u4'].includes(content.user_id)).map((content, index) => ({ content_id: content.id, post_rank: index + 1, replies: 0 }));
  const { data, error } = await supabase.rpc('xera1_newcomer_posts', { p_days: 14, p_limit: limit });
  if (isMissing(error)) return [];
  if (error) throw error;
  return data || [];
}

/** Publications à encourager ; la base place celles sans réponse en premier. */
export async function fetchPostsToEncourage() {
  const rows = await fetchNewcomerRows({ limit: 30 });
  const ids = rows.map((row) => row.content_id);
  if (!ids.length) return [];
  const contents = DEMO ? demoContent : await fetchFeed({ ids, limit: ids.length });
  const byId = new Map(contents.map((content) => [content.id, content]));
  return rows.map((row) => ({ ...row, content: byId.get(row.content_id) })).filter((row) => row.content);
}

/** Membres actifs à suivre, ceux du même domaine d'abord. */
export async function fetchActiveBuilders(userId, domain) {
  if (DEMO) return demoUsers.filter((member) => member.id !== userId);
  const { data, error } = await supabase.rpc('xera1_active_builders', { p_domain: domain?.key || null, p_keywords: domain?.keywords || [], p_limit: 12 });
  const ids = error ? [] : (data || []).map((row) => row.user_id);
  if (!ids.length) return fetchSuggestedUsers(userId);
  const { data: members } = await supabase.from('users').select(`${USER_BADGE_COLUMNS}, title`).in('id', ids);
  const byId = new Map((members || []).map((member) => [member.id, member]));
  return ids.map((id) => byId.get(id)).filter((member) => String(member?.name || '').replace(/\b(undefined|null)\b/gi, '').trim());
}

// ---------------------------------------------------------------- Trois premières preuves

/** Les trois premières publications du membre, de la plus ancienne à la plus récente. */
export async function fetchStarterPosts(userId) {
  if (DEMO) return demoContent.filter((content) => content.user_id === userId).sort((a, b) => a.created_at.localeCompare(b.created_at)).slice(0, 3);
  const { data, error } = await supabase
    .from('content')
    .select('id, title, description, media_url, type, state, metadata, created_at')
    .eq('user_id', userId)
    .eq('author_type', 'USER')
    .eq('is_deleted', false)
    .order('created_at', { ascending: true })
    .limit(3);
  if (error) throw error;
  return data || [];
}
