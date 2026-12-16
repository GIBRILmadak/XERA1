import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { TopBar } from '../components/Shell';
import { announceProof } from '../services/rewards';
import Icon from '../components/Icon';
import MentionField from '../components/MentionField';
import MediaPicker from '../components/MediaPicker';
import { StarterBar } from '../components/StarterPath';
import { Button } from '../components/ui';
import { useAuth } from '../contexts/AuthContext';
import { useUi } from '../contexts/UiContext';
import { STATE_META } from '../lib/format';
import { findHashtags } from '../lib/hashtags';
import { clearDraft, readDraft, saveDraft } from '../lib/proofDraft';
import { sentenceStarters, starterProgress, STARTER_GOAL } from '../lib/starterPath';
import { fetchStarterPosts } from '../services/community';
import { createProof, fetchUserArcs, nextDayNumber } from '../services/data';
import { syncQueue } from '../services/fata';

const QUESTION_MAX = 140;

export default function CreateProof() {
  const { user } = useAuth();
  const { toast } = useUi();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const wantedArc = params.get('arc') || '';
  const [draft] = useState(() => readDraft(user.id));
  const [restored, setRestored] = useState(Boolean(draft));
  const [formKey, setFormKey] = useState(0);
  const [arcs, setArcs] = useState([]);
  const [arcId, setArcId] = useState(wantedArc || draft?.arcId || '');
  const [state, setState] = useState(STATE_META[draft?.state] ? draft.state : 'success');
  const [title, setTitle] = useState(draft?.title || '');
  const [withTitle, setWithTitle] = useState(Boolean(draft?.title));
  const [description, setDescription] = useState(draft?.description || '');
  const [mentions, setMentions] = useState(draft?.mentions || []);
  const [question, setQuestion] = useState(draft?.question || '');
  const [withQuestion, setWithQuestion] = useState(Boolean(draft?.question));
  const [media, setMedia] = useState(draft?.media || null);
  const [starter, setStarter] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sent = useRef(false);

  useEffect(() => {
    let active = true;
    fetchUserArcs(user.id)
      .then((list) => {
        if (!active) return;
        const open = list.filter((a) => a.status !== 'completed' && a.status !== 'abandoned' && !a.page_id);
        setArcs(open);
        // Le projet en cours est proposé, sauf si un lien ou un brouillon en décide autrement.
        setArcId((current) => (open.some((arc) => arc.id === current) ? current : !wantedArc && !draft && open[0] ? open[0].id : ''));
      })
      .catch((err) => {
        if (active) setError(err.message || 'Impossible de charger vos projets.');
      });
    fetchStarterPosts(user.id)
      .then((posts) => active && setStarter(starterProgress(posts)))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user.id, wantedArc, draft]);

  // Rien n'est perdu : le brouillon suit chaque modification, jusqu'à l'envoi.
  useEffect(() => {
    if (!sent.current) saveDraft(user.id, { arcId, state, title, description, mentions, question, media });
  }, [user.id, arcId, state, title, description, mentions, question, media]);

  function startOver() {
    clearDraft(user.id);
    setTitle('');
    setWithTitle(false);
    setDescription('');
    setMentions([]);
    setQuestion('');
    setWithQuestion(false);
    setMedia(null);
    setRestored(false);
    setFormKey((value) => value + 1);
  }

  async function submit(e) {
    e.preventDefault();
    setError('');
    const ownTitle = withTitle ? title.trim() : '';
    if (!description.trim() && !ownTitle) return setError('Écrivez au moins une phrase sur votre avancée.');
    if (findHashtags(ownTitle).length) return setError('Les hashtags doivent être placés dans le texte, pas dans le titre.');
    setBusy(true);
    try {
      const day = arcId ? await nextDayNumber(arcId) : null;
      const created = await createProof(user.id, {
        arc_id: arcId || null,
        day_number: day,
        state,
        title: ownTitle,
        description,
        mentions,
        media_url: media?.url,
        media_type: media?.type,
        metadata: {
          ...(media?.c2pa ? { c2pa: media.c2pa, is_ai: media.c2pa.isAI } : {}),
          ...(media?.posterUrl ? { poster_url: media.posterUrl } : {}),
          ...(withQuestion && question.trim() ? { question: question.trim() } : {}),
        },
      });
      sent.current = true;
      clearDraft(user.id);
      announceProof();
      // La tâche d'envoi Fata est créée par la base dans la même transaction ;
      // on demande seulement une livraison immédiate (la file réessaie sinon).
      syncQueue().catch(() => {});
      const done = starter ? starter.done + 1 : STARTER_GOAL + 1;
      if (done === STARTER_GOAL) {
        navigate('/mes-debuts', { replace: true });
        return;
      }
      if (done < STARTER_GOAL) toast('success', `Preuve publiée : ${done} sur 3`, 'La suite vous attend dans le fil.');
      else toast('success', 'Preuve publiée', 'Elle apparaît dans le fil et sur votre parcours.');
      navigate(arcId ? `/arc/${arcId}` : `/share/${created.id}`, { replace: true });
    } catch (err) {
      setError(err.message || 'Publication impossible.');
    } finally {
      setBusy(false);
    }
  }

  const step = starter?.step;

  return (
    <>
      <TopBar back title="Nouvelle preuve" />
      <main className="main">
        <form className="stack" onSubmit={submit}>
          {step && (
            <section className="starter-intro">
              <div className="starter-head"><span className="eyebrow">Mes 3 premières preuves</span><strong>{step.number}/3</strong></div>
              <StarterBar done={starter.done} />
              <h2>{step.question}</h2>
              <p>{step.hint}</p>
            </section>
          )}
          {restored && (
            <div className="form-note draft-note">
              <Icon name="edit_note" />
              <span className="grow">Votre brouillon est de retour.</span>
              <button type="button" onClick={startOver}>Repartir de zéro</button>
            </div>
          )}

          <div className="state-picker" role="radiogroup" aria-label="Où en êtes-vous ?">
            {Object.entries(STATE_META).map(([key, meta]) => (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={state === key}
                data-tone={meta.tone}
                className={state === key ? 'is-active' : ''}
                onClick={() => setState(key)}
              >
                <Icon name={meta.icon} filled={state === key} />
                {meta.label}
              </button>
            ))}
          </div>

          <div className="field">
            <label htmlFor="p-desc">Votre avancée en une phrase</label>
            {!description && (
              <div className="idea-row" aria-label="Idées pour commencer">
                {sentenceStarters(state, user.profile_preferences?.domain).map((idea) => (
                  <button
                    key={idea}
                    type="button"
                    className="idea-chip"
                    onClick={() => {
                      setDescription(`${idea} `);
                      document.getElementById('p-desc')?.focus();
                    }}
                  >
                    {idea}
                  </button>
                ))}
              </div>
            )}
            <MentionField key={formKey} id="p-desc" className="textarea" placeholder={step?.placeholder || 'Racontez l’avancée, l’obstacle ou la pause, avec des détails concrets.'} value={description} onChange={setDescription} onMentionsChange={setMentions} initialMentions={mentions} userId={user.id} maxLength={3000} />
          </div>

          <div className="field">
            <MediaPicker value={media} onChange={setMedia} />
            <span className="hint">Avec une photo ou une vidéo, votre preuve compte aussi pour le challenge Fata.</span>
          </div>

          {arcs.length > 0 && (
            <div className="field">
              <label htmlFor="p-arc">Projet (facultatif)</label>
              <select id="p-arc" className="select" value={arcId} onChange={(e) => setArcId(e.target.value)}>
                <option value="">Sans projet</option>
                {arcs.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title}{a._collabRole === 'collaborator' ? ' · collaboration' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          {withTitle && (
            <div className="field">
              <label htmlFor="p-title">Titre (facultatif)</label>
              <input id="p-title" className="input" placeholder="Ex. La synchronisation tient enfin" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />
            </div>
          )}
          {withQuestion && (
            <div className="field">
              <label htmlFor="p-question">Votre question à la communauté</label>
              <input id="p-question" className="input" placeholder="Ex. Quelle couleur vous attire le plus ?" value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={QUESTION_MAX} />
              <span className="hint">Une question précise reçoit plus de réponses que « Vous en pensez quoi ? ».</span>
            </div>
          )}
          {(!withQuestion || !withTitle || arcs.length === 0) && (
            <div className="proof-extras">
              {!withQuestion && <button type="button" onClick={() => setWithQuestion(true)}><Icon name="forum" size={18} /> Demander un avis</button>}
              {!withTitle && <button type="button" onClick={() => setWithTitle(true)}><Icon name="edit" size={18} /> Ajouter un titre</button>}
              {arcs.length === 0 && <Link to="/creer/arc"><Icon name="flag" size={18} /> Lancer un projet</Link>}
            </div>
          )}

          {error && (
            <div className="form-error">
              <Icon name="error" />
              <span>{error}</span>
            </div>
          )}
          <div className="sticky-actions">
            <Button variant="primary" size="lg" block icon="send" loading={busy}>
              Publier
            </Button>
          </div>
        </form>
      </main>
    </>
  );
}
