/**
 * Accès aux données XERA1 (Supabase). Les déclencheurs Fata côté base
 * (arcs, content, arc_milestone_validations) restent la source de vérité.
 */
import { supabase } from './supabase';
import { apiFetch } from './api';
import { prepareUpload, videoPoster } from '../lib/compress';
import { extractHashtags, findHashtags } from '../lib/hashtags';
import { titleFromText } from '../lib/proofText';
import { USER_BADGE_COLUMNS } from './badges';
import { recordInteraction } from './feedAlgo';
import { queueFeedEvent } from './feedEvents';
import {
  DEMO,
  demoArcs,
  demoArcCollaborations,
  demoContent,
  demoMe,
  demoNotifications,
  demoUsers,
} from './demo';

const CONTENT_COLUMNS =
  `id, user_id, author_id, author_type, page_id, arc_id, day_number, type, state, title, description, media_url, media_urls, views, encouragements_count, tags, metadata, is_validated_pro, created_at, page:professional_pages!content_page_id_fkey(id, name, slug, avatar_url, is_verified), validator:professional_pages!content_validated_by_page_id_fkey(id, name, slug), users(${USER_BADGE_COLUMNS}, title, momentum_score), arcs(id, title, status, user_id, stage_level, opportunity_intents, users(id, name, avatar))`;

const wait = (ms = 250) => new Promise((r) => setTimeout(r, ms));
let demoNotificationsRead = false;
const arcCollaboratorCache = new Map();
const arcCollaboratorQueue = new Map();
let arcCollaboratorTimer;

function unwrap({ data, error }) {
  if (error) throw error;
  return data;
}

// ---------------------------------------------------------------- Fil

export async function fetchFeed({ filter = 'all', limit = 24, userIds, pageIds, before, ids, since, order = 'recent', tags, arcIds } = {}) {
  if (DEMO) {
    await wait();
    return filter === 'all' ? demoContent : demoContent.filter((c) => c.state === filter);
  }
  let query = supabase
    .from('content')
    .select(CONTENT_COLUMNS)
    .eq('is_deleted', false)
    .order(order === 'top' ? 'encouragements_count' : 'created_at', { ascending: false })
    .limit(limit);
  if (since) query = query.gte('created_at', since);
  if (['success', 'failure', 'pause'].includes(filter)) query = query.eq('state', filter);
  if (filter === 'video') query = query.eq('type', 'video');
  if (filter === 'media') query = query.in('type', ['image', 'video']);
  if (userIds?.length) query = query.in('user_id', userIds);
  if (pageIds?.length) query = query.in('page_id', pageIds.slice(0, 20));
  if (ids?.length) query = query.in('id', ids);
  if (tags?.length) query = query.overlaps('tags', tags.slice(0, 10));
  if (arcIds?.length) query = query.in('arc_id', arcIds.slice(0, 20));
  if (before) query = query.lt('created_at', before);
  return unwrap(await query) || [];
}

export async function fetchContent(id) {
  if (DEMO) return demoContent.find((c) => c.id === id) || null;
  return unwrap(await supabase.from('content').select(CONTENT_COLUMNS).eq('id', id).maybeSingle());
}

export async function fetchEncouraged(userId, contentIds) {
  if (DEMO || !userId || !contentIds.length) return new Set();
  const { data } = await supabase
    .from('content_encouragements')
    .select('content_id')
    .eq('user_id', userId)
    .in('content_id', contentIds);
  return new Set((data || []).map((r) => r.content_id));
}

/**
 * Encourager / retirer l'encouragement : fonction toggle_courage de la base
 * (comme l'ancienne interface) — enregistre ET met à jour encouragements_count.
 * Renvoie { count, encouraged }.
 */
export async function toggleEncouragement(userId, contentId) {
  if (DEMO) return null;
  const { data, error } = await supabase.rpc('toggle_courage', { row_id: contentId, user_id_param: userId });
  if (error) throw error;
  return { count: Number(data?.count ?? 0), encouraged: Boolean(data?.encouraged) };
}

// Encouragements de l'utilisateur, chargés par lots (une requête pour toutes les cartes visibles).
const encQueue = new Map();
let encTimer = null;
export function isEncouraged(userId, contentId) {
  if (DEMO || !userId || !contentId) return Promise.resolve(false);
  return new Promise((resolve) => {
    encQueue.set(contentId, [...(encQueue.get(contentId) || []), resolve]);
    clearTimeout(encTimer);
    encTimer = setTimeout(async () => {
      const batch = new Map(encQueue);
      encQueue.clear();
      const ids = [...batch.keys()];
      const { data } = await supabase.from('content_encouragements').select('content_id').eq('user_id', userId).in('content_id', ids);
      const on = new Set((data || []).map((r) => r.content_id));
      batch.forEach((resolvers, id) => resolvers.forEach((r) => r(on.has(id))));
    }, 40);
  });
}

/** Vue comptée une fois par publication et par session (increment_views). */
export function countView(contentId) {
  if (DEMO || !contentId) return;
  try {
    const key = 'xera-viewed';
    const seen = new Set(JSON.parse(sessionStorage.getItem(key) || '[]'));
    if (seen.has(contentId)) return;
    seen.add(contentId);
    sessionStorage.setItem(key, JSON.stringify([...seen].slice(-500)));
  } catch {
    /* compteur au mieux */
  }
  supabase.rpc('increment_views', { row_id: contentId }).then(() => {});
}

// ---------------------------------------------------------------- ARC

export function milestoneList(arc) {
  const raw = Array.isArray(arc?.milestones) ? arc.milestones : [];
  return raw
    .map((m) => (typeof m === 'string' ? { title: m } : m))
    .filter((m) => String(m?.title || '').trim());
}

export async function fetchArc(id) {
  if (DEMO) return demoArcs.find((a) => a.id === id) || null;
  return unwrap(
    await supabase.from('arcs').select(`*, users(${USER_BADGE_COLUMNS})`).eq('id', id).maybeSingle(),
  );
}

export async function fetchArcContent(arcId) {
  if (DEMO) return demoContent.filter((c) => c.arc_id === arcId);
  return (
    unwrap(
      await supabase
        .from('content')
        .select(CONTENT_COLUMNS)
        .eq('arc_id', arcId)
        .eq('is_deleted', false)
        .order('created_at', { ascending: false }),
    ) || []
  );
}

export async function fetchArcValidations(arcId) {
  if (DEMO) return [{ content_id: 'c1', validation_type: 'self_reported' }];
  const { data } = await supabase
    .from('arc_milestone_validations')
    .select('id, content_id, validator_user_id, validation_type, comment, created_at')
    .eq('arc_id', arcId);
  return data || [];
}

export async function fetchRecentArcs(limit = 12) {
  if (DEMO) return demoArcs;
  const arcs =
    unwrap(
      await supabase
        .from('arcs')
        .select(`id, title, goal, status, milestones, media_url, user_id, created_at, users(${USER_BADGE_COLUMNS})`)
        .is('page_id', null)
        .order('created_at', { ascending: false })
        .limit(limit),
    ) || [];
  return attachValidated(arcs);
}

/** Nombre de jalons validés par leur auteur, pour la barre de progression des cartes ARC. */
async function attachValidated(arcs) {
  if (!arcs.length) return arcs;
  const { data } = await supabase
    .from('arc_milestone_validations')
    .select('arc_id, content_id')
    .eq('validation_type', 'self_reported')
    .in('arc_id', arcs.map((a) => a.id));
  const byArc = {};
  for (const row of data || []) (byArc[row.arc_id] ||= new Set()).add(row.content_id);
  return arcs.map((a) => ({ ...a, validated: byArc[a.id]?.size || 0 }));
}

export async function fetchUserArcs(userId, { limit, includeValidations = true } = {}) {
  if (DEMO) {
    const owned = demoArcs.filter((a) => a.user_id === userId).map((a) => ({ ...a, _collabRole: 'owner' }));
    const shared = demoArcCollaborations
      .filter((c) => c.collaborator_id === userId && c.status === 'accepted')
      .map((c) => demoArcs.find((a) => a.id === c.arc_id))
      .filter(Boolean)
      .filter((a) => !owned.some((ownedArc) => ownedArc.id === a.id))
      .map((a) => ({ ...a, _collabRole: 'collaborator' }));
    return [...owned, ...shared];
  }
  const maxRows = Number.isFinite(Number(limit)) && Number(limit) > 0 ? Math.floor(Number(limit)) : null;
  let ownedQuery = supabase
    .from('arcs')
    .select('id, title, goal, description, status, milestones, media_url, stage_level, start_date, duration_days, user_id, page_id, created_at, users(id, name, avatar)')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (maxRows) ownedQuery = ownedQuery.limit(maxRows);
  const owned = unwrap(await ownedQuery) || [];
  let collaborationsQuery = supabase
    .from('arc_collaborations')
    .select('arc_id')
    .eq('collaborator_id', userId)
    .eq('status', 'accepted');
  if (maxRows) collaborationsQuery = collaborationsQuery.limit(maxRows);
  const collaborations = unwrap(await collaborationsQuery) || [];
  const sharedIds = [...new Set(collaborations.map((c) => c.arc_id).filter(Boolean))]
    .filter((arcId) => !owned.some((a) => a.id === arcId));
  const idsToFetch = maxRows ? sharedIds.slice(0, maxRows) : sharedIds;
  const shared = idsToFetch.length
    ? unwrap(await supabase
      .from('arcs')
      .select('id, title, goal, description, status, milestones, media_url, stage_level, start_date, duration_days, user_id, page_id, created_at, users(id, name, avatar)')
      .in('id', idsToFetch)
      .order('created_at', { ascending: false })) || []
    : [];
  const combined = [
    ...owned.map((arc) => ({ ...arc, _collabRole: 'owner' })),
    ...shared.map((arc) => ({ ...arc, _collabRole: 'collaborator' })),
  ];
  const limited = maxRows ? combined.slice(0, maxRows) : combined;
  return includeValidations ? attachValidated(limited) : limited;
}

/** Chargement léger et borné des données affichées sur l'accueil mobile connecté. */
export async function fetchNativeHomeData(userId) {
  if (DEMO) {
    const arcs = await fetchUserArcs(userId, { limit: 40, includeValidations: false });
    const content = demoContent.filter((item) => item.user_id === userId).slice(0, 60);
    const follows = await fetchFollowCounts(userId);
    return { arcs, content, followers: Number(follows?.followers || 0) };
  }

  const [arcsResult, contentResult, followsResult] = await Promise.allSettled([
    fetchUserArcs(userId, { limit: 40, includeValidations: false }),
    supabase
      .from('content')
      .select('id, title, state, created_at, arc_id, arcs(title)')
      .eq('user_id', userId)
      .eq('is_deleted', false)
      .order('created_at', { ascending: false })
      .limit(60)
      .then(({ data, error }) => {
        if (error) throw error;
        return data || [];
      }),
    fetchFollowCounts(userId),
  ]);

  return {
    arcs: arcsResult.status === 'fulfilled' ? arcsResult.value || [] : [],
    content: contentResult.status === 'fulfilled' ? contentResult.value || [] : [],
    followers: followsResult.status === 'fulfilled' ? Number(followsResult.value?.followers || 0) : 0,
  };
}

export async function fetchArcCollaborationStatus(arcId, userId) {
  if (!arcId || !userId) return null;
  if (DEMO) {
    return demoArcCollaborations.find((c) => c.arc_id === arcId && c.collaborator_id === userId)?.status || null;
  }
  const row = unwrap(
    await supabase
      .from('arc_collaborations')
      .select('status')
      .eq('arc_id', arcId)
      .eq('collaborator_id', userId)
      .maybeSingle(),
  );
  return row?.status || null;
}

function scheduleArcCollaboratorFetch() {
  if (arcCollaboratorTimer) return;
  arcCollaboratorTimer = setTimeout(async () => {
    arcCollaboratorTimer = null;
    const queued = new Map(arcCollaboratorQueue);
    arcCollaboratorQueue.clear();
    const arcIds = [...queued.keys()];
    try {
      const rows = unwrap(
        await supabase
          .from('arc_collaborations')
          .select('arc_id, collaborator_id')
          .in('arc_id', arcIds)
          .eq('status', 'accepted'),
      ) || [];
      const collaboratorIds = [...new Set(rows.map((row) => row.collaborator_id).filter(Boolean))];
      const users = collaboratorIds.length
        ? unwrap(await supabase.from('users').select('id, name, avatar').in('id', collaboratorIds)) || []
        : [];
      const usersById = new Map(users.map((user) => [user.id, user]));
      const byArc = new Map(arcIds.map((id) => [id, []]));
      rows.forEach((row) => {
        const user = usersById.get(row.collaborator_id);
        if (user) byArc.get(row.arc_id)?.push(user);
      });
      arcIds.forEach((id) => {
        const members = byArc.get(id) || [];
        arcCollaboratorCache.set(id, members);
        queued.get(id).forEach(({ resolve }) => resolve(members));
      });
    } catch (error) {
      console.error('Erreur chargement des collaborateurs du fil:', error);
      queued.forEach((waiters) => waiters.forEach(({ reject }) => reject(error)));
    }
    if (arcCollaboratorQueue.size) scheduleArcCollaboratorFetch();
  }, 30);
}

function invalidateArcCollaborators(arcId) {
  if (arcId) arcCollaboratorCache.delete(arcId);
}

export async function fetchArcCollaborators(arcId) {
  if (!arcId) return [];
  if (DEMO) {
    const ids = demoArcCollaborations
      .filter((c) => c.arc_id === arcId && c.status === 'accepted')
      .map((c) => c.collaborator_id);
    return demoUsers.filter((u) => ids.includes(u.id));
  }
  if (arcCollaboratorCache.has(arcId)) return arcCollaboratorCache.get(arcId);
  return new Promise((resolve, reject) => {
    const waiters = arcCollaboratorQueue.get(arcId) || [];
    waiters.push({ resolve, reject });
    arcCollaboratorQueue.set(arcId, waiters);
    scheduleArcCollaboratorFetch();
  });
}

export async function fetchPendingArcCollabRequests(ownerId) {
  if (!ownerId) return [];
  if (DEMO) {
    return demoArcCollaborations
      .filter((c) => c.owner_id === ownerId && c.status === 'pending')
      .map((c) => ({
        ...c,
        arc: demoArcs.find((a) => a.id === c.arc_id),
        collaborator: demoUsers.find((u) => u.id === c.collaborator_id),
      }));
  }
  const rows = unwrap(
    await supabase
      .from('arc_collaborations')
      .select('id, arc_id, collaborator_id, created_at')
      .eq('owner_id', ownerId)
      .eq('status', 'pending')
      .order('created_at', { ascending: false }),
  ) || [];
  if (!rows.length) return [];
  const arcIds = [...new Set(rows.map((r) => r.arc_id).filter(Boolean))];
  const collaboratorIds = [...new Set(rows.map((r) => r.collaborator_id).filter(Boolean))];
  const [arcs, users] = await Promise.all([
    arcIds.length ? supabase.from('arcs').select('id, title').in('id', arcIds) : Promise.resolve({ data: [] }),
    collaboratorIds.length ? supabase.from('users').select('id, name, avatar').in('id', collaboratorIds) : Promise.resolve({ data: [] }),
  ]);
  if (arcs.error) throw arcs.error;
  if (users.error) throw users.error;
  const arcById = new Map((arcs.data || []).map((a) => [a.id, a]));
  const userById = new Map((users.data || []).map((u) => [u.id, u]));
  return rows.map((row) => ({
    ...row,
    arc: arcById.get(row.arc_id) || null,
    collaborator: userById.get(row.collaborator_id) || null,
  }));
}

export async function requestArcCollaboration(arcId, ownerId, collaboratorId) {
  if (!arcId || !ownerId || !collaboratorId || ownerId === collaboratorId) {
    throw new Error('Demande de collaboration invalide.');
  }
  if (DEMO) {
    const existing = demoArcCollaborations.find((c) => c.arc_id === arcId && c.collaborator_id === collaboratorId);
    if (existing) {
      if (['declined', 'left'].includes(existing.status)) existing.status = 'pending';
      return existing.status;
    }
    demoArcCollaborations.push({
      id: `ac-${Date.now()}`,
      arc_id: arcId,
      owner_id: ownerId,
      collaborator_id: collaboratorId,
      status: 'pending',
      created_at: new Date().toISOString(),
    });
    return 'pending';
  }
  const row = unwrap(
    await supabase
      .from('arc_collaborations')
      .upsert(
        { arc_id: arcId, owner_id: ownerId, collaborator_id: collaboratorId, status: 'pending' },
        { onConflict: 'arc_id,collaborator_id' },
      )
      .select('status')
      .single(),
  );
  return row.status;
}

export async function respondToArcCollaboration(requestId, ownerId, accept) {
  if (DEMO) {
    const request = demoArcCollaborations.find((c) => c.id === requestId && c.owner_id === ownerId && c.status === 'pending');
    if (!request) throw new Error('Cette demande n’est plus disponible.');
    request.status = accept ? 'accepted' : 'declined';
    return request.status;
  }
  const row = unwrap(
    await supabase
      .from('arc_collaborations')
      .update({ status: accept ? 'accepted' : 'declined' })
      .eq('id', requestId)
      .eq('owner_id', ownerId)
      .eq('status', 'pending')
      .select('arc_id, status')
      .maybeSingle(),
  );
  if (!row) throw new Error('Cette demande n’est plus disponible.');
  invalidateArcCollaborators(row.arc_id);
  return row.status;
}

export async function leaveArcCollaboration(arcId, collaboratorId) {
  if (DEMO) {
    const collaboration = demoArcCollaborations.find(
      (c) => c.arc_id === arcId && c.collaborator_id === collaboratorId && c.status === 'accepted',
    );
    if (!collaboration) throw new Error('Vous ne collaborez plus sur ce projet.');
    collaboration.status = 'left';
    return;
  }
  const row = unwrap(
    await supabase
      .from('arc_collaborations')
      .update({ status: 'left' })
      .eq('arc_id', arcId)
      .eq('collaborator_id', collaboratorId)
      .eq('status', 'accepted')
      .select('id')
      .maybeSingle(),
  );
  if (!row) throw new Error('Vous ne collaborez plus sur ce projet.');
  invalidateArcCollaborators(arcId);
}

export async function createArc(userId, arc) {
  if (DEMO) {
    await wait(500);
    return { id: 'a-new', ...arc };
  }
  const payload = {
    user_id: userId,
    status: 'in_progress',
    title: arc.title.trim(),
    goal: arc.goal?.trim() || null,
    description: arc.description?.trim() || null,
    milestones: arc.milestones.map((title) => ({ title })),
    stage_level: arc.stage_level || null,
    opportunity_intents: [],
    duration_days: arc.duration_days || null,
    start_date: arc.start_date || new Date().toISOString(),
    media_url: arc.media_url || null,
    media_type: arc.media_type || null,
    page_id: arc.page_id || null,
  };
  return unwrap(await supabase.from('arcs').insert([payload]).select('id').single());
}

/**
 * Publie une preuve (ligne `content`). Le déclencheur PostgreSQL crée la tâche
 * d'envoi Fata dans la même transaction (contrat §8).
 */
export async function createProof(userId, proof) {
  if (findHashtags(proof.title || '').length) {
    throw new Error('Les hashtags doivent être placés dans le texte, pas dans le titre.');
  }
  const metadata = {
    ...(proof.metadata || {}),
    ...(proof.mentions?.length ? { mentions: proof.mentions } : {}),
    ...(proof.title?.trim() ? {} : { auto_title: true }),
  };
  if (DEMO) {
    await wait(500);
    const created = {
      id: `c-${Date.now()}`,
      user_id: userId,
      author_id: userId,
      author_type: 'USER',
      type: proof.media_type === 'video' ? 'video' : proof.media_url ? 'image' : 'text',
      media_urls: proof.media_url ? [proof.media_url] : [],
      created_at: new Date().toISOString(),
      ...proof,
      title: proof.title?.trim() || titleFromText(proof.description),
      tags: extractHashtags(proof.description || ''),
      metadata,
    };
    demoContent.unshift({
      ...created,
      users: demoUsers.find((u) => u.id === userId),
      arcs: demoArcs.find((a) => a.id === proof.arc_id) || null,
    });
    return created;
  }
  const payload = {
    user_id: userId,
    author_type: 'USER',
    author_id: userId,
    arc_id: proof.arc_id || null,
    day_number: proof.day_number ?? null,
    type: proof.media_type === 'video' ? 'video' : proof.media_url ? 'image' : 'text',
    state: proof.state || 'success',
    title: proof.title?.trim() || titleFromText(proof.description) || 'Preuve du jour',
    description: proof.description?.trim() || '',
    tags: extractHashtags(proof.description || ''),
    media_url: proof.media_url || null,
    media_urls: proof.media_url ? [proof.media_url] : [],
    metadata,
  };
  const created = unwrap(await supabase.from('content').insert(payload).select('id, created_at').single());
  await notifyMentionedContent(created.id, proof.mentions);
  return created;
}

export async function validateMilestone({ arcId, contentId, validatorId, isOwner, comment }) {
  if (DEMO) {
    await wait(400);
    return { id: 'v-new', created_at: new Date().toISOString() };
  }
  const { data, error } = await supabase
    .from('arc_milestone_validations')
    .insert({
      arc_id: arcId,
      content_id: contentId,
      validator_user_id: validatorId,
      validation_type: isOwner ? 'self_reported' : 'witnessed',
      comment: comment?.trim() || null,
    })
    .select('id, created_at')
    .single();
  if (error?.code === '23505') return { duplicate: true };
  if (error) throw error;
  return data;
}

export async function nextDayNumber(arcId) {
  if (DEMO || !arcId) return null;
  const { data } = await supabase
    .from('content')
    .select('day_number')
    .eq('arc_id', arcId)
    .order('day_number', { ascending: false })
    .limit(1);
  const last = Number(data?.[0]?.day_number);
  return Number.isFinite(last) ? last + 1 : 1;
}

// ---------------------------------------------------------------- Médias

/**
 * Envoi d'une photo/vidéo vers le bucket « media ». Le fichier passe d'abord par
 * prepareUpload (limites + compression) : le bucket refuse tout au-delà de 50 Mo.
 * `onProgress(0..1)` suit la compression vidéo éventuelle.
 */
export async function uploadMedia(userId, rawFile, folder = 'content', { onProgress, preserveOriginal = false } = {}) {
  const { file, kind } = await prepareUpload(rawFile, { folder, onProgress, preserveOriginal });
  const isVideo = kind === 'video';
  if (DEMO) {
    await wait(600);
    return { url: URL.createObjectURL(file), type: kind };
  }
  const ext = (file.name.split('.').pop() || (isVideo ? 'mp4' : 'webp')).toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
  const path = `${folder}/${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await supabase.storage.from('media').upload(path, file, {
    cacheControl: '31536000',
    contentType: file.type,
    upsert: false,
  });
  if (error) {
    const msg = /exceeded|too large|maximum allowed size/i.test(error.message || '') ? 'Fichier trop lourd pour le serveur (50 Mo maximum).' : error.message;
    throw new Error(msg || "Échec de l'envoi du fichier.");
  }
  const { data } = supabase.storage.from('media').getPublicUrl(path);
  return { url: data.publicUrl, type: kind, size: file.size, posterUrl: isVideo ? await uploadPoster(path, file) : null };
}

/** La publication reste possible sans cette image : un échec est ignoré. */
async function uploadPoster(videoPath, file) {
  const poster = await videoPoster(file);
  if (!poster) return null;
  const path = videoPath.replace(/\.[^.]+$/, '-apercu.jpg');
  const { error } = await supabase.storage.from('media').upload(path, poster, { cacheControl: '31536000', contentType: 'image/jpeg', upsert: false });
  return error ? null : supabase.storage.from('media').getPublicUrl(path).data.publicUrl;
}

// ---------------------------------------------------------------- Profils

export async function fetchUser(id) {
  if (DEMO) return demoUsers.find((u) => u.id === id || u.username === id) || null;
  const profile = unwrap(await supabase.from('users').select('*').eq('id', id).maybeSingle());
  if (!profile) return null;
  // La fiche doit rester visible même si la table facultative de localisation
  // n'est pas disponible (migration en attente ou erreur réseau temporaire).
  let location = null;
  try {
    location = unwrap(
      await supabase.from('profile_locations').select('city, province, country, visible').eq('user_id', profile.id).maybeSingle(),
    );
  } catch {
    /* Les champs de localisation sont facultatifs. */
  }
  return {
    ...profile,
    location_city: location?.city || '',
    location_province: location?.province || '',
    location_country: location?.country || '',
    location_visible: location?.visible === true,
  };
}

export async function fetchUserContent(userId) {
  if (DEMO) return demoContent.filter((c) => c.user_id === userId);
  return (
    unwrap(
      await supabase
        .from('content')
        .select(CONTENT_COLUMNS)
        .eq('user_id', userId)
        .eq('is_deleted', false)
        .order('created_at', { ascending: false })
        .limit(60),
    ) || []
  );
}

export async function fetchFollowCounts(userId) {
  if (DEMO) return { followers: 1284, following: 312 };
  const [a, b] = await Promise.all([
    supabase.from('followers').select('*', { count: 'exact', head: true }).eq('following_id', userId),
    supabase.from('followers').select('*', { count: 'exact', head: true }).eq('follower_id', userId),
  ]);
  return { followers: a.count || 0, following: b.count || 0 };
}

export async function fetchFollowing(userId) {
  if (DEMO) return ['u2', 'u3'];
  const { data } = await supabase.from('followers').select('following_id').eq('follower_id', userId);
  return (data || []).map((r) => r.following_id);
}

export async function isFollowing(followerId, followingId) {
  if (DEMO) return false;
  const { count } = await supabase
    .from('followers')
    .select('*', { count: 'exact', head: true })
    .eq('follower_id', followerId)
    .eq('following_id', followingId);
  return (count || 0) > 0;
}

export async function setFollow(followerId, followingId, on) {
  if (!followerId || !followingId || followerId === followingId) return;
  if (!DEMO) {
    if (on) {
      const { error } = await supabase.from('followers').insert({ follower_id: followerId, following_id: followingId, created_at: new Date().toISOString() });
      if (error && error.code !== '23505') throw error;
    } else {
      unwrap(await supabase.from('followers').delete().eq('follower_id', followerId).eq('following_id', followingId));
    }
  }
  const target = { id: followingId, user_id: followingId, type: 'profile', state: null, tags: [] };
  const eventId = `follow:${followingId}`;
  recordInteraction(followerId, target, on ? 'follow' : 'unfollow', { eventId, reverseEventId: eventId });
  queueFeedEvent(followerId, { event_type: on ? 'follow' : 'unfollow', target_user_id: followingId });
}

export async function updateProfile(userId, fields) {
  if (DEMO) return { ...demoMe, ...fields };
  const { location_city, location_province, location_country, location_visible, ...profileFields } = fields;
  const profile = unwrap(
    await supabase.from('users').update({ ...profileFields, updated_at: new Date().toISOString() }).eq('id', userId).select().single(),
  );
  if (location_city !== undefined || location_province !== undefined || location_country !== undefined || location_visible !== undefined) {
    unwrap(
      await supabase.from('profile_locations').upsert(
        {
          user_id: userId,
          city: location_city || null,
          province: location_province || null,
          country: location_country || null,
          visible: location_visible === true,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' },
      ),
    );
    return {
      ...profile,
      location_city: location_city || '',
      location_province: location_province || '',
      location_country: location_country || '',
      location_visible: location_visible === true,
    };
  }
  return profile;
}

/** Chiffres publics de la plateforme pour la page d'accueil. */
/** Supprime définitivement le compte connecté. */
export async function deleteAccount(reason, detail) {
  if (DEMO) return;
  await apiFetch('/api/account/delete', { method: 'POST', body: { reason, detail }, timeout: 30000 });
}

export async function fetchPlatformStats() {
  if (DEMO) return { builders: 1840, projects: 612, proofs: 9430, milestones: 1270, verified: 86 };
  const head = (table, apply = (q) => q) =>
    apply(supabase.from(table).select('*', { count: 'exact', head: true })).then((r) => r.count || 0);
  const [builders, projects, proofs, milestones, verified] = await Promise.all([
    head('users', (q) => q.not('is_bot', 'is', true)),
    head('arcs'),
    head('content', (q) => q.eq('is_deleted', false)),
    head('arc_milestone_validations'),
    head('verified_badges', (q) => q.in('type', ['creator', 'staff'])),
  ]);
  return { builders, projects, proofs, milestones, verified };
}

/** Nombre exact de contenus publiés (paliers contributeur). */
export async function countUserContent(userId) {
  if (DEMO) return 24;
  const { count } = await supabase
    .from('content')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('is_deleted', false);
  return count || 0;
}

// ---------------------------------------------------------------- Recherche

/** Retire les membres qui ont désactivé « Apparaître dans les recherches et suggestions ». */
export async function withoutHiddenMembers(members) {
  const ids = (members || []).map((m) => m.id).filter(Boolean);
  if (DEMO || !ids.length) return members || [];
  const { data } = await supabase.from('users').select('id, profile_preferences').in('id', ids);
  const hidden = new Set((data || []).filter((u) => u.profile_preferences?.privacy?.discoverable === false).map((u) => u.id));
  return members.filter((m) => !hidden.has(m.id));
}

export async function search(term) {
  const q = term.trim();
  if (!q) return { users: [], arcs: [], posts: [] };
  if (DEMO) {
    const l = q.toLowerCase();
    return {
      users: demoUsers.filter((u) => u.name.toLowerCase().includes(l)),
      arcs: demoArcs.filter((a) => a.title.toLowerCase().includes(l)),
      posts: demoContent.filter((post) =>
        String(post.title || '').toLowerCase().includes(l)
        || String(post.description || '').toLowerCase().includes(l)
        || (Array.isArray(post.tags) && post.tags.some((tag) => String(tag).replace(/^#/, '').toLowerCase() === l.replace(/^#/, ''))),
      ).slice(0, 12),
    };
  }
  const like = `%${q.replace(/[%_]/g, '')}%`;
  const tagQuery = q.replace(/^#/, '').toLowerCase();
  const [users, arcs, titlePosts, descriptionPosts, tagPosts] = await Promise.all([
    supabase.from('users').select(`${USER_BADGE_COLUMNS}, title`).ilike('name', like).limit(12),
    supabase.from('arcs').select(`id, title, goal, status, milestones, media_url, user_id, users(${USER_BADGE_COLUMNS})`).ilike('title', like).limit(12),
    supabase.from('content').select(CONTENT_COLUMNS).eq('is_deleted', false).ilike('title', like).order('created_at', { ascending: false }).limit(12),
    supabase.from('content').select(CONTENT_COLUMNS).eq('is_deleted', false).ilike('description', like).order('created_at', { ascending: false }).limit(12),
    supabase.from('content').select(CONTENT_COLUMNS).eq('is_deleted', false).overlaps('tags', [tagQuery]).order('created_at', { ascending: false }).limit(12),
  ]);
  const posts = [...new Map([
    ...(tagPosts.data || []),
    ...(titlePosts.data || []),
    ...(descriptionPosts.data || []),
  ].map((post) => [post.id, post])).values()].slice(0, 12);
  return { users: await withoutHiddenMembers(users.data), arcs: arcs.data || [], posts };
}

/** Publications portant exactement un hashtag, avec pagination pour tout parcourir. */
export async function fetchContentByTag(tag, { offset = 0, limit = 24 } = {}) {
  const normalized = String(tag || '').replace(/^#/, '').trim().toLowerCase();
  const safeOffset = Math.max(0, Math.floor(Number(offset) || 0));
  const safeLimit = Math.min(50, Math.max(1, Math.floor(Number(limit) || 24)));
  if (!/^[\p{L}\p{N}][\p{L}\p{N}_-]{0,49}$/u.test(normalized)) return { posts: [], hasMore: false };

  if (DEMO) {
    const matching = demoContent.filter((post) =>
      (Array.isArray(post.tags) && post.tags.some((value) => String(value).replace(/^#/, '').trim().toLowerCase() === normalized))
      || extractHashtags(post.description || '').includes(normalized),
    );
    const posts = matching.slice(safeOffset, safeOffset + safeLimit);
    return { posts, hasMore: safeOffset + posts.length < matching.length };
  }

  const needed = safeOffset + safeLimit + 1;
  const candidatePageSize = 100;
  async function scanMatches({ query, matches }) {
    const found = [];
    let candidateOffset = 0;
    while (found.length < needed) {
      const { data, error } = await query()
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
        .range(candidateOffset, candidateOffset + candidatePageSize - 1);
      if (error) throw error;
      const rows = data || [];
      found.push(...rows.filter(matches));
      candidateOffset += rows.length;
      if (rows.length < candidatePageSize) break;
    }
    return found.slice(0, needed);
  }

  const [tagMatches, textMatches] = await Promise.all([
    scanMatches({
      query: () => supabase.from('content').select(CONTENT_COLUMNS).eq('is_deleted', false).contains('tags', [normalized]),
      matches: () => true,
    }),
    scanMatches({
      // ilike narrows candidates; parsing the body below enforces an exact hashtag boundary.
      query: () => supabase.from('content').select(CONTENT_COLUMNS).eq('is_deleted', false).ilike('description', `%#${normalized}%`),
      matches: (post) => findHashtags(post.description || '').some((found) => found.normalized === normalized),
    }),
  ]);
  const allMatches = [...new Map([...tagMatches, ...textMatches].map((post) => [post.id, post])).values()]
    .sort((a, b) => {
      const dateOrder = String(b.created_at || '').localeCompare(String(a.created_at || ''));
      return dateOrder || String(a.id).localeCompare(String(b.id));
    });
  const posts = allMatches.slice(safeOffset, safeOffset + safeLimit);
  return { posts, hasMore: allMatches.length > safeOffset + safeLimit };
}

/** Recherche de profils et de Pages Pro pour les mentions dans une publication. */
export async function searchMentionTargets(query, excludeUserId) {
  const term = String(query || '').trim().replace(/[\\%_]/g, '\\$&');
  if (DEMO) {
    const people = demoUsers
      .filter((u) => u.id !== excludeUserId && (!term || u.name.toLowerCase().includes(term.toLowerCase())))
      .map((u) => ({ type: 'user', id: u.id, name: u.name, avatar: u.avatar, detail: u.title || 'Compte XERA1' }));
    const demoPage = { type: 'page', id: 'p1', owner_id: 'u2', slug: 'studio-lumbi', name: 'Studio Lumbi', avatar: demoUsers[1]?.avatar };
    const pages = (!term || demoPage.name.toLowerCase().includes(term.toLowerCase())) && demoPage.owner_id !== excludeUserId ? [demoPage] : [];
    return [...people, ...pages].slice(0, 8);
  }

  const pattern = `%${term}%`;
  const [usersResult, pagesResult] = await Promise.all([
    supabase.from('users').select('id, name, avatar, title').not('is_bot', 'is', true).ilike('name', pattern).order('created_at', { ascending: false }).limit(6),
    supabase.from('professional_pages').select('id, owner_id, slug, name, avatar_url').ilike('name', pattern).order('created_at', { ascending: false }).limit(6),
  ]);
  const people = (await withoutHiddenMembers(usersResult.data))
    .filter((u) => u.id !== excludeUserId && String(u.name || '').trim())
    .map((u) => ({ type: 'user', id: u.id, name: u.name, avatar: u.avatar, detail: u.title || 'Compte XERA1' }));
  const pages = (pagesResult.data || [])
    .filter((page) => page.owner_id !== excludeUserId && String(page.name || '').trim())
    .map((page) => ({ type: 'page', id: page.id, owner_id: page.owner_id, slug: page.slug, name: page.name, avatar: page.avatar_url }));
  return [...people, ...pages].slice(0, 8);
}

/** Envoie les notifications après l’enregistrement effectif de la publication. */
export async function notifyMentionedContent(contentId, mentions = []) {
  if (DEMO || !contentId || !mentions.length) return;
  try {
    await apiFetch('/api/mentions/notify', { method: 'POST', body: { contentId } });
  } catch (error) {
    // La publication est déjà créée : éviter de la faire republier pour une panne de notification.
    console.warn('Les notifications de mention n’ont pas pu être envoyées.', error?.message || error);
  }
}

export async function fetchSuggestedUsers(excludeId) {
  if (DEMO) return demoUsers.filter((u) => u.id !== 'u1').slice(0, 4);
  let query = supabase.from('users').select(`${USER_BADGE_COLUMNS}, title`).not('is_bot', 'is', true).order('created_at', { ascending: false }).limit(8);
  if (excludeId) query = query.neq('id', excludeId);
  const { data } = await query;
  // Écarte les comptes sans vrai nom (anciens profils « undefined undefined »).
  return (await withoutHiddenMembers(data)).filter((u) => String(u.name || '').replace(/\b(undefined|null)\b/gi, '').trim());
}

// ---------------------------------------------------------------- Notifications

export async function fetchNotifications(userId) {
  if (DEMO) return demoNotifications.map((n) => ({ ...n, read: demoNotificationsRead || n.read }));
  const { data } = await supabase
    .from('notifications')
    .select(`*, actor:users!notifications_actor_id_fkey(${USER_BADGE_COLUMNS})`)
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(60);
  return data || [];
}

export async function countUnreadNotifications(userId) {
  if (DEMO) return demoNotificationsRead ? 0 : demoNotifications.filter((n) => !n.read).length;
  const { count } = await supabase
    .from('notifications')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('read', false);
  return count || 0;
}

export async function markAllNotificationsRead(userId) {
  if (DEMO) {
    demoNotificationsRead = true;
    return;
  }
  const { error } = await supabase
    .from('notifications')
    .update({ read: true })
    .eq('user_id', userId)
    .eq('read', false);
  if (error) throw error;
}

// Messagerie : voir services/dm.js
export { fetchInbox, openConversation } from './dm';

export { demoMe };

// ---------------------------------------------------------------- Modifier / supprimer (comme l'ancienne interface)

export async function updateContent(contentId, fields) {
  if (DEMO) return fields;
  return unwrap(await supabase.from('content').update({ ...fields, updated_at: new Date().toISOString() }).eq('id', contentId).select('id').single());
}

export async function deleteContent(contentId) {
  if (DEMO) return;
  unwrap(await supabase.from('content').delete().eq('id', contentId));
}

export async function updateArc(arcId, fields) {
  if (DEMO) return fields;
  return unwrap(await supabase.from('arcs').update({ ...fields, updated_at: new Date().toISOString() }).eq('id', arcId).select('*').single());
}

export async function deleteArc(arcId) {
  if (DEMO) return;
  unwrap(await supabase.from('arcs').delete().eq('id', arcId));
}
