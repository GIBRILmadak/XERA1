/**
 * Fil XERA1 : pagination, préférences de lecture (enregistrer, masquer,
 * ne plus voir un auteur), signalement et publicités maison.
 */
import { supabase } from './supabase';
import { DEMO, demoContent } from './demo';
import { fetchFeed } from './data';
import { FEED_ALGO_V2_ENABLED } from './feedEvents';
import { FEED_RANKING_CONFIG, getFeedInterestSeeds, getViewerRole, mergeFeedCandidates } from './feedAlgo';
import { restoreSnapshotOrder } from './feedOrder';
import { fetchNewcomerRows } from './community';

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
  const { data, error } = await supabase.rpc('xera1_get_feed_v2_profile', { p_limit: 1000 });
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

/** Preuves déjà vues par le membre, sur tous ses appareils. */
async function fetchSeenHistory(userId) {
  const since = new Date(Date.now() - FEED_RANKING_CONFIG.seenCooldownHours * 3600000).toISOString();
  const { data, error } = await supabase
    .from('feed_v2_events')
    .select('content_id, created_at')
    .eq('viewer_id', userId)
    .in('event_type', ['engaged_view', 'quick_skip'])
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(1000);
  if (error) throw error;
  const seen = new Map();
  for (const row of data || []) if (row.content_id && !seen.has(row.content_id)) seen.set(row.content_id, Date.parse(row.created_at));
  return seen;
}

/** Preuves appréciées par des membres aux goûts proches. */
async function fetchSimilarTasteContent() {
  const { data, error } = await supabase.rpc('xera1_feed_similar_taste', { p_limit: 40 });
  if (error) throw error;
  const ids = (data || []).map((row) => row.content_id).filter(Boolean);
  return ids.length ? restoreSnapshotOrder(ids, await fetchFeed({ ids, limit: ids.length })) : [];
}

/** Trois premières preuves des nouveaux membres : elles méritent d'être vues. */
async function fetchNewcomerContent() {
  const ids = (await fetchNewcomerRows()).map((row) => row.content_id);
  return ids.length ? restoreSnapshotOrder(ids, await fetchFeed({ ids, limit: ids.length })) : [];
}

const AUDIENCE_TIMEOUT_MS = 1500;

/** Réactions de l'audience par preuve. Facultatif : le fil n'attend pas un serveur lent. */
async function fetchAudienceStats(items) {
  if (!FEED_ALGO_V2_ENABLED || !items.length) return new Map();
  const request = supabase
    .rpc('xera1_feed_audience_stats', { p_content_ids: items.map((content) => content.id) })
    .then(({ data, error }) => new Map(error ? [] : (data || []).map((row) => [row.content_id, row])));
  const timeout = new Promise((resolve) => { setTimeout(() => resolve(new Map()), AUDIENCE_TIMEOUT_MS); });
  return Promise.race([request, timeout]).catch(() => new Map());
}

const RECENT_CANDIDATES = 80;

/**
 * Bounded, batched candidate pool for the personalized feed. Seules les preuves
 * récentes sont indispensables ; toute autre source en panne est ignorée.
 */
export async function fetchForYouCandidates({ userId, user } = {}) {
  if (DEMO) return {
    items: mergeFeedCandidates([demoContent], 200),
    followingIds: ['u2', 'u3'],
    followingPageIds: [],
    profile: null,
    seenAtById: new Map(),
    audienceById: new Map(),
    newcomerIds: new Set(),
    recentCursor: null,
  };
  const serverSignals = Boolean(FEED_ALGO_V2_ENABLED && userId);
  const weekAgo = new Date(Date.now() - 7 * 864e5).toISOString();
  const role = getViewerRole(user);
  const allowedIntents = role === 'recruiter'
    ? ['open_to_recruit', 'cherche_collab']
    : role === 'investor'
      ? ['cherche_investissement', 'cherche_collab']
      : [];

  const [recentResult, trendResult, followResult, intentArcResult, pageFollowResult, profileResult, seenResult, similarResult, newcomerResult] = await Promise.allSettled([
    fetchFeedPage({ limit: RECENT_CANDIDATES }),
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
    serverSignals ? fetchFeedV2Profile() : Promise.resolve(null),
    serverSignals ? fetchSeenHistory(userId) : Promise.resolve(new Map()),
    serverSignals ? fetchSimilarTasteContent() : Promise.resolve([]),
    userId ? fetchNewcomerContent() : Promise.resolve([]),
  ]);

  if (recentResult.status === 'rejected') throw recentResult.reason;
  const profile = profileResult.status === 'rejected' ? null : profileResult.value;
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
    similarResult,
    newcomerResult,
    ...followedContentResults,
    ...professionalContentResults,
    ...pageContentResults,
    ...topicContentResults,
    ...arcContentResults,
  ];
  const optionalGroups = optionalResults.flatMap((result) => result.status === 'fulfilled' ? [result.value || []] : []);
  const recent = recentResult.value || [];
  const items = mergeFeedCandidates([recent, ...optionalGroups], FEED_RANKING_CONFIG.candidateLimit);
  // Point de reprise chronologique une fois la sélection épuisée : juste après la
  // dernière preuve récente retenue, pour n'en sauter aucune.
  const selected = new Set(items.map((content) => content.id));
  const firstLeftOut = recent.findIndex((content) => !selected.has(content.id));
  const lastKept = firstLeftOut > 0 ? recent[firstLeftOut - 1] : recent.length >= RECENT_CANDIDATES ? recent[recent.length - 1] : null;
  return {
    items,
    followingIds,
    followingPageIds,
    profile,
    seenAtById: seenResult.status === 'fulfilled' ? seenResult.value : new Map(),
    audienceById: await fetchAudienceStats(items),
    newcomerIds: new Set(newcomerResult.status === 'fulfilled' ? newcomerResult.value.map((content) => content.id) : []),
    recentCursor: lastKept?.created_at || null,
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

const SPONSORED_FIRST = 4;
const SPONSORED_EVERY = 12;

/**
 * Preuves mises en avant par leurs auteurs : la première après quatre preuves,
 * puis au plus une toutes les douze. Une preuve déjà dans le fil n'est pas répétée.
 */
export function interleaveSponsored(rows, sponsored) {
  const shown = new Set(rows.filter((row) => row.kind === 'post').map((row) => row.content.id));
  const queue = (sponsored || []).filter((content) => !shown.has(content.id));
  if (!queue.length) return rows;
  const out = [];
  let posts = 0;
  let wanted = false;
  rows.forEach((row) => {
    // Jamais collée à une publicité : on attend la preuve suivante.
    if (wanted && row.kind === 'post' && out.at(-1)?.kind === 'post' && queue.length) {
      const content = queue.shift();
      out.push({ kind: 'sponsored', key: `sponsored-${content.id}`, content });
      wanted = false;
    }
    out.push(row);
    if (row.kind !== 'post') return;
    posts += 1;
    if (posts >= SPONSORED_FIRST && (posts - SPONSORED_FIRST) % SPONSORED_EVERY === 0) wanted = true;
  });
  return out;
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
