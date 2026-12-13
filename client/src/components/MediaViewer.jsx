import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import Icon from './Icon';
import { Avatar } from './ui';
import { compact } from '../lib/format';
import LinkifiedText from './LinkifiedText';

/** Visionneuse immersive partagée par le feed et les couvertures de parcours. */
export default function MediaViewer({
  src,
  type = 'image',
  poster = '',
  alt = '',
  title = '',
  caption = '',
  mentions = [],
  author = null,
  authorName = '',
  authorHref = '',
  authorMeta = '',
  encouragements = null,
  isEncouraged = false,
  encouragementBusy = false,
  onEncourage,
  mediaItems = [],
  mediaIndex = 0,
  onNavigate,
  onClose,
}) {
  const canNavigate = mediaItems.length > 1 && typeof onNavigate === 'function';
  const handlersRef = useRef({ onClose, onNavigate });
  handlersRef.current = { onClose, onNavigate };

  useEffect(() => {
    if (!src) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') handlersRef.current.onClose?.();
      if (!canNavigate) return;
      if (event.key === 'ArrowLeft') handlersRef.current.onNavigate?.((mediaIndex - 1 + mediaItems.length) % mediaItems.length);
      if (event.key === 'ArrowRight') handlersRef.current.onNavigate?.((mediaIndex + 1) % mediaItems.length);
    };
    document.addEventListener('keydown', onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [src, canNavigate, mediaIndex, mediaItems.length]);

  if (!src) return null;

  return createPortal(
    <div className="viewer" role="dialog" aria-modal="true" aria-label={alt || title || 'Média'} onClick={onClose}>
      <button className="viewer-close" type="button" onClick={(event) => { event.stopPropagation(); onClose(); }} aria-label="Fermer la visionneuse">
        <Icon name="close" />
      </button>
      <div className="viewer-shell" onClick={(event) => event.stopPropagation()}>
        <div className="viewer-media-stage">
          {type === 'video' ? (
            <video key={src} src={src} poster={poster || undefined} controls autoPlay playsInline preload="auto" aria-label={alt || title || 'Vidéo'} />
          ) : (
            <img key={src} src={src} alt={alt} draggable="false" />
          )}
          {canNavigate && (
            <>
              <button
                className="viewer-nav viewer-nav--previous"
                type="button"
                aria-label="Média précédent"
                onClick={() => onNavigate((mediaIndex - 1 + mediaItems.length) % mediaItems.length)}
              >
                <Icon name="chevron_left" size={24} />
              </button>
              <button
                className="viewer-nav viewer-nav--next"
                type="button"
                aria-label="Média suivant"
                onClick={() => onNavigate((mediaIndex + 1) % mediaItems.length)}
              >
                <Icon name="chevron_right" size={24} />
              </button>
              <span className="viewer-position" aria-live="polite">{mediaIndex + 1} / {mediaItems.length}</span>
            </>
          )}
        </div>

        <aside className="viewer-details" aria-label="Détails de la publication">
          {authorName && (
            <div className="viewer-author-row">
              <Avatar user={author || { name: authorName }} size={44} />
              <div className="viewer-author-copy">
                {authorHref ? (
                  <Link className="viewer-author-name" to={authorHref}>{authorName}</Link>
                ) : (
                  <strong className="viewer-author-name">{authorName}</strong>
                )}
                {authorMeta && <span className="viewer-author-meta">{authorMeta}</span>}
              </div>
            </div>
          )}

          {title && <h2 className="viewer-title"><LinkifiedText enableHashtags={false}>{title}</LinkifiedText></h2>}
          {caption && <p className="viewer-caption"><LinkifiedText mentions={mentions}>{caption}</LinkifiedText></p>}

          {encouragements !== null && (
            <div className="viewer-engagements">
              <span className="viewer-engagement-count">
                <Icon name="local_fire_department" filled />
                <strong>{compact(encouragements)}</strong>
                <span>{encouragements === 1 ? 'encouragement' : 'encouragements'}</span>
              </span>
              {typeof onEncourage === 'function' && (
                <button
                  className={`viewer-encourage${isEncouraged ? ' is-on' : ''}`}
                  type="button"
                  aria-pressed={isEncouraged}
                  disabled={encouragementBusy}
                  onClick={onEncourage}
                >
                  <Icon name="local_fire_department" filled={isEncouraged} size={18} />
                  {isEncouraged ? 'Encouragé' : 'Encourager'}
                </button>
              )}
            </div>
          )}

          <a className="viewer-open" href={src} target="_blank" rel="noreferrer">
            <Icon name="open_in_new" size={18} /> Ouvrir l’original
          </a>
        </aside>
      </div>
    </div>,
    document.body,
  );
}
