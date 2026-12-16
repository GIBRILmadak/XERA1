import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { TopBar } from '../components/Shell';
import Icon from '../components/Icon';
import Art from '../components/Illustrations';
import { Button } from '../components/ui';
import { useAuth } from '../contexts/AuthContext';
import { useUi } from '../contexts/UiContext';
import { apiFetch } from '../services/api';
import { isPlanActive } from '../services/badges';
import { openSubscription } from '../services/payments';

const ANNUAL_DISCOUNT = 0.2;
const PLANS = [
  {
    id: 'standard',
    name: 'Standard',
    monthly: 2.99,
    icon: 'verified',
    text: 'Affirmez votre profil avec un badge vérifié et un bonus de visibilité.',
    features: ['Badge de vérification bleu', 'Bonus de visibilité dans les recommandations des Pages Pro'],
  },
  {
    id: 'medium',
    name: 'Medium',
    monthly: 7.99,
    icon: 'trending_up',
    tag: 'Populaire',
    text: 'Personnalisez votre profil, recevez des soutiens et profitez d’un score de visibilité ×1,5 dans le feed.',
    features: [
      'Badge de vérification bleu',
      'Score de visibilité dans le feed multiplié par 1,5',
      'Personnalisation avancée du profil',
      'Priorité renforcée dans les recommandations',
      'Réception des soutiens dès l’activation de l’abonnement',
      'Visites du profil en détail : d’où viennent les membres et quelles preuves les attirent',
    ],
  },
  {
    id: 'pro',
    name: 'Pro',
    monthly: 14.99,
    icon: 'workspace_premium',
    tag: 'Recommandé',
    featured: true,
    text: 'Le palier créateur : visibilité ×3 dans le feed, badge Gold, streaming HD et lives privés.',
    features: [
      'Tous les avantages Medium',
      'Réception des soutiens dès l’activation du plan, sans seuil d’abonnés',
      'Score de visibilité dans le feed multiplié par 3',
      'Badge de vérification Gold',
      'Cadres animés autour de votre photo de profil',
      'Qualité de lives en HD',
      'Lives privés réservés aux followers',
      'Accès au dashboard des soutiens et des retraits',
    ],
  },
];

const PAGE_VERIFICATION = {
  id: 'page_verification',
  name: 'Vérification Page Pro',
  monthly: 25,
  text: 'Vérification premium pour Pages Pro : plus de visibilité, plus de crédibilité, badge de vérification et accès aux meilleurs profils.',
  features: [
    'Badge de vérification officiel sur la page',
    'Jusqu’à 5 fois plus de visibilité dans Discover, le fil et les recommandations',
    'Crédibilité renforcée auprès des talents et partenaires',
    'Accès prioritaire aux meilleurs profils du réseau',
  ],
};

const ELITE = {
  id: 'elite',
  name: 'Elite',
  prices: { monthly: 40, annual: 384 },
  features: ['Recherche illimitée par domaine', 'Profils certifiés uniquement', 'Contact direct illimité', 'Filtres avancés du Momentum Engine', 'Support prioritaire'],
};

const FAQ = [
  ['Comment fonctionne la monétisation ?', 'Un abonnement Medium ou Pro actif permet de recevoir des soutiens dès son activation, sans seuil d’abonnés. Le bouton apparaît sur le profil et les contenus éligibles.'],
  ['Quelle commission prend XERA1 ?', 'XERA1 prélève une commission de 25 % sur chaque soutien confirmé. Vous recevez 75 % du montant, avant les éventuels frais du prestataire de paiement. Par exemple, pour un soutien de 10 $, votre part est de 7,50 $. Si vous avez payé un abonnement avec le code d’un partenaire, ce partenaire reçoit 5 % et votre part est de 70 %.'],
  ['Puis-je changer de plan à tout moment ?', 'Oui. Un passage à un plan supérieur est calculé au prorata et prend effet après confirmation du paiement. Un plan inférieur est programmé pour la fin de votre période actuelle : aucun débit n’a lieu au moment de la programmation. À l’échéance, vous devrez confirmer manuellement un paiement Mobile Money pour continuer avec ce plan.'],
  ['Comment sont payés les revenus ?', 'Les soutiens confirmés s’ajoutent à votre solde. Vous demandez un retrait vers votre compte Mobile Money depuis l’Espace créateur : 5 $ au minimum par retrait, et 5 $ restent sur le solde.'],
  ['Faut-il un nombre minimum d’abonnés pour recevoir des soutiens ?', 'Non. Un abonnement Medium ou Pro actif suffit pour recevoir des soutiens. Les revenus déjà crédités restent consultables dans votre dashboard.'],
];

const usd = (n) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(n);
const price = (monthly, cycle) => (cycle === 'annual' ? monthly * 12 * (1 - ANNUAL_DISCOUNT) : monthly);
const PLAN_RANK = { standard: 1, medium: 2, pro: 3, elite: 4 };
const PARTNER_DISCOUNT_PLANS = new Set(['medium', 'pro', 'elite']);
const normalizePromoCode = (value) => String(value || '').trim().toUpperCase().replace(/\s+/g, '');
const dateLabel = (value, options = { day: 'numeric', month: 'long', year: 'numeric' }) => (
  value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleDateString('fr-FR', options) : ''
);

export default function Plans() {
  const { user, refresh, setUser } = useAuth();
  const { toast } = useUi();
  const navigate = useNavigate();
  const [cycle, setCycle] = useState('monthly');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState('');
  const [open, setOpen] = useState(0);
  const [subscriptionState, setSubscriptionState] = useState(null);
  const [stateLoading, setStateLoading] = useState(false);
  const [stateError, setStateError] = useState('');
  const [promoState, setPromoState] = useState(null);
  const [promoBusy, setPromoBusy] = useState(false);
  const [downgradeCandidate, setDowngradeCandidate] = useState(null);
  const [scheduleBusy, setScheduleBusy] = useState(false);
  const [quoteBusy, setQuoteBusy] = useState('');
  const subscriptionUser = subscriptionState?.user || user;
  const scheduledChange = subscriptionState?.scheduledChange || null;
  const planEnd = subscriptionUser?.plan_ends_at || subscriptionState?.subscription?.current_period_end || null;
  const graceUntil = subscriptionState?.graceUntil || subscriptionUser?.subscription_grace_until || subscriptionUser?.subscriptionGraceUntil;
  const hasPendingGrace = Boolean(graceUntil && Date.parse(graceUntil) > Date.now());
  const isInPaymentGrace = Boolean(hasPendingGrace && planEnd && Date.parse(planEnd) <= Date.now());
  const currentPlan = isPlanActive(subscriptionUser) || hasPendingGrace
    ? String(subscriptionUser?.plan || '').toLowerCase()
    : '';
  const currentPlanName = currentPlan ? currentPlan.charAt(0).toUpperCase() + currentPlan.slice(1) : '';
  const planEndTime = planEnd ? Date.parse(planEnd) : NaN;
  const daysRemaining = Number.isFinite(planEndTime) ? Math.max(0, Math.ceil((planEndTime - Date.now()) / 86400000)) : null;
  const canRenewCurrentPlan = Boolean(currentPlan && Number.isFinite(planEndTime) && planEndTime > Date.now() && !hasPendingGrace);
  const canScheduleDowngrade = Boolean(currentPlan && Number.isFinite(planEndTime) && planEndTime > Date.now() && !hasPendingGrace);
  const billingCycle = subscriptionState?.subscription?.billing_cycle || subscriptionUser?.billing_cycle || subscriptionUser?.plan_billing_cycle;
  const cycleDays = billingCycle === 'annual' ? 365 : billingCycle === 'monthly' ? 30 : null;
  const progress = daysRemaining === null || cycleDays === null
    ? null
    : Math.max(0, Math.min(100, 100 - (daysRemaining / cycleDays) * 100));
  const normalizedPromoCode = normalizePromoCode(code);
  const appliedPromo = promoState?.valid && promoState.code === normalizedPromoCode ? promoState : null;
  const hasPartnerDiscount = Boolean(appliedPromo?.type === 'partner');
  const promoDiscount = hasPartnerDiscount ? Number(appliedPromo.discount_percent) || 20 : 0;
  const discountedPrice = (amount, planId) => (
    hasPartnerDiscount && PARTNER_DISCOUNT_PLANS.has(planId)
      ? Math.round(amount * (1 - promoDiscount / 100) * 100) / 100
      : amount
  );

  useEffect(() => {
    let alive = true;
    if (!user?.id) {
      setSubscriptionState(null);
      setStateLoading(false);
      return () => { alive = false; };
    }
    setStateLoading(true);
    setStateError('');
    apiFetch('/api/app/subscriptions/me')
      .then((response) => alive && setSubscriptionState(response.data || null))
      .catch((error) => alive && setStateError(error.message || 'État de l’abonnement indisponible.'))
      .finally(() => alive && setStateLoading(false));
    return () => { alive = false; };
  }, [user?.id]);

  async function loadSubscriptionState() {
    if (!user?.id) return;
    try {
      const response = await apiFetch('/api/app/subscriptions/me');
      setSubscriptionState(response.data || null);
      setStateError('');
    } catch (error) {
      setStateError(error.message || 'État de l’abonnement indisponible.');
    }
  }

  function handlePaymentSuccess(plan) {
    toast('success', 'Paiement confirmé', `Votre plan ${plan.name} est à jour.`);
    loadSubscriptionState();
    refresh?.();
  }

  function handlePaymentPending(payment) {
    const pendingGraceUntil = payment?.graceUntil;
    if (!pendingGraceUntil) return;
    setSubscriptionState((current) => ({ ...(current || {}), graceUntil: pendingGraceUntil }));
    setUser?.((current) => current ? { ...current, subscription_grace_until: pendingGraceUntil } : current);
  }

  function handlePaymentFailure() {
    setSubscriptionState((current) => current ? {
      ...current,
      graceUntil: null,
      user: current.user ? { ...current.user, subscription_grace_until: null, subscriptionGraceUntil: null } : current.user,
    } : current);
    setUser?.((current) => current ? { ...current, subscription_grace_until: null, subscriptionGraceUntil: null } : current);
    loadSubscriptionState();
    refresh?.();
  }

  async function applyPromo() {
    const requestedCode = normalizePromoCode(code);
    if (!requestedCode) {
      setPromoState(null);
      return;
    }
    if (!user) return navigate(`/connexion?redirect=${encodeURIComponent('/abonnements')}`);

    setPromoBusy(true);
    try {
      const response = await apiFetch('/api/promo/validate', {
        method: 'POST',
        body: { code: requestedCode },
      });
      setPromoState({ ...response, code: requestedCode, valid: true });
    } catch (error) {
      const message = error.body?.error || error.message || 'Code partenaire invalide ou expiré.';
      setPromoState({ valid: false, code: requestedCode, error: message });
      toast('error', error.body?.code === 'PROMO_NOT_APPLICABLE' ? 'Code non applicable' : 'Code invalide', message);
    } finally {
      setPromoBusy(false);
    }
  }

  async function choose(plan, billing = cycle) {
    if (!user) return navigate(`/connexion?redirect=${encodeURIComponent('/abonnements')}`);

    const targetRank = PLAN_RANK[plan.id] || 0;
    const currentRank = PLAN_RANK[currentPlan] || 0;
    if (currentPlan && targetRank > 0 && targetRank < currentRank && isInPaymentGrace) {
      toast('info', 'Paiement en cours', 'Attendez la confirmation ou le refus de ce paiement avant de choisir un plan inférieur.');
      return;
    }
    if (canScheduleDowngrade && targetRank > 0 && targetRank < currentRank) {
      setDowngradeCandidate(plan);
      return;
    }

    setDowngradeCandidate(null);
    setBusy(plan.id);
    try {
      setQuoteBusy(plan.id);
      const quoteResponse = await apiFetch('/api/app/subscriptions/quote', {
        method: 'POST',
        body: {
          plan: plan.id,
          billing_cycle: billing,
          currency: 'CDF',
          discount_code: normalizedPromoCode || undefined,
        },
      });
      const quote = quoteResponse.data || {};
      if (quote.action === 'scheduled_downgrade') {
        if (canScheduleDowngrade) setDowngradeCandidate(plan);
        else toast('info', 'Changement indisponible', 'Un changement inférieur peut être programmé uniquement avant la fin de votre période actuelle.');
        return;
      }
      if (quote.discountCode) {
        setPromoState({ valid: true, code: quote.discountCode, type: 'partner', discount_percent: quote.discountPercent || 20 });
      }
      await openSubscription({
        planId: plan.id,
        planName: plan.name,
        billingCycle: billing,
        userId: user.id,
        discountCode: quote.discountCode || '',
        amountUsd: quote.amountUsd ?? price(plan.monthly, billing),
        onPending: handlePaymentPending,
        onFailure: handlePaymentFailure,
        onSuccess: () => handlePaymentSuccess(plan),
      });
    } catch (error) {
      if (normalizedPromoCode && error.body?.code === 'INVALID_PROMO_CODE') {
        setPromoState({ valid: false, code: normalizedPromoCode, error: error.body?.error || error.message });
      }
      const errorTitle = error.body?.code === 'INVALID_PROMO_CODE'
        ? 'Code invalide'
        : error.body?.code === 'PROMO_NOT_APPLICABLE'
          ? 'Code non applicable'
          : 'Paiement indisponible';
      toast('error', errorTitle, error.message);
    } finally {
      setBusy('');
      setQuoteBusy('');
    }
  }

  async function scheduleDowngrade() {
    if (!downgradeCandidate) return;
    setScheduleBusy(true);
    try {
      const response = await apiFetch('/api/app/subscriptions/schedule-change', {
        method: 'POST',
        body: { plan: downgradeCandidate.id, billing_cycle: cycle },
      });
      setSubscriptionState((current) => ({
        ...(current || {}),
        scheduledChange: response.data?.scheduledChange || response.data || {
          plan: downgradeCandidate.id,
          billingCycle: cycle,
          effectiveAt: planEnd,
        },
      }));
      setDowngradeCandidate(null);
      toast('success', 'Changement programmé', `Le plan ${downgradeCandidate.name} prendra le relais à la fin de votre période actuelle.`);
    } catch (error) {
      toast('error', 'Changement impossible', error.message);
    } finally {
      setScheduleBusy(false);
    }
  }

  async function cancelScheduledChange() {
    setScheduleBusy(true);
    try {
      await apiFetch('/api/app/subscriptions/schedule-change', { method: 'DELETE' });
      setSubscriptionState((current) => ({ ...(current || {}), scheduledChange: null }));
      toast('success', 'Changement annulé', 'Votre plan actuel reste sélectionné.');
    } catch (error) {
      toast('error', 'Annulation impossible', error.message);
    } finally {
      setScheduleBusy(false);
    }
  }

  const availablePlans = [...PLANS, ELITE, PAGE_VERIFICATION];
  const scheduledPlan = availablePlans.find((plan) => plan.id === scheduledChange?.plan);
  const selectedPlan = availablePlans.find((plan) => plan.id === downgradeCandidate?.id);

  return (
    <>
      <TopBar back title="Abonnements" />
      <main className="main main--wide">
        <section className="plans-hero">
          <div>
            <span className="eyebrow">XERA1 Premium</span>
            <h1>Faites décoller votre visibilité.</h1>
            <p>Badge vérifié, soutiens de la communauté, visibilité multipliée dans le feed et lives HD.</p>
            <ul className="plans-trust">
              <li><Icon name="shield" size={18} /> Paiement sécurisé</li>
              <li><Icon name="receipt_long" size={18} /> Facturation claire</li>
              <li><Icon name="tune" size={18} /> Gestion depuis ton profil</li>
            </ul>
          </div>
          <Art name="payment" size={210} />
        </section>

        {user && stateLoading && !subscriptionState && !isPlanActive(user) && (
          <section className="subscription-card subscription-card--loading" aria-label="Chargement de votre abonnement" aria-busy="true">
            <span />
            <span />
            <span />
          </section>
        )}

        {currentPlan && (
          <section className={`subscription-card${daysRemaining !== null && daysRemaining <= 7 ? ' is-near-expiry' : ''}`} aria-labelledby="subscription-card-title">
            <div className="subscription-card__topline">
              <span className="subscription-card__eyebrow"><Icon name="workspace_premium" size={16} /> Espace abonnement</span>
              <span className={`subscription-status${hasPendingGrace ? ' is-pending' : ''}`}>
                <span className="subscription-status__dot" />
                {hasPendingGrace ? 'Paiement en attente' : daysRemaining !== null && daysRemaining <= 7 ? 'Échéance proche' : 'Actif'}
              </span>
            </div>
            <div className="subscription-card__content">
              <div className="subscription-card__copy">
                <p className="subscription-card__kicker">Votre formule actuelle</p>
                <h2 id="subscription-card-title">{currentPlanName}</h2>
                <p className="subscription-card__description">
                  {hasPendingGrace
                    ? isInPaymentGrace
                      ? `Votre période de grâce est active jusqu’au ${dateLabel(graceUntil)}. Attendez la confirmation ou le refus du paiement avant de changer de formule.`
                      : `Votre paiement est en cours de confirmation. Vos avantages restent actifs${dateLabel(planEnd) ? ` jusqu’au ${dateLabel(planEnd)}` : ' pendant cette période'}. Attendez sa confirmation ou son refus avant de changer de formule.`
                    : 'Renouvelez quand vous le souhaitez. La prochaine période s’ajoutera à la date de fin actuelle.'}
                </p>
              </div>
              <div className="subscription-card__renewal">
                <span className="subscription-card__date-label">{isInPaymentGrace ? 'Échéance initiale' : daysRemaining === 0 ? 'Échéance aujourd’hui' : 'Votre accès se termine le'}</span>
                <strong>{planEnd ? dateLabel(planEnd) : 'Accès sans échéance'}</strong>
                {daysRemaining !== null && <span className="subscription-card__days">{isInPaymentGrace ? `Grâce active jusqu’au ${dateLabel(graceUntil)}` : daysRemaining === 0 ? 'Dernier jour de votre période' : `${daysRemaining} jour${daysRemaining > 1 ? 's' : ''} restant${daysRemaining > 1 ? 's' : ''}`}</span>}
              </div>
            </div>
            {progress !== null && (
              <div className="subscription-progress" role="progressbar" aria-label="Période d’abonnement écoulée" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(progress)}>
                <span style={{ width: `${progress}%` }} />
              </div>
            )}
            <div className="subscription-card__footer">
              <span className="subscription-manual-note"><Icon name="lock" size={16} /> Aucun prélèvement automatique. Vous confirmez chaque paiement Mobile Money.</span>
              <Button variant="primary" icon={canRenewCurrentPlan ? 'autorenew' : 'check_circle'} loading={busy === currentPlan} disabled={!canRenewCurrentPlan || Boolean(busy && busy !== currentPlan)} onClick={() => choose(availablePlans.find((plan) => plan.id === currentPlan) || PLANS[0], cycle)}>
                {canRenewCurrentPlan ? `Renouveler ${currentPlanName}` : 'Plan actuel'}
              </Button>
            </div>
            {scheduledChange && (
              <div className="subscription-schedule" role="status">
                <span className="subscription-schedule__icon"><Icon name="schedule" size={19} /></span>
                <div className="subscription-schedule__copy">
                  <strong>Changement programmé · {scheduledPlan?.name || scheduledChange.plan}</strong>
                  <span>{dateLabel(scheduledChange.effectiveAt || scheduledChange.effective_at || planEnd) ? `À partir du ${dateLabel(scheduledChange.effectiveAt || scheduledChange.effective_at || planEnd)}.` : 'À la fin de votre période actuelle.'} Votre formule actuelle reste active jusque-là; aucun paiement n’est prélevé maintenant.</span>
                </div>
                <Button variant="ghost" size="sm" icon="close" loading={scheduleBusy} onClick={cancelScheduledChange}>
                  Annuler
                </Button>
              </div>
            )}
          </section>
        )}

        {!currentPlan && scheduledChange && (
          <section className="subscription-card subscription-card--resume" aria-labelledby="subscription-resume-title">
            <span className="subscription-card__eyebrow"><Icon name="schedule" size={16} /> Votre prochain choix</span>
            <div className="subscription-resume__content">
              <div>
                <p className="subscription-card__kicker">Votre dernière période est terminée</p>
                <h2 id="subscription-resume-title">Continuez avec {scheduledPlan?.name || scheduledChange.plan}</h2>
                <p className="subscription-card__description">Confirmez un paiement Mobile Money pour réactiver les avantages. Aucun renouvellement automatique n’est effectué.</p>
              </div>
              {scheduledPlan && <Button variant="primary" icon="arrow_forward" loading={busy === scheduledPlan.id} onClick={() => choose(scheduledPlan, scheduledChange.billingCycle || cycle)}>Continuer avec {scheduledPlan.name}</Button>}
            </div>
          </section>
        )}

        {user && stateError && (
          <div className="form-note subscription-state-error" role="status">
            <Icon name="info" />
            <span>Les détails de l’abonnement n’ont pas pu être actualisés. Vous pouvez quand même consulter les offres. {stateError}</span>
          </div>
        )}

        <div className="plans-toolbar">
          <div className="tabs" role="tablist" style={{ maxWidth: 320 }}>
            <button role="tab" aria-selected={cycle === 'monthly'} className={`tab${cycle === 'monthly' ? ' is-active' : ''}`} onClick={() => setCycle('monthly')}>
              Mensuel
            </button>
            <button role="tab" aria-selected={cycle === 'annual'} className={`tab${cycle === 'annual' ? ' is-active' : ''}`} onClick={() => setCycle('annual')}>
              Annuel <span className="save-pill">−20 %</span>
            </button>
          </div>
          <div className="plans-promo-field">
            <div className="plans-promo">
              <div className="input-wrap plans-code">
                <Icon name="sell" />
                <input
                  className="input"
                  placeholder="Code partenaire (facultatif)"
                  value={code}
                  onChange={(event) => { setCode(event.target.value); setPromoState(null); }}
                  onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); applyPromo(); } }}
                  disabled={Boolean(busy) || promoBusy}
                  aria-label="Code promo partenaire"
                  aria-describedby="plans-promo-help"
                />
              </div>
              <Button
                type="button"
                size="sm"
                variant={appliedPromo ? 'ghost' : undefined}
                icon={appliedPromo ? 'check' : 'verified'}
                loading={promoBusy}
                disabled={!normalizedPromoCode || Boolean(busy)}
                onClick={applyPromo}
              >
                {appliedPromo ? 'Appliqué' : 'Appliquer'}
              </Button>
            </div>
            <p id="plans-promo-help" className={`plans-promo-feedback${appliedPromo ? ' is-valid' : promoState?.code === normalizedPromoCode && promoState?.error ? ' is-invalid' : ''}`} role="status">
              {appliedPromo
                ? `Code partenaire valide : −${promoDiscount} % sur Medium, Pro et Elite.`
                : promoState?.code === normalizedPromoCode && promoState?.error
                  ? promoState.error
                  : '−20 % sur Medium, Pro et Elite. En échange, le partenaire reçoit 5 % de vos soutiens : votre part passe de 75 % à 70 %.'}
            </p>
          </div>
        </div>

        {downgradeCandidate && currentPlan && (
          <section className="subscription-confirm" role="dialog" aria-modal="false" aria-labelledby="subscription-confirm-title">
            <div className="subscription-confirm__icon"><Icon name="event_available" size={22} /></div>
            <div className="subscription-confirm__copy">
              <p className="subscription-card__kicker">Changement sans interruption</p>
              <h2 id="subscription-confirm-title">Passer à {selectedPlan?.name || downgradeCandidate.name} ?</h2>
              <p>Votre plan {currentPlanName} reste actif{dateLabel(planEnd) ? ` jusqu’au ${dateLabel(planEnd)}` : ' jusqu’à la fin de votre période en cours'}. Le plan choisi prendra effet à cette échéance. Aucun paiement n’est prélevé maintenant; vous devrez confirmer manuellement un paiement Mobile Money pour continuer avec ce plan.</p>
            </div>
            <div className="subscription-confirm__actions">
              <Button variant="ghost" onClick={() => setDowngradeCandidate(null)} disabled={scheduleBusy}>Garder {currentPlanName}</Button>
              <Button variant="primary" icon="schedule" loading={scheduleBusy} onClick={scheduleDowngrade}>Programmer le changement</Button>
            </div>
          </section>
        )}

        <div className="plans-grid">
          {PLANS.map((p) => {
            const amount = price(p.monthly, cycle);
            const finalAmount = discountedPrice(amount, p.id);
            const planHasDiscount = finalAmount < amount;
            const isCurrent = currentPlan === p.id;
            const isScheduled = scheduledChange?.plan === p.id;
            const isDowngrade = Boolean(canScheduleDowngrade && PLAN_RANK[p.id] && PLAN_RANK[p.id] < (PLAN_RANK[currentPlan] || 0));
            const isBlockedByGrace = Boolean(hasPendingGrace && p.id !== currentPlan);
            return (
              <article key={p.id} className={`plan-card${p.featured ? ' is-featured' : ''}`}>
                {p.tag && <span className="plan-tag">{p.tag}</span>}
                <span className={`plan-icon plan-icon--${p.id}`}>
                  <Icon name={p.icon} filled />
                </span>
                <h2>{p.name}</h2>
                <p className="muted">{p.text}</p>
                <div className="plan-price">
                  <strong>{usd(finalAmount)}</strong>
                  {planHasDiscount && <s>{usd(amount)}</s>}
                  <span>/ {cycle === 'annual' ? 'an' : 'mois'}</span>
                </div>
                {cycle === 'annual' && <span className="plan-save">Soit {usd(finalAmount / 12)} / mois · économie de {usd(p.monthly * 12 - finalAmount)}</span>}
                <Button variant={p.featured || isCurrent ? 'primary' : undefined} block loading={busy === p.id || quoteBusy === p.id} disabled={isScheduled || isBlockedByGrace || (isCurrent && !canRenewCurrentPlan) || Boolean(busy && busy !== p.id)} onClick={() => choose(p)}>
                  {isScheduled ? 'Changement programmé' : isBlockedByGrace ? 'Paiement en cours' : isCurrent ? canRenewCurrentPlan ? `Renouveler ${p.name}` : 'Plan actuel' : isDowngrade ? `Programmer ${p.name}` : `Choisir ${p.name}`}
                </Button>
                <ul className="plan-features">
                  {p.features.map((f) => (
                    <li key={f}>
                      <Icon name="check" size={18} />
                      {f}
                    </li>
                  ))}
                </ul>
              </article>
            );
          })}
        </div>

        <div className="section-title">
          <h2>Pour les recruteurs et les organisations</h2>
        </div>
        <div className="plans-grid plans-grid--two">
          <article className="plan-card plan-card--elite">
            <span className="plan-tag">Talent Explorer</span>
            <span className="plan-icon plan-icon--elite">
              <Icon name="travel_explore" />
            </span>
            <h2>Elite</h2>
            <p className="muted">Recrutez les meilleurs talents : accès illimité à la base certifiée XERA1 et au moteur de recherche Elite.</p>
            <div className="plan-price">
              <strong>{usd(discountedPrice(ELITE.prices[cycle], 'elite'))}</strong>
              {hasPartnerDiscount && <s>{usd(ELITE.prices[cycle])}</s>}
              <span>/ {cycle === 'annual' ? 'an' : 'mois'}</span>
            </div>
            {cycle === 'annual' && <span className="plan-save">Soit {usd(discountedPrice(ELITE.prices[cycle], 'elite') / 12)} / mois · économie de {usd(ELITE.prices.monthly * 12 - discountedPrice(ELITE.prices[cycle], 'elite'))}</span>}
            <Button variant={currentPlan === 'elite' ? 'primary' : undefined} block loading={busy === 'elite' || quoteBusy === 'elite'} disabled={hasPendingGrace || scheduledChange?.plan === 'elite' || (currentPlan === 'elite' && !canRenewCurrentPlan) || Boolean(busy && busy !== 'elite')} onClick={() => choose(ELITE, cycle)}>
              {hasPendingGrace ? 'Paiement en cours' : scheduledChange?.plan === 'elite' ? 'Changement programmé' : currentPlan === 'elite' ? canRenewCurrentPlan ? 'Renouveler Elite' : 'Plan actuel' : 'Choisir Elite'}
            </Button>
            <ul className="plan-features">
              {ELITE.features.map((f) => (
                <li key={f}>
                  <Icon name="check" size={18} />
                  {f}
                </li>
              ))}
            </ul>
          </article>
          <article className="plan-card">
            <span className="plan-tag">Nouveau</span>
            <span className="plan-icon plan-icon--page">
              <Icon name="domain_verification" />
            </span>
            <h2>{PAGE_VERIFICATION.name}</h2>
            <p className="muted">{PAGE_VERIFICATION.text}</p>
            <div className="plan-price">
              <strong>{usd(price(PAGE_VERIFICATION.monthly, cycle))}</strong>
              <span>/ {cycle === 'annual' ? 'an' : 'mois'}</span>
            </div>
            <Button block loading={busy === PAGE_VERIFICATION.id || quoteBusy === PAGE_VERIFICATION.id} disabled={hasPendingGrace || Boolean(busy && busy !== PAGE_VERIFICATION.id)} onClick={() => choose(PAGE_VERIFICATION)}>
              {hasPendingGrace ? 'Paiement en cours' : 'Payer la vérification'}
            </Button>
            <ul className="plan-features">
              {PAGE_VERIFICATION.features.map((f) => (
                <li key={f}>
                  <Icon name="check" size={18} />
                  {f}
                </li>
              ))}
            </ul>
          </article>
        </div>

        <div className="section-title">
          <h2>Questions fréquentes</h2>
        </div>
        <div className="card faq">
          {FAQ.map(([q, a], i) => (
            <div key={q} className={`faq-item${open === i ? ' is-open' : ''}`}>
              <button onClick={() => setOpen(open === i ? -1 : i)} aria-expanded={open === i}>
                <span>{q}</span>
                <Icon name="expand_more" />
              </button>
              <div className="faq-a">
                <p>{a}</p>
              </div>
            </div>
          ))}
        </div>
        <p className="muted" style={{ fontSize: 12.5, marginTop: 16, textAlign: 'center' }}>
          Paiement par Mobile Money (Airtel Money, Orange Money, M-Pesa). <Link to="/reglages" style={{ textDecoration: 'underline' }}>Gérer mon compte</Link>
        </p>
      </main>
    </>
  );
}
