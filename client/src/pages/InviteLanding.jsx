import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { TopBar } from '../components/Shell';
import Icon from '../components/Icon';
import { Avatar, Button, CardSkeleton, EmptyState } from '../components/ui';
import { useAuth } from '../contexts/AuthContext';
import { useUi } from '../contexts/UiContext';
import { displayName } from '../lib/format';
import { rememberInviter } from '../lib/invite';
import { acceptProjectInvite, fetchInviter, fetchProjectInvite } from '../services/growth';

/** Lien personnel d'un membre : /i/:id */
export function FriendInvite() {
  const { id } = useParams();
  const { user } = useAuth();
  const [inviter, setInviter] = useState(undefined);

  useEffect(() => {
    let alive = true;
    rememberInviter(id);
    fetchInviter(id).then((member) => alive && setInviter(member || null)).catch(() => alive && setInviter(null));
    return () => {
      alive = false;
    };
  }, [id]);

  // Déjà membre : le lien mène simplement au profil.
  if (user) return <Navigate to={`/u/${id}`} replace />;
  return (
    <>
      <TopBar title="Invitation" />
      <main className="main growth-page">
        {inviter === undefined ? <CardSkeleton /> : (
          <section className="card growth-hero">
            {inviter && <Avatar user={inviter} size={84} ring />}
            <h1>{inviter ? `${displayName(inviter)} vous invite sur XERA1` : 'Bienvenue sur XERA1'}</h1>
            <p>Montrez ce que vous construisez, étape par étape : un projet, une formation, une petite affaire. Une photo et une phrase suffisent.</p>
            {inviter && <p className="growth-gift"><Icon name="verified" filled /> 7 jours de Medium offerts après votre première preuve</p>}
            <Link to="/connexion?mode=inscription" className="btn btn--primary btn--lg btn--block">Créer mon compte gratuit</Link>
            {inviter && <Link to={`/u/${inviter.id}`} className="btn btn--block"><Icon name="person" /> Voir son profil</Link>}
          </section>
        )}
      </main>
    </>
  );
}

const KINDS = {
  witness: {
    icon: 'visibility',
    title: (name) => `${name} vous demande d’être témoin de son projet`,
    text: 'Un témoin suit le projet et reçoit chaque avancée. Un petit mot de votre part peut aider à continuer.',
    action: 'Devenir témoin',
    done: 'Vous êtes maintenant témoin de ce projet',
  },
  teammate: {
    icon: 'groups',
    title: (name) => `${name} vous invite dans son équipe`,
    text: 'Vous pourrez publier vos propres preuves dans ce projet, à côté des siennes.',
    action: 'Rejoindre l’équipe',
    done: 'Vous faites maintenant partie de l’équipe',
  },
};

/** Invitation à suivre un projet ou à rejoindre son équipe : /invitation/:token */
export function ProjectInvite() {
  const { token } = useParams();
  const { user } = useAuth();
  const { toast } = useUi();
  const navigate = useNavigate();
  const [invite, setInvite] = useState(undefined);
  const [busy, setBusy] = useState(false);
  const guest = user === null;

  useEffect(() => {
    if (user === undefined) return undefined;
    let alive = true;
    setInvite(undefined);
    fetchProjectInvite(token)
      .then((value) => {
        if (!alive) return;
        // Sans compte : s'inscrire depuis ce lien compte aussi comme un parrainage.
        if (value && guest) rememberInviter(value.owner_id);
        setInvite(value);
      })
      .catch(() => alive && setInvite(null));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, user?.id, guest]);

  async function accept() {
    setBusy(true);
    try {
      const arcId = await acceptProjectInvite(token);
      toast('success', KINDS[invite.kind].done);
      navigate(`/arc/${arcId}`, { replace: true });
    } catch (error) {
      toast('error', 'Invitation impossible', error.message);
      setBusy(false);
    }
  }

  const kind = invite && KINDS[invite.kind];
  const back = `redirect=${encodeURIComponent(`/invitation/${token}`)}`;
  return (
    <>
      <TopBar back="/" title="Invitation" />
      <main className="main growth-page">
        {invite === undefined ? <CardSkeleton /> : !invite ? (
          <EmptyState art="launch" title="Ce lien ne marche plus" text="Demandez un nouveau lien à la personne qui vous l’a envoyé." action={<Link to="/" className="btn btn--primary">Découvrir XERA1</Link>} />
        ) : (
          <section className="card growth-hero">
            <Avatar user={{ name: invite.owner_name, avatar: invite.owner_avatar }} size={84} ring />
            <h1>{kind.title(invite.owner_name || 'Un membre')}</h1>
            <div className="growth-project">
              <Icon name="flag" filled />
              <span>
                <strong>{invite.title}</strong>
                {invite.goal && <span>{invite.goal}</span>}
                <small>{invite.proofs > 1 ? `${invite.proofs} preuves publiées` : invite.proofs ? 'Une preuve publiée' : 'Le projet commence'}</small>
              </span>
            </div>
            <p>{kind.text}</p>
            {invite.already ? (
              <Link to={`/arc/${invite.arc_id}`} className="btn btn--primary btn--lg btn--block">Voir le projet</Link>
            ) : user ? (
              <Button variant="primary" size="lg" block icon={kind.icon} loading={busy} onClick={accept}>{kind.action}</Button>
            ) : (
              <>
                <Link to={`/connexion?mode=inscription&${back}`} className="btn btn--primary btn--lg btn--block">{kind.action}</Link>
                <p>Un compte gratuit suffit. <Link to={`/connexion?${back}`}>J’ai déjà un compte</Link></p>
              </>
            )}
          </section>
        )}
      </main>
    </>
  );
}
