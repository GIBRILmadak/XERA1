import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Confetti from './Confetti';
import Icon from './Icon';
import { Button, Sheet } from './ui';
import { acknowledgeCelebration, getStatus } from '../services/fata';
import { DEMO } from '../services/demo';

/** Annonce de réussite du challenge officiel, affichée une fois puis acquittée côté serveur. */
export default function FataCelebration() {
  const navigate = useNavigate();
  const [q, setQ] = useState(null);

  useEffect(() => {
    let alive = true;
    if (DEMO) {
      if (new URLSearchParams(window.location.search).get('celebrate') === '1') setQ({ visibility_multiplier: 5 });
      return undefined;
    }
    getStatus()
      .then((s) => alive && s?.celebrationPending && setQ(s.qualification || {}))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  function close(goFeed) {
    setQ(null);
    acknowledgeCelebration().catch(() => {});
    if (goFeed) navigate('/');
  }

  const mult = Number(q?.visibility_multiplier) || 5;
  return (
    <Sheet open={Boolean(q)} onClose={() => close(false)} title="">
      <div className="celebration">
        <Confetti />
        <div className="trophy">
          <Icon name="emoji_events" filled />
        </div>
        <h2 style={{ fontSize: 24 }}>Challenge Fata réussi !</h2>
        <p className="muted" style={{ maxWidth: 360 }}>
          Fata a validé votre parcours. Votre badge est sur votre profil et vos projets sont mis en avant ×{mult} dans le
          fil XERA1.
        </p>
        <Button variant="primary" size="lg" block icon="rocket_launch" onClick={() => close(true)}>
          Voir mon fil
        </Button>
        <Button variant="ghost" block onClick={() => close(false)}>
          Fermer
        </Button>
      </div>
    </Sheet>
  );
}
