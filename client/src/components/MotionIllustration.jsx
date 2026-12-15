import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import './MotionIllustration.css';

const DotLottieCanvas = lazy(() => import('./DotLottieCanvas'));

const ANIMATIONS = {
  'hello-person': {
    src: '/animations/hello-person.lottie',
    poster: '/animations/posters/hello-person.png',
    alt: 'Une femme accueille les nouveaux membres de XERA1',
  },
  'creative-team': {
    src: '/animations/creative-team.lottie',
    poster: '/animations/posters/creative-team.png',
    alt: 'Une équipe échange autour de ses projets',
    animated: false,
  },
  'loading-purple': {
    src: '/animations/loading-purple.lottie',
    poster: '/animations/posters/loading-purple.png',
    alt: 'Chargement en cours',
    // The last 11 frames in this asset are transparent.
    holdFrame: 78,
  },
  thinking: {
    src: '/animations/thinking.lottie',
    poster: '/animations/posters/thinking.png',
    alt: 'Une personne réfléchit à une idée',
  },
  connection: {
    src: '/animations/connection.lottie',
    poster: '/animations/posters/connection.png',
    alt: 'Signal de connexion',
  },
  'rocket-launch': {
    src: '/animations/rocket-launch.lottie',
    poster: '/animations/posters/rocket-launch.png',
    alt: 'Une fusée décolle',
  },
  'empty-box': {
    src: '/animations/empty-box.lottie',
    poster: '/animations/posters/empty-box.png',
    alt: 'Une boîte de projet encore vide',
  },
  success: {
    src: '/animations/success.lottie',
    poster: '/animations/posters/success.png',
    alt: 'Action accomplie avec succès',
  },
  search: {
    src: '/animations/search.lottie',
    poster: '/animations/posters/search.png',
    alt: 'Loupe de recherche',
  },
  'no-notification': {
    src: '/animations/no-notification.lottie',
    poster: '/animations/posters/no-notification.png',
    alt: 'Aucune notification pour le moment',
  },
  error: {
    src: '/animations/error.lottie',
    poster: '/animations/posters/error.png',
    alt: 'Une erreur est survenue',
  },
  'payment-success': {
    src: '/animations/payment-success.lottie',
    poster: '/animations/posters/payment-success.png',
    alt: 'Paiement confirmé',
  },
};

function useReducedMotion() {
  const [reduced, setReduced] = useState(() => (
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  ));

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!media) return undefined;
    const update = () => setReduced(media.matches);
    media.addEventListener?.('change', update);
    return () => media.removeEventListener?.('change', update);
  }, []);

  return reduced;
}

export default function MotionIllustration({
  name,
  title,
  size = 180,
  className = '',
  decorative = false,
  style,
}) {
  const asset = ANIMATIONS[name];
  const host = useRef(null);
  const reducedMotion = useReducedMotion();
  const [visible, setVisible] = useState(false);
  const [playerState, setPlayerState] = useState('poster');

  const handleReady = useCallback(() => setPlayerState('playing'), []);
  const handleError = useCallback(() => setPlayerState('poster'), []);

  useEffect(() => {
    setPlayerState('poster');
    if (reducedMotion || asset.animated === false || !host.current) return undefined;
    if (!('IntersectionObserver' in window)) {
      setVisible(true);
      return undefined;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: '160px' });
    observer.observe(host.current);
    return () => observer.disconnect();
  }, [asset.animated, name, reducedMotion]);

  if (!asset) return null;
  const accessibleTitle = title || asset.alt;
  const dimensions = typeof size === 'number' ? { width: size, height: size } : size || {};

  return (
    <span
      ref={host}
      className={`motion-illustration motion-illustration--${name}${className ? ` ${className}` : ''}`}
      data-player-state={playerState}
      style={{ ...dimensions, ...style }}
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : accessibleTitle}
      aria-hidden={decorative ? 'true' : undefined}
    >
      {playerState !== 'playing' && <img className="motion-illustration__poster" src={asset.poster} alt="" loading="lazy" />}
      {!reducedMotion && asset.animated !== false && visible && (
        <span className="motion-illustration__player" aria-hidden="true" data-player-state={playerState}>
          <Suspense fallback={null}>
            <DotLottieCanvas
              key={asset.src}
              src={asset.src}
              holdFrame={asset.holdFrame}
              onReady={handleReady}
              onError={handleError}
            />
          </Suspense>
        </span>
      )}
    </span>
  );
}
