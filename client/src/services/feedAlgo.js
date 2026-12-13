/**
 * Algorithme du fil XERA1 — reprise de js/app-supabase.js
 * (scoreImmersiveContent, computeOpportunityRoleBoost, buildAuthorScoreMapFromContents,
 * loadImmersivePrefs + décroissance temporelle, updateImmersivePrefs,
 * recordSearchPreference, interleaveByUser).
 * Les préférences restent dans la même clé locale que l'ancienne interface
 * (immersive_prefs_v1:<userId>) : l'apprentissage déjà acquis est conservé.
 */

const PLAN_BOOST = { pro: 5, medium: 1.5, standard: 1.125 };
export const FEED_SIGNAL_WEIGHTS = Object.freeze({
  follow: 8,
  bookmark: 6,
  share: 6,
  comment: 5,
  open: 3,
  completion: 2,
  view: 2,
  like: 1,
  quick_skip: -2,
  hide_post: -2,
  hide_author: -2,
  search_open: 3,
});
const INVERSE_ACTION = { unlike: 'like', unbookmark: 'bookmark', unfollow: 'follow', unhide_post: 'hide_post', unhide_author: 'hide_author' };

const empty = () => ({ types: {}, states: {}, users: {}, tags: {}, queries: {}, arcs: {}, seen: {}, updatedAt: Date.now(), interactionCount: 0 });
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
  keys.sort((a, b) => (obj[b] || 0) - (obj[a] || 0));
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

/** Charge les préférences et applique la décroissance (demi-vie adaptative). */
export function loadPrefs(userId) {
  let prefs;
  try {
    const raw = localStorage.getItem(key(userId));
    prefs = raw ? { ...empty(), ...JSON.parse(raw) } : empty();
  } catch {
    return empty();
  }
  for (const name of ['types', 'states', 'users', 'tags', 'queries', 'arcs']) {
    const source = prefs[name] && typeof prefs[name] === 'object' && !Array.isArray(prefs[name]) ? prefs[name] : {};
    prefs[name] = Object.fromEntries(Object.entries(source).filter(([, value]) =>
      (typeof value === 'number' || (typeof value === 'string' && value.trim() !== '')) && Number.isFinite(Number(value)),
    ).map(([k, value]) => [k, Math.max(-100, Math.min(100, Number(value)))]));
  }
  prefs.seen = prefs.seen && typeof prefs.seen === 'object' && !Array.isArray(prefs.seen) ? prefs.seen : {};
  const rawEvents = prefs.events && typeof prefs.events === 'object' && !Array.isArray(prefs.events) ? prefs.events : {};
  prefs.events = Object.fromEntries(Object.entries(rawEvents).filter(([, event]) =>
    event && typeof event === 'object' && Number.isFinite(Number(event.weight)) &&
    event.dimensions && typeof event.dimensions === 'object' && Array.isArray(event.dimensions.tags),
  ));
  prefs.interactionCount = Math.max(0, Number(prefs.interactionCount) || 0);
  const now = Date.now();
  const elapsed = Math.max(0, now - (Number(prefs.updatedAt) || now));
  if (elapsed < 3 * 3600e3) return prefs;
  const n = prefs.interactionCount || 0;
  const diversity = prefs.diversityScore || 0.5;
  let halfLife = 25;
  if (diversity > 0.7 && n > 100) halfLife = 16;
  else if (n < 20) halfLife = 28;
  else if (n > 300) halfLife = 18;
  const factor = 0.5 ** (elapsed / 864e5 / halfLife);
  const floor = 0.008;
  const decayed = {
    ...prefs,
    types: decayMap(prefs.types, factor, floor),
    states: decayMap(prefs.states, factor, floor),
    users: decayMap(prefs.users, factor, floor),
    tags: decayMap(prefs.tags, factor, floor),
    queries: decayMap(prefs.queries, factor, floor),
    arcs: decayMap(prefs.arcs, factor, floor),
    events: Object.fromEntries(Object.entries(prefs.events).map(([id, event]) => [id, { ...event, weight: Number(event.weight) * factor }]).filter(([, event]) => Number.isFinite(event.weight))),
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
    arc: content?.arc_id || null,
    tags: [...new Set((Array.isArray(content?.tags) ? content.tags : []).map((tag) => String(tag || '').trim().toLowerCase()).filter(Boolean))].slice(0, 20),
  };
}

function applyContribution(prefs, event, direction) {
  const amount = event.weight * direction;
  bump(prefs.types, event.dimensions.type, amount);
  bump(prefs.states, event.dimensions.state, amount * 0.7);
  bump(prefs.users, event.dimensions.user, amount);
  bump(prefs.arcs, event.dimensions.arc, amount);
  event.dimensions.tags.forEach((tag) => bump(prefs.tags, tag, amount));
}

/** Apprentissage : encouragement (« like »), vue prolongée (« view »). */
export function recordInteraction(userId, content, action, { eventId, reverseEventId } = {}) {
  if (!userId || !content || !action) return false;
  const contentKey = String(content.id || content.user_id || '');
  if (!contentKey) return false;
  const prefs = loadPrefs(userId);
  const now = Date.now();
  const inverse = INVERSE_ACTION[action];
  if (inverse) {
    const sourceId = reverseEventId || `${inverse}:${contentKey}`;
    const previous = prefs.events[sourceId];
    if (!previous?.active) return false;
    applyContribution(prefs, previous, -1);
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
export function getFeedInterestSeeds(userId, { tags = 10, arcs = 8 } = {}) {
  const prefs = loadPrefs(userId);
  const topTags = Object.entries({ ...prefs.tags, ...prefs.queries })
    .filter(([, score]) => Number.isFinite(Number(score)) && Number(score) > 0)
    .sort((a, b) => Number(b[1]) - Number(a[1]) || a[0].localeCompare(b[0]))
    .slice(0, tags)
    .map(([value]) => value);
  const topArcs = Object.entries(prefs.arcs || {})
    .filter(([, score]) => Number.isFinite(Number(score)) && Number(score) > 0)
    .sort((a, b) => Number(b[1]) - Number(a[1]) || a[0].localeCompare(b[0]))
    .slice(0, arcs)
    .map(([id]) => id);
  return { tags: topTags, arcIds: topArcs };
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

function roleBoost(content, role) {
  const arc = content.arcs || {};
  const intents = Array.isArray(arc.opportunity_intents) ? arc.opportunity_intents : [];
  const stage = String(arc.stage_level || '').toLowerCase();
  const recruit = intents.includes('open_to_recruit');
  const invest = intents.includes('cherche_investissement');
  const collab = intents.includes('cherche_collab');
  let b = 0;
  if (content.arc_id) b += intents.length === 0 ? 0.18 : 0.06;
  if (role === 'recruiter') {
    if (recruit) b += 2.35;
    if (collab) b += 0.7;
    if (invest) b += 0.25;
    if (['prototype', 'demo', 'beta', 'release'].includes(stage)) b += 0.42;
    return b;
  }
  if (role === 'investor') {
    if (invest) b += 2.45;
    if (collab) b += 0.25;
    if (recruit) b += 0.2;
    if (stage === 'prototype') b += 0.4;
    if (['demo', 'beta', 'release'].includes(stage)) b += 0.72;
    return b;
  }
  if (collab) b += 0.22;
  if (recruit) b += 0.12;
  if (invest) b += 0.08;
  if (stage === 'demo' || stage === 'release') b += 0.2;
  return b;
}

function viewerRole(user) {
  const raw = String(user?.account_subtype || '').toLowerCase();
  if (raw === 'recruiter' || raw === 'recruteur') return 'recruiter';
  if (raw === 'investor' || raw === 'investisseur') return 'investor';
  return 'fan';
}
export const getViewerRole = viewerRole;

function authorScores(items) {
  const stats = new Map();
  for (const c of items) {
    const s = stats.get(c.user_id) || { views: 0, enc: 0, posts: 0 };
    s.views += Number(c.views) || 0;
    s.enc += Number(c.encouragements_count) || 0;
    s.posts += 1;
    stats.set(c.user_id, s);
  }
  const out = new Map();
  for (const [id, s] of stats) out.set(id, Math.max(0, Math.min(5, Math.log1p(s.views) * 0.55 + Math.log1p(s.enc) * 1.25 + Math.log1p(s.posts) * 0.35)));
  return out;
}

/**
 * Re-classement « diversifié » : on prend toujours la meilleure preuve restante,
 * mais un même auteur ne revient pas avant 3 cartes et chaque nouvelle preuve
 * d'un auteur déjà montré perd 30 %. Garde l'ordre de pertinence (l'ancien
 * tourniquet auteur par auteur le cassait) tout en évitant les rafales.
 */
function diversify(scored) {
  const pool = [...scored];
  const out = [];
  const shown = new Map();
  while (pool.length) {
    let best = -1;
    let bestScore = -Infinity;
    const recent = out.slice(-3).map((c) => c.user_id);
    for (let i = 0; i < pool.length; i++) {
      const { c, score } = pool[i];
      const repeat = shown.get(c.user_id) || 0;
      let s = score * 0.7 ** repeat;
      if (recent.includes(c.user_id)) s -= 1000; // en dernier recours seulement
      // Varier les formats : pas trois textes seuls d'affilée.
      const lastTwo = out.slice(-2);
      if (lastTwo.length === 2 && lastTwo.every((x) => x.type === c.type)) s *= 0.9;
      if (s > bestScore) {
        bestScore = s;
        best = i;
      }
    }
    const [{ c }] = pool.splice(best, 1);
    out.push(c);
    shown.set(c.user_id, (shown.get(c.user_id) || 0) + 1);
  }
  return out;
}

/**
 * Classe les preuves du fil « Pour vous ».
 * @param {object[]} items  lignes content (avec users et arcs joints)
 * @param {object} ctx      { user, followedIds:Set, badgeSets }
 *
 * Signaux (ADN XERA : la régularité et la progression comptent plus que la viralité) :
 *  - fraîcheur (demi-vie ~2 jours) ;
 *  - engagement total ET vitesse (encouragements par heure : ce qui monte maintenant) ;
 *  - relation (abonnements, auteurs souvent encouragés) ;
 *  - régularité du bâtisseur (preuve rattachée à un ARC, numéro de jour, élan du profil) ;
 *  - qualité (média, texte détaillé, validation par une page pro, créateur vérifié) ;
 *  - goûts appris (formats, états, auteurs, hashtags, recherches), y compris les
 *    signaux négatifs (« masquer », « ne plus voir ») ;
 *  - découverte : un coup de pouce aux preuves toutes neuves de nouveaux créateurs ;
 *  - déjà vu → descend ; ses propres preuves → plus bas.
 */
export function rankFeed(items, { user, followedIds = new Set(), badgeSets } = {}) {
  const isFata = (id) => Boolean(badgeSets?.fata?.has(id));
  if (!items.length) return [];
  const prefs = loadPrefs(user?.id);
  const authors = authorScores(items);
  const role = viewerRole(user);
  const now = Date.now();
  const topQueries = Object.entries(prefs.queries || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20);
  const coldStart = (prefs.interactionCount || 0) < 15;

  const scored = items.map((c) => {
    const ageH = Math.max(0, (now - Date.parse(c.created_at || now)) / 36e5);
    const enc = Number(c.encouragements_count) || 0;
    const views = Number(c.views) || 0;
    const recency = Math.exp(-ageH / 60);
    const engagement = Math.min(4.2, Math.log1p(enc) * 1.15 + Math.log1p(views) * 0.42) * (0.6 + recency * 0.4);
    const velocity = Math.min(2.5, Math.log1p((enc * 3 + views * 0.15) / (ageH + 2)) * 1.6);
    const follow = followedIds.has(c.user_id) ? 2 : 0;
    const verified = badgeSets && (badgeSets.creators.has(c.user_id) || badgeSets.staff.has(c.user_id)) ? 1.2 : 0;
    const validation = c.is_validated_pro ? 2.2 : 0;
    const author = (authors.get(c.user_id) || 0) * 0.6;
    // Régularité : une preuve « Jour N » d'un ARC raconte une progression.
    const consistency = (c.arc_id ? 0.35 : 0) + (Number(c.day_number) > 1 ? Math.min(0.6, Math.log1p(c.day_number) * 0.18) : 0) + Math.min(0.8, Number(c.users?.momentum_score || 0) * 0.08);
    const quality = (c.media_url || c.media_urls?.length ? 0.45 : 0) + (String(c.description || '').length > 140 ? 0.25 : 0) + (c.title ? 0.05 : 0);
    const tags = (c.tags || []).map((t) => String(t).toLowerCase());
    const typePref = (prefs.types[c.type] || 0) * 0.45;
    const statePref = (prefs.states[c.state] || 0) * 0.25;
    const userPref = (prefs.users[c.user_id] || 0) * 0.7;
    const tagPref = tags.reduce((n, t) => n + (prefs.tags[t] || 0) * 0.55, 0);
    const text = `${c.title || ''} ${c.description || ''}`.toLowerCase();
    const queryPref = topQueries.reduce((n, [tok, sc]) => n + (text.includes(tok) || tags.includes(tok) ? sc * 0.35 : 0), 0);
    const seenAt = prefs.seen?.[c.id];
    const seen = seenAt ? (now - seenAt < 864e5 ? 1.6 : 0.6) : 0;
    const discovery = ageH < 8 && enc < 3 && !follow ? 0.7 : 0;
    const own = user && c.user_id === user.id ? 2.5 : 0;
    const taste = coldStart ? (typePref + statePref + userPref + tagPref) * 0.5 : typePref + statePref + userPref + tagPref + queryPref;
    const base = recency * 2.2 + engagement + velocity + follow + verified + validation + author + consistency + quality + roleBoost(c, role) + taste + discovery - seen - own;
    // Lauréats Fata ×5 ; plan du créateur (visibilité promise par les abonnements).
    const plan = String(c.users?.plan || '').toLowerCase();
    const planBoost = c.users?.plan_status === 'active' ? PLAN_BOOST[plan] || 1 : 1;
    const score = (base + Math.random() * 0.08) * (isFata(c.user_id) ? 5 : 1) * planBoost;
    return { c, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return diversify(scored);
}
