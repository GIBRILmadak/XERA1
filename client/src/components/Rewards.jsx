import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import Icon from './Icon';
import Medal from './Medal';
import ShareImageSheet from './ShareImageSheet';
import { Button, Sheet } from './ui';
import { ambassadorPoints } from '../lib/ambassador';
import { compact, displayName, initials } from '../lib/format';
import { locale } from '../lib/i18n';
import { drawMedalStory } from '../lib/medalImage';
import { drawProfileStory } from '../lib/profileImage';
import { closestReward, markRewardsSeen, newRewards } from '../lib/rewards';
import { PUBLIC_SITE } from '../services/api';
import { REPLIES_CHANGED } from '../services/community';
import { fetchRewards, PROOF_PUBLISHED } from '../services/rewards';

const rewardsUrl = (userId, family) => `/u/${userId}/recompenses${family ? `?famille=${family}` : ''}`;

export function useRewards(userId) {
  const [rewards, setRewards] = useState(null);
  useEffect(() => {
    let alive = true;
    setRewards(null);
    if (userId) fetchRewards(userId).then((value) => alive && setRewards(value)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [userId]);
  return rewards;
}

/** Ce qu'il faut faire pour obtenir un niveau. */
export function levelCondition(family, level) {
  const goal = level.goal.toLocaleString(locale);
  if (family.key === 'regularite') return `Une preuve par semaine, ${goal} semaines de suite`;
  if (family.key === 'entraide') return level.goal > 1 ? `Répondre à ${goal} preuves d’autres membres` : 'Répondre à la preuve d’un autre membre';
  if (family.key === 'elan') return `${goal} encouragements reçus`;
  if (family.key === 'ambassadeur') return level.goal > 1 ? `${goal} personnes invitées ont publié` : 'Une personne invitée a publié';
  if (level.followers) return `${goal} preuves publiées et ${level.followers.toLocaleString(locale)} abonnés`;
  return level.goal > 1 ? `${goal} preuves publiées` : 'Première preuve publiée';
}

/** Ce qu'il reste à faire avant la prochaine médaille. */
export function missingText({ key, missing, missingFollowers }) {
  if (key === 'regularite') return missing > 1 ? `Encore ${missing} semaines de suite` : 'Encore une semaine';
  if (key === 'entraide') return missing > 1 ? `Encore ${missing} réponses` : 'Encore une réponse';
  if (key === 'ambassadeur') return missing > 1 ? `Encore ${missing} invités qui publient` : 'Encore un invité qui publie';
  if (key === 'elan') return missing > 1 ? `Encore ${missing} encouragements` : 'Encore un encouragement';
  if (!missing) return missingFollowers > 1 ? `Encore ${missingFollowers} abonnés` : 'Encore un abonné';
  if (missingFollowers) return `Encore ${missing} preuves et ${missingFollowers} abonnés`;
  return missing > 1 ? `Encore ${missing} preuves` : 'Encore une preuve';
}

export function RewardBar({ ratio, label }) {
  return (
    <span className="reward-bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ratio * 100)}>
      <i style={{ width: `${Math.max(ratio > 0 ? 4 : 0, ratio * 100)}%` }} />
    </span>
  );
}

/** Médailles sur le profil. Le membre voit aussi sa prochaine ; chaque médaille ouvre son parcours. */
export function RewardShelf({ userId, isMe, profile }) {
  const rewards = useRewards(userId);
  const shelf = useRef(null);
  const [sharing, setSharing] = useState(false);
  if (!rewards) return null;
  const shown = rewards.families.filter((family) => family.current || isMe);
  if (!shown.length) return null;
  const closest = isMe ? closestReward(rewards) : null;
  const won = rewards.families.filter((family) => family.current);
  const drawCard = () => {
    const proofs = rewards.families.find((family) => family.key === 'parcours').progress;
    const points = ambassadorPoints(rewards.families.find((family) => family.key === 'ambassadeur')?.progress);
    const followers = rewards.families[0].followers;
    return drawProfileStory({
      name: displayName(profile),
      title: profile.title,
      avatar: profile.avatar,
      initials: initials(profile.name),
      heading: won.length > 1 ? 'Mes médailles' : 'Ma médaille',
      medals: won.map((family) => ({ svg: shelf.current.querySelector(`[data-family="${family.key}"] svg.medal`), label: family.current.label })),
      numbers: [
        [compact(proofs), proofs > 1 ? 'preuves' : 'preuve'],
        followers > 0 && [compact(followers), followers > 1 ? 'abonnés' : 'abonné'],
        points > 0 && [compact(points), 'points d’ambassadeur'],
      ].filter(Boolean),
      link: 'xera1.xyz',
    });
  };
  return (
    <section className="profile-badges reward-shelf" aria-label="Médailles">
      <div className="reward-medals" ref={shelf}>
        {shown.map((family) => {
          const level = family.current || family.next;
          return (
            <Link key={family.key} data-family={family.key} to={rewardsUrl(userId, family.key)} className="reward-medal">
              <Medal family={family} level={level} size={54} />
              <span>{level.label}</span>
            </Link>
          );
        })}
      </div>
      {closest && (
        <Link to={rewardsUrl(userId, closest.key)} className="reward-next">
          <span className="reward-next-text">
            <span><strong>{missingText(closest)}</strong> {`pour la médaille « ${closest.next.label} »`}</span>
            <RewardBar ratio={closest.ratio} label="Progression" />
          </span>
          <Icon name="chevron_right" />
        </Link>
      )}
      {isMe && won.length > 0 && (
        <>
          <Button block icon="ios_share" onClick={() => setSharing(true)}>Partager mon profil en image</Button>
          {createPortal(
            <ShareImageSheet open={sharing} onClose={() => setSharing(false)} title="Mon profil en image" draw={drawCard} fileName="xera1-profil.jpg" link={`${PUBLIC_SITE}/i/${userId}`} />,
            document.body,
          )}
        </>
      )}
    </section>
  );
}

/** Dans le fil : série à garder cette semaine, ou médaille toute proche. */
export function RewardStrip({ userId }) {
  const rewards = useRewards(userId);
  if (!rewards) return null;
  const { current, doneThisWeek, jokerHolds } = rewards.streak;
  const rhythm = rewards.families.find((family) => family.key === 'regularite');
  const path = rewards.families.find((family) => family.key === 'parcours');
  const strip = current >= 2 && !doneThisWeek
    ? { family: rhythm, title: `Votre série : ${current} semaines`, text: jokerHolds ? 'Votre joker du mois l’a sauvée. Publiez avant dimanche soir pour la garder.' : 'Publiez une preuve avant dimanche soir pour la garder.' }
    : path.next && path.missing <= 2 && !path.missingFollowers
      ? { family: path, title: path.next.label, text: path.missing > 1 ? 'Encore deux preuves pour gagner cette médaille.' : 'Encore une preuve pour gagner cette médaille.' }
      : null;
  if (!strip) return null;
  const level = strip.family === path ? path.next : rhythm.current || rhythm.next;
  return (
    <Link to={rewardsUrl(userId, strip.family.key)} className="starter-strip">
      <Medal family={strip.family} level={level} locked={false} size={42} />
      <span className="grow"><strong>{strip.title}</strong><span>{strip.text}</span></span>
      <Icon name="chevron_right" />
    </Link>
  );
}

/**
 * Image de la médaille à partager. `medal` : { family, level }, ou null. Le
 * dessin affiché dans `from` sert de modèle.
 */
export function ShareMedalSheet({ user, medal, from, onClose }) {
  const link = `${PUBLIC_SITE}/i/${user.id}`;
  const draw = () => drawMedalStory({
    svg: document.querySelector(`${from} svg.medal`),
    metal: medal.level.metal,
    name: displayName(user),
    heading: 'Médaille gagnée',
    title: medal.level.label,
    text: levelCondition(medal.family, medal.level),
    link: 'xera1.xyz',
  });
  return <ShareImageSheet open={Boolean(medal)} onClose={onClose} title="Partager ma médaille" draw={draw} fileName={`xera1-medaille-${medal?.level.key}.jpg`} link={link} />;
}

const CHECK_DELAY_MS = 1600;

/** Annonce une médaille qui vient d'être gagnée, une seule fois par appareil. */
export function RewardCelebration({ user }) {
  const userId = user.id;
  const [queue, setQueue] = useState([]);
  const [sharing, setSharing] = useState(false);
  const { pathname } = useLocation();
  const path = useRef(pathname);
  path.current = pathname;

  useEffect(() => {
    let alive = true;
    let timer;
    const check = (fresh) => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const rewards = await fetchRewards(userId, { fresh }).catch(() => null);
        // Une autre fenêtre est ouverte : l'annonce attendra la prochaine vérification.
        if (!alive || !rewards) return;
        // Laisse le message « Preuve publiée » se lire d'abord.
        if (document.querySelector('.toast')) return check(false);
        if (document.querySelector('[role="dialog"]')) return;
        const won = newRewards(userId, rewards);
        if (!won.length) return;
        markRewardsSeen(userId, rewards);
        // La page « Mes débuts » fête déjà cette médaille.
        const toShow = won.filter(({ level }) => !(level.key === 'launched' && path.current === '/mes-debuts'));
        setQueue((current) => [...current, ...toShow]);
      }, CHECK_DELAY_MS);
    };
    const onProof = () => check(true);
    const onReply = (event) => event.detail?.change > 0 && check(true);
    check(false);
    window.addEventListener(PROOF_PUBLISHED, onProof);
    window.addEventListener(REPLIES_CHANGED, onReply);
    return () => {
      alive = false;
      clearTimeout(timer);
      window.removeEventListener(PROOF_PUBLISHED, onProof);
      window.removeEventListener(REPLIES_CHANGED, onReply);
    };
  }, [userId]);

  const won = queue[0];
  if (!won) return null;
  const close = () => setQueue((current) => current.slice(1));
  return (
    <>
    <Sheet open onClose={close} labelledBy="reward-won">
      <div className="reward-won" key={won.level.key}>
        <div className="reward-won-medal"><Medal family={won.family} level={won.level} size={148} /></div>
        <span className="eyebrow">Nouvelle médaille</span>
        <h2 id="reward-won">{won.level.label}</h2>
        <p>{levelCondition(won.family, won.level)}. {won.family.next ? `Prochaine étape : « ${won.family.next.label} ».` : 'Vous avez terminé cette famille.'}</p>
        <Button variant="primary" size="lg" block icon="ios_share" onClick={() => setSharing(true)}>Partager ma médaille</Button>
        <Link className="btn btn--block" to={rewardsUrl(userId, won.family.key)} onClick={() => setQueue([])}>Voir mon parcours</Link>
        <Button variant="ghost" block onClick={close}>Continuer</Button>
      </div>
    </Sheet>
    <ShareMedalSheet user={user} medal={sharing ? won : null} from=".reward-won-medal" onClose={() => setSharing(false)} />
    </>
  );
}
