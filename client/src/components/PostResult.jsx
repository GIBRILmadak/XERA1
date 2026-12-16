import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from './Icon';
import PostGrowth from './PostGrowth';
import { compact } from '../lib/format';
import { starterProgress } from '../lib/starterPath';
import { fetchStarterPosts, replyCount } from '../services/community';

/** Retour chiffré, visible seulement par l'auteur de la publication. */
export default function PostResult({ content }) {
  const [replies, setReplies] = useState(null);
  const [next, setNext] = useState(null);

  useEffect(() => {
    let alive = true;
    replyCount(content.id).then((value) => alive && setReplies(value));
    fetchStarterPosts(content.user_id)
      .then((posts) => alive && setNext(starterProgress(posts)))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [content.id, content.user_id]);

  const views = Number(content.views) || 0;
  const fires = Number(content.encouragements_count ?? content.encouragements) || 0;
  return (
    <section className="card post-result" aria-label="Le retour de la communauté">
      <span className="eyebrow">Le retour de la communauté</span>
      <div className="post-result-numbers">
        <span><strong>{compact(views)}</strong>{views > 1 ? 'vues' : 'vue'}</span>
        <span><strong>{compact(fires)}</strong>{fires > 1 ? 'encouragements' : 'encouragement'}</span>
        {replies !== null && <span><strong>{compact(replies)}</strong>{replies > 1 ? 'réponses' : 'réponse'}</span>}
      </div>
      {views === 0 && <p className="muted">Votre preuve vient d’arriver dans le fil. Revenez demain pour voir les premiers chiffres.</p>}
      {next && !next.step && <PostGrowth content={content} />}
      {next && !next.step && <Link to="/inviter" className="btn btn--ghost btn--block"><Icon name="group_add" /> Invitez un ami, gagnez une récompense</Link>}
      {next?.step && (
        <Link to={`/creer/preuve?etape=${next.step.number}`} className="btn btn--block">
          <Icon name="rocket_launch" /> {`Étape ${next.step.number} sur 3 : ${next.step.question}`}
        </Link>
      )}
    </section>
  );
}
