import { Link, useNavigate } from 'react-router-dom';
import Icon from './Icon';
import { useAuth } from '../contexts/AuthContext';
import { canUseAdvancedProfileCustomization } from '../lib/planEntitlements';

const FREE_COUNT = 8;
const openPeeps = Array.from({ length: 49 }, (_, i) => ({
  id: `openpeep-${String(i + 1).padStart(2, '0')}`,
  name: `Portrait ${String(i + 1).padStart(2, '0')}`,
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
  name: `Portrait graphique ${String(i + 1).padStart(2, '0')}`,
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
const animePro = animeRows.map(([name, slug], i) => ({
  id: `broadside-${slug}`,
  name,
  src: `https://media.broadside2037.com/images/1024/free-anime-vrchat-avatar-${slug.replace(/^anime-/, '')}.webp`,
  family: 'Anime',
  tier: 'pro',
  license: 'CC0',
  fallback: `/avatars/openpeep-${String((i % 49) + 1).padStart(2, '0')}.svg`,
}));

const freeAvatars = openPeeps.slice(0, FREE_COUNT);
const proIllustrations = openPeeps.slice(FREE_COUNT).map((avatar) => ({ ...avatar, fallback: `/avatars/${avatar.id}.svg` }));
const proGraphics = graphicPro.map((avatar, i) => ({
  ...avatar,
  fallback: `/avatars/openpeep-${String(((i + 8) % 49) + 1).padStart(2, '0')}.svg`,
}));
const avatarGroups = [
  { id: 'free-illustrated', title: 'Portraits illustrés', description: 'Huit portraits Open Peeps accessibles à tous.', tier: 'free', items: freeAvatars },
  { id: 'pro-illustrated', title: 'Portraits illustrés classiques', description: '41 portraits Open Peeps supplémentaires · CC0.', tier: 'pro', items: proIllustrations },
  { id: 'pro-graphic', title: 'Portraits graphiques', description: '30 variantes DiceBear Adventurer · CC BY 4.0.', tier: 'pro', items: proGraphics },
  { id: 'pro-anime', title: 'Portraits anime', description: '28 portraits anime en couleurs · CC0.', tier: 'pro', items: animePro },
];
const allAvatars = [...freeAvatars, ...proIllustrations, ...proGraphics, ...animePro];
export const XERA_AVATARS = allAvatars.map(({ src }) => src);
export const randomXeraAvatar = () => freeAvatars[Math.floor(Math.random() * freeAvatars.length)].src;

const localSrc = (url) => (typeof window !== 'undefined' && !/xera1\.xyz$/.test(window.location.hostname) ? url.replace('https://xera1.xyz', '') : url);

export default function AvatarGallery({ value, onPick }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const hasPro = canUseAdvancedProfileCustomization(user);
  const visibleCount = allAvatars.length;

  function choose(avatar) {
    if (avatar.tier === 'pro' && !hasPro) {
      navigate('/abonnements?plan=pro&feature=full_profile_customization');
      return;
    }
    onPick(avatar.src);
  }

  function useRandomFreeAvatar() {
    choose(freeAvatars[Math.floor(Math.random() * freeAvatars.length)]);
  }

  function handleImageError(event, avatar) {
    const image = event.currentTarget;
    const avatarNumber = Number(avatar.id.match(/\d+$/)?.[0] || 1);
    const deterministicFallback = `/avatars/openpeep-${String(((avatarNumber - 1) % 49) + 1).padStart(2, '0')}.svg`;
    const fallbackSources = [
      avatar.fallback,
      deterministicFallback,
      '/avatars/openpeep-01.svg',
      'https://xera1.xyz/avatars/openpeep-01.svg',
    ].filter(Boolean).map(localSrc).filter((src, index, sources) => sources.indexOf(src) === index);

    let fallbackIndex = Number(image.dataset.fallbackIndex || 0);
    while (
      fallbackIndex < fallbackSources.length
      && new URL(fallbackSources[fallbackIndex], document.baseURI).href === image.src
    ) {
      fallbackIndex += 1;
    }

    if (fallbackIndex >= fallbackSources.length) {
      image.hidden = true;
      image.closest('.avatar-gallery-preview')?.classList.add('is-missing');
      return;
    }

    image.dataset.fallbackIndex = String(fallbackIndex + 1);
    image.src = fallbackSources[fallbackIndex];
  }

  return (
    <section className="avatar-gallery" aria-label="Collection d’avatars">
      <style>{`
        .avatar-gallery{--avatar-accent:var(--accent,#8b5cf6)}
        .avatar-gallery-head{display:flex;align-items:center;justify-content:space-between;gap:14px;margin-bottom:18px}
        .avatar-gallery-count{color:var(--muted);font-size:12px}
        .avatar-gallery-group{margin-top:8px;padding:0;border:1px solid var(--line);border-radius:16px;background:var(--surface);overflow:hidden}
        .avatar-gallery-group:first-of-type{margin-top:8px}
        .avatar-gallery-group-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:15px 18px;cursor:pointer;list-style:none}
        .avatar-gallery-group-head::-webkit-details-marker{display:none}
        .avatar-gallery-group-heading{display:flex;align-items:center;gap:10px;min-width:0;flex:1}
        .avatar-gallery-group-heading>div{min-width:0}
        .avatar-gallery-group-chevron{flex:none;color:var(--muted);transition:transform .16s ease}
        .avatar-gallery-group[open] .avatar-gallery-group-chevron{transform:rotate(180deg)}
        .avatar-gallery-group-head h3{margin:0;font-size:16px;line-height:1.3}
        .avatar-gallery-group-head p{margin:5px 0 0;color:var(--muted);font-size:12px;line-height:1.5}
        .avatar-gallery-tier{display:inline-flex;flex:none;align-items:center;gap:5px;padding:5px 9px;border:1px solid var(--line);border-radius:999px;background:var(--bg-secondary,rgba(255,255,255,.04));color:var(--muted);font-size:10px;font-weight:800;letter-spacing:.08em}
        .avatar-gallery-tier.is-pro{border-color:color-mix(in srgb,var(--avatar-accent) 52%,var(--line));background:color-mix(in srgb,var(--avatar-accent) 14%,transparent);color:var(--text-primary,#fff)}
        .avatar-gallery-group-content{padding:0 18px 18px}
        .avatar-gallery-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(112px,1fr));gap:13px}
        .avatar-gallery-item{display:grid;width:100%;min-width:0;place-items:center;border:1px solid var(--line);border-radius:15px;background:var(--bg-secondary,rgba(255,255,255,.025));padding:8px;cursor:pointer;text-align:center;transition:transform .16s,border-color .16s,box-shadow .16s}
        .avatar-gallery-item:hover{transform:translateY(-2px);border-color:var(--avatar-accent);box-shadow:0 7px 20px rgba(0,0,0,.14)}
        .avatar-gallery-item img{display:block;width:100%;aspect-ratio:1;object-fit:cover;border-radius:10px;background:#f4f2ed}
        .avatar-gallery-preview{position:relative;display:block;overflow:hidden;width:100%;aspect-ratio:1;border-radius:10px;background:#f4f2ed}
        .avatar-gallery-preview img{width:100%;height:100%;user-select:none;-webkit-user-select:none;-webkit-user-drag:none}
        .avatar-gallery-preview.is-watermarked::after{content:"XERA1 · APERÇU";position:absolute;left:-22%;top:44%;display:grid;width:144%;height:28px;place-items:center;transform:rotate(-32deg);border-block:1px solid rgba(255,255,255,.35);background:rgba(10,12,18,.76);color:#fff;font-size:clamp(8px,1vw,11px);font-weight:900;letter-spacing:.15em;text-shadow:0 1px 2px rgba(0,0,0,.8);pointer-events:none}
        .avatar-gallery-preview.is-missing::after{content:"Aperçu indisponible";position:absolute;inset:0;display:grid;place-items:center;padding:10px;background:#f4f2ed;color:#626977;font-size:10px;font-weight:700;text-align:center}
        .avatar-gallery-preview.is-watermarked::before{content:"XERA1";position:absolute;right:6px;bottom:6px;z-index:1;padding:3px 6px;border:1px solid rgba(255,255,255,.58);border-radius:5px;background:rgba(10,12,18,.76);color:#fff;font-size:8px;font-weight:900;letter-spacing:.1em;pointer-events:none}
        .avatar-gallery-item[data-locked="true"]{user-select:none;-webkit-user-select:none}
        .avatar-gallery-item[data-family="Illustrés"] img{object-fit:contain;padding:4px}
        .avatar-gallery-item>span:not(.avatar-gallery-preview){display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-top:10px;color:var(--muted);font-size:10px}
        .avatar-gallery-item.is-on{border-color:var(--avatar-accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--avatar-accent) 34%,transparent)}
        .avatar-gallery-lock-note{display:flex;align-items:center;gap:10px;margin:14px 0;padding:13px 15px;border:1px solid color-mix(in srgb,var(--avatar-accent) 36%,var(--line));border-radius:13px;background:color-mix(in srgb,var(--avatar-accent) 9%,var(--surface));font-size:12px}
        .avatar-gallery-lock-note .grow{flex:1}
        .avatar-gallery-lock-note a{flex:none;color:var(--avatar-accent);font-weight:700;text-decoration:none}
        .avatar-gallery-lock-note a:hover{text-decoration:underline}
        @media(max-width:600px){.avatar-gallery-group-head{padding:13px}.avatar-gallery-group-content{padding:0 13px 13px}.avatar-gallery-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:9px}}
        @media(max-width:380px){.avatar-gallery-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
      `}</style>
      <div className="avatar-gallery-head">
        <span className="field-label">Collection d’avatars</span>
        <span className="avatar-gallery-count">{visibleCount} modèles</span>
        <button type="button" className="avatar-gallery-random" onClick={useRandomFreeAvatar}>
          <Icon name="casino" size={18} /> Au hasard
        </button>
      </div>
      {!hasPro && (
        <div className="avatar-gallery-lock-note">
          <Icon name="lock" size={18} />
          <span className="grow">Les aperçus Pro sont filigranés. Un abonnement actif déverrouille leur sélection.</span>
          <Link to="/abonnements?plan=pro&feature=full_profile_customization">Découvrir Pro</Link>
        </div>
      )}
      {avatarGroups.map((group) => (
        <details className="avatar-gallery-group" key={group.id}>
          <summary className="avatar-gallery-group-head">
            <div className="avatar-gallery-group-heading">
              <div><h3>{group.title}</h3><p>{group.description}</p></div>
            </div>
            <span className={`avatar-gallery-tier${group.tier === 'pro' ? ' is-pro' : ''}`}>
              {group.tier === 'pro' && <Icon name="lock" size={13} />}
              {group.tier === 'pro' ? 'PRO' : 'GRATUIT'}
            </span>
            <Icon className="avatar-gallery-group-chevron" name="expand_more" size={20} />
          </summary>
          <div className="avatar-gallery-group-content">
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
                      aria-label={`${avatar.name}${locked ? ' · réservé aux abonnés Pro' : ''}`}
                      className={`avatar-gallery-item${selected ? ' is-on' : ''}`}
                      data-family={avatar.family}
                      data-locked={locked ? 'true' : 'false'}
                      onContextMenu={(event) => { if (locked) event.preventDefault(); }}
                      onDragStart={(event) => { if (locked) event.preventDefault(); }}
                      onClick={() => choose(avatar)}
                    >
                      <span
                        className={`avatar-gallery-preview${locked ? ' is-watermarked' : ''}`}
                        aria-hidden={locked ? 'true' : undefined}
                      >
                        <img
                          src={localSrc(avatar.src)}
                          alt={avatar.name}
                          loading="lazy"
                          decoding="async"
                          draggable="false"
                          referrerPolicy="strict-origin-when-cross-origin"
                          onError={(event) => handleImageError(event, avatar)}
                        />
                      </span>
                      <span>{avatar.name}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </details>
      ))}
    </section>
  );
}
