/**
 * Parrainage, témoins et équipes de projet, défis entre écoles et villes.
 * Migration : 20261217090000_community_growth. Sans elle, ces pages se disent
 * indisponibles et le reste de l'application ne change pas.
 */
import { supabase } from './supabase';
import { DEMO, demoArcs, demoUsers } from './demo';
import { USER_BADGE_COLUMNS } from './badges';
import { PUBLIC_SITE } from './api';
import { canClaim, forgetInviter, pendingInviter } from '../lib/invite';

const MISSING = new Set(['PGRST202', 'PGRST205', '42P01', '42883']);
export const isMissing = (error) => MISSING.has(error?.code);

/** Erreur lisible quand la migration n'est pas encore passée. */
function read({ data, error }) {
  if (isMissing(error)) throw new Error('Cette fonction arrive bientôt. Réessayez plus tard.');
  if (error) throw error;
  return data;
}

// ---------------------------------------------------------------- Parrainage

export const inviteUrl = (userId) => `${PUBLIC_SITE}/i/${userId}`;

export const REFERRAL_CLAIMED = 'xera1-referral-claimed';
const claimed = new Set();

/** À la connexion d'un nouveau compte : déclare la personne qui l'a invité. */
export async function claimReferral(user) {
  if (DEMO || claimed.has(user.id) || !canClaim(user)) return;
  claimed.add(user.id);
  const inviter = pendingInviter();
  const { data, error } = await supabase.rpc('xera1_claim_referral', { p_referrer: inviter });
  if (error) return;
  forgetInviter();
  if (data) window.dispatchEvent(new Event(REFERRAL_CLAIMED));
}

/** Invité par un ami, sans première preuve : 7 jours de Medium l'attendent. */
export async function hasWaitingInvitation(userId) {
  if (DEMO) return new URLSearchParams(window.location.search).get('cadeau') === 'attente';
  const { data } = await supabase.from('referrals').select('referred_id').eq('referred_id', userId).is('rewarded_at', null).limit(1);
  return Boolean(data?.length);
}

/** Nombre d'invités qui ont publié. Null : migration absente. */
export async function fetchReferralCount(userId) {
  if (DEMO) return userId !== 'u1' ? 0 : demoFull() ? 4 : 2;
  const { data, error } = await supabase.rpc('xera1_referral_count', { p_user_id: userId });
  return error ? null : Number(data) || 0;
}

/** Mes invités, les plus récents d'abord. */
export async function fetchMyReferrals(userId) {
  if (DEMO) {
    return ['u4', 'u5', 'u3'].map((id, index) => ({
      user: demoUsers.find((member) => member.id === id),
      created_at: new Date(Date.now() - (index + 2) * 5 * 864e5).toISOString(),
      rewarded_at: index < 2 ? new Date().toISOString() : null,
    }));
  }
  return read(await supabase
    .from('referrals')
    .select(`created_at, rewarded_at, user:users!referrals_referred_id_fkey(${USER_BADGE_COLUMNS})`)
    .eq('referrer_id', userId)
    .order('created_at', { ascending: false })
    .limit(100)) || [];
}

let demoBonus = null;
// ?cadeau=points : les trois récompenses sont prises, un quatrième ami publie.
const demoFull = () => new URLSearchParams(window.location.search).get('cadeau') === 'points';

/** Jours offerts : en cours, à venir et en réserve. */
export async function fetchPlanBonuses(userId) {
  if (DEMO) {
    // ?cadeau=referrer|referred|artisan|gift|reserve rejoue l'annonce dans la démo.
    const asked = new URLSearchParams(window.location.search).get('cadeau');
    if (asked === 'points') return [1, 2, 3].map((n) => ({ id: `old-${n}`, plan: 'medium', days: 7, reason: 'referrer', from_user_id: `x${n}`, created_at: '2026-01-01', starts_at: '2026-01-01', ends_at: '2026-01-08' }));
    if (asked && asked !== 'attente') {
      const soon = { id: `demo-${asked}-${Date.now()}`, plan: asked === 'gift' ? 'pro' : 'medium', days: asked === 'gift' ? 30 : 7, reason: asked === 'reserve' ? 'referrer' : asked, from_user_id: 'u4', created_at: new Date().toISOString() };
      demoBonus ||= asked === 'reserve' ? { ...soon, starts_at: null, ends_at: null } : { ...soon, starts_at: soon.created_at, ends_at: new Date(Date.now() + soon.days * 864e5).toISOString() };
      return [demoBonus];
    }
  }
  if (DEMO) return [{ id: 'b1', plan: 'medium', days: 7, reason: 'referrer', from_user_id: 'u4', created_at: new Date(Date.now() - 4 * 864e5).toISOString(), starts_at: new Date(Date.now() - 4 * 864e5).toISOString(), ends_at: new Date(Date.now() + 3 * 864e5).toISOString() }];
  const { data, error } = await supabase.from('plan_bonuses').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(50);
  return error ? [] : data || [];
}

/** Profil public minimal de la personne qui invite. */
export async function fetchInviter(userId) {
  if (DEMO) return demoUsers.find((member) => member.id === userId) || demoUsers[0];
  const { data } = await supabase.from('users').select(`${USER_BADGE_COLUMNS}, title`).eq('id', userId).maybeSingle();
  return data;
}

// ---------------------------------------------------------------- Témoins et équipes

const demoInvite = { witnesses: new Set(['u4']) };

export async function projectInviteUrl(arcId, kind, renew = false) {
  const token = DEMO ? `demo-${kind}-${arcId}` : read(await supabase.rpc('xera1_project_invite_link', { p_arc_id: arcId, p_kind: kind, p_renew: renew }));
  return `${PUBLIC_SITE}/invitation/${token}`;
}

/** Null : lien inconnu ou remplacé. */
export async function fetchProjectInvite(token) {
  if (DEMO) {
    const arc = demoArcs[1];
    return { arc_id: arc.id, kind: token.includes('teammate') ? 'teammate' : 'witness', title: arc.title, goal: arc.goal, owner_id: arc.user_id, owner_name: arc.users.name, owner_avatar: arc.users.avatar, proofs: 9, already: false };
  }
  return read(await supabase.rpc('xera1_project_invite', { p_token: token }))?.[0] || null;
}

export async function acceptProjectInvite(token) {
  if (DEMO) return 'a2';
  return read(await supabase.rpc('xera1_accept_project_invite', { p_token: token }));
}

/** Témoins visibles par le propriétaire ; un témoin ne voit que lui-même. Null : indisponible. */
export async function fetchWitnesses(arcId) {
  if (DEMO) return demoUsers.filter((member) => demoInvite.witnesses.has(member.id));
  const { data, error } = await supabase
    .from('project_witnesses')
    .select(`user:users!project_witnesses_user_id_fkey(${USER_BADGE_COLUMNS})`)
    .eq('arc_id', arcId)
    .order('created_at', { ascending: true });
  return error ? null : (data || []).map((row) => row.user).filter(Boolean);
}

export async function removeWitness(arcId, userId) {
  if (DEMO) {
    demoInvite.witnesses.delete(userId);
    return;
  }
  const { error } = await supabase.from('project_witnesses').delete().eq('arc_id', arcId).eq('user_id', userId);
  if (error) throw error;
}

// ---------------------------------------------------------------- Défis

const demoBoards = {
  city: [['Goma', 14, 61], ['Kinshasa', 17, 54], ['Bukavu', 9, 33], ['Lubumbashi', 6, 18]],
  school: [['Université de Goma', 11, 40], ['ULPGL', 8, 31], ['ISIG', 5, 12]],
};
let demoMine = { city: 'Goma' };

const monthStart = (offset) => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1)).toISOString().slice(0, 10);
};

/** Classement d'un mois : 0 = ce mois-ci, -1 = le mois dernier. */
export async function fetchSquadBoard(kind, offset = 0) {
  if (DEMO) return demoBoards[kind].map(([name, members, points], index) => ({ squad_id: name, name, members, points: offset ? Math.max(0, 70 - points) : points, rank: index + 1 })).sort((a, b) => b.points - a.points).map((row, index) => ({ ...row, rank: index + 1 }));
  return read(await supabase.rpc('xera1_squad_board', { p_kind: kind, p_month: monthStart(offset) })) || [];
}

/** { city: { id, name }, school: … } */
export async function fetchMySquads(userId) {
  if (DEMO) return Object.fromEntries(Object.entries(demoMine).map(([kind, name]) => [kind, { id: name, name }]));
  const rows = read(await supabase.from('squad_members').select('kind, squad:squads(id, name)').eq('user_id', userId)) || [];
  return Object.fromEntries(rows.filter((row) => row.squad).map((row) => [row.kind, row.squad]));
}

export async function searchSquads(kind, text) {
  const query = text.trim();
  if (query.length < 2) return [];
  if (DEMO) return demoBoards[kind].map(([name]) => ({ id: name, name })).filter((row) => row.name.toLowerCase().includes(query.toLowerCase()));
  const { data } = await supabase.from('squads').select('id, name').eq('kind', kind).ilike('name', `%${query.replace(/[%_\\]/g, '')}%`).order('name').limit(6);
  return data || [];
}

export async function joinSquad(kind, name) {
  if (DEMO) {
    if (!demoBoards[kind].some((row) => row[0] === name)) demoBoards[kind].push([name, 1, 0]);
    demoMine = { ...demoMine, [kind]: name };
    return;
  }
  read(await supabase.rpc('xera1_join_squad', { p_kind: kind, p_name: name }));
}

export async function leaveSquad(userId, kind) {
  if (DEMO) {
    demoMine = { ...demoMine };
    delete demoMine[kind];
    return;
  }
  const { error } = await supabase.from('squad_members').delete().eq('user_id', userId).eq('kind', kind);
  if (error) throw error;
}
