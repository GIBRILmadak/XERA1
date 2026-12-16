import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import HomeMoment from './HomeMoment';
import Icon from './Icon';
import { RewardStrip } from './Rewards';
import { STARTER_GOAL, starterProgress } from '../lib/starterPath';
import { readDraft } from '../lib/proofDraft';
import { fetchNewcomerRows, fetchStarterPosts } from '../services/community';

export function StarterBar({ done }) {
  return (
    <div className="starter-bar" role="img" aria-label={`${done} sur 3`}>
      {Array.from({ length: STARTER_GOAL }, (_, index) => (
        <span key={index} className={index < done ? 'is-done' : index === done ? 'is-next' : ''} />
      ))}
    </div>
  );
}

function Strip({ to, icon, title, text }) {
  return (
    <Link to={to} className="starter-strip">
      <span className="starter-strip-icon"><Icon name={icon} filled /></span>
      <span className="grow"><strong>{title}</strong><span>{text}</span></span>
      <Icon name="chevron_right" />
    </Link>
  );
}

/**
 * En tête du fil : les trois premières preuves pour qui débute, puis l'invitation
 * à encourager les nouveaux pour qui a terminé ce parcours.
 */
export default function StarterPath({ user }) {
  const [posts, setPosts] = useState(null);
  const [waiting, setWaiting] = useState(0);
  const [draft] = useState(() => readDraft(user.id));

  useEffect(() => {
    let alive = true;
    (async () => {
      const list = await fetchStarterPosts(user.id);
      if (!alive) return;
      setPosts(list);
      if (list.length < STARTER_GOAL) return;
      const rows = await fetchNewcomerRows();
      if (alive) setWaiting(rows.filter((row) => row.replies === 0).length);
    })().catch(() => {});
    return () => {
      alive = false;
    };
  }, [user.id]);

  if (!posts) return null;
  const { done, step, readyInDays } = starterProgress(posts);

  if (!step) {
    return (
      <>
        {draft && <Strip to="/creer/preuve" icon="edit_note" title="Un brouillon vous attend" text="Reprenez votre preuve là où vous l’avez laissée." />}
        <HomeMoment userId={user.id} />
        <RewardStrip userId={user.id} />
        {waiting > 0 && (
          <Strip
            to="/encourager"
            icon="waving_hand"
            title="Nouveaux bâtisseurs à encourager"
            text={waiting > 1 ? `${waiting} premières preuves attendent une réponse.` : 'Une première preuve attend une réponse.'}
          />
        )}
      </>
    );
  }

  const ready = readyInDays === 0;
  return (
    <section className="card starter-card" aria-labelledby="starter-title">
      <div className="starter-head">
        <span id="starter-title" className="eyebrow">Mes 3 premières preuves</span>
        <strong>{done}/3</strong>
      </div>
      <StarterBar done={done} />
      <h2>{step.question}</h2>
      <p>{ready ? step.hint : readyInDays > 1 ? `Conseillé dans ${readyInDays} jours, ou dès que vous avez du nouveau.` : 'Conseillé demain, ou dès que vous avez du nouveau.'}</p>
      <Link to={`/creer/preuve?etape=${step.number}`} className={`btn btn--block${ready ? ' btn--primary' : ''}`}>
        <Icon name={draft ? 'edit_note' : 'add_photo_alternate'} /> {draft ? 'Reprendre mon brouillon' : 'Répondre avec une preuve'}
      </Link>
    </section>
  );
}
