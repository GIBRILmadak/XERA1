import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, Sheet } from './ui';
import { useUi } from '../contexts/UiContext';
import { displayName } from '../lib/format';
import { GIFT_DAYS, GIFT_PLANS } from '../lib/offers';
import { isPlanActive } from '../lib/planEntitlements';
import { openGift } from '../services/payments';

const usd = (value) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol' }).format(value);

/** Offrir 30 jours d'abonnement à un membre. */
export default function GiftSheet({ open, onClose, member }) {
  const { toast } = useUi();
  const current = isPlanActive(member) ? GIFT_PLANS.find((plan) => plan.id === String(member.plan).toLowerCase()) : null;
  const [chosen, setChosen] = useState('medium');
  const [busy, setBusy] = useState(false);
  const plans = current ? [current] : GIFT_PLANS;
  const plan = plans.find((item) => item.id === chosen) || plans[0];

  async function pay() {
    setBusy(true);
    try {
      await openGift({ member, name: displayName(member), plan, onSuccess: () => toast('success', 'Cadeau envoyé', `${displayName(member)} vient de recevoir ${GIFT_DAYS} jours de ${plan.name}.`) });
      onClose();
    } catch (error) {
      toast('error', 'Paiement indisponible', error.message);
    } finally {
      setBusy(false);
    }
  }

  // Au niveau de la page : le profil a son propre empilement, sous la barre du bas.
  return createPortal(
    <Sheet open={open} onClose={onClose} title="Offrir un abonnement">
      <div className="gift">
        <p>{`${GIFT_DAYS} jours pour ${displayName(member)}. Un seul paiement, sans renouvellement.`}</p>
        <div className="gift-plans" role="radiogroup" aria-label="Abonnement à offrir">
          {plans.map((item) => (
            <button key={item.id} type="button" role="radio" aria-checked={item.id === plan.id} className={item.id === plan.id ? 'is-on' : ''} onClick={() => setChosen(item.id)}>
              <strong>{item.name}</strong><span>{usd(item.usd)}</span>
            </button>
          ))}
        </div>
        {current && <p className="muted">{`Ce membre a déjà ${current.name} : vos jours s’ajouteront à la suite.`}</p>}
        <p className="muted">Le badge vérifié n’est pas inclus : chacun le demande pour son propre compte. Votre nom sera indiqué au membre.</p>
        <Button variant="primary" size="lg" block loading={busy} onClick={pay}>{`Offrir pour ${usd(plan.usd)}`}</Button>
      </div>
    </Sheet>,
    document.body,
  );
}
