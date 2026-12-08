import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Icon from './Icon';
import { useAuth } from '../contexts/AuthContext';
import { canUseAdvancedProfileCustomization } from '../lib/planEntitlements';

const FREE_COUNT = 8;
const xeraFree = Array.from({ length: 8 }, (_, i) => ({
  id: `xera-a${String(i + 1).padStart(2, '0')}`,
  name: `XERA1 ${i + 1}`,
  src: `https://xera1.xyz/avatars/xera-a${String(i + 1).padStart(2, '0')}.webp`,
  family: 'XERA1',
  tier: 'free',
}));
const xeraPro = Array.from({ length: 16 }, (_, i) => ({
  id: `xera-p${String(i + 1).padStart(2, '0')}`,
  name: `XERA1 Pro ${i + 1}`,
  src: `https://xera1.xyz/avatars/xera-p${String(i + 1).padStart(2, '0')}.webp`,
  family: 'XERA1',
  tier: 'pro',
}));
const openPeeps = Array.from({ length: 49 }, (_, i) => ({
  id: `openpeep-${String(i + 1).padStart(2, '0')}`,
  name: `Portrait illustré ${i + 1}`,
  src: `https://xera1.xyz/avatars/openpeep-${String(i + 1).padStart(2, '0')}.svg`,
  family: 'Illustrés',
  tier: i < FREE_COUNT ? 'free' : 'pro',
  license: 'CC0',
}));

const referenceSeeds = [
  'Amina', 'Kofi', 'Maya', 'Elias', 'Nia', 'Malik', 'Zuri', 'Noah', 'Amara', 'Idris',
  'Leila', 'Theo', 'Imani', 'Milo', 'Sanaa', 'Ravi', 'Aya', 'Samir', 'Lina', 'Ezra',
  'Kenza', 'Omar', 'Mina', 'Yusuf', 'Talia', 'Andre', 'Nour', 'Kai', 'Fatou', 'Adam',
];
const referenceColors = ['b6e3f4', 'c0aede', 'd1d4f9', 'ffd5dc', 'f1f4dc', 'f0c9a8'];
const graphicPro = referenceSeeds.map((seed, i) => ({
  id: `adventurer-${i + 1}`,
  name: `Portrait graphique ${i + 1}`,
  src: `https://api.dicebear.com/11.x/adventurer/svg?seed=${encodeURIComponent(seed)}&backgroundColor=${referenceColors[i % referenceColors.length]}`,
  family: 'Graphiques',
  tier: 'pro',
  license: 'CC BY 4.0',
}));

const animeRows = [
  ['Virgil', 'anime-blue-hair-virgil-43'], ['Torm', 'anime-blue-hair-torm-223'],
  ['Massi', 'anime-blue-hair-massi-1589'], ['Ximena', 'anime-blue-hair-ximena-5392'],
  ['Drivi', 'anime-purple-hair-drivi-4932'], ['Trey', 'anime-red-hair-trey-7160'],
  ['Dashiell', 'anime-purple-hair-dashiell-6947'], ['Rio', 'anime-red-hair-rio-6483'],
  ['Fleet', 'anime-blue-hair-fleet-5998'], ['Raizen', 'anime-purple-hair-raizen-5803'],
  ['Brit', 'anime-red-hair-brit-5699'], ['Kathleen', 'anime-blue-hair-kathleen-4298'],
  ['Jax', 'anime-purple-hair-jax-3992'], ['Eden', 'anime-blue-hair-eden-4115'],
  ['Cypher', 'anime-blue-hair-cypher-2905'], ['Novi', 'anime-blue-hair-novi-468'],
  ['Feiddy', 'anime-pink-hair-feiddy-1444'], ['Perseus', 'anime-pink-hair-perseus-3016'],
  ['Activity', 'anime-pink-hair-activity-100'], ['Jumzy', 'anime-blue-hair-jumzy-2410'],
  ['Ashlee', 'anime-blue-hair-ashlee-2588'], ['Pascal', 'anime-blue-hair-pascal-2756'],
  ['Hesher', 'anime-blue-hair-hesher-3496'], ['Nora', 'anime-blue-hair-nora-4629'],
  ['Xyra', 'anime-pink-hair-xyra-5394'], ['Valery', 'anime-pink-hair-valery-5361'],
  ['Nicol', 'anime-pink-hair-nicol-1388'], ['Beckett', 'anime-blonde-hair-beckett-7238'],
];
const animePro = animeRows.map(([name, slug]) => ({
  id: `broadside-${slug}`,
  name,
  src: `https://media.broadside2037.com/images/1024/free-anime-vrchat-avatar-${slug.replace(/^anime-/, '')}.webp`,
  preview: `https://broadside2037.com/free-vrchat-avatars/${slug}`,
  family: 'Anime',
  tier: 'pro',
  license: 'CC0',
}));

const avatarGroups = [
  { id: 'free-xera', title: 'Gratuit · avatars XERA1', description: 'Les portraits accessibles à tous.', items: xeraFree },
  { id: 'free-illustrated', title: 'Gratuit · portraits illustrés', description: 'Une première sélection Open Peeps, sous licence CC0.', items: openPeeps.slice(0, FREE_COUNT) },
  { id: 'pro-xera', title: 'Pro · collection XERA1', description: 'Les anciens portraits XERA1, réservés au plan Pro.', items: xeraPro },
  { id: 'pro-illustrated', title: 'Pro · portraits illustrés', description: '41 portraits Open Peeps supplémentaires · CC0.', items: openPeeps.slice(FREE_COUNT) },
  { id: 'pro-graphic', title: 'Pro · portraits graphiques', description: '30 variantes illustrées · DiceBear Adventurer · CC BY 4.0.', items: graphicPro },
  { id: 'pro-anime', title: 'Pro · collection anime', description: '28 personnages anime CC0. Ouvre un modèle pour voir son aperçu 3D animé.', items: animePro },
];
const allAvatars = [...xeraFree, ...openPeeps.slice(0, FREE_COUNT), ...xeraPro, ...openPeeps.slice(FREE_COUNT), ...graphicPro, ...animePro];
export const XERA_AVATARS = allAvatars.map(({ src }) => src);
export const randomXeraAvatar = () => {
  const free = allAvatars.filter((avatar) => avatar.tier === 'free');
  return free[Math.floor(Math.random() * free.length)].src;
};

const localSrc = (url) => (typeof window !== 'undefined' && !/xera1\.xyz$/.test(window.location.hostname) ? url.replace('https://xera1.xyz', '') : url);

/** Free avatars are usable by everyone; Pro collections remain visible behind a clear plan lock. */
export default function AvatarGallery({ value, onPick }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const hasPro = canUseAdvancedProfileCustomization(user);
  const visibleCount = useMemo(() => avatarGroups.reduce((n, group) => n + group.items.length, 0), []);

  function choose(avatar) {
    if (avatar.tier === 'pro' && !hasPro) {
      navigate('/abonnements?plan=pro&feature=full_profile_customization');
      return;
    }
    onPick(avatar.src);
  }

  return (
    <section className="avatar-gallery" aria-label="Collection d’avatars">
      <style>{`
        .avatar-gallery-group{margin-top:24px}.avatar-gallery-group:first-of-type{margin-top:12px}
        .avatar-gallery-group-head{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:12px}
        .avatar-gallery-group-head h3{margin:0;font-size:15px}.avatar-gallery-group-head p{margin:4px 0 0;color:var(--muted);font-size:12px}
        .avatar-gallery-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(76px,1fr));gap:10px}
        .avatar-gallery-item{position:relative;display:grid;place-items:center;min-width:0;border:1px solid var(--line);border-radius:14px;background:var(--surface);padding:6px;cursor:pointer;transition:transform .16s,border-color .16s,opacity .16s}
        .avatar-gallery-item:hover{transform:translateY(-2px);border-color:var(--accent,#8b5cf6)}
        .avatar-gallery-item img{display:block;width:100%;aspect-ratio:1;object-fit:cover;border-radius:9px;background:#f4f2ed}
        .avatar-gallery-item[data-family="Illustrés"] img{object-fit:contain;padding:5px}
        .avatar-gallery-item span{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-top:5px;font-size:9px;color:var(--muted)}
        .avatar-gallery-item.is-locked img{filter:blur(1.5px) saturate(.7);opacity:.58}
        .avatar-gallery-item.is-locked:after{content:'🔒 PRO';position:absolute;top:38%;left:50%;transform:translate(-50%,-50%);padding:4px 6px;border:1px solid #ffffff50;border-radius:99px;background:#10121ddd;color:#e1d5ff;font-size:8px;font-weight:800;letter-spacing:.05em}
        .avatar-gallery-item.is-on{border-color:var(--accent,#8b5cf6);box-shadow:0 0 0 2px color-mix(in srgb,var(--accent,#8b5cf6) 30%,transparent)}
        .avatar-gallery-item[data-avatar-broken="true"]:before{content:'Aperçu indisponible';position:absolute;inset:20% 5px auto;color:#333;font-size:9px;text-align:center;z-index:1}
        .avatar-gallery-item[data-avatar-broken="true"] img{visibility:hidden}
        .avatar-gallery-preview{display:inline-flex;margin:5px 2px 0;color:var(--accent,#a78bfa);font-size:10px;text-decoration:none}
        .avatar-gallery-lock-note{display:flex;justify-content:space-between;align-items:center;gap:12px;margin:14px 0;padding:12px 14px;border:1px solid color-mix(in srgb,var(--accent,#8b5cf6) 36%,var(--line));border-radius:13px;background:color-mix(in srgb,var(--accent,#8b5cf6) 10%,var(--surface));font-size:12px}
        @media(max-width:420px){.avatar-gallery-grid{grid-template-columns:repeat(4,minmax(0,1fr));gap:7px}}
      `}</style>
      <div className="avatar-gallery-head">
        <span className="field-label">Avatars · {visibleCount} modèles</span>
        <button type="button" className="avatar-gallery-random" onClick={() => choose(allAvatars.filter((avatar) => avatar.tier === 'free')[Math.floor(Math.random() * allAvatars.filter((avatar) => avatar.tier === 'free').length)])}>
          <Icon name="casino" size={18} /> Au hasard
        </button>
      </div>
      {!hasPro && (
        <div className="avatar-gallery-lock-note">
          <span>La collection Pro reste visible. Active un abonnement Pro pour choisir les avatars verrouillés.</span>
          <Link to="/abonnements?plan=pro&feature=full_profile_customization">Découvrir Pro</Link>
        </div>
      )}
      {avatarGroups.map((group) => (
        <section className="avatar-gallery-group" key={group.id}>
          <div className="avatar-gallery-group-head">
            <div><h3>{group.title}</h3><p>{group.description}</p></div>
            <span className="muted">{group.items.length}</span>
          </div>
          <div className="avatar-gallery-grid" role="radiogroup" aria-label={group.title}>
            {group.items.map((avatar) => {
              const locked = avatar.tier === 'pro' && !hasPro;
              const selected = value === avatar.src;
              return (
                <div key={avatar.id}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-disabled={locked}
                    aria-label={`${avatar.name}${locked ? ' · verrouillé Pro' : ''}`}
                    className={`avatar-gallery-item${selected ? ' is-on' : ''}${locked ? ' is-locked' : ''}`}
                    data-family={avatar.family}
                    onClick={() => choose(avatar)}
                  >
                    <img
                      src={localSrc(avatar.src)}
                      alt=""
                      loading="lazy"
                      onError={(event) => { event.currentTarget.closest('button').dataset.avatarBroken = 'true'; }}
                    />
                    <span>{avatar.name}</span>
                  </button>
                  {avatar.preview && <a className="avatar-gallery-preview" href={avatar.preview} target="_blank" rel="noopener noreferrer">↗ Aperçu animé</a>}
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </section>
  );
}
