import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from './Icon';
import { compact } from '../lib/format';
import { canUseAdvancedProfileCustomization as hasMedium } from '../lib/planEntitlements';
import { fetchProfileAudience } from '../services/value';

const SOURCE = { feed: 'Fil d’accueil', post: 'Une de vos preuves', explore: 'Recherche et Explorer', project: 'Page d’un projet', community: 'Défis, profils et notifications', message: 'Messages', link: 'Lien partagé', other: 'Autre' };

/** Gratuit : combien de membres. Avec Medium et plus : d'où ils viennent. Jamais qui. */
export default function ProfileAudience({ user }) {
  const [audience, setAudience] = useState(null);
  const paid = hasMedium(user);
  useEffect(() => {
    let alive = true;
    fetchProfileAudience(paid).then((value) => alive && setAudience(value)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [user.id, paid]);

  if (!audience) return null;
  const { viewers, previous, detailed, sources = [], posts = [] } = audience;
  const top = Math.max(1, ...sources.map((row) => row.viewers));
  return (
    <section className="card audience" aria-labelledby="audience-title">
      <h2 id="audience-title">Visites de votre profil</h2>
      <p className="audience-main"><strong>{compact(viewers)}</strong><span>{viewers > 1 ? 'membres en 30 jours' : 'membre en 30 jours'}</span></p>
      {previous > 0 && <p className="muted">{`${compact(previous)} les 30 jours d’avant.`}</p>}
      {detailed ? (
        <>
          {sources.length > 0 && (
            <>
              <h3>D’où ils viennent</h3>
              <ul className="audience-bars">
                {sources.map((row) => <li key={row.source}><span>{SOURCE[row.source] || SOURCE.other}</span><b>{row.viewers}</b><i style={{ width: `${(row.viewers / top) * 100}%` }} /></li>)}
              </ul>
            </>
          )}
          {posts.length > 0 && (
            <>
              <h3>Les preuves qui les ont attirés</h3>
              <ul className="audience-posts">
                {posts.map((row) => <li key={row.id}><Link to={`/share/${row.id}`}><span>{row.title || 'Preuve'}</span><b>{row.viewers}</b><Icon name="chevron_right" /></Link></li>)}
              </ul>
            </>
          )}
        </>
      ) : viewers > 0 && (
        <Link to="/abonnements" className="audience-more"><Icon name="lock" size={18} /><span>Avec Medium, voyez d’où ils viennent et quelles preuves les ont attirés.</span><Icon name="chevron_right" /></Link>
      )}
      <p className="muted audience-note">Les visites des membres connectés, une fois par jour. Personne ne voit qui a visité un profil.</p>
    </section>
  );
}
