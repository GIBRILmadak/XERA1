import { useEffect, useId, useRef, useState } from 'react';
import { Avatar } from './ui';
import Icon from './Icon';
import { searchMentionTargets } from '../services/data';

const MENTION_TRIGGER = /(?:^|[\s([{,;:])@([\p{L}\p{N}._-]*)$/u;

/** Champ de publication avec recherche de comptes et de Pages Pro après @. */
export default function MentionField({
  as: Tag = 'textarea',
  value = '',
  onChange,
  onMentionsChange,
  userId,
  initialMentions = [],
  className = 'textarea',
  ...inputProps
}) {
  const inputRef = useRef(null);
  const callbackRef = useRef(onMentionsChange);
  const requestRef = useRef(0);
  const listId = useId();
  const [trigger, setTrigger] = useState(null);
  const [targets, setTargets] = useState([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [mentions, setMentions] = useState(initialMentions);

  callbackRef.current = onMentionsChange;

  useEffect(() => {
    setMentions((current) => {
      const next = current.filter((mention) => String(value).includes(mention.token));
      if (next.length !== current.length) callbackRef.current?.(next);
      return next.length === current.length ? current : next;
    });
  }, [value]);

  useEffect(() => {
    const requestId = ++requestRef.current;
    if (!trigger) {
      setTargets([]);
      setLoading(false);
      return undefined;
    }

    setLoading(true);
    const timer = setTimeout(() => {
      searchMentionTargets(trigger.query, userId)
        .then((results) => {
          if (requestRef.current !== requestId) return;
          setTargets(results);
          setActiveIndex(0);
        })
        .catch(() => {
          if (requestRef.current === requestId) setTargets([]);
        })
        .finally(() => {
          if (requestRef.current === requestId) setLoading(false);
        });
    }, 160);

    return () => clearTimeout(timer);
  }, [trigger, userId]);

  function updateTrigger(text, caret) {
    const beforeCaret = text.slice(0, caret);
    const match = MENTION_TRIGGER.exec(beforeCaret);
    if (!match) {
      setTrigger(null);
      return;
    }
    const atIndex = match.index + match[0].lastIndexOf('@');
    setTrigger({ start: atIndex, end: caret, query: match[1] });
  }

  function handleChange(event) {
    const nextValue = event.target.value;
    onChange?.(nextValue);
    const nextMentions = mentions.filter((mention) => nextValue.includes(mention.token));
    if (nextMentions.length !== mentions.length) {
      setMentions(nextMentions);
      onMentionsChange?.(nextMentions);
    }
    updateTrigger(nextValue, event.target.selectionStart ?? nextValue.length);
  }

  function choose(target) {
    if (!trigger) return;
    const token = `@${target.name}`;
    const insertion = `${token} `;
    const nextValue = `${value.slice(0, trigger.start)}${insertion}${value.slice(trigger.end)}`;
    const nextMentions = [
      ...mentions.filter((mention) => nextValue.includes(mention.token)),
      {
        type: target.type,
        id: target.id,
        label: target.name,
        token,
        slug: target.slug || null,
      },
    ];

    onChange?.(nextValue);
    setMentions(nextMentions);
    onMentionsChange?.(nextMentions);
    setTrigger(null);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      const caret = trigger.start + insertion.length;
      inputRef.current?.setSelectionRange(caret, caret);
    });
  }

  function handleKeyDown(event) {
    if (trigger && targets.length) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActiveIndex((index) => (index + 1) % targets.length);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActiveIndex((index) => (index - 1 + targets.length) % targets.length);
      } else if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        choose(targets[activeIndex] || targets[0]);
      }
    }
    if (event.key === 'Escape' && trigger) {
      event.preventDefault();
      setTrigger(null);
    }
    inputProps.onKeyDown?.(event);
  }

  return (
    <div className="mention-field">
      <Tag
        {...inputProps}
        ref={inputRef}
        className={className}
        value={value}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        onKeyUp={(event) => updateTrigger(event.currentTarget.value, event.currentTarget.selectionStart ?? 0)}
        onClick={(event) => updateTrigger(event.currentTarget.value, event.currentTarget.selectionStart ?? 0)}
        onSelect={(event) => updateTrigger(event.currentTarget.value, event.currentTarget.selectionStart ?? 0)}
        aria-autocomplete="list"
        aria-expanded={Boolean(trigger)}
        aria-controls={trigger ? listId : undefined}
        aria-activedescendant={trigger && targets.length ? `${listId}-${activeIndex}` : undefined}
      />
      <small className="mention-hint">Les #hashtags sont reconnus automatiquement. Pour un lien de profil, tapez @ puis choisissez le compte ou la Page Pro dans les suggestions.</small>
      {trigger && (
        <div className="mention-suggestions" id={listId} role="listbox" aria-label="Comptes à mentionner" aria-busy={loading}>
          {loading ? (
            <div className="mention-empty"><span className="spinner" /> Recherche des comptes…</div>
          ) : targets.length ? (
            targets.map((target, index) => (
              <button
                key={`${target.type}:${target.id}`}
                id={`${listId}-${index}`}
                type="button"
                role="option"
                aria-selected={index === activeIndex}
                className={`mention-option${index === activeIndex ? ' is-active' : ''}`}
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => choose(target)}
              >
                <Avatar user={{ name: target.name, avatar: target.avatar }} size={36} />
                <span className="mention-option-copy">
                  <strong>{target.name}</strong>
                  <small>{target.type === 'page' ? 'Page professionnelle' : target.detail || 'Compte XERA1'}</small>
                </span>
                <Icon name={target.type === 'page' ? 'apartment' : 'person'} size={16} />
              </button>
            ))
          ) : (
            <div className="mention-empty">Aucun compte trouvé.</div>
          )}
        </div>
      )}
    </div>
  );
}
