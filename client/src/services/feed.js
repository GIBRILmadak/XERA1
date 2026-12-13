/**
 * Fil XERA1 : pagination, préférences de lecture (enregistrer, masquer,
 * ne plus voir un auteur), signalement et publicités maison.
 */
import { supabase } from './supabase';
import { DEMO, demoContent } from './demo';
import { fetchFeed } from './data';
import { getFeedInterestSeeds, getViewerRole, mergeFeedCandidates } from './feedAlgo';
import { restoreSnapshotOrder } from './feedOrder';

// ---------------------------------------------------------------- Pagination

/**
 * Une page du fil. `before` = created_at de la dernière preuve déjà affichée.
 * Filtres : all | success | failure | pause | video | media | following (userIds).
 */
export async function fetchFeedPage({ filter = 'all', before, limit = 20, userIds } = {}) {
  if (DEMO) {
    const list = filter === 'all' || filter === 'following' ? demoContent : demoContent.filter((c) => c.state === filter || (filter === 'video' && c.type === 'video'));
    return before ? [] : list;
  }
  return fetchFeed({ filter, limit, userIds, before });
}

const FEED_PROFILE_FIELDS = Object.freeze({
  author: 'authors',
  page: 'pages',
  arc: 'arcs',
  type: 'types',
  state: 'states',
  tag: 'tags',
});

/** Aggregate cross-device interests for the authenticated viewer. */
export async function fetchFeedV2Profile() {
  const profile = { authors: {}, pages: {}, arcs: {}, types: {}, states: {}, tags: {} };
  if (DEMO) return profile;
  const { data, error } = await supabase.rpc('xera1_get_feed_v2_profile', { p_limit: 500 });
  if (error) throw error;
  for (const row of Array.isArray(data) ? data : []) {
    const name = FEED_PROFILE_FIELDS[row?.feature_type];
    const key = typeof row?.feature_key === 'string' ? row.feature_key : '';
    const score = Number(row?.score);
    if (!name || !key || !Number.isFinite(score)) continue;
    profile[name][key] = Math.max(-100, Math.min(100, score));
  }
  return profile;
}

/** Bounded, batched candidate pool for the V2 personalized feed. */
export async function fetchForYouCandidates({ userId, user } = {}) {
  if (DEMO) return {
    items: mergeFeedCandidates([demoContent], 200),
    followingIds: ['u2', 'u3'],
    followingPageIds: [],
    profile: { authors: {}, pages: {}, arcs: {}, types: {}, states: {}, tags: {} },
  };
  const weekAgo = new Date(Date.now() - 7 * 864e5).toISOString();
  const role = getViewerRole(user);
  const allowedIntents = role === 'recruiter'
    ? ['open_to_recruit', 'cherche_collab']
    : role === 'investor'
      ? ['cherche_investissement', 'cherche_collab']
      : [];

  const [recentResult, trendResult, followResult, intentArcResult, pageFollowResult, profileResult] = await Promise.allSettled([
    fetchFeedPage({ limit: 80 }),
    fetchFeed({ order: 'top', since: weekAgo, limit: 35 }),
    userId ? supabase.from('followers').select('following_id').eq('follower_id', userId).order('created_at', { ascending: false }).limit(200).then(({ data, error }) => {
      if (error) throw error;
      return (data || []).map((row) => row.following_id).filter(Boolean);
    }) : Promise.resolve([]),
    allowedIntents.length ? supabase.from('arcs').select('id').overlaps('opportunity_intents', allowedIntents).order('created_at', { ascending: false }).limit(20).then(({ data, error }) => {
      if (error) throw error;
      return (data || []).map((arc) => arc.id).filter(Boolean);
    }) : Promise.resolve([]),
    userId ? supabase.from('page_followers').select('page_id').eq('user_id', userId).order('page_id', { ascending: true }).limit(200).then(({ data, error }) => {
      if (error) throw error;
      return (data || []).map((row) => row.page_id).filter(Boolean);
    }) : Promise.resolve([]),
    fetchFeedV2Profile(),
  ]);

  if (recentResult.status === 'rejected') throw recentResult.reason;
  if (profileResult.status === 'rejected') throw profileResult.reason;
  const profile = profileResult.value;
  const interests = getFeedInterestSeeds(userId, { serverProfile: profile });
  const followingIds = followResult.status === 'fulfilled' ? followResult.value : [];
  const followingPageIds = pageFollowResult.status === 'fulfilled' ? [...new Set(pageFollowResult.value)] : [];
  const professionalArcIds = intentArcResult.status === 'fulfilled' ? intentArcResult.value : [];
  const candidatePageIds = [...new Set([...followingPageIds, ...(interests.pageIds || [])])].slice(0, 20);
  const [followedContentResults, professionalContentResults, pageContentResults, topicContentResults, arcContentResults] = await Promise.all([
    followingIds.length ? Promise.allSettled([fetchFeedPage({ userIds: followingIds, limit: 35 })]) : Promise.resolve([]),
    professionalArcIds.length ? Promise.allSettled([fetchFeed({ arcIds: professionalArcIds, limit: 25 })]) : Promise.resolve([]),
    candidatePageIds.length ? Promise.allSettled([fetchFeed({ pageIds: candidatePageIds, limit: 35 })]) : Promise.resolve([]),
    interests.tags.length ? Promise.allSettled([fetchFeed({ tags: interests.tags, limit: 30 })]) : Promise.resolve([]),
    interests.arcIds.length ? Promise.allSettled([fetchFeed({ arcIds: interests.arcIds, limit: 25 })]) : Promise.resolve([]),
  ]);
  const optionalResults = [
    trendResult,
    ...followedContentResults,
    ...professionalContentResults,
    ...pageContentResults,
    ...topicContentResults,
    ...arcContentResults,
  ];
  const optionalGroups = optionalResults.flatMap((result) => result.status === 'fulfilled' ? [result.value || []] : []);
  return {
    items: mergeFeedCandidates([recentResult.value || [], ...optionalGroups], 200),
    followingIds,
    followingPageIds,
    profile,
  };
}

/** Create/reuse the immutable V2 order and return one bounded cursor page. */
export async function fetchFeedV2SnapshotPage({ sessionId, mode = 'for_you', filter = 'all', candidateIds = null, offset = 0, limit = 20 } = {}) {
  if (!sessionId || !Number.isInteger(offset) || offset < 0 || offset > 200 || !Number.isInteger(limit) || limit < 1 || limit > 20) {
    throw new Error('Invalid feed snapshot page request.');
  }
  if (mode !== 'for_you' || filter !== 'all') throw new Error('Unsupported feed snapshot scope.');
  if (candidateIds !== null && !Array.isArray(candidateIds)) throw new Error('Invalid feed snapshot candidate order.');
  if (DEMO) {
    const start = Math.max(0, offset);
    const contentIds = demoContent.slice(start, start + Math.min(20, limit)).map((content) => content.id);
    const nextOffset = start + contentIds.length;
    return { contentIds, total: demoContent.length, nextOffset, hasMore: nextOffset < demoContent.length };
  }
  if (!Array.isArray(candidateIds) && offset === 0) throw new Error('Feed snapshot requires an initial candidate order.');
  if (candidateIds && candidateIds.length > 200) throw new Error('Feed snapshot candidate limit exceeded.');
  const { data, error } = await supabase.rpc('xera1_get_feed_v2_page', {
    p_session_id: sessionId,
    p_feed_mode: mode,
    p_filter: filter,
    p_candidate_ids: candidateIds,
    p_offset: offset,
    p_limit: limit,
  });
  if (error) throw error;
  const result = Array.isArray(data) ? data[0] : data;
  if (!result || !Array.isArray(result.content_ids)) throw new Error('Invalid feed snapshot response.');
  return {
    contentIds: result.content_ids.filter((id) => typeof id === 'string'),
    total: Math.max(0, Number(result.total) || 0),
    nextOffset: Math.max(0, Number(result.next_offset) || 0),
    hasMore: result.has_more === true,
  };
}

/** Fetch a page's card data in one query, then restore snapshot order. */
export async function fetchFeedByIds(ids) {
  const uniqueIds = [...new Set((ids || []).filter(Boolean))].slice(0, 20);
  if (!uniqueIds.length) return [];
  if (DEMO) return restoreSnapshotOrder(uniqueIds, demoContent);
  const rows = await fetchFeed({ ids: uniqueIds, limit: uniqueIds.length });
  return restoreSnapshotOrder(uniqueIds, rows);
}

/** Nombre de preuves publiées après `since` (bandeau « nouvelles preuves »). */
export async function countNewer(since) {
  if (DEMO || !since) return 0;
  const { count } = await supabase.from('content').select('id', { count: 'exact', head: true }).eq('is_deleted', false).gt('created_at', since);
  return count || 0;
}

// ---------------------------------------------------------------- Préférences locales

const store = {
  read(key) {
    try {
      return new Set(JSON.parse(localStorage.getItem(key) || '[]'));
    } catch {
      return new Set();
    }
  },
  write(key, set) {
    try {
      localStorage.setItem(key, JSON.stringify([...set].slice(-800)));
    } catch {
      /* stockage indisponible : préférence non conservée */
    }
  },
};
const k = (userId, name) => `xera1-feed-${name}:${userId || 'guest'}`;

export const feedPrefs = {
  saved: (userId) => store.read(k(userId, 'saved')),
  hidden: (userId) => store.read(k(userId, 'hidden')),
  muted: (userId) => store.read(k(userId, 'muted')),
  toggle(userId, name, id) {
    const set = store.read(k(userId, name));
    const on = !set.has(id);
    if (on) set.add(id);
    else set.delete(id);
    store.write(k(userId, name), set);
    window.dispatchEvent(new CustomEvent('xera1-feed-prefs', { detail: { name, id, on } }));
    return on;
  },
};

/** Preuves enregistrées (rechargées depuis la base, dans l'ordre d'enregistrement). */
export async function fetchSavedContent(userId) {
  const ids = [...feedPrefs.saved(userId)].reverse();
  if (!ids.length) return [];
  if (DEMO) return demoContent.filter((c) => ids.includes(c.id));
  const rows = await fetchFeed({ ids, limit: 100 });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.map((id) => byId.get(id)).filter(Boolean);
}

// ---------------------------------------------------------------- Signalement

export const REPORT_REASONS = [
  ['spam', 'Spam ou publicité trompeuse'],
  ['fake', 'Fausse preuve / contenu volé'],
  ['abuse', 'Harcèlement ou propos haineux'],
  ['nsfw', 'Contenu choquant ou inapproprié'],
  ['other', 'Autre raison'],
];

/** Envoie un signalement à l'équipe XERA1 (boîte « Retours » de l'admin). */
export async function reportContent({ userId, content, reason, note }) {
  if (DEMO) return;
  const label = REPORT_REASONS.find(([k2]) => k2 === reason)?.[1] || reason;
  const comment = [`🚩 Signalement de publication (${label})`, `Preuve : ${content.title || '(sans titre)'} — id ${content.id}`, `Auteur : ${content.user_id}`, note ? `Note : ${note}` : null]
    .filter(Boolean)
    .join('\n');
  const { error } = await supabase.from('feedback_inbox').insert({ sender_user_id: userId, mood: 'angry', comment });
  if (error) throw error;
}

// ---------------------------------------------------------------- Publicités XERA1

export const AD_THEMES = {
  violet: { label: 'Violet XERA1', a: '#8b5cf6', b: '#312e81' },
  gold: { label: 'Or', a: '#f5c451', b: '#7c2d12' },
  success: { label: 'Vert avancée', a: '#10b981', b: '#064e3b' },
  pause: { label: 'Indigo', a: '#6366f1', b: '#1e1b4b' },
  mono: { label: 'Noir & blanc', a: '#f5f5f5', b: '#1a1a1a' },
};

export async function fetchActiveAds() {
  if (DEMO) return [];
  const { data } = await supabase.from('xera_ads').select('*').order('priority', { ascending: false }).order('created_at', { ascending: false }).limit(20);
  const now = Date.now();
  // Le super admin lit toutes les pubs (RLS) : on ne garde que celles réellement en ligne.
  return (data || []).filter((a) => a.is_active && (!a.starts_at || Date.parse(a.starts_at) <= now) && (!a.ends_at || Date.parse(a.ends_at) > now));
}

export function trackAd(adId, kind) {
  if (DEMO || !adId) return;
  const key = `xera1-ad-${kind}:${adId}`;
  try {
    if (kind === 'view' && sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
  } catch {
    /* compteur au mieux */
  }
  supabase.rpc('xera_ad_track', { p_ad_id: adId, p_kind: kind }).then(() => {});
}

/**
 * Intercale les pubs dans le fil : une pub après chaque bloc de `every_n`
 * preuves, en tournant entre les pubs actives (les plus prioritaires d'abord).
 */
export function interleaveAds(items, ads) {
  if (!ads?.length) return items.map((c) => ({ kind: 'post', key: c.id, content: c }));
  const out = [];
  let since = 0;
  let next = 0;
  items.forEach((c, i) => {
    out.push({ kind: 'post', key: c.id, content: c });
    since += 1;
    const ad = ads[next % ads.length];
    if (since >= (ad.every_n || 6) && i < items.length - 1) {
      out.push({ kind: 'ad', key: `ad-${ad.id}-${i}`, ad });
      since = 0;
      next += 1;
    }
  });
  return out;
}
