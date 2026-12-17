import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown, PanelRightClose, Smile } from 'lucide-react';
import Icon from '../Icon';
import { Avatar, Button, IconButton, Sheet } from '../ui';
import { useUi } from '../../contexts/UiContext';
import { displayName } from '../../lib/format';
import { loadChat, sendChat, subscribeChat } from '../../services/live';

const EMOJIS = ['👏', '🔥', '❤️', '😂', '😮', '🙌', '💪', '🚀', '💡', '✅', '👀', '🤔', '👋', '🙏', '💯', '🎉', '😅', '😍', '🥳', '😎', '🤝', '⭐', '🛠️', '📈'];
const MAX_MESSAGES = 200;

/** Une couleur stable par personne, comme sur Twitch. La clarté dépend du thème (CSS). */
function nameHue(id) {
  let hash = 0;
  for (const c of String(id || '')) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  return (hash * 47) % 360;
}

/** Ajoute un message reçu. Le nôtre remplace la version affichée en attendant l'envoi. */
function merge(list, message) {
  if (list.some((m) => m.id === message.id)) return list;
  const waiting = list.findIndex((m) => m.pending && m.user_id === message.user_id && m.message === message.message);
  if (waiting >= 0) return list.map((m, i) => (i === waiting ? { ...message, users: message.users || m.users } : m));
  return [...list.slice(1 - MAX_MESSAGES), message];
}

const Message = memo(function Message({ message, isHost, mentioned, onOpen, onRetry }) {
  const name = displayName(message.users || {});
  return (
    <div className={`lv-msg${mentioned ? ' is-mention' : ''}${message.pending ? ' is-pending' : ''}`}>
      {isHost && <span className="lv-host-tag">Hôte</span>}
      <button type="button" className="lv-msg-name" style={{ '--lv-hue': nameHue(message.user_id) }} onClick={() => onOpen(message)}>{name}</button>
      <span className="lv-msg-sep">: </span>
      <span className="lv-msg-text">{message.message}</span>
      {message.failed && (
        <button type="button" className="lv-msg-retry" onClick={() => onRetry(message)}>Non envoyé. Réessayer</button>
      )}
    </div>
  );
});

function LiveChat({ streamId, user, hostId, hostName, hosting, ended = false, onCollapse }) {
  const { toast } = useUi();
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [card, setCard] = useState(null);
  const [unseen, setUnseen] = useState(0);
  const [pinned, setPinned] = useState(true);
  const log = useRef();
  const input = useRef();
  const pinnedRef = useRef(true);
  const myName = user ? displayName(user) : '';

  useEffect(() => {
    let active = true;
    loadChat(streamId)
      .then((rows) => active && setMessages((live) => live.reduce(merge, rows)))
      .catch((error) => active && toast('error', 'Chat indisponible', error.message));
    const unsubscribe = subscribeChat(streamId, (m) => {
      if (!active) return;
      setMessages((list) => merge(list, m));
      if (!pinnedRef.current) setUnseen((n) => n + 1);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [streamId, toast]);

  const toBottom = useCallback(() => {
    pinnedRef.current = true;
    setPinned(true);
    setUnseen(0);
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, []);

  // Le chat suit les nouveaux messages, sauf si on est remonté pour relire.
  useLayoutEffect(() => {
    if (pinnedRef.current && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [messages]);
  useEffect(() => {
    if (!log.current || typeof ResizeObserver === 'undefined') return undefined;
    // Clavier ouvert, rotation, plein écran : le dernier message reste visible.
    const observer = new ResizeObserver(() => {
      if (pinnedRef.current && log.current) log.current.scrollTop = log.current.scrollHeight;
    });
    observer.observe(log.current);
    return () => observer.disconnect();
  }, []);

  function onScroll() {
    const el = log.current;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    if (atBottom === pinnedRef.current) return;
    pinnedRef.current = atBottom;
    setPinned(atBottom);
    if (atBottom) setUnseen(0);
  }

  const post = useCallback(async (body, replaces) => {
    const temp = { id: `local-${Date.now()}-${Math.random()}`, user_id: user.id, message: body, users: { name: user.name, avatar: user.avatar }, pending: true };
    setMessages((list) => [...list.filter((m) => m.id !== replaces).slice(1 - MAX_MESSAGES), temp]);
    toBottom();
    try {
      const row = await sendChat(streamId, user.id, body);
      setMessages((list) => {
        if (!row || list.some((m) => m.id === row.id)) return list.filter((m) => m.id !== temp.id);
        return list.map((m) => (m.id === temp.id ? { ...row, users: row.users || temp.users } : m));
      });
    } catch {
      setMessages((list) => list.map((m) => (m.id === temp.id ? { ...m, pending: false, failed: true } : m)));
    }
  }, [streamId, toBottom, user]);

  const retry = useCallback((message) => post(message.message, message.id), [post]);

  function send(e) {
    e.preventDefault();
    const body = text.trim();
    if (!user || ended || !body) return;
    setText('');
    setEmojiOpen(false);
    void post(body);
  }

  function insert(value) {
    setText((t) => `${t}${t && !t.endsWith(' ') ? ' ' : ''}${value} `.slice(0, 500));
  }

  const keepFocus = (e) => e.preventDefault();

  return (
    <>
      <header className="lv-chat-head">
        {onCollapse && (
          <button type="button" className="lv-chat-collapse" onClick={onCollapse} aria-label="Masquer le chat" title="Masquer le chat"><PanelRightClose size={18} /></button>
        )}
        <h2>Chat en direct</h2>
      </header>
      <div className="lv-chat-body">
        <div className="lv-chat-log" ref={log} onScroll={onScroll} role="log" aria-label="Messages du chat">
          <div className="lv-chat-fill" />
          <p className="lv-chat-welcome">{hosting ? 'Votre chat est ouvert. Dites bonjour à ceux qui arrivent.' : `Bienvenue dans le chat de ${hostName}.`}</p>
          {messages.map((m) => (
            <Message
              key={m.id}
              message={m}
              isHost={m.user_id === hostId}
              mentioned={Boolean(myName && m.user_id !== user.id && m.message?.toLowerCase().includes(`@${myName.toLowerCase()}`))}
              onOpen={setCard}
              onRetry={retry}
            />
          ))}
        </div>
        {!pinned && (
          <button type="button" className="lv-chat-jump" onClick={toBottom}>
            <ArrowDown size={15} />
            {unseen === 0 ? 'Revenir en bas' : unseen === 1 ? '1 nouveau message' : `${unseen > 99 ? '99+' : unseen} nouveaux messages`}
          </button>
        )}
      </div>
      {emojiOpen && (
        <div className="lv-emojis" role="group" aria-label="Émojis">
          {EMOJIS.map((emoji) => (
            <button key={emoji} type="button" onPointerDown={keepFocus} onMouseDown={keepFocus} onClick={() => insert(emoji)}>{emoji}</button>
          ))}
        </div>
      )}
      {ended ? (
        <p className="lv-chat-closed">Live terminé · chat fermé</p>
      ) : !user ? (
        <div className="lv-chat-form">
          <Link to={`/connexion?redirect=${encodeURIComponent(`/live/${streamId}`)}`} className="btn btn--primary btn--block">Se connecter pour discuter</Link>
        </div>
      ) : (
        <form className="lv-chat-form" onSubmit={send}>
          <div className="lv-chat-field">
            <input
              ref={input}
              placeholder="Écrire un message…"
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={500}
              enterKeyHint="send"
              autoComplete="off"
              aria-label="Message du chat"
            />
            <button type="button" className={emojiOpen ? 'is-on' : ''} aria-label="Émojis" aria-expanded={emojiOpen} onPointerDown={keepFocus} onMouseDown={keepFocus} onClick={() => setEmojiOpen((v) => !v)}><Smile size={20} /></button>
          </div>
          {/* Le champ garde le curseur : le clavier ne se ferme pas entre deux messages. */}
          <IconButton icon="send" label="Envoyer" type="submit" filled className="lv-send" aria-disabled={!text.trim()} onPointerDown={keepFocus} onMouseDown={keepFocus} />
        </form>
      )}

      <Sheet open={card !== null} onClose={() => setCard(null)} title={card ? displayName(card.users || {}) : ''}>
        {card && (
          <div className="stack">
            <div className="row" style={{ alignItems: 'flex-start' }}>
              <Avatar user={card.users || {}} size={52} />
              <p className="grow muted" style={{ overflowWrap: 'anywhere' }}>{card.message}</p>
            </div>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              {user && !ended && card.user_id !== user.id && (
                <Button
                  variant="primary"
                  icon="alternate_email"
                  onClick={() => {
                    insert(`@${displayName(card.users || {})}`);
                    setCard(null);
                    input.current?.focus();
                  }}
                >
                  Mentionner
                </Button>
              )}
              {/* Ouvrir un profil ferait quitter la page, donc couper la diffusion de l'hôte. */}
              {!hosting && <Link to={`/u/${card.user_id}`} className="btn"><Icon name="person" /> Voir le profil</Link>}
            </div>
          </div>
        )}
      </Sheet>
    </>
  );
}

export default memo(LiveChat);
