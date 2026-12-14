import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { TopBar } from '../components/Shell';
import Icon from '../components/Icon';
import MotionIllustration from '../components/MotionIllustration';
import { Avatar, IconLink } from '../components/ui';
import { NameBadges } from '../components/Badges';
import { useUnread } from '../hooks/useUnread';
import { fetchFollowCounts, fetchUserArcs, fetchUserContent } from '../services/data';
import { compact, displayName, timeAgo } from '../lib/format';

const EMPTY_DATA = { arcs: [], content: [], followers: 0 };

function NativeActions({ user }) {
  const unread = useUnread(user);
  return (
    <div className="native-home__actions">
      <IconLink to="/notifications" icon="notifications" label="Notifications" badge={unread.notifications} />
      <Link to={`/u/${user.id}`} className="native-home__profile-link" aria-label="Mon profil">
        <Avatar user={user} size={34} />
      </Link>
    </div>
  );
}

export function NativeWelcome() {
  return (
    <div className="native-welcome">
      <TopBar brand actions={<Link className="native-welcome__login" to="/connexion">Se connecter</Link>} />
      <main className="native-welcome__body">
        <div className="native-welcome__art" aria-hidden="true">
          <MotionIllustration name="thinking" size={{ width: '100%', height: 210 }} decorative />
        </div>
        <span className="native-home__eyebrow">XERA1 · PROOF OF BUILDING</span>
        <h1>Montre ce que tu construis.</h1>
        <p>Chaque avancée compte. Documente tes projets, rencontre des bâtisseurs et fais grandir ton travail.</p>
        <div className="native-welcome__buttons">
          <Link className="btn btn--primary btn--lg btn--block" to="/connexion?mode=inscription">Créer mon compte</Link>
          <Link className="native-welcome__secondary" to="/connexion">J’ai déjà un compte</Link>
        </div>
        <div className="native-welcome__features">
          <span><Icon name="task_alt" /> Projets et jalons</span>
          <span><Icon name="forum" /> Messagerie privée</span>
          <span><Icon name="workspace_premium" /> Badges XERA1</span>
        </div>
      </main>
    </div>
  );
}

export default function NativeHome({ user, feed }) {
  const [data, setData] = useState(EMPTY_DATA);
  const [loading, setLoading] = useState(true);
  const firstName = displayName(user).split(/\s+/)[0];

  useEffect(() => {
    let active = true;
    Promise.allSettled([
      fetchUserArcs(user.id),
      fetchUserContent(user.id),
      fetchFollowCounts(user.id),
    ]).then(([arcs, content, follows]) => {
      if (!active) return;
      setData({
        arcs: arcs.status === 'fulfilled' ? arcs.value || [] : [],
        content: content.status === 'fulfilled' ? content.value || [] : [],
        followers: follows.status === 'fulfilled' ? Number(follows.value?.followers || 0) : 0,
      });
      setLoading(false);
    });
    return () => { active = false; };
  }, [user.id]);

  const activeArcs = useMemo(() => data.arcs.filter((arc) => !['completed', 'abandoned'].includes(arc.status)), [data.arcs]);
  const latestProof = data.content[0];
  const proofByArc = useMemo(() => {
    const counts = new Map();
    data.content.forEach((proof) => {
      if (proof.arc_id) counts.set(proof.arc_id, (counts.get(proof.arc_id) || 0) + 1);
    });
    return counts;
  }, [data.content]);

  return (
    <>
      <TopBar brand actions={<NativeActions user={user} />} />
      <main className="main native-home">
        <section className="native-home__greeting">
          <div className="native-home__greeting-copy">
            <span className="native-home__eyebrow">TON ESPACE</span>
            <h1>Bonjour {firstName}<span>.</span></h1>
            <p>Un petit pas aujourd’hui fait avancer ton projet.</p>
          </div>
          <div className="native-home__avatar" aria-hidden="true"><Avatar user={user} size={52} /></div>
        </section>

        <section className="native-home__quick-actions" aria-label="Actions rapides">
          <Link to="/creer/preuve" className="native-home__primary-action">
            <span className="native-home__action-icon"><Icon name="add_photo_alternate" /></span>
            <span><strong>Ajouter une preuve</strong><small>Montre ta dernière avancée</small></span>
            <Icon name="arrow_forward" className="native-home__action-arrow" />
          </Link>
          <Link to="/creer/arc" className="native-home__secondary-action">
            <Icon name="flag" /> <span>Créer un projet</span> <Icon name="add" />
          </Link>
        </section>

        <section className="native-home__stats" aria-label="Ta progression">
          <article><strong>{loading ? '—' : data.content.length}</strong><span>{data.content.length === 1 ? 'preuve' : 'preuves'}</span></article>
          <article><strong>{loading ? '—' : activeArcs.length}</strong><span>projets actifs</span></article>
          <article><strong>{loading ? '—' : compact(data.followers)}</strong><span>abonnés</span></article>
        </section>

        {feed && (
          <section className="native-home__feed-section" aria-labelledby="native-community-feed-title">
            <div className="native-home__section-heading">
              <div><span className="native-home__eyebrow">LA COMMUNAUTÉ</span><h2 id="native-community-feed-title">Le fil XERA1</h2></div>
              <Link to="/explorer" className="native-home__text-link">Explorer</Link>
            </div>
            {feed}
          </section>
        )}

        <section className="native-home__section">
          <div className="native-home__section-heading">
            <div><span className="native-home__eyebrow">EN COURS</span><h2>Tes projets</h2></div>
            <Link to={`/u/${user.id}`} className="native-home__text-link">Tout voir</Link>
          </div>
          {loading ? (
            <div className="native-home__skeleton" aria-label="Chargement des projets"><i /><i /></div>
          ) : activeArcs.length ? (
            <div className="native-home__projects">
              {activeArcs.slice(0, 3).map((arc) => (
                <Link key={arc.id} to={`/arc/${arc.id}`} className="native-home__project">
                  <span className="native-home__project-symbol"><Icon name="flag" /></span>
                  <span className="native-home__project-copy">
                    <strong>{arc.title || 'Projet sans titre'}</strong>
                    <small>{proofByArc.get(arc.id) ? `${proofByArc.get(arc.id)} preuve${proofByArc.get(arc.id) === 1 ? '' : 's'} documentée${proofByArc.get(arc.id) === 1 ? '' : 's'}` : 'Aucune preuve documentée'}</small>
                  </span>
                  <Icon name="chevron_right" />
                </Link>
              ))}
            </div>
          ) : (
            <div className="native-home__empty-projects">
              <span className="native-home__empty-icon"><Icon name="rocket_launch" /></span>
              <div><strong>Ton prochain projet commence ici.</strong><span>Crée un ARC pour organiser tes étapes.</span></div>
              <Link to="/creer/arc" aria-label="Créer un projet"><Icon name="add" /></Link>
            </div>
          )}
        </section>

        <section className="native-home__community">
          <div className="native-home__community-art" aria-hidden="true">
            <MotionIllustration name="creative-team" size={{ width: 118, height: 96 }} decorative />
          </div>
          <div>
            <span className="native-home__eyebrow">LA COMMUNAUTÉ</span>
            <h2>Les bâtisseurs avancent ensemble.</h2>
            <p>Découvre leurs projets et partage un encouragement.</p>
            <Link to="/explorer">Explorer XERA1 <Icon name="arrow_forward" /></Link>
          </div>
        </section>

        {latestProof && (
          <section className="native-home__section native-home__recent">
            <div className="native-home__section-heading"><div><span className="native-home__eyebrow">DERNIÈRE PREUVE</span><h2>Ton activité récente</h2></div></div>
            <Link to={`/share/${latestProof.id}`} className="native-home__proof">
              <span className={`native-home__proof-state native-home__proof-state--${latestProof.state || 'success'}`}><Icon name={latestProof.state === 'failure' ? 'report' : latestProof.state === 'pause' ? 'pause' : 'trending_up'} /></span>
              <span><strong>{latestProof.title || 'Preuve publiée'}</strong><small>{latestProof.arcs?.title || 'Projet'} · {timeAgo(latestProof.created_at)}</small></span>
              <Icon name="chevron_right" />
            </Link>
          </section>
        )}

        <section className="native-home__identity">
          <Avatar user={user} size={38} />
          <div><strong>{displayName(user)} <NameBadges user={user} size={17} /></strong><span>Ton profil et tes vrais badges XERA1</span></div>
          <Link to={`/u/${user.id}`} aria-label="Ouvrir mon profil"><Icon name="arrow_forward" /></Link>
        </section>
      </main>
    </>
  );
}
