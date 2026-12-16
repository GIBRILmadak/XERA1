/**
 * Algorithme du fil XERA1. Les préférences restent dans la clé locale
 * immersive_prefs_v1:<userId>, héritée de l'ancienne interface : l'apprentissage
 * déjà acquis est conservé.
 */
import { extractHashtags } from '../lib/hashtags.js';

export const FEED_RANKING_CONFIG = Object.freeze({
  freshnessHalfLifeHours: 72,
  engagementEvidenceHalfLifeHours: 168,
  // Une semaine : un membre qui revient chaque week-end garde un fil à son goût.
  preferenceHalfLifeHours: 168,
  preferenceUpdateIntervalHours: 3,
  weights: Object.freeze({ affinity: 12, engagement: 6, proofQuality: 4, freshness: 5, regularity: 2 }),
  maxPenalty: 6,
  seenPenalty: 1.5,
  ownPostPenalty: 1.5,
  explorationRate: 0.15,
  // Trois premières preuves d'un nouveau membre : remontées, et testées quatre fois plus souvent.
  newcomerBonus: 5,
  newcomerDiscoveryWeight: 4,
  maxPostsPerAuthorWindow: 2,
  authorWindowSize: 10,
  // Plans Pro, Pages vérifiées et badge Fata : au plus 5 publications sur 10 (CGU, « Visibilité »).
  strongBoostMultiplier: 3,
  maxBoostedPostsPerWindow: 5,
  candidateLimit: 200,
  // Une preuve déjà vue repasse derrière tout ce qui ne l'a pas été.
  seenCooldownHours: 14 * 24,
  ownPostCooldownHours: 24,
});
const LEGACY_EVENT_HALF_LIFE_HOURS = 72;
export const FATA_BOOST = 5;
export const PAGE_BOOST = 5;
export const PLAN_BOOST = Object.freeze({ pro: 3, medium: 1.5, standard: 1.125 });
/**
 * Force de chaque signal. Une simple apparition à l'écran (`view`) ne compte
 * presque pas : c'est le temps réellement passé (`dwell`, `completion`) et les
 * gestes volontaires qui révèlent un goût.
 */
export const FEED_SIGNAL_WEIGHTS = Object.freeze({
  follow: 8,
  share: 7,
  bookmark: 6,
  comment: 5,
  like: 4,
  completion: 4,
  open: 3,
  replay: 3,
  dwell: 3,
  search_open: 3,
  watch: 1,
  view: 0.25,
  quick_skip: -1.5,
  hide_post: -6,
  hide_author: -8,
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

/** Charge les préférences et applique la décroissance configurée. */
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
    const restoredWeight = Number(event.weight) * 2 ** (ageAtLastDecayHours / LEGACY_EVENT_HALF_LIFE_HOURS);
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

/**
 * Intérêt révélé par le temps passé sur une carte, de 0 à 1. Le temps est comparé
 * à celui qu'il faut pour la lire : un long texte n'est pas avantagé.
 */
export function dwellStrength(content, durationMs) {
  const duration = finiteNumber(durationMs, 0, 0, 60000);
  const textLength = Math.min(600, String(content?.description || '').trim().length);
  const hasMedia = Boolean(content?.media_url || content?.media_urls?.length);
  const expected = 2500 + textLength * 45 + (hasMedia ? 2000 : 0);
  return clamp((duration / expected - 0.4) / 1.1);
}

/**
 * Apprentissage : enregistre un signal une seule fois par `eventId`.
 * `strength` (0 à 1) module les signaux graduels comme le temps de lecture.
 */
export function recordInteraction(userId, content, action, { eventId, reverseEventId, strength = 1 } = {}) {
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
    const weight = Number(FEED_SIGNAL_WEIGHTS[action]) * finiteNumber(strength, 0, 0, 1);
    if (!Number.isFinite(weight) || Math.abs(weight) < 0.05) return false;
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

/**
 * Échelle d'une famille de préférences. Elle grandit avec le goût le plus fort :
 * chez un membre très actif, les préférences restent comparables entre elles au
 * lieu d'être toutes au maximum.
 */
function preferenceScale(map, base) {
  let strongest = 0;
  for (const value of Object.values(map || {})) strongest = Math.max(strongest, Math.abs(finiteNumber(value, 0, -100, 100)));
  return Math.max(base, strongest / 2);
}

/** Signaux déjà reçus par contenu, en un seul passage sur l'historique local. */
function indexContentSignals(prefs, now) {
  const index = new Map();
  for (const event of Object.values(prefs.events || {})) {
    const contentId = event.dimensions?.content;
    if (!event.active || !contentId || now - Number(event.at) > 90 * 864e5) continue;
    const weight = eventWeightAt(event, now);
    const signal = index.get(contentId) || { net: 0, quickSkipNet: 0 };
    signal.net += weight;
    if (event.action === 'quick_skip') signal.quickSkipNet += weight;
    index.set(contentId, signal);
  }
  return index;
}

/** Réaction de toute l'audience (0 à 1), lissée tant que peu de membres l'ont vue. */
function audienceScore(stats) {
  const viewers = finiteNumber(stats?.viewers, 0, 0, 1e9);
  if (!viewers) return null;
  const prior = 8;
  const rate = (count, expected) => (finiteNumber(count, 0, 0, viewers) + expected * prior) / (viewers + prior);
  const value = clamp(0.5
    + 0.7 * (rate(stats.retained, 0.5) - 0.5)
    + 0.5 * (rate(stats.completed, 0.2) - 0.2)
    + 1.5 * (rate(stats.positive, 0.08) - 0.08)
    - 4 * (rate(stats.negative, 0.01) - 0.01));
  return { value, confidence: viewers / (viewers + prior) };
}

function engagementScore(content, localSignal, ageHours, stats) {
  const counters = counterEngagement(content, localSignal, ageHours);
  const audience = audienceScore(stats);
  if (!audience) return counters;
  // Le temps passé par l'audience est plus fiable que les compteurs publics.
  return clamp(counters + audience.confidence * 0.65 * (audience.value - counters));
}

function counterEngagement(content, localSignal, ageHours) {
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

/** Goûts du membre, préparés une fois pour tout le classement. */
function prepareTastes(prefs) {
  const signalFor = (map, base) => {
    const scale = preferenceScale(map, base);
    return (name) => (name ? Math.tanh(finiteNumber(map?.[name], 0, -100, 100) / scale) : 0);
  };
  const tags = { ...prefs.tags };
  for (const [term, value] of Object.entries(prefs.queries || {})) tags[term] = (Number(tags[term]) || 0) + (Number(value) || 0);
  const querySignal = signalFor(prefs.queries, 12);
  return {
    type: signalFor(prefs.types, 12),
    state: signalFor(prefs.states, 12),
    author: signalFor(prefs.users, 16),
    page: signalFor(prefs.pages, 16),
    arc: signalFor(prefs.arcs, 12),
    tag: signalFor(tags, 12),
    queries: Object.entries(prefs.queries || {})
      .filter(([term, value]) => term.length >= 3 && Number.isFinite(Number(value)) && Number(value) !== 0)
      .sort((a, b) => Math.abs(Number(b[1])) - Math.abs(Number(a[1])) || a[0].localeCompare(b[0]))
      .slice(0, 20)
      .map(([term]) => [term, querySignal(term)]),
  };
}

/** Le signal le plus marqué domine, pour qu'une longue liste ne le dilue pas. */
function strongestSignal(values) {
  if (!values.length) return 0;
  const strongest = values.reduce((best, value) => (Math.abs(value) > Math.abs(best) ? value : best), 0);
  return 0.7 * strongest + 0.3 * (values.reduce((sum, value) => sum + value, 0) / values.length);
}

function affinityScore(content, prefs, tastes, followedIds, followedPageIds, role) {
  const tags = contentTags(content);
  const text = `${String(content.title || '')} ${String(content.description || '')}`.toLowerCase().slice(0, 8000);
  const pageId = contentPageId(content);
  const isPagePost = content.author_type === 'PAGE_PRO' || Boolean(pageId);
  const followedUser = Boolean(content.user_id && followedIds?.has?.(content.user_id));
  const followedPage = Boolean(pageId && followedPageIds?.has?.(pageId));
  const author = tastes.author(content.user_id);
  const page = tastes.page(pageId);
  // Les signaux s'additionnent : ceux qui manquent sont neutres et ne diluent rien.
  const evidence = author * (isPagePost ? 0.5 : 0.9)
    + page * 0.9
    + strongestSignal(tags.map(tastes.tag))
    + tastes.arc(content.arc_id) * 0.6
    + strongestSignal(tastes.queries.filter(([term]) => text.includes(term)).map(([, value]) => value)) * 0.5
    + tastes.type(content.type) * 0.4
    + tastes.state(content.state) * 0.25
    + (followedUser || followedPage ? 0.7 : 0)
    + (roleAffinity(content, role) - 0.5) * 0.8;
  return {
    value: 0.5 + 0.5 * Math.tanh(evidence),
    authorAffinity: 0.5 + 0.5 * author,
    pageAffinity: pageId ? clamp(0.5 + 0.35 * page + (followedPage ? 0.15 : 0)) : 0.5,
    followedPage,
    followedUser,
    matchingTags: tags.filter((tag) => Number(prefs.tags[tag]) > 0).slice(0, 10),
  };
}

function regularityScore(content) {
  const day = finiteNumber(content.day_number, 0, 0, 3650);
  const momentum = finiteNumber(content.users?.momentum_score, 0, 0, 100) / 100;
  return clamp((content.arc_id ? 0.35 : 0) + (day > 0 ? Math.min(0.4, Math.log1p(day) / Math.log1p(90) * 0.4) : 0) + momentum * 0.25);
}

function scoreBreakdown(content, { prefs, tastes, contentSignals, seenAtById, audienceById, followedIds, followedPageIds, role, now, user, badgeSets, newcomerIds }) {
  const createdAt = Date.parse(content.created_at || '');
  const ageHours = Number.isFinite(createdAt) ? Math.max(0, (now - createdAt) / 3600000) : Infinity;
  const freshness = Number.isFinite(ageHours) ? 0.5 ** (ageHours / FEED_RANKING_CONFIG.freshnessHalfLifeHours) : 0;
  const signal = contentSignals.get(content.id) || { net: 0, quickSkipNet: 0 };
  const localSignal = { ...signal, value: clamp(0.5 + signal.net / 20) };
  const affinityDetail = affinityScore(content, prefs, tastes, followedIds, followedPageIds, role);
  const affinity = affinityDetail.value;
  const engagement = engagementScore(content, localSignal, ageHours, audienceById?.get?.(content.id));
  const quality = proofQuality(content);
  const regularity = regularityScore(content);
  const seenAt = Math.max(
    finiteNumber(prefs.seen?.[content.id], -1, -1, now + 60000),
    finiteNumber(seenAtById?.get?.(content.id), -1, -1, now + 60000),
  );
  const seenAgeHours = seenAt >= 0 ? Math.max(0, now - seenAt) / 3600000 : Infinity;
  const seenPenalty = Number.isFinite(seenAgeHours)
    ? FEED_RANKING_CONFIG.seenPenalty * 0.5 ** (seenAgeHours / FEED_RANKING_CONFIG.freshnessHalfLifeHours)
    : 0;
  const isOwn = Boolean(user?.id && content.user_id === user.id);
  const alreadySeen = seenAgeHours < FEED_RANKING_CONFIG.seenCooldownHours
    || (isOwn && ageHours >= FEED_RANKING_CONFIG.ownPostCooldownHours);
  const ownPenalty = isOwn ? FEED_RANKING_CONFIG.ownPostPenalty : 0;
  const negativeSignalPenalty = Math.min(1.5, Math.max(0, -localSignal.net) / 8);
  // Passée vite puis lue ou encouragée : le rejet est annulé.
  const quickSkipPenalty = localSignal.net < 0 ? Math.min(4, Math.max(0, -localSignal.quickSkipNet) * 2) : 0;
  const penalties = Math.min(FEED_RANKING_CONFIG.maxPenalty, seenPenalty + ownPenalty + negativeSignalPenalty + quickSkipPenalty);
  const weights = FEED_RANKING_CONFIG.weights;
  const newcomer = !isOwn && Boolean(newcomerIds?.has?.(content.id));
  const contributions = {
    affinity: affinity * weights.affinity,
    engagement: engagement * weights.engagement,
    proofQuality: quality * weights.proofQuality,
    freshness: freshness * weights.freshness,
    regularity: regularity * weights.regularity,
    newcomer: newcomer ? FEED_RANKING_CONFIG.newcomerBonus : 0,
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
    alreadySeen,
    newcomer,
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

/**
 * Explainable, deterministic ranking for a bounded candidate array.
 * `audienceById` : réactions agrégées de l'audience ; `seenAtById` : preuves déjà
 * vues sur un autre appareil ; `newcomerIds` : premières preuves des nouveaux
 * membres. Les trois sont facultatifs.
 */
export function rankFeedDetailed(items, { user, followedIds = new Set(), followedPageIds = new Set(), serverProfile, audienceById, seenAtById, badgeSets, newcomerIds, now = Date.now() } = {}) {
  if (!Array.isArray(items) || items.length === 0) return { items: [], details: [] };
  const prefs = mergeFeedPreferenceProfile(loadPrefs(user?.id), serverProfile);
  const role = viewerRole(user);
  const tastes = prepareTastes(prefs);
  const contentSignals = indexContentSignals(prefs, now);
  const scored = items.filter((content) => content && content.id && content.is_deleted !== true).map((content) => {
    const detail = scoreBreakdown(content, { prefs, tastes, contentSignals, seenAtById, audienceById, followedIds, followedPageIds, role, now, user, badgeSets, newcomerIds });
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

/** Publication portée par un boost fort (×3 ou plus). */
function isStronglyBoosted(detail) {
  const multiplier = finiteNumber(detail?.fataMultiplier, 1) * finiteNumber(detail?.planMultiplier, 1) * finiteNumber(detail?.pageMultiplier, 1);
  return multiplier >= FEED_RANKING_CONFIG.strongBoostMultiplier;
}

/** Chance d'être testée auprès d'un nouveau public : élevée pour une preuve récente et peu vue. */
function noveltyWeight(content, now) {
  const ageDays = (now - Date.parse(content.created_at || '')) / 864e5;
  const recency = Number.isFinite(ageDays) && ageDays > 7 ? 0.2 : 1;
  return recency / (1 + finiteNumber(content.views, 0, 0, 1e9) / 50);
}

/** 0 : à découvrir ; 1 : déjà vue ; 2 : passée rapidement. Rien n'est supprimé du fil. */
function feedTier(detail) {
  if (finiteNumber(detail?.factors?.quickSkipPenalty, 0) >= 1) return 2;
  return detail?.alreadySeen ? 1 : 0;
}

/**
 * Compose le fil : d'abord ce qui n'a pas été vu, environ 15 % de découverte, et
 * deux preuves au plus par auteur sur dix. S'il n'y a pas assez d'auteurs, la
 * règle s'assouplit au lieu de raccourcir le fil. Les boosts forts occupent au plus
 * cinq places sur dix, tant qu'il reste d'autres preuves à montrer.
 */
export function distributeFeed(items, details = [], { sessionId = 'cold-start', explorationRate = FEED_RANKING_CONFIG.explorationRate, now = Date.now() } = {}) {
  if (!Array.isArray(items) || items.length === 0) return { items: [], details: [], exploratoryIds: [] };
  const rate = clamp(finiteNumber(explorationRate, FEED_RANKING_CONFIG.explorationRate), 0, 0.5);
  const detailById = new Map((Array.isArray(details) ? details : []).map((detail) => [detail.contentId, detail]));
  const tiers = [[], [], []];
  items.filter((content) => content?.id).forEach((content, index) => {
    const detail = detailById.get(content.id) || { contentId: content.id, finalScore: items.length - index };
    tiers[feedTier(detail)].push({ content, author: feedAuthorKey(content), newcomer: detail.newcomer === true, score: finiteNumber(detail.finalScore, 0), boosted: isStronglyBoosted(detail) });
  });

  // Tirage pondéré et reproductible pour une même session.
  const [unseen] = tiers;
  const explorationPool = unseen.slice(Math.floor(unseen.length * 0.25))
    .map((entry) => {
      const draw = (stableHash(`${sessionId}:${entry.content.id}`) + 1) / 4294967297;
      const weight = noveltyWeight(entry.content, now) * (entry.newcomer ? FEED_RANKING_CONFIG.newcomerDiscoveryWeight : 1);
      return { entry, order: -Math.log(draw) / weight };
    })
    .sort((a, b) => a.order - b.order || String(a.entry.content.id).localeCompare(String(b.entry.content.id)))
    .slice(0, Math.floor(unseen.length * rate))
    .map(({ entry }) => entry);
  const explorationIds = new Set(explorationPool.map(({ content }) => content.id));
  tiers[0] = unseen.filter(({ content }) => !explorationIds.has(content.id));

  const out = [];
  const exploratoryIds = [];
  const authorCounts = () => {
    const counts = new Map();
    for (const { author } of out.slice(1 - FEED_RANKING_CONFIG.authorWindowSize)) counts.set(author, (counts.get(author) || 0) + 1);
    return counts;
  };
  const boostCapReached = () => out.slice(1 - FEED_RANKING_CONFIG.authorWindowSize)
    .filter(({ boosted }) => boosted).length >= FEED_RANKING_CONFIG.maxBoostedPostsPerWindow;
  const variation = ({ content }) => [
    out.slice(-2).filter((item) => item.content.type === content.type).length >= 2 ? 1 : 0,
    content.state && out.slice(-4).filter((item) => item.content.state === content.state).length >= 3 ? 1 : 0,
    content.arc_id && out.slice(-5).filter((item) => item.content.arc_id === content.arc_id).length >= 3 ? 1 : 0,
  ];
  const takeBest = (pool, counts) => {
    const eligible = pool.filter(({ author }) => (counts.get(author) || 0) < FEED_RANKING_CONFIG.maxPostsPerAuthorWindow);
    if (!eligible.length) return null;
    const best = eligible.reduce((top, entry) => (entry.score > top.score ? entry : top));
    const margin = Math.max(0.75, Math.abs(best.score) * 0.08);
    let selected = best;
    let selectedVariation = variation(best);
    if (selectedVariation.some(Boolean)) {
      // Trop de cartes semblables à la suite : on varie, à pertinence presque égale.
      const varied = eligible.filter((entry) => best.score - entry.score <= margin);
      for (const entry of varied) {
        const score = variation(entry);
        const difference = score[0] - selectedVariation[0] || score[1] - selectedVariation[1] || score[2] - selectedVariation[2];
        if (difference < 0 || (difference === 0 && entry.score > selected.score)) {
          selected = entry;
          selectedVariation = score;
        }
      }
    }
    return selected;
  };
  /** Trop peu d'auteurs : celui qu'on a le moins vu récemment, jamais deux fois de suite si possible. */
  const takeRelaxed = (pool, counts) => {
    const lastAuthor = out[out.length - 1]?.author;
    const cost = (entry) => (counts.get(entry.author) || 0) + (entry.author === lastAuthor ? 10 : 0);
    return pool.reduce((top, entry) => {
      if (!top) return entry;
      const difference = cost(entry) - cost(top);
      return difference < 0 || (difference === 0 && entry.score > top.score) ? entry : top;
    }, null);
  };
  const add = (pool, entry) => {
    pool.splice(pool.indexOf(entry), 1);
    out.push(entry);
    if (explorationIds.has(entry.content.id)) exploratoryIds.push(entry.content.id);
  };

  for (const pool of tiers) {
    const exploration = pool === tiers[0] ? explorationPool : [];
    while (pool.length || exploration.length) {
      const counts = authorCounts();
      const capped = boostCapReached();
      const withinCap = (entries) => (capped ? entries.filter(({ boosted }) => !boosted) : entries);
      const best = takeBest(withinCap(pool), counts);
      const position = out.length;
      if (exploration.length && Math.floor((position + 1) * rate) > Math.floor(position * rate)) {
        const allowed = withinCap(exploration).filter(({ author }) => (counts.get(author) || 0) < FEED_RANKING_CONFIG.maxPostsPerAuthorWindow);
        // Une découverte ne doit pas allonger une suite de cartes du même format.
        const discovery = allowed.find((entry) => variation(entry)[0] === 0)
          || (best && variation(best)[0] === 0 ? null : allowed[0]);
        if (discovery) {
          add(exploration, discovery);
          continue;
        }
      }
      if (best) {
        add(pool, best);
        continue;
      }
      const discovery = takeBest(withinCap(exploration), counts);
      if (discovery) {
        add(exploration, discovery);
        continue;
      }
      // Plus rien d'autre à montrer : la limite des boosts cède avant celle des auteurs.
      const overCap = capped && takeBest(pool, counts);
      if (overCap) add(pool, overCap);
      else add(pool.length ? pool : exploration, takeRelaxed(pool.length ? pool : exploration, counts));
    }
  }

  return {
    items: out.map(({ content }) => content),
    details: out.map(({ content }) => ({
      ...(detailById.get(content.id) || { contentId: content.id }),
      exploratory: explorationIds.has(content.id),
    })),
    exploratoryIds,
  };
}
