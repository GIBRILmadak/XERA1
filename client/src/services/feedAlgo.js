/**
 * Algorithme du fil XERA1 — reprise de js/app-supabase.js
 * (scoreImmersiveContent, computeOpportunityRoleBoost, buildAuthorScoreMapFromContents,
 * loadImmersivePrefs + décroissance temporelle, updateImmersivePrefs,
 * recordSearchPreference, interleaveByUser).
 * Les préférences restent dans la même clé locale que l'ancienne interface
 * (immersive_prefs_v1:<userId>) : l'apprentissage déjà acquis est conservé.
 */
import { extractHashtags } from '../lib/hashtags.js';

export const FEED_RANKING_CONFIG = Object.freeze({
  freshnessHalfLifeHours: 72,
  engagementEvidenceHalfLifeHours: 168,
  preferenceHalfLifeHours: 72,
  preferenceUpdateIntervalHours: 3,
  weights: Object.freeze({ affinity: 8, engagement: 6, proofQuality: 6, freshness: 4, regularity: 3 }),
  maxPenalty: 6,
  seenPenalty: 1.5,
  ownPostPenalty: 1.5,
  explorationRate: 0.15,
  maxPostsPerAuthorWindow: 2,
  authorWindowSize: 10,
  candidateLimit: 200,
});
export const FATA_BOOST = 5;
export const PAGE_BOOST = 5;
export const PLAN_BOOST = Object.freeze({ pro: 3, medium: 1.5, standard: 1.125 });
export const FEED_SIGNAL_WEIGHTS = Object.freeze({
  follow: 8,
  bookmark: 6,
  share: 6,
  comment: 5,
  open: 3,
  completion: 2,
  watch: 1.25,
  view: 2,
  like: 1,
  quick_skip: -2,
  hide_post: -2,
  hide_author: -2,
  search_open: 3,
});
const INVERSE_ACTION = { unlike: 'like', unbookmark: 'bookmark', unfollow: 'follow', unhide_post: 'hide_post', unhide_author: 'hide_author' };

const empty = () => ({ types: {}, states: {}, users: {}, pages: {}, tags: {}, queries: {}, arcs: {}, seen: {}, updatedAt: Date.now(), interactionCount: 0, eventDecayVersion: 2 });

function contentTags(content) {
  const stored = Array.isArray(content?.tags) ? content.tags : [];
  const textTags = extractHashtags(content?.description || '');
  return [...new Set([...stored, ...textTags]
    .map((tag) => String(tag || '').replace(/^#/, '').trim().toLowerCase())
    .filter(Boolean))].slice(0, 20);
}
const key = (userId) => (userId ? `immersive_prefs_v1:${userId}` : 'immersive_prefs_v1:guest');

function decayMap(map, factor, floor) {
  const out = {};
  for (const [k, v] of Object.entries(map || {})) {
    const next = v * factor;
    if (Math.abs(next) >= floor) out[k] = next;
  }
  return out;
}

function prune(obj, max) {
  const keys = Object.keys(obj || {});
  if (keys.length <= max) return obj;
  keys.sort((a, b) => Math.abs(Number(obj[b]) || 0) - Math.abs(Number(obj[a]) || 0) || a.localeCompare(b));
  return Object.fromEntries(keys.slice(0, max).map((k) => [k, obj[k]]));
}

function pruneSeen(seen, max = 600) {
  const entries = Object.entries(seen || {});
  if (entries.length <= max) return seen;
  entries.sort((a, b) => (a[1] || 0) - (b[1] || 0));
  return Object.fromEntries(entries.slice(entries.length - max));
}

function save(userId, prefs) {
  try {
    const events = prefs.events || {};
    const eventEntries = Object.entries(events).sort((a, b) => (a[1]?.at || 0) - (b[1]?.at || 0));
    const boundedEvents = Object.fromEntries(eventEntries.slice(-600));
    localStorage.setItem(key(userId), JSON.stringify({ ...prefs, events: boundedEvents, seen: pruneSeen(prefs.seen), lastInteractionTime: prefs.lastInteractionTime }));
  } catch {
    /* stockage indisponible : l'apprentissage reprendra plus tard */
  }
}

/** Charge les préférences et applique une décroissance configurable de 72 h. */
export function loadPrefs(userId) {
  let prefs;
  let storedPrefs = null;
  try {
    const raw = localStorage.getItem(key(userId));
    storedPrefs = raw ? JSON.parse(raw) : null;
    prefs = storedPrefs ? { ...empty(), ...storedPrefs } : empty();
  } catch {
    return empty();
  }
  for (const name of ['types', 'states', 'users', 'pages', 'tags', 'queries', 'arcs']) {
    const source = prefs[name] && typeof prefs[name] === 'object' && !Array.isArray(prefs[name]) ? prefs[name] : {};
    prefs[name] = Object.fromEntries(Object.entries(source).filter(([, value]) =>
      (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) && Number.isFinite(Number(value)),
    ).map(([k, value]) => [k, Math.max(-100, Math.min(100, Number(value)))]));
  }
  prefs.seen = prefs.seen && typeof prefs.seen === 'object' && !Array.isArray(prefs.seen) ? prefs.seen : {};
  const rawEvents = prefs.events && typeof prefs.events === 'object' && !Array.isArray(prefs.events) ? prefs.events : {};
  const now = Date.now();
  const eventCutoff = now - 90 * 864e5;
  const migrateEventDecay = storedPrefs && Number(storedPrefs.eventDecayVersion) !== 2;
  const previousUpdatedAt = finiteNumber(storedPrefs?.updatedAt, now, 0, now + 60000);
  prefs.events = Object.fromEntries(Object.entries(rawEvents).filter(([, event]) =>
    event && typeof event === 'object' && Number.isFinite(Number(event.weight)) &&
    Number.isFinite(Number(event.at)) && Number(event.at) >= eventCutoff && Number(event.at) <= now + 60000 &&
    event.dimensions && typeof event.dimensions === 'object' && Array.isArray(event.dimensions.tags),
  ).map(([id, event]) => {
    // Earlier versions decayed each event here and then decayed it again while
    // scoring a content item. Restore its original magnitude once on upgrade;
    // inactive toggle events are never used as ranking signals.
    if (!migrateEventDecay || event.active !== true) return [id, event];
    const ageAtLastDecayHours = Math.max(0, Math.min(90 * 24, (previousUpdatedAt - Number(event.at)) / 3600000));
    const restoredWeight = Number(event.weight) * 2 ** (ageAtLastDecayHours / FEED_RANKING_CONFIG.preferenceHalfLifeHours);
    return [id, { ...event, weight: Math.max(-8, Math.min(8, restoredWeight)) }];
  }));
  const prefsNeedSave = Object.keys(prefs.events).length !== Object.keys(rawEvents).length || migrateEventDecay;
  prefs.eventDecayVersion = 2;
  prefs.interactionCount = Math.max(0, Number(prefs.interactionCount) || 0);
  const elapsed = Math.max(0, now - (Number(prefs.updatedAt) || now));
  if (elapsed < FEED_RANKING_CONFIG.preferenceUpdateIntervalHours * 3600e3) {
    if (prefsNeedSave) save(userId, prefs);
    return prefs;
  }
  const factor = 0.5 ** (elapsed / 3600e3 / FEED_RANKING_CONFIG.preferenceHalfLifeHours);
  const floor = 0.008;
  const decayed = {
    ...prefs,
    types: decayMap(prefs.types, factor, floor),
    states: decayMap(prefs.states, factor, floor),
    users: decayMap(prefs.users, factor, floor),
    pages: decayMap(prefs.pages, factor, floor),
    tags: decayMap(prefs.tags, factor, floor),
    queries: decayMap(prefs.queries, factor, floor),
    arcs: decayMap(prefs.arcs, factor, floor),
    updatedAt: now,
  };
  save(userId, decayed);
  return decayed;
}

const bump = (map, k, v) => {
  if (!k) return;
  const next = (Number(map[k]) || 0) + v;
  if (Math.abs(next) < 0.0001) delete map[k];
  else map[k] = Math.max(-100, Math.min(100, next));
};

function interactionDimensions(content) {
  return {
    type: content?.type || null,
    state: content?.state || null,
    user: content?.user_id || null,
    page: content?.page_id || content?.arcs?.page_id || null,
    arc: content?.arc_id || null,
    content: content?.id || null,
    tags: contentTags(content),
  };
}

function applyContribution(prefs, event, direction) {
  const amount = Number(event.weight) * direction;
  bump(prefs.types, event.dimensions.type, amount);
  bump(prefs.states, event.dimensions.state, amount * 0.7);
  bump(prefs.users, event.dimensions.user, amount);
  bump(prefs.pages, event.dimensions.page, amount);
  bump(prefs.arcs, event.dimensions.arc, amount);
  event.dimensions.tags.forEach((tag) => bump(prefs.tags, tag, amount));
}

function eventWeightAt(event, now) {
  const at = finiteNumber(event?.at, NaN, 0, now + 60000);
  if (!Number.isFinite(at) || at > now) return 0;
  const ageHours = Math.max(0, (now - at) / 3600000);
  return finiteNumber(event?.weight, 0, -8, 8) * 0.5 ** (ageHours / FEED_RANKING_CONFIG.preferenceHalfLifeHours);
}

/** Apprentissage : encouragement (« like »), vue prolongée (« view »). */
export function recordInteraction(userId, content, action, { eventId, reverseEventId } = {}) {
  if (!userId || !content || !action) return false;
  const inverse = INVERSE_ACTION[action];
  if (content.user_id && content.user_id === userId && !inverse) return false;
  const contentKey = String(content.id || content.user_id || '');
  if (!contentKey) return false;
  const prefs = loadPrefs(userId);
  const now = Date.now();
  if (inverse) {
    const sourceId = reverseEventId || `${inverse}:${contentKey}`;
    const previous = prefs.events[sourceId];
    if (!previous?.active) return false;
    applyContribution(prefs, { ...previous, weight: eventWeightAt(previous, now) }, -1);
    previous.active = false;
    previous.at = now;
    prefs.interactionCount = Math.max(0, prefs.interactionCount - 1);
  } else {
    const id = String(eventId || `${action}:${contentKey}`);
    const previous = prefs.events[id];
    if (previous?.active) return false;
    const weight = Number(FEED_SIGNAL_WEIGHTS[action]);
    if (!Number.isFinite(weight)) return false;
    const event = { action, weight, dimensions: interactionDimensions(content), active: true, at: now };
    applyContribution(prefs, event, 1);
    prefs.events[id] = event;
    prefs.interactionCount += 1;
    if (action === 'view' || action === 'quick_skip') prefs.seen[contentKey] = now;
  }
  prefs.lastInteractionTime = now;
  prefs.tags = prune(prefs.tags, 200);
  prefs.users = prune(prefs.users, 200);
  prefs.pages = prune(prefs.pages, 200);
  prefs.arcs = prune(prefs.arcs, 100);
  prefs.states = prune(prefs.states, 50);
  prefs.types = prune(prefs.types, 30);
  save(userId, prefs);
  return true;
}

/** Recherche : les mots tapés deviennent des intérêts (recordSearchPreference). */
export function recordSearch(userId, query) {
  const tokens = String(query || '')
    .toLowerCase()
    .split(/[^a-z0-9À-ÿ]+/i)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3)
    .slice(0, 8);
  if (!tokens.length) return;
  const prefs = loadPrefs(userId);
  tokens.forEach((t) => {
    bump(prefs.tags, t, 0.9);
    bump(prefs.queries, t, 1.1);
  });
  prefs.tags = prune(prefs.tags, 120);
  prefs.queries = prune(prefs.queries, 120);
  save(userId, prefs);
}

/** Bounded local interests used only to choose candidate queries. */
export function getFeedInterestSeeds(userId, { tags = 10, arcs = 8, serverProfile = null } = {}) {
  const prefs = loadPrefs(userId);
  const serverTags = serverProfile?.tags && typeof serverProfile.tags === 'object' ? serverProfile.tags : {};
  const combinedTags = Object.fromEntries([...new Set([
    ...Object.keys(prefs.tags || {}),
    ...Object.keys(serverTags),
    ...Object.keys(prefs.queries || {}),
  ])].map((tag) => [
    tag,
    Number(serverTags[tag] ?? prefs.tags[tag] ?? 0) + (Number(prefs.queries[tag]) || 0),
  ]));
  const topTags = Object.entries(combinedTags)
    .filter(([, score]) => Number.isFinite(Number(score)) && Number(score) > 0)
    .sort((a, b) => Number(b[1]) - Number(a[1]) || a[0].localeCompare(b[0]))
    .slice(0, tags)
    .map(([value]) => value);
  const arcScores = { ...prefs.arcs, ...(serverProfile?.arcs || {}) };
  const topArcs = Object.entries(arcScores)
    .filter(([, score]) => Number.isFinite(Number(score)) && Number(score) > 0)
    .sort((a, b) => Number(b[1]) - Number(a[1]) || a[0].localeCompare(b[0]))
    .slice(0, arcs)
    .map(([id]) => id);
  const pageScores = { ...prefs.pages, ...(serverProfile?.pages || {}) };
  const pageIds = Object.entries(pageScores)
    .filter(([, score]) => Number.isFinite(Number(score)) && Number(score) > 0)
    .sort((a, b) => Number(b[1]) - Number(a[1]) || a[0].localeCompare(b[0]))
    .slice(0, 8)
    .map(([id]) => id);
  return { tags: topTags, arcIds: topArcs, pageIds };
}

/** Server event features override overlapping local aggregates; local search
 * queries and per-content events stay device-local and remain available. */
export function mergeFeedPreferenceProfile(localPrefs, serverProfile) {
  if (!serverProfile || typeof serverProfile !== 'object') return localPrefs;
  const merged = { ...localPrefs };
  const fields = [
    ['types', 'types'],
    ['states', 'states'],
    ['users', 'authors'],
    ['pages', 'pages'],
    ['tags', 'tags'],
    ['arcs', 'arcs'],
  ];
  for (const [localKey, remoteKey] of fields) {
    const remote = serverProfile[remoteKey];
    if (!remote || typeof remote !== 'object' || Array.isArray(remote)) continue;
    const safeRemote = Object.fromEntries(Object.entries(remote).filter(([, value]) =>
      (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) && Number.isFinite(Number(value)),
    ).map(([key, value]) => [key, Math.max(-100, Math.min(100, Number(value)))]));
    merged[localKey] = { ...(localPrefs[localKey] || {}), ...safeRemote };
  }
  return merged;
}

/** Merge candidate sources once, preserving source priority and a hard bound. */
export function mergeFeedCandidates(groups, limit = 200) {
  const out = [];
  const seen = new Set();
  const max = Math.max(0, Math.min(200, Number(limit) || 0));
  const sources = (groups || []).map((group) => group || []);
  for (let index = 0; out.length < max && sources.some((source) => index < source.length); index += 1) {
    for (const source of sources) {
      const content = source[index];
      if (!content) continue;
      if (!content?.id || seen.has(content.id) || content.is_deleted === true) continue;
      seen.add(content.id);
      out.push(content);
      if (out.length >= max) return out;
    }
  }
  return out;
}

function viewerRole(user) {
  const raw = String(user?.account_subtype || '').toLowerCase();
  if (raw === 'recruiter' || raw === 'recruteur') return 'recruiter';
  if (raw === 'investor' || raw === 'investisseur') return 'investor';
  return 'fan';
}
export const getViewerRole = viewerRole;

const clamp = (value, min = 0, max = 1) => Math.max(min, Math.min(max, value));
function finiteNumber(value, fallback = 0, min = -Infinity, max = Infinity) {
  if (!(typeof value === 'number' || (typeof value === 'string' && value.trim()))) return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? clamp(number, min, max) : fallback;
}
const normalizedPreference = (value, scale) => 0.5 + 0.5 * Math.tanh(finiteNumber(value, 0, -100, 100) / scale);

function localContentSignal(prefs, contentId, now) {
  let total = 0;
  let quickSkipNet = 0;
  for (const event of Object.values(prefs.events || {})) {
    if (!event.active || event.dimensions?.content !== contentId) continue;
    if (now - Number(event.at) > 90 * 864e5) continue;
    const weight = eventWeightAt(event, now);
    total += weight;
    if (event.action === 'quick_skip') quickSkipNet += weight;
  }
  return { value: clamp(0.5 + total / 20), net: total, quickSkipNet };
}

function engagementScore(content, localSignal, ageHours) {
  const views = Math.floor(finiteNumber(content.views, 0, 0, 1e9));
  const rawEncouragements = Math.floor(finiteNumber(content.encouragements_count ?? content.encouragements, 0, 0, 1e9));
  if (views === 0 && rawEncouragements === 0) return 0.75 * 0.5 + 0.25 * localSignal.value;
  const evidenceAge = Number.isFinite(ageHours) ? Math.max(0, ageHours) : Infinity;
  const evidenceFactor = 0.5 ** (evidenceAge / FEED_RANKING_CONFIG.engagementEvidenceHalfLifeHours);
  // Lifetime counters have no impression timestamps in the current schema.
  // Decay their effective sample size by post age and cap positives at views.
  const effectiveViews = views * evidenceFactor;
  const effectiveEncouragements = Math.min(rawEncouragements, views) * evidenceFactor;
  // A Beta prior (2 positives / 20 impressions) smooths small samples.
  const posteriorRate = (effectiveEncouragements + 2) / (effectiveViews + 20);
  const countSignal = clamp((posteriorRate - 0.04) / 0.36);
  return clamp(0.75 * countSignal + 0.25 * localSignal.value);
}

function proofQuality(content) {
  const media = Boolean(content.media_url || (Array.isArray(content.media_urls) && content.media_urls.some(Boolean)));
  const descriptionLength = String(content.description || '').trim().length;
  const title = String(content.title || '').trim().length > 0;
  const c2pa = content.metadata?.c2pa || content.metadata?.C2PA || {};
  let quality = 0.2;
  if (media) quality += 0.2;
  if (descriptionLength >= 60) quality += 0.12;
  if (descriptionLength >= 180) quality += 0.08;
  if (title) quality += 0.06;
  if (content.arc_id) quality += 0.12;
  if (content.is_validated_pro === true) quality += 0.18;
  if (c2pa?.provenance || c2pa?.hasC2PA) quality += 0.04;
  return clamp(quality);
}

function roleAffinity(content, role) {
  const intents = Array.isArray(content.arcs?.opportunity_intents) ? content.arcs.opportunity_intents : [];
  if (role === 'recruiter') return intents.some((intent) => ['open_to_recruit', 'cherche_collab'].includes(intent)) ? 1 : 0.5;
  if (role === 'investor') return intents.some((intent) => ['cherche_investissement', 'cherche_collab'].includes(intent)) ? 1 : 0.5;
  return 0.5;
}

function contentPageId(content) {
  return content?.page_id || content?.arcs?.page_id || null;
}

function affinityScore(content, prefs, followedIds, followedPageIds, role, coldStart) {
  const tags = contentTags(content);
  const tagValues = tags.map((tag) => normalizedPreference((Number(prefs.tags[tag]) || 0) + (Number(prefs.queries[tag]) || 0), 12));
  const text = `${String(content.title || '')} ${String(content.description || '')}`.toLowerCase().slice(0, 8000);
  const queryEntries = Object.entries(prefs.queries || {})
    .filter(([, value]) => Number.isFinite(Number(value)) && Number(value) !== 0)
    .sort((a, b) => Math.abs(Number(b[1])) - Math.abs(Number(a[1])) || a[0].localeCompare(b[0]))
    .slice(0, 20);
  const queryValues = queryEntries.filter(([term]) => term.length >= 3 && (text.includes(term) || tags.includes(term))).map(([, value]) => normalizedPreference(value, 12));
  const followed = Boolean(content.user_id && followedIds?.has?.(content.user_id));
  const authorAffinity = normalizedPreference(prefs.users[content.user_id], 16);
  const pageId = contentPageId(content);
  const isPagePost = content.author_type === 'PAGE_PRO' || Boolean(pageId);
  const followedPage = Boolean(pageId && followedPageIds?.has?.(pageId));
  const pagePreference = pageId ? normalizedPreference(prefs.pages[pageId], 16) : 0.5;
  const pageAffinity = pageId ? 0.7 * pagePreference + 0.3 * (followedPage ? 1 : 0.5) : 0.5;
  const affinity = [
    [normalizedPreference(prefs.types[content.type], 12), 0.10],
    [normalizedPreference(prefs.states[content.state], 12), 0.08],
    [authorAffinity, coldStart ? 0.08 : isPagePost ? 0.12 : 0.18],
    [pageAffinity, isPagePost ? 0.18 : 0.04],
    [tagValues.length ? tagValues.reduce((a, b) => a + b, 0) / tagValues.length : 0.5, 0.20],
    [normalizedPreference(prefs.arcs[content.arc_id], 12), 0.12],
    [queryValues.length ? queryValues.reduce((a, b) => a + b, 0) / queryValues.length : 0.5, coldStart ? 0.08 : 0.10],
    [followed ? 1 : 0.5, 0.10],
    [roleAffinity(content, role), 0.05],
  ];
  const totalWeight = affinity.reduce((sum, [, weight]) => sum + weight, 0);
  return {
    value: clamp(affinity.reduce((sum, [value, weight]) => sum + value * weight, 0) / totalWeight),
    authorAffinity,
    pageAffinity,
    followedPage,
    followedUser: followed,
    matchingTags: tags.filter((tag) => Number(prefs.tags[tag]) > 0).slice(0, 10),
  };
}

function regularityScore(content) {
  const day = finiteNumber(content.day_number, 0, 0, 3650);
  const momentum = finiteNumber(content.users?.momentum_score, 0, 0, 100) / 100;
  return clamp((content.arc_id ? 0.35 : 0) + (day > 0 ? Math.min(0.4, Math.log1p(day) / Math.log1p(90) * 0.4) : 0) + momentum * 0.25);
}

function scoreBreakdown(content, { prefs, followedIds, followedPageIds, role, coldStart, now, user, badgeSets }) {
  const createdAt = Date.parse(content.created_at || '');
  const ageHours = Number.isFinite(createdAt) ? Math.max(0, (now - createdAt) / 3600000) : Infinity;
  const freshness = Number.isFinite(ageHours) ? 0.5 ** (ageHours / FEED_RANKING_CONFIG.freshnessHalfLifeHours) : 0;
  const localSignal = localContentSignal(prefs, content.id, now);
  const affinityDetail = affinityScore(content, prefs, followedIds, followedPageIds, role, coldStart);
  const affinity = affinityDetail.value;
  const engagement = engagementScore(content, localSignal, ageHours);
  const quality = proofQuality(content);
  const regularity = regularityScore(content);
  const seenAt = finiteNumber(prefs.seen?.[content.id], NaN, 0, now + 60000);
  const seenAgeHours = Number.isFinite(seenAt) && seenAt <= now ? (now - seenAt) / 3600000 : Infinity;
  const seenPenalty = Number.isFinite(seenAgeHours)
    ? FEED_RANKING_CONFIG.seenPenalty * 0.5 ** (seenAgeHours / FEED_RANKING_CONFIG.freshnessHalfLifeHours)
    : 0;
  const ownPenalty = user?.id && content.user_id === user.id ? FEED_RANKING_CONFIG.ownPostPenalty : 0;
  const negativeSignalPenalty = Math.min(1.5, Math.max(0, -localSignal.net) / 8);
  const quickSkipPenalty = Math.min(4, Math.max(0, -localSignal.quickSkipNet) * 2);
  const penalties = Math.min(FEED_RANKING_CONFIG.maxPenalty, seenPenalty + ownPenalty + negativeSignalPenalty + quickSkipPenalty);
  const weights = FEED_RANKING_CONFIG.weights;
  const contributions = {
    affinity: affinity * weights.affinity,
    engagement: engagement * weights.engagement,
    proofQuality: quality * weights.proofQuality,
    freshness: freshness * weights.freshness,
    regularity: regularity * weights.regularity,
    penalties: -penalties,
  };
  const baseScore = Object.values(contributions).reduce((sum, contribution) => sum + contribution, 0);
  const fataMultiplier = badgeSets?.fata?.has?.(content.user_id) ? FATA_BOOST : 1;
  const plan = String(content.users?.plan || '').toLowerCase();
  const planStatus = String(content.users?.plan_status || '').toLowerCase();
  const isProfessionalPagePost = String(content.author_type || '').toUpperCase() === 'PAGE_PRO' || Boolean(content.page_id);
  const planMultiplier = !isProfessionalPagePost && planStatus === 'active' ? PLAN_BOOST[plan] || 1 : 1;
  const pageMultiplier = isProfessionalPagePost
    && plan === 'page_verification'
    && planStatus === 'active'
    ? PAGE_BOOST
    : 1;
  return {
    affinity,
    engagement,
    proofQuality: quality,
    freshness,
    regularity,
    penalties,
    contributions,
    factors: { seenPenalty, ownPenalty, negativeSignalPenalty, quickSkipPenalty },
    signals: {
      recentContentInteractionNet: localSignal.net,
      authorAffinity: affinityDetail.authorAffinity,
      pageAffinity: affinityDetail.pageAffinity,
      followedPage: affinityDetail.followedPage,
      followedUser: affinityDetail.followedUser,
      matchingTags: affinityDetail.matchingTags,
    },
    baseScore,
    fataMultiplier,
    planMultiplier,
    pageMultiplier,
    finalScore: baseScore * fataMultiplier * planMultiplier * pageMultiplier,
  };
}

/** Explainable, deterministic ranking for a bounded candidate array. */
export function rankFeedDetailed(items, { user, followedIds = new Set(), followedPageIds = new Set(), serverProfile, badgeSets, now = Date.now() } = {}) {
  if (!Array.isArray(items) || items.length === 0) return { items: [], details: [] };
  const prefs = mergeFeedPreferenceProfile(loadPrefs(user?.id), serverProfile);
  const role = viewerRole(user);
  const coldStart = prefs.interactionCount < 15;
  const scored = items.filter((content) => content && content.id && content.is_deleted !== true).map((content) => {
    const detail = scoreBreakdown(content, { prefs, followedIds, followedPageIds, role, coldStart, now, user, badgeSets });
    return { content, detail };
  });
  scored.sort((a, b) => b.detail.finalScore - a.detail.finalScore
    || (Date.parse(b.content.created_at || '') || 0) - (Date.parse(a.content.created_at || '') || 0)
    || String(a.content.id).localeCompare(String(b.content.id)));
  const details = scored.map(({ content, detail }) => ({ contentId: content.id, ...detail }));
  return { items: scored.map(({ content }) => content), details };
}

export function rankFeed(items, context = {}) {
  return rankFeedDetailed(items, context).items;
}

function stableHash(value) {
  let hash = 2166136261;
  for (const char of String(value)) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function feedAuthorKey(content) {
  if (content.author_type === 'PAGE_PRO') return content.page_id || content.author_id || content.user_id || `unknown:${content.id}`;
  return content.user_id || `unknown:${content.id}`;
}

/** Session-seeded exploration and a strict rolling 2-per-10 author limit. */
export function distributeFeed(items, details = [], { sessionId = 'cold-start', explorationRate = FEED_RANKING_CONFIG.explorationRate } = {}) {
  if (!Array.isArray(items) || items.length === 0) return { items: [], details: [], exploratoryIds: [] };
  const rate = clamp(finiteNumber(explorationRate, FEED_RANKING_CONFIG.explorationRate), 0, 0.5);
  const detailById = new Map((Array.isArray(details) ? details : []).map((detail) => [detail.contentId, detail]));
  const ranked = items.filter((content) => content?.id).map((content, index) => ({
    content,
    detail: detailById.get(content.id) || { contentId: content.id, finalScore: items.length - index },
    index,
  })).filter(({ detail }) => finiteNumber(detail?.factors?.quickSkipPenalty, 0) < 1);
  const exploreCount = Math.floor(ranked.length * rate);
  const exploreStart = Math.floor(ranked.length * 0.25);
  const exploration = ranked.slice(exploreStart).sort((a, b) =>
    stableHash(`${sessionId}:${a.content.id}`) - stableHash(`${sessionId}:${b.content.id}`)
      || String(a.content.id).localeCompare(String(b.content.id)),
  ).slice(0, exploreCount);
  const explorationIds = new Set(exploration.map(({ content }) => content.id));
  const explorationPool = [...exploration];
  const rankingPool = ranked.filter(({ content }) => !explorationIds.has(content.id));
  const out = [];
  const exploratoryIds = [];

  const canAdd = (entry) => {
    const authorId = feedAuthorKey(entry.content);
    const lookback = FEED_RANKING_CONFIG.authorWindowSize - 1;
    return out.slice(-lookback).filter((item) => feedAuthorKey(item) === authorId).length < FEED_RANKING_CONFIG.maxPostsPerAuthorWindow;
  };
  const takeBest = (pool) => {
    const eligible = pool.filter(canAdd);
    if (!eligible.length) return null;
    const bestEntry = eligible.reduce((best, entry) =>
      finiteNumber(entry.detail.finalScore, 0) > finiteNumber(best.detail.finalScore, 0) ? entry : best,
    );
    const bestScore = finiteNumber(bestEntry.detail.finalScore, 0);
    const diversityMargin = Math.max(0.75, Math.abs(bestScore) * 0.08);
    const variationScore = (content) => [
      out.slice(-2).filter((item) => item.type === content.type).length >= 2 ? 1 : 0,
      content.state && out.slice(-4).filter((item) => item.state === content.state).length >= 3 ? 1 : 0,
      content.arc_id && out.slice(-5).filter((item) => item.arc_id === content.arc_id).length >= 3 ? 1 : 0,
    ];
    const typeVaried = eligible.filter(({ content, detail }) => variationScore(content)[0] === 0
      && bestScore - finiteNumber(detail.finalScore, 0) <= diversityMargin);
    const choices = typeVaried.length ? typeVaried : [bestEntry];
    let selected = choices[0];
    let selectedScore = variationScore(selected.content);
    for (const entry of choices.slice(1)) {
      const score = variationScore(entry.content);
      if (score[0] < selectedScore[0]
        || (score[0] === selectedScore[0] && score[1] < selectedScore[1])
        || (score[0] === selectedScore[0] && score[1] === selectedScore[1] && score[2] < selectedScore[2])
        || (score[0] === selectedScore[0] && score[1] === selectedScore[1] && score[2] === selectedScore[2]
          && finiteNumber(entry.detail.finalScore, 0) > finiteNumber(selected.detail.finalScore, 0))) {
        selected = entry;
        selectedScore = score;
      }
    }
    pool.splice(pool.indexOf(selected), 1);
    return selected;
  };

  while (out.length < ranked.length) {
    const position = out.length;
    const explorationSlot = Math.floor((position + 1) * rate) > Math.floor(position * rate);
    const preferredPool = explorationSlot ? explorationPool : rankingPool;
    const otherPool = explorationSlot ? rankingPool : explorationPool;
    const selected = (explorationSlot && takeBest(explorationPool))
      || takeBest(rankingPool)
      || takeBest(explorationPool)
      || takeBest(preferredPool)
      || takeBest(otherPool);
    if (!selected) break;
    out.push(selected.content);
    if (explorationIds.has(selected.content.id)) exploratoryIds.push(selected.content.id);
  }

  return {
    items: out,
    details: out.map((content) => ({
      ...(detailById.get(content.id) || { contentId: content.id }),
      exploratory: explorationIds.has(content.id),
    })),
    exploratoryIds,
  };
}
