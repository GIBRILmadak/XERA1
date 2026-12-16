import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { TopBar } from '../components/Shell';
import ContentCard from '../components/ContentCard';
import Icon from '../components/Icon';
import { ReplyComposer } from '../components/Replies';
import { CardSkeleton, EmptyState } from '../components/ui';
import { fetchPostsToEncourage } from '../services/community';

const RANKS = ['Première preuve', 'Deuxième preuve', 'Troisième preuve'];
const IDEAS = ['Bienvenue parmi les bâtisseurs !', 'Bravo ! Quelle est la prochaine étape ?', 'Qu’est-ce qui a été le plus difficile ?'];

/** Premières preuves des nouveaux membres, celles sans réponse d'abord. */
export default function Encourage() {
  const [rows, setRows] = useState(null);
  const [answered, setAnswered] = useState(new Set());
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    fetchPostsToEncourage()
      .then((list) => alive && setRows(list))
      .catch(() => {
        if (!alive) return;
        setFailed(true);
        setRows([]);
      });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <>
      <TopBar back title="Nouveaux bâtisseurs" />
      <main className="main">
        <p className="muted encourage-intro">Une réponse dans les 24 heures donne envie de continuer. Posez une question, donnez un conseil ou dites simplement bienvenue.</p>
        {rows === null ? (
          <div className="stack"><CardSkeleton /><CardSkeleton /></div>
        ) : rows.length === 0 ? (
          <EmptyState
            art="empty"
            title={failed ? 'Liste indisponible' : 'Tout le monde a été accueilli'}
            text={failed ? 'Vérifiez votre connexion puis réessayez.' : 'Les prochaines premières preuves apparaîtront ici.'}
            action={<Link to="/" className="btn btn--primary">Retour à l’accueil</Link>}
          />
        ) : (
          <div className="stack">
            {rows.map((row, index) => (
              <div key={row.content_id} className="encourage-item">
                <span className="encourage-rank">
                  <Icon name="rocket_launch" size={15} /> {RANKS[row.post_rank - 1]}
                  {row.replies === 0 && !answered.has(row.content_id) && <em>Sans réponse</em>}
                </span>
                <ContentCard content={row.content} index={index} />
                {answered.has(row.content_id) ? (
                  <p className="encourage-done"><Icon name="check_circle" filled size={18} /> Merci, votre réponse est envoyée.</p>
                ) : (
                  <ReplyComposer content={row.content} ideas={IDEAS} onAdded={() => setAnswered((current) => new Set([...current, row.content_id]))} />
                )}
              </div>
            ))}
          </div>
        )}
      </main>
    </>
  );
}
