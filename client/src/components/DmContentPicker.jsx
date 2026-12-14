import { useEffect, useState } from 'react';
import { Sheet } from './ui';
import { fetchGiphyGifs, fetchGiphyStickers } from '../services/giphy';

const EMOJIS = [
  '😀', '😃', '😄', '😁', '😆', '😅', '😂', '🤣', '😊', '🙂', '😉', '😍',
  '🥰', '😘', '😎', '🤔', '😮', '😢', '😭', '😡', '🥳', '🤩', '🙏', '👏',
  '👍', '👎', '👋', '🤝', '💪', '🫶', '❤️', '💜', '💙', '💚', '💛', '🧡',
  '✨', '🔥', '🎉', '🎊', '💯', '✅', '🚀', '🌱', '💡', '👀', '🙌', '🤗',
];

export default function DmContentPicker({ mode, onClose, onSelect }) {
  const [query, setQuery] = useState('');
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const stickerMode = mode === 'sticker';

  useEffect(() => {
    if (!['gif', 'sticker'].includes(mode)) return undefined;
    const controller = new AbortController();
    const term = query.trim();
    if (term.length === 1) {
      setItems([]);
      setLoading(false);
      setError('Saisis au moins deux caractères.');
      return () => controller.abort();
    }
    setLoading(true);
    setError('');
    const timer = window.setTimeout(() => {
      const search = stickerMode ? fetchGiphyStickers : fetchGiphyGifs;
      search(term, { signal: controller.signal })
        .then((results) => setItems(results.slice(0, 24)))
        .catch((fetchError) => {
          if (!controller.signal.aborted) {
            setItems([]);
            setError(fetchError.message || 'GIPHY est momentanément indisponible.');
          }
        })
        .finally(() => !controller.signal.aborted && setLoading(false));
    }, term ? 300 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [mode, query, stickerMode]);

  if (mode === 'emoji') {
    return (
      <Sheet open onClose={onClose} title="Émojis">
        <div className="dm-emoji-grid" role="group" aria-label="Choisir un émoji">
          {EMOJIS.map((emoji) => (
            <button key={emoji} type="button" className="dm-emoji-option" onClick={() => onSelect(emoji)} aria-label={`Insérer ${emoji}`}>
              {emoji}
            </button>
          ))}
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet open onClose={onClose} title={stickerMode ? 'Stickers' : 'GIF GIPHY'}>
      <div className="dm-content-picker" aria-busy={loading}>
        <label className="field-label" htmlFor="dm-giphy-search">{stickerMode ? 'Rechercher un sticker' : 'Rechercher un GIF'}</label>
        <input id="dm-giphy-search" className="input" type="search" value={query} maxLength={50} placeholder="Ex. victoire, fusée…" onChange={(event) => setQuery(event.target.value)} autoFocus />
        <div className="giphy-attribution"><a href="https://giphy.com/" target="_blank" rel="noreferrer">Powered by <strong>GIPHY</strong></a></div>
        {loading && <p className="giphy-status" role="status">Chargement…</p>}
        {!loading && error && <p className="giphy-status is-error" role="alert">{error}</p>}
        {!loading && !error && items.length === 0 && <p className="giphy-status" role="status">{query ? 'Aucun résultat.' : 'Aucun contenu tendance disponible.'}</p>}
        {items.length > 0 && (
          <div className={`dm-content-grid${stickerMode ? ' is-stickers' : ''}`}>
            {items.map((item) => (
              <button key={item.id} type="button" className="dm-content-option" onClick={() => onSelect(item)} aria-label={`Envoyer ${item.title}`}>
                <img src={item.previewUrl} alt="" loading="lazy" decoding="async" />
              </button>
            ))}
          </div>
        )}
      </div>
    </Sheet>
  );
}
