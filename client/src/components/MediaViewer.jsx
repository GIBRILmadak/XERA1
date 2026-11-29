import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import Icon from './Icon';
import { compact } from '../lib/format';

/** Visionneuse plein écran avec la légende de la publication. */
export default function MediaViewer({ src, type = 'image', alt = '', title = '', caption = '', encouragements = null, onClose }) {
  useEffect(() => {
    if (!src) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [src, onClose]);
  if (!src) return null;
  return createPortal(
    <div className="viewer" role="dialog" aria-modal="true" aria-label={alt || 'Média'} onClick={onClose}>
      <button className="viewer-close" onClick={(event) => { event.stopPropagation(); onClose(); }} aria-label="Fermer">
        <Icon name="close" />
      </button>
      <div className="viewer-content" onClick={(event) => event.stopPropagation()}>
        <div className="viewer-media-stage">
          {type === 'video' ? (
            <video src={src} controls autoPlay playsInline />
          ) : (
            <img src={src} alt={alt} />
          )}
        </div>
        {(title || caption || encouragements !== null) && (
          <div className="viewer-details">
            {title && <strong className="viewer-title">{title}</strong>}
            {caption && <p className="viewer-caption">{caption}</p>}
            {encouragements !== null && (
              <div className="viewer-encouragements">
                <Icon name="local_fire_department" filled />
                <strong>{compact(encouragements)}</strong>
                <span>{encouragements === 1 ? 'encouragement' : 'encouragements'}</span>
              </div>
            )}
          </div>
        )}
        <a className="viewer-open" href={src} target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()}>
          <Icon name="open_in_new" size={18} /> Ouvrir l’original
        </a>
      </div>
    </div>,
    document.body,
  );
}
