import MotionIllustration from './MotionIllustration';

const ILLUSTRATION_MOTION = {
  publish: 'rocket-launch',
  document: 'thinking',
  validate: 'success',
  support: 'creative-team',
  badges: 'success',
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
  verified: 'badges',
};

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
