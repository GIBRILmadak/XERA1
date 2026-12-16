import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from './Icon';
import { Avatar, Button, IconButton, Sheet, UserName } from './ui';
import { useUi } from '../contexts/UiContext';
import { shareLink } from '../lib/share';
import { fetchWitnesses, projectInviteUrl, removeWitness } from '../services/growth';

const KINDS = {
  witness: {
    title: 'Inviter un témoin',
    text: 'Un parent, un mentor, un client : la personne reçoit vos avancées et peut vous encourager.',
    share: (title) => `Je voudrais que tu suives mon projet « ${title} » :`,
    copied: 'Envoyez-le à la personne dont l’avis compte pour vous.',
  },
  teammate: {
    title: 'Inviter un coéquipier',
    text: 'Toute personne qui ouvre ce lien peut rejoindre l’équipe et publier dans le projet. Envoyez-le seulement à vos coéquipiers.',
    share: (title) => `Rejoins mon équipe sur le projet « ${title} » :`,
    copied: 'Envoyez-le seulement à vos coéquipiers.',
  },
};

function InviteSheet({ arc, kind, onClose }) {
  const { toast } = useUi();
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const info = KINDS[kind];

  const load = useCallback(async (renew) => {
    setBusy(true);
    try {
      setUrl(await projectInviteUrl(arc.id, kind, renew));
      if (renew) toast('success', 'Nouveau lien créé', 'L’ancien lien ne marche plus.');
    } catch (error) {
      toast('error', 'Invitation impossible', error.message);
      if (!renew) onClose();
    } finally {
      setBusy(false);
    }
  }, [arc.id, kind, onClose, toast]);

  useEffect(() => {
    load(false);
  }, [load]);

  async function share() {
    try {
      if ((await shareLink({ url, text: info.share(arc.title) })) === 'copied') toast('success', 'Lien copié', info.copied);
    } catch {
      toast('error', 'Copie impossible', url);
    }
  }

  return (
    <Sheet open onClose={onClose} title={info.title}>
      <div className="stack">
        <p className="muted">{info.text}</p>
        <div className="invite-link"><Icon name="link" /><span>{url ? url.replace('https://', '') : '…'}</span></div>
        <Button variant="primary" size="lg" block icon="ios_share" disabled={!url} loading={busy} onClick={share}>Partager le lien</Button>
        <Button variant="ghost" block icon="refresh" disabled={!url || busy} onClick={() => load(true)}>Remplacer ce lien</Button>
      </div>
    </Sheet>
  );
}

/** Le cercle d'un projet : témoins et équipe pour le propriétaire, statut pour un témoin. */
export default function ProjectCircle({ arc, user, isOwner }) {
  const { toast } = useUi();
  const [witnesses, setWitnesses] = useState(null);
  const [inviting, setInviting] = useState(null);
  const close = useCallback(() => setInviting(null), []);

  useEffect(() => {
    let alive = true;
    setWitnesses(null);
    if (user) fetchWitnesses(arc.id).then((list) => alive && setWitnesses(list));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arc.id, user?.id]);

  // Null : en cours de chargement, ou base pas encore à jour.
  if (!user || !witnesses) return null;
  const iAmWitness = !isOwner && witnesses.some((member) => member.id === user.id);
  if (!isOwner && !iAmWitness) return null;

  async function remove(member) {
    const question = isOwner ? `Retirer ${member.name || 'cette personne'} des témoins ?` : 'Ne plus suivre ce projet comme témoin ?';
    if (!window.confirm(question)) return;
    try {
      await removeWitness(arc.id, member.id);
      setWitnesses((list) => list.filter((item) => item.id !== member.id));
    } catch (error) {
      toast('error', 'Action impossible', error.message);
    }
  }

  if (iAmWitness) {
    return (
      <section className="card growth-note" style={{ marginTop: 18 }}>
        <Icon name="visibility" filled />
        <div>
          <strong>Vous êtes témoin de ce projet</strong>
          <p>Vous recevez chaque avancée. Un mot sous une preuve compte beaucoup.</p>
        </div>
        <Button size="sm" variant="ghost" onClick={() => remove(user)}>Arrêter</Button>
      </section>
    );
  }
  return (
    <section className="card card--pad project-circle" aria-label="Témoins et équipe">
      <h2>On avance mieux entouré</h2>
      <p className="muted">Invitez une personne dont l’avis compte pour vous, ou vos coéquipiers.</p>
      <div className="project-circle-actions">
        <Button variant="primary" icon="visibility" onClick={() => setInviting('witness')}>Inviter un témoin</Button>
        <Button icon="group_add" onClick={() => setInviting('teammate')}>Inviter un coéquipier</Button>
      </div>
      {witnesses.length > 0 && (
        <ul className="project-witnesses">
          {witnesses.map((member) => (
            <li key={member.id}>
              <Link to={`/u/${member.id}`}><Avatar user={member} size={30} /><UserName user={member} /></Link>
              <span className="muted">Témoin</span>
              <IconButton icon="close" label="Retirer ce témoin" onClick={() => remove(member)} />
            </li>
          ))}
        </ul>
      )}
      {inviting && <InviteSheet arc={arc} kind={inviting} onClose={close} />}
    </section>
  );
}
