import { useEffect, useId, useState } from 'react';
import Icon from './Icon';
import { apiFetch } from '../services/api';

const MIN_QUERY_LENGTH = 3;

function formatLocation(value) {
  return [value.city, value.province, value.country].filter(Boolean).join(', ');
}

export default function LocationSearch({ value, onSelect, onClear, onPendingChange, disabled = false }) {
  const [query, setQuery] = useState(() => formatLocation(value));
  const [pending, setPending] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [results, setResults] = useState([]);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [focused, setFocused] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const inputId = useId();
  const listId = useId();
  const selectedLabel = formatLocation(value);
  const showResults = focused && pending && query.trim().length >= MIN_QUERY_LENGTH;

  useEffect(() => {
    setQuery(selectedLabel);
    setPending(false);
    onPendingChange(false);
    setResults([]);
    setError('');
  }, [onPendingChange, selectedLabel]);

  useEffect(() => {
    if (!pending || query.trim().length < MIN_QUERY_LENGTH) {
      setResults([]);
      setLoading(false);
      setError('');
      return undefined;
    }

    let active = true;
    setLoading(true);
    setResults([]);
    setError('');
    const timer = setTimeout(async () => {
      try {
        const response = await apiFetch('/api/app/location/search', {
          method: 'POST',
          body: { query: query.trim() },
        });
        if (!Array.isArray(response.data)) throw new Error('Réponse invalide du service de recherche de lieux.');
        if (active) setResults(response.data);
      } catch (searchError) {
        if (active) {
          setResults([]);
          setError(searchError.message || 'Recherche de lieux indisponible.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }, 400);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [attempt, pending, query]);

  function updatePending(value) {
    setPending(value);
    onPendingChange(value);
  }

  function chooseLocation(result) {
    onSelect(result);
    setQuery(result.label);
    updatePending(false);
    setResults([]);
    setActiveIndex(-1);
    setError('');
  }

  function cancelSearch() {
    setQuery(selectedLabel);
    updatePending(false);
    setResults([]);
    setActiveIndex(-1);
    setError('');
  }

  function clearLocation() {
    onClear();
    setQuery('');
    updatePending(false);
    setResults([]);
    setActiveIndex(-1);
    setError('');
  }

  function handleKeyDown(event) {
    if (event.key === 'ArrowDown' && results.length) {
      event.preventDefault();
      setActiveIndex((index) => (index + 1) % results.length);
    } else if (event.key === 'ArrowUp' && results.length) {
      event.preventDefault();
      setActiveIndex((index) => (index <= 0 ? results.length - 1 : index - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (results[activeIndex]) chooseLocation(results[activeIndex]);
    } else if (event.key === 'Escape') {
      cancelSearch();
    }
  }

  return (
    <div className="ps-location-picker">
      <label className="field-label" htmlFor={inputId}>Rechercher une ville, une région ou un pays</label>
      <div className="ps-location-input-wrap">
        <Icon name="search" size={19} />
        <input
          id={inputId}
          className="input"
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={showResults}
          aria-controls={listId}
          aria-activedescendant={activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined}
          autoComplete="off"
          maxLength={120}
          disabled={disabled}
          placeholder="Ex. Goma, Nord-Kivu…"
          value={query}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={handleKeyDown}
          onChange={(event) => {
            const nextQuery = event.target.value;
            setQuery(nextQuery);
            updatePending(nextQuery.trim() !== selectedLabel);
            setActiveIndex(-1);
            setError('');
          }}
        />
        {pending && (
          <button type="button" className="ps-location-clear" aria-label="Annuler la recherche" disabled={disabled} onClick={cancelSearch}>
            <Icon name="close" size={18} />
          </button>
        )}
      </div>
      {showResults && (
        <div className="ps-location-results" id={listId} role="listbox" aria-label="Suggestions de lieux">
          {loading && <div className="ps-location-message" role="status">Recherche des lieux…</div>}
          {!loading && error && (
            <div className="ps-location-message is-error" role="alert">
              <span>{error}</span>
              <button type="button" className="ps-location-retry" onClick={() => setAttempt((current) => current + 1)}>Réessayer</button>
            </div>
          )}
          {!loading && !error && results.length === 0 && (
            <div className="ps-location-message" role="status">Aucun lieu trouvé. Essayez un autre nom.</div>
          )}
          {!loading && results.map((result, index) => (
            <button
              type="button"
              role="option"
              aria-selected={index === activeIndex}
              id={`${listId}-${index}`}
              className={`ps-location-option${index === activeIndex ? ' is-active' : ''}`}
              key={result.id}
              disabled={disabled}
              onPointerDown={(event) => event.preventDefault()}
              onClick={() => chooseLocation(result)}
            >
              <Icon name="location_on" size={19} />
              <span className="ps-location-option-copy">
                <strong>{result.title}</strong>
                <span>{[result.city, result.province, result.country].filter(Boolean).join(', ')}</span>
              </span>
            </button>
          ))}
        </div>
      )}
      {value.city || value.province || value.country ? (
        <button type="button" className="ps-location-remove" disabled={disabled} onClick={clearLocation}>
          <Icon name="delete" size={16} />
          Effacer la zone sélectionnée
        </button>
      ) : null}
      {pending && <p className="hint ps-location-hint">Choisissez une suggestion pour confirmer la zone.</p>}
    </div>
  );
}
