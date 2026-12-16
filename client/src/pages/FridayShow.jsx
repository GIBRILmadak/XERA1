import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { TopBar } from '../components/Shell';
import ContentCard from '../components/ContentCard';
import Icon from '../components/Icon';
import { CardSkeleton, EmptyState } from '../components/ui';
import { isShowTime } from '../lib/recap';
import { fetchWeekHighlights } from '../services/moments';

/** « Vendredi, je montre » : publier son avancée de la semaine et voir celles qui ont marqué. */
export default function FridayShow() {
  const [live] = useState(() => isShowTime());
  const [offset, setOffset] = useState(live ? 0 : -1);
  const [posts, setPosts] = useState(undefined);

  useEffect(() => {
    let alive = true;
    setPosts(undefined);
    fetchWeekHighlights(offset).then((rows) => alive && setPosts(rows)).catch(() => alive && setPosts(null));
    return () => {
      alive = false;
    };
  }, [offset]);

  return (
    <>
      <TopBar back title="Vendredi, je montre" />
      <main className="main growth-page">
        <section className="card growth-hero">
          <h1>{live ? 'Qu’avez-vous fait avancer cette semaine ?' : 'Rendez-vous vendredi'}</h1>
          <p>{live ? 'Du vendredi au dimanche, chacun montre une avancée. Même petite, elle compte.' : 'Chaque vendredi, la communauté montre son avancée de la semaine. Préparez la vôtre.'}</p>
          <Link to="/creer/preuve" className={`btn btn--block${live ? ' btn--primary btn--lg' : ''}`}><Icon name="add_photo_alternate" /> Montrer mon avancée</Link>
        </section>
        <div className="chip-row" role="tablist" aria-label="Semaine">
          <button role="tab" aria-selected={offset === 0} className={`chip${offset === 0 ? ' is-active' : ''}`} onClick={() => setOffset(0)}>Cette semaine</button>
          <button role="tab" aria-selected={offset === -1} className={`chip${offset === -1 ? ' is-active' : ''}`} onClick={() => setOffset(-1)}>Semaine dernière</button>
        </div>
        {posts === undefined ? <CardSkeleton /> : posts === null ? (
          <EmptyState art="connection" title="Avancées indisponibles" text="Vérifiez votre connexion ou réessayez plus tard." />
        ) : posts.length === 0 ? (
          <EmptyState art="proof" title="Rien pour l’instant" text="La première avancée publiée ouvrira la liste." />
        ) : (
          <>
            <p className="muted squad-rule">Les avancées qui ont reçu le plus d’encouragements et de réponses. Une seule par membre, et un abonnement n’y change rien.</p>
            {posts.map((content, index) => <ContentCard key={content.id} content={content} index={index} />)}
          </>
        )}
      </main>
    </>
  );
}
