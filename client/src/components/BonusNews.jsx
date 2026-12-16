import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Gift } from 'lucide-react';
import Confetti from './Confetti';
import Icon from './Icon';
import { Button, IconButton, Sheet } from './ui';
import { useAuth } from '../contexts/AuthContext';
import { activeBonus, canShowInvite, hideInvite, markBonusSeen, newBonuses } from '../lib/bonusNews';
import { ambassadorPoints, POINTS_PER_FRIEND, pointsNews, rewardsLeft } from '../lib/ambassador';
import { displayName } from '../lib/format';
import { fetchStarterPosts } from '../services/community';
import { fetchInviter, fetchMyReferrals, fetchPlanBonuses, fetchReferralCount, hasWaitingInvitation, REFERRAL_CLAIMED } from '../services/growth';
import { PROOF_PUBLISHED } from '../services/rewards';

const planName = (plan) => plan.charAt(0).toUpperCase() + plan.slice(1);
const shortDate = (value) => new Date(value).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });

const UNLOCKED = {
  standard: ['Un petit bonus de visibilité'],
  medium: ['Vos preuves davantage mises en avant dans le fil', 'Les couleurs et la mise en page de votre profil', 'D’où viennent les visites de votre profil'],
  pro: ['Vos preuves encore plus mises en avant dans le fil', 'Les cadres animés autour de votre photo', 'Les lives en HD et les lives privés'],
};

/** Pourquoi ce cadeau : la personne doit toujours le savoir. */
function reasonText(bonus, name) {
  if (bonus.reason === 'referrer') return name ? `${name} a publié sa première preuve grâce à votre invitation. Merci !` : 'La personne que vous avez invitée a publié sa première preuve. Merci !';
  if (bonus.reason === 'referred') return 'Votre première preuve est en ligne. Voici le cadeau de votre invitation.';
  if (bonus.reason === 'artisan') return 'Vous avez publié 10 preuves et gagné la médaille Artisan. Bravo !';
  return name ? `${name} croit en ce que vous construisez et vous fait ce cadeau.` : 'Un membre vous fait ce cadeau.';
}

const FIRST_CHECK_MS = 4500;
const RETRY_MS = 3000;
const FOCUS_GAP_MS = 60_000;

/** Fête les jours offerts, une fois par cadeau, après les autres fenêtres. */
export function BonusCelebration({ user }) {
  const userId = user.id;
  const { refresh } = useAuth();
  const [won, setWon] = useState(null);
  const refreshUser = useRef(refresh);
  refreshUser.current = refresh;
  const showing = useRef(false);
  showing.current = Boolean(won);

  useEffect(() => {
    let alive = true;
    let timer;
    let last = 0;
    const check = async () => {
      last = Date.now();
      const bonuses = await fetchPlanBonuses(userId).catch(() => []);
      // Les trois récompenses en jours sont prises : les amis suivants donnent des points.
      const friends = rewardsLeft(bonuses) ? [] : await fetchMyReferrals(userId).catch(() => []);
      const bonus = newBonuses(userId, [...bonuses, ...pointsNews(friends, bonuses)])[0];
      if (!alive || !bonus || showing.current) return;
      const giver = bonus.from_user_id && bonus.reason !== 'referred' ? await fetchInviter(bonus.from_user_id).catch(() => null) : null;
      const total = bonus.reason === 'points' ? await fetchReferralCount(userId).catch(() => null) : null;
      const show = () => {
        if (!alive || showing.current) return;
        // Une médaille ou un message est déjà à l'écran : on attend son tour.
        if (document.querySelector('[role="dialog"], .toast')) {
          timer = setTimeout(show, RETRY_MS);
          return;
        }
        markBonusSeen(userId, bonus);
        setWon({ bonus, name: giver ? displayName(giver) : '', points: ambassadorPoints(total) });
        refreshUser.current?.();
      };
      show();
    };
    const plan = (delay) => {
      clearTimeout(timer);
      timer = setTimeout(check, delay);
    };
    const onProof = () => plan(FIRST_CHECK_MS);
    // Un ami a pu publier pendant que l'application était en arrière-plan.
    const onVisible = () => document.visibilityState === 'visible' && Date.now() - last > FOCUS_GAP_MS && plan(1000);
    plan(FIRST_CHECK_MS);
    window.addEventListener(PROOF_PUBLISHED, onProof);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      clearTimeout(timer);
      window.removeEventListener(PROOF_PUBLISHED, onProof);
      document.removeEventListener('visibilitychange', onVisible);
    };
    // Après une annonce fermée, on cherche la suivante.
  }, [userId, won === null]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!won) return null;
  const { bonus, name, points } = won;
  const close = () => setWon(null);
  if (bonus.reason === 'points') {
    return (
      <Sheet open onClose={close} labelledBy="bonus-won">
        <div className="celebration bonus-won">
          <Confetti />
          <div className="bonus-gift"><strong>{`+${POINTS_PER_FRIEND}`}</strong></div>
          <h2 id="bonus-won">{`${POINTS_PER_FRIEND} points d’ambassadeur gagnés`}</h2>
          <p>{reasonText({ reason: 'referrer' }, name)}</p>
          {points > 0 && <p className="bonus-date">{`Vous avez maintenant ${points} points. Montrez-les à vos amis !`}</p>}
          <Link to="/inviter" className="btn btn--primary btn--lg btn--block" onClick={close}>Voir ma carte d’ambassadeur</Link>
          <Button variant="ghost" block onClick={close}>Continuer</Button>
        </div>
      </Sheet>
    );
  }
  return (
    <Sheet open onClose={close} labelledBy="bonus-won">
      <div className="celebration bonus-won">
        <Confetti />
        <div className="bonus-gift"><Gift size={58} strokeWidth={1.6} aria-hidden="true" /></div>
        <h2 id="bonus-won">{`${bonus.days} jours de ${planName(bonus.plan)} offerts`}</h2>
        <p>{reasonText(bonus, name)}</p>
        {bonus.starts_at ? (
          <>
            <ul>{(UNLOCKED[bonus.plan] || UNLOCKED.medium).map((text) => <li key={text}><Icon name="check_circle" size={19} filled /> {text}</li>)}</ul>
            <p className="bonus-date">{`Actifs jusqu’au ${shortDate(bonus.ends_at)}. Rien ne vous sera facturé.`}</p>
          </>
        ) : <p className="bonus-date">Vous avez déjà un abonnement : ces jours commenceront à sa fin. Rien ne vous sera facturé.</p>}
        {bonus.starts_at && <Link to="/mon-essai" className="btn btn--primary btn--lg btn--block" onClick={close}>Voir mes jours offerts</Link>}
        <Button variant={bonus.starts_at ? 'ghost' : 'primary'} block onClick={close}>Continuer</Button>
      </div>
    </Sheet>
  );
}

/** En tête du fil : cadeau à débloquer, jours offerts en cours, ou invitation. */
export function BonusStrip({ user }) {
  const userId = user.id;
  const [news, setNews] = useState(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const [posts, waiting, bonuses] = await Promise.all([
        fetchStarterPosts(userId),
        hasWaitingInvitation(userId),
        fetchPlanBonuses(userId),
      ]);
      if (!alive) return;
      const active = activeBonus(bonuses);
      if (waiting && !posts.length) setNews({ kind: 'waiting' });
      else if (active) setNews({ kind: 'active', ...active });
      else setNews(posts.length && canShowInvite(userId) ? { kind: 'invite', left: rewardsLeft(bonuses) } : null);
    };
    const run = () => load().catch(() => {});
    run();
    window.addEventListener(REFERRAL_CLAIMED, run);
    return () => {
      alive = false;
      window.removeEventListener(REFERRAL_CLAIMED, run);
    };
  }, [userId]);

  if (!news) return null;
  const content = {
    waiting: { to: '/creer/preuve', title: 'Un cadeau vous attend', text: 'Publiez votre première preuve et recevez 7 jours de Medium.' },
    active: { to: '/mon-essai', title: news.kind === 'active' && `${planName(news.plan)} offert jusqu’au ${shortDate(news.ends_at)}`, text: news.daysLeft > 1 ? `Encore ${news.daysLeft} jours. Rien ne vous sera facturé.` : 'Dernier jour. Rien ne vous sera facturé.' },
    invite: { to: '/inviter', title: 'Invitez un ami, gagnez une récompense', text: news.left > 0 ? 'À sa première preuve, vous recevez chacun 7 jours de Medium.' : `À sa première preuve, il reçoit 7 jours de Medium et vous ${POINTS_PER_FRIEND} points d’ambassadeur.` },
  }[news.kind];
  const strip = (
    <Link to={content.to} className="starter-strip bonus-strip">
      <span className="starter-strip-icon"><Gift size={22} aria-hidden="true" /></span>
      <span className="grow"><strong>{content.title}</strong><span>{content.text}</span></span>
      {news.kind !== 'invite' && <Icon name="chevron_right" />}
    </Link>
  );
  if (news.kind !== 'invite') return strip;
  return (
    <div className="bonus-invite">
      {strip}
      <IconButton icon="close" label="Plus tard" onClick={() => { hideInvite(userId); setNews(null); }} />
    </div>
  );
}
