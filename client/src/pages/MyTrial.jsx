import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { TopBar } from '../components/Shell';
import Icon from '../components/Icon';
import { CardSkeleton, EmptyState } from '../components/ui';
import { useAuth } from '../contexts/AuthContext';
import { compact } from '../lib/format';
import { fetchTrial } from '../services/value';

const shortDate = (value) => new Date(value).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
const planName = (plan) => plan.charAt(0).toUpperCase() + plan.slice(1);

/** Ce que les jours offerts ont vraiment donné, même quand c'est peu. */
export default function MyTrial() {
  const { user } = useAuth();
  const [trial, setTrial] = useState(undefined);

  useEffect(() => {
    let alive = true;
    fetchTrial(user.id).then((value) => alive && setTrial(value)).catch(() => alive && setTrial(false));
    return () => {
      alive = false;
    };
  }, [user.id]);

  const rows = trial && [
    ['Preuves', trial.before.posts, trial.during.posts],
    ['Vues', trial.before.views, trial.during.views],
    ['Encouragements', trial.before.fires, trial.during.fires],
  ];

  return (
    <>
      <TopBar back title="Mes jours offerts" />
      <main className="main growth-page">
        {trial === undefined ? <CardSkeleton /> : trial === false ? (
          <EmptyState art="connection" title="Résultats indisponibles" text="Vérifiez votre connexion puis réessayez." />
        ) : trial === null ? (
          <EmptyState art="verified" title="Aucun jour offert en cours" text="La médaille Artisan et vos invitations donnent des jours de Medium." action={<Link to="/inviter" className="btn btn--primary">Inviter des amis</Link>} />
        ) : (
          <>
            <section className="card growth-hero">
              <h1>{trial.active ? `${planName(trial.plan)} est à vous jusqu’au ${shortDate(trial.end)}` : `Vos jours ${planName(trial.plan)} sont terminés`}</h1>
              <p>{trial.active ? 'C’est un cadeau : rien ne vous sera facturé à la fin.' : 'Rien ne vous a été facturé. Vos preuves et vos médailles restent en place.'}</p>
              {trial.active && <Link to="/creer/preuve" className="btn btn--primary btn--lg btn--block"><Icon name="add_photo_alternate" /> Publier une preuve</Link>}
            </section>
            <section className="card trial">
              <h2>Ce que ça a donné</h2>
              {trial.during.posts === 0 ? (
                <p>{trial.active ? 'Publiez une preuve pendant ces jours : ses résultats s’afficheront ici.' : 'Vous n’avez rien publié pendant ces jours. Il n’y a donc pas de résultat à comparer.'}</p>
              ) : (
                <>
                  <table>
                    <thead><tr><td /><th scope="col">Avant</th><th scope="col">Pendant</th></tr></thead>
                    <tbody>
                      {rows.map(([label, before, during]) => <tr key={label}><th scope="row">{label}</th><td>{compact(before)}</td><td><strong>{compact(during)}</strong></td></tr>)}
                    </tbody>
                  </table>
                  <p className="muted">« Avant » couvre la même durée, juste avant vos jours offerts. Le résultat dépend aussi de ce que vous publiez.</p>
                </>
              )}
            </section>
            {trial.active ? (
              <Link to="/reglages/profil?tab=appearance" className="starter-strip">
                <span className="starter-strip-icon"><Icon name="palette" /></span>
                <span className="grow"><strong>Personnalisez votre profil</strong><span>Couleurs, mise en page et cartes : c’est inclus.</span></span>
                <Icon name="chevron_right" />
              </Link>
            ) : (
              <>
                <Link to="/abonnements" className="btn btn--primary btn--lg btn--block">Voir les abonnements</Link>
                <Link to="/" className="btn btn--block">Continuer gratuitement</Link>
              </>
            )}
          </>
        )}
      </main>
    </>
  );
}
