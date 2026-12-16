import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import Icon from './Icon';
import { Button, IconButton, Sheet } from './ui';
import { useAuth } from '../contexts/AuthContext';
import { useUi } from '../contexts/UiContext';
import { compact } from '../lib/format';
import { BOOST, canSuggestMedium, dismissMedium } from '../lib/offers';
import { canUseAdvancedProfileCustomization as hasMedium } from '../lib/planEntitlements';
import { openBoost } from '../services/payments';
import { fetchBoost } from '../services/value';

const shortDate = (value) => new Date(value).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });

/** Sous les résultats d'une preuve, pour son auteur : mise en avant, puis Medium si la preuve a marché. */
export default function PostGrowth({ content }) {
  const { user } = useAuth();
  const { toast } = useUi();
  const views = Number(content.views) || 0;
  const [boost, setBoost] = useState(undefined);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [suggest, setSuggest] = useState(() => canSuggestMedium({ userId: user.id, hasMedium: hasMedium(user), views }));

  useEffect(() => {
    let alive = true;
    fetchBoost(content.id).then((value) => alive && setBoost(value)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [content.id]);

  async function pay() {
    setBusy(true);
    try {
      await openBoost({ contentId: content.id, onSuccess: () => toast('success', 'Votre preuve est mise en avant') });
      setOpen(false);
    } catch (error) {
      toast('error', 'Paiement indisponible', error.message);
    } finally {
      setBusy(false);
    }
  }

  const active = boost && Date.parse(boost.ends_at) > Date.now();
  const gained = boost ? Math.max(0, views - boost.views_before) : 0;
  return (
    <>
      {boost && (
        <p className="boost-state"><Icon name="rocket_launch" size={18} />
          <span>{active ? `Mise en avant jusqu’au ${shortDate(boost.ends_at)} : ${compact(gained)} vues depuis le début.` : `Mise en avant terminée : ${compact(gained)} vues depuis son début.`}</span>
        </p>
      )}
      {boost !== undefined && !active && <Button block icon="rocket_launch" onClick={() => setOpen(true)}>Mettre en avant</Button>}
      {suggest && (
        <div className="medium-hint">
          <div>
            <strong>{`Votre preuve a été vue ${compact(views)} fois.`}</strong>
            <span>Avec Medium, le score de vos preuves dans le fil est multiplié par 1,5 : elles sont davantage mises en avant.</span>
            <Link to="/abonnements">Découvrir Medium</Link>
          </div>
          <IconButton icon="close" label="Plus tard" onClick={() => { dismissMedium(user.id); setSuggest(false); }} />
        </div>
      )}
      {createPortal(<Sheet open={open} onClose={() => setOpen(false)} title="Mettre en avant">
        <div className="gift">
          <p>{`Votre preuve est proposée dans le fil d’autres membres pendant ${BOOST.days} jours, avec la mention « Sponsorisé ».`}</p>
          <ul className="gift-list">
            <li>{`Un seul paiement de ${BOOST.usd} $, sans renouvellement.`}</li>
            <li>Les vues dépendent du nombre de membres présents : aucun chiffre n’est garanti.</li>
            <li>Les médailles et les classements ne changent pas.</li>
          </ul>
          <Button variant="primary" size="lg" block loading={busy} onClick={pay}>{`Payer ${BOOST.usd} $`}</Button>
        </div>
      </Sheet>, document.body)}
    </>
  );
}
