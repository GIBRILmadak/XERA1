import { useEffect, useState } from 'react';
import { Sheet } from './ui';
import { fetchGiphyGifs } from '../services/giphy';

export default function GiphyPicker({ targetLabel, onClose, onSelect }) {
  const [query, setQuery] = useState('');
  const [gifs, setGifs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const term = query.trim();
    if (term.length === 1) {
      setGifs([]);
      setLoading(false);
      setError('Saisissez au moins deux caractères pour lancer la recherche.');
      return () => controller.abort();
    }

    setLoading(true);
    setGifs([]);
    setError('');
    const timer = setTimeout(() => {
      fetchGiphyGifs(term, { signal: controller.signal })
        .then(setGifs)
        .catch((fetchError) => {
          if (!controller.signal.aborted) {
            setGifs([]);
            setError(fetchError.message || 'Impossible de charger les GIF GIPHY.');
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, term ? 350 : 0);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  return (
    <Sheet open onClose={onClose} title={`Choisir un GIF pour ${targetLabel}`}>
      <div className="giphy-picker" aria-busy={loading}>
        <label className="field-label" htmlFor="giphy-search">Rechercher un GIF</label>
        <input
          id="giphy-search"
          className="input"
          type="search"
          value={query}
          maxLength={50}
          placeholder="Ex. développement, victoire…"
          onChange={(event) => setQuery(event.target.value)}
          autoFocus
        />
        <div className="giphy-attribution">
          <a href="https://giphy.com/" target="_blank" rel="noreferrer">Powered by <strong>GIPHY</strong></a>
        </div>
        {loading && <p className="giphy-status" role="status">Chargement des GIF…</p>}
        {!loading && error && <p className="giphy-status is-error" role="alert">{error}</p>}
        {!loading && !error && gifs.length === 0 && (
          <p className="giphy-status" role="status">{query.trim() ? 'Aucun GIF trouvé.' : 'Aucun GIF tendance disponible.'}</p>
        )}
        {gifs.length > 0 && (
          <div className="giphy-results" aria-label="Résultats GIPHY">
            {gifs.map((gif) => (
              <button
                key={gif.id}
                type="button"
                className="giphy-result"
                aria-label={`Choisir ${gif.title} pour ${targetLabel}`}
                onClick={() => onSelect(gif)}
              >
                <img src={gif.previewUrl} alt="" loading="lazy" decoding="async" />
              </button>
            ))}
          </div>
        )}
        <p className="giphy-disclosure">Les GIF sont fournis par GIPHY. La recherche est transmise à GIPHY.</p>
      </div>
    </Sheet>
  );
}
