import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from './Icon';
import LinkifiedText from './LinkifiedText';
import { Avatar, IconButton, Sheet, UserName } from './ui';
import { timeAgo } from '../lib/format';
import { translateMessage } from '../lib/i18n';
import { SUPER_ADMIN_ID } from '../services/badges';
import { addReply, deleteReply, fetchReplies } from '../services/community';
import { REPORT_REASONS, reportContent } from '../services/feed';
import { useAuth } from '../contexts/AuthContext';
import { useUi } from '../contexts/UiContext';

/** Champ de réponse. `ideas` : débuts de phrases proposés à qui ne sait pas quoi écrire. */
export function ReplyComposer({ content, onAdded, autoFocus = false, ideas }) {
  const { user } = useAuth();
  const { toast } = useUi();
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const field = useRef();

  useEffect(() => {
    if (autoFocus) field.current?.focus();
  }, [autoFocus]);

  if (!user) {
    return (
      <Link className="btn btn--block" to={`/connexion?redirect=${encodeURIComponent(`/share/${content.id}`)}`}>
        <Icon name="chat_bubble" /> Connectez-vous pour répondre
      </Link>
    );
  }

  async function submit(event) {
    event.preventDefault();
    if (!body.trim() || busy) return;
    setBusy(true);
    try {
      const reply = await addReply(user, content, body);
      setBody('');
      onAdded?.(reply);
    } catch (error) {
      toast('error', 'Réponse non envoyée', translateMessage(error?.message) || 'Réessayez dans un instant.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="reply-form" onSubmit={submit}>
      {ideas && !body && (
        <div className="idea-row">
          {ideas.map((idea) => (
            <button
              key={idea}
              type="button"
              className="idea-chip"
              onClick={() => {
                setBody(`${idea} `);
                field.current?.focus();
              }}
            >
              {idea}
            </button>
          ))}
        </div>
      )}
      <div className="reply-form-line">
        <Avatar user={user} size={34} />
        <textarea
          ref={field}
          className="textarea"
          rows={1}
          value={body}
          maxLength={1000}
          onChange={(event) => setBody(event.target.value)}
          placeholder={content.metadata?.question ? 'Donnez votre avis…' : 'Écrivez une réponse…'}
          aria-label="Votre réponse"
        />
        <button className="icon-btn reply-send" disabled={!body.trim() || busy} aria-label="Envoyer la réponse">
          {busy ? <span className="spinner" /> : <Icon name="send" filled />}
        </button>
      </div>
    </form>
  );
}

/** Réponses d'une publication. */
export default function Replies({ content, autoFocus }) {
  const { user } = useAuth();
  const { toast } = useUi();
  const [replies, setReplies] = useState(undefined);
  const [failed, setFailed] = useState(false);
  const [reporting, setReporting] = useState(null);

  useEffect(() => {
    let alive = true;
    setFailed(false);
    fetchReplies(content.id)
      .then((list) => alive && setReplies(list))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [content.id]);

  if (replies === null) return null; // pas encore disponible sur ce serveur

  const canRemove = (reply) => [reply.user_id, content.user_id, SUPER_ADMIN_ID].includes(user?.id);

  async function remove(reply) {
    if (!window.confirm('Supprimer cette réponse ?')) return;
    try {
      await deleteReply(reply);
      setReplies((list) => list.filter((item) => item.id !== reply.id));
    } catch {
      toast('error', 'Suppression impossible', 'Réessayez dans un instant.');
    }
  }

  async function report(reason) {
    const reply = reporting;
    setReporting(null);
    try {
      await reportContent({ userId: user.id, content: { ...content, user_id: reply.user_id }, reason, note: `[réponse ${reply.id}] ${reply.body}` });
      toast('success', 'Signalement envoyé', 'L’équipe XERA1 va examiner cette réponse.');
    } catch (error) {
      toast('error', 'Signalement impossible', error.message);
    }
  }

  return (
    <section id="repondre" className="card replies" aria-labelledby="replies-title">
      <h2 id="replies-title">Réponses {replies?.length > 0 && <span className="muted">· {replies.length}</span>}</h2>
      {failed ? (
        <p className="muted">Les réponses ne se chargent pas. Vérifiez votre connexion.</p>
      ) : replies === undefined ? (
        <span className="spinner" />
      ) : replies.length === 0 ? (
        <p className="muted">{content.user_id === user?.id ? 'Pas encore de réponse. Envoyez le lien de votre preuve à vos proches pour lancer la discussion.' : 'Soyez la première personne à répondre.'}</p>
      ) : (
        <ul className="reply-list">
          {replies.map((reply) => (
            <li key={reply.id} className="reply">
              <Link to={`/u/${reply.user_id}`} aria-hidden="true" tabIndex={-1}><Avatar user={reply.user} size={34} /></Link>
              <div className="reply-body">
                <div className="reply-head">
                  <Link to={`/u/${reply.user_id}`}><UserName user={reply.user} /></Link>
                  {reply.user_id === content.user_id && <span className="reply-author-tag">Auteur</span>}
                  <span className="muted">{timeAgo(reply.created_at)}</span>
                </div>
                <p><LinkifiedText>{reply.body}</LinkifiedText></p>
              </div>
              {canRemove(reply) ? (
                <IconButton icon="delete" label="Supprimer la réponse" onClick={() => remove(reply)} />
              ) : user && (
                <IconButton icon="flag" label="Signaler la réponse" onClick={() => setReporting(reply)} />
              )}
            </li>
          ))}
        </ul>
      )}
      <ReplyComposer content={content} autoFocus={autoFocus} onAdded={(reply) => setReplies((list) => [...(list || []), reply])} />
      <Sheet open={Boolean(reporting)} onClose={() => setReporting(null)} title="Signaler la réponse">
        <div className="list">
          {REPORT_REASONS.map(([key, label]) => (
            <button key={key} className="list-item" onClick={() => report(key)}><Icon name="flag" /> <span className="grow">{label}</span></button>
          ))}
        </div>
      </Sheet>
    </section>
  );
}
