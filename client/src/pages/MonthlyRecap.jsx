import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { TopBar } from '../components/Shell';
import Icon from '../components/Icon';
import ShareImageSheet from '../components/ShareImageSheet';
import { Button, CardSkeleton, EmptyState } from '../components/ui';
import { useAuth } from '../contexts/AuthContext';
import { compact, displayName } from '../lib/format';
import { isMonthKey, markRecapSeen, monthKey } from '../lib/recap';
import { drawRecapStory } from '../lib/recapImage';
import { inviteUrl } from '../services/growth';
import { fetchRecap } from '../services/moments';

const monthName = (key) => {
  const [year, month] = key.split('-').map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString('fr-FR', { month: 'long' });
};

/** Bilan du mois : les chiffres du membre et une image à partager. */
export default function MonthlyRecap() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const asked = params.get('mois');
  const key = isMonthKey(asked) && asked <= monthKey() ? asked : monthKey(-1);
  const [recap, setRecap] = useState(undefined);
  const [sharing, setSharing] = useState(false);
  const name = monthName(key);
  const tabs = [...new Set([monthKey(), monthKey(-1), monthKey(-2), key])].sort().reverse();

  useEffect(() => {
    let alive = true;
    setRecap(undefined);
    fetchRecap(user.id, key).then((value) => alive && setRecap(value)).catch(() => alive && setRecap(null));
    if (key === monthKey(-1)) markRecapSeen(user.id, key);
    return () => {
      alive = false;
    };
  }, [user.id, key]);

  const numbers = recap && [
    [recap.proofs, recap.proofs > 1 ? 'preuves publiées' : 'preuve publiée'],
    [recap.days, recap.days > 1 ? 'jours actifs' : 'jour actif'],
    [recap.fires, recap.fires > 1 ? 'encouragements' : 'encouragement'],
    [recap.views, recap.views > 1 ? 'vues' : 'vue'],
  ].map(([value, label]) => [compact(value), label]);

  const draw = () => drawRecapStory({
    name: displayName(user),
    heading: `Mon mois de ${name}`,
    numbers,
    bestLabel: 'La preuve la plus encouragée',
    best: recap.best,
    link: 'xera1.xyz',
  });

  return (
    <>
      <TopBar back title="Bilan du mois" />
      <main className="main growth-page">
        <div className="chip-row" role="tablist" aria-label="Mois">
          {tabs.map((tab) => (
            <button key={tab} role="tab" aria-selected={tab === key} className={`chip recap-tab${tab === key ? ' is-active' : ''}`} onClick={() => setParams({ mois: tab }, { replace: true })}>{monthName(tab)}</button>
          ))}
        </div>
        {recap === undefined ? <CardSkeleton /> : recap === null ? (
          <EmptyState art="connection" title="Bilan indisponible" text="Vérifiez votre connexion puis réessayez." />
        ) : recap.proofs === 0 ? (
          <EmptyState art="proof" title="Rien de publié ce mois-là" text="Une photo et une phrase suffisent pour commencer le prochain bilan." action={<Link to="/creer/preuve" className="btn btn--primary">Publier une preuve</Link>} />
        ) : (
          <>
            <section className="card recap">
              <h1>{`Votre mois de ${name}`}</h1>
              <p className="recap-main"><strong>{numbers[0][0]}</strong><span>{numbers[0][1]}</span></p>
              <div className="recap-numbers">
                {numbers.slice(1).map(([value, label]) => <span key={label}><strong>{value}</strong>{label}</span>)}
                {recap.replies > 0 && <span><strong>{compact(recap.replies)}</strong>{recap.replies > 1 ? 'réponses' : 'réponse'}</span>}
              </div>
              <Button variant="primary" size="lg" block icon="ios_share" onClick={() => setSharing(true)}>Partager mon bilan</Button>
            </section>
            {recap.best?.id && (
              <Link to={`/share/${recap.best.id}`} className="starter-strip">
                {recap.best.media_url && recap.best.type !== 'video' ? <img className="strip-thumb" src={recap.best.media_url} alt="" /> : <span className="starter-strip-icon"><Icon name="local_fire_department" filled /></span>}
                <span className="grow"><strong>{recap.best.title}</strong><span>La preuve la plus encouragée</span></span>
                <Icon name="chevron_right" />
              </Link>
            )}
            {recap.obstacles > 0 && <p className="muted">{recap.obstacles > 1 ? `Vous avez aussi montré ${recap.obstacles} obstacles. C’est ce qui rend un parcours crédible.` : 'Vous avez aussi montré un obstacle. C’est ce qui rend un parcours crédible.'}</p>}
            <ShareImageSheet open={sharing} onClose={() => setSharing(false)} title="Mon bilan du mois" draw={draw} fileName={`xera1-bilan-${key}.jpg`} link={inviteUrl(user.id)} />
          </>
        )}
      </main>
    </>
  );
}
