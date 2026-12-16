import { useEffect, useState } from 'react';
import Icon from './Icon';
import { Button, IconButton } from './ui';
import { PUBLIC_SITE } from '../services/api';
import { recordNudge, recordShared, shouldNudge } from '../lib/profileShareNudge';
import { useUi } from '../contexts/UiContext';

const DELAY_MS = 2500;

/** Petite invitation à partager son profil, posée en bas de l'écran sans le bloquer. */
export default function ProfileShareNudge({ userId }) {
  const { toast } = useUi();
  const [open, setOpen] = useState(false);
  const url = `${PUBLIC_SITE}/profile/${userId}`;

  useEffect(() => {
    if (!shouldNudge(userId)) return undefined;
    const timer = setTimeout(() => {
      // Une autre fenêtre est ouverte (notifications, options…) : ce sera pour une prochaine visite.
      if (document.hidden || document.querySelector('[role="dialog"]')) return;
      if (recordNudge(userId)) setOpen(true);
    }, DELAY_MS);
    return () => clearTimeout(timer);
  }, [userId]);

  if (!open) return null;

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      recordShared(userId);
      toast('success', 'Lien du profil copié', 'Collez-le sur WhatsApp, LinkedIn ou dans votre bio.');
      setOpen(false);
    } catch {
      toast('error', 'Copie impossible', url);
    }
  }

  return (
    <aside className="share-nudge" aria-labelledby="share-nudge-title">
      <span className="share-nudge-icon"><Icon name="campaign" filled /></span>
      <div className="grow">
        <strong id="share-nudge-title">Vos proches savent-ils ce que vous construisez ?</strong>
        <p>Envoyez-leur votre profil : ceux qui vous connaissent sont souvent vos premiers soutiens.</p>
        <Button variant="primary" size="sm" icon="link" onClick={copy}>Partager mon profil</Button>
      </div>
      <IconButton icon="close" label="Fermer" onClick={() => setOpen(false)} />
    </aside>
  );
}
