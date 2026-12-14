import MotionIllustration from './MotionIllustration';

const ILLUSTRATION_MOTION = {
  publish: 'rocket-launch',
  document: 'thinking',
  validate: 'success',
  support: 'creative-team',
  empty: 'empty-box',
  search: 'search',
  notifications: 'no-notification',
  error: 'error',
  payment: 'payment-success',
};

const ALIASES = {
  build: 'publish',
  launch: 'publish',
  signup: 'support',
  live: 'publish',
  proof: 'document',
  analytics: 'document',
  milestone: 'validate',
  trophy: 'validate',
  chat: 'support',
  community: 'support',
  verified: 'empty',
};

const OFFICIAL_BADGES = [
  ['/icons/verify-personal.svg', 'Créateur'],
  ['/icons/verify-personal-gold.svg', 'Pro Gold'],
  ['/icons/verify-com.svg', 'Équipe'],
  ['/icons/verify_page.svg', 'Page pro'],
];

const TITLES = {
  publish: 'Publier un projet',
  document: 'Documenter son travail',
  validate: 'Valider ses jalons',
  support: 'Échanger avec la communauté',
  badges: 'Réussite vérifiée',
  empty: 'Rien à afficher pour le moment',
};

function resolveIllustration(name) {
  const key = ILLUSTRATION_MOTION[name] ? name : ALIASES[name] || 'empty';
  return { key, animation: ILLUSTRATION_MOTION[key] };
}

/** Illustration Lottie partagée entre le site, l'app Android et iOS. */
export function Illustration({ name, className = '', title, decorative = false, style }) {
  if (name === 'badges') {
    return (
      <div
        className={`xera-badge-art${className ? ` ${className}` : ''}`}
        style={{ aspectRatio: '4 / 3', ...style }}
        role={decorative ? undefined : 'img'}
        aria-label={decorative ? undefined : title || 'Badges officiels XERA1'}
        aria-hidden={decorative ? 'true' : undefined}
      >
        {OFFICIAL_BADGES.map(([src, label]) => (
          <span className="xera-badge-art__item" key={src}>
            <img src={src} alt="" loading="lazy" />
            <span>{label}</span>
          </span>
        ))}
      </div>
    );
  }
  const { key, animation } = resolveIllustration(name);
  return (
    <MotionIllustration
      name={animation}
      title={title || TITLES[key] || undefined}
      decorative={decorative}
      className={`ill${className ? ` ${className}` : ''}`}
      size={null}
      style={{ aspectRatio: '4 / 3', ...style }}
    />
  );
}

/** Compatibilité avec les anciens emplacements `<Art name size />`. */
export default function Art({ name, size = 220, className = '', title }) {
  const { animation } = resolveIllustration(name);
  return (
    <MotionIllustration
      name={animation}
      title={title}
      decorative={!title}
      className={`art${className ? ` ${className}` : ''}`}
      size={{ width: size, height: size * 0.75 }}
    />
  );
}
