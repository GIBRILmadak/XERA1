import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { TopBar } from '../components/Shell';
import Icon from '../components/Icon';
import Medal from '../components/Medal';
import { levelCondition, missingText, RewardBar, ShareMedalSheet } from '../components/Rewards';
import { Button, CardSkeleton, EmptyState } from '../components/ui';
import { useAuth } from '../contexts/AuthContext';
import { fetchRewards } from '../services/rewards';

const ACTIONS = {
  parcours: { to: '/creer/preuve', icon: 'add_photo_alternate', label: 'Publier une preuve' },
  regularite: { to: '/creer/preuve', icon: 'add_photo_alternate', label: 'Publier ma preuve de la semaine' },
  entraide: { to: '/encourager', icon: 'chat_bubble', label: 'Répondre à un bâtisseur' },
  elan: { to: '/creer/preuve', icon: 'add_photo_alternate', label: 'Publier une preuve' },
  ambassadeur: { to: '/inviter', icon: 'group_add', label: 'Inviter des amis' },
};

function Level({ family, level, isMe }) {
  const isNext = isMe && level === family.next;
  return (
    <li className={`reward-level${level.earned ? ' is-earned' : ''}${isNext ? ' is-next' : ''}`}>
      <Medal family={family} level={level} size={56} shine={isNext} />
      <span className="grow">
        <strong>{level.label}</strong>
        <span>{levelCondition(family, level)}</span>
        {isNext && <RewardBar ratio={family.ratio} label="Progression" />}
        {isNext && <em>{missingText(family)}</em>}
      </span>
      {level.earned && <Icon name="check_circle" filled label="Gagnée" />}
    </li>
  );
}

/** Tout le parcours des médailles d'un membre : ce qui est gagné, la prochaine, et comment l'obtenir. */
export default function RewardsPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [rewards, setRewards] = useState(undefined);
  const [sharing, setSharing] = useState(false);
  const isMe = user?.id === id;

  useEffect(() => {
    let alive = true;
    setRewards(undefined);
    fetchRewards(id).then((value) => alive && setRewards(value)).catch(() => alive && setRewards(null));
    return () => {
      alive = false;
    };
  }, [id]);

  const family = rewards?.families.find((item) => item.key === params.get('famille')) || rewards?.families[0];
  const action = family && ACTIONS[family.key];
  const hero = family && (family.current || family.next);
  const tabs = useRef(null);
  useEffect(() => {
    // Cinq familles : sur téléphone, l'onglet choisi peut être hors de l'écran.
    const tab = tabs.current?.querySelector('[aria-selected="true"]');
    if (tab) tabs.current.scrollLeft = tab.offsetLeft - (tabs.current.clientWidth - tab.offsetWidth) / 2;
  }, [family?.key]);
  return (
    <>
      <TopBar back={`/u/${id}`} title={isMe ? 'Mes récompenses' : 'Récompenses'} />
      <main className="main rewards-page">
        {rewards === undefined ? <CardSkeleton /> : rewards === null ? (
          <EmptyState art="connection" title="Récompenses indisponibles" text="Vérifiez votre connexion puis réessayez." />
        ) : (
          <>
            <div className="chip-row" role="tablist" ref={tabs} aria-label="Familles de médailles">
              {rewards.families.map((item) => (
                <button key={item.key} role="tab" aria-selected={item === family} className={`chip${item === family ? ' is-active' : ''}`} onClick={() => setParams({ famille: item.key }, { replace: true })}>
                  {item.title}
                </button>
              ))}
            </div>
            <section className="card reward-hero" key={family.key}>
              <Medal family={family} level={hero} size={132} />
              <h1>{family.current ? family.current.label : 'Pas encore de médaille'}</h1>
              <p>{family.text}</p>
              {isMe && family.next && (
                <div className="reward-hero-next">
                  <span><strong>{missingText(family)}</strong> {`pour la médaille « ${family.next.label} »`}</span>
                  <RewardBar ratio={family.ratio} label="Progression" />
                </div>
              )}
              {isMe && family.key === 'regularite' && (
                <p className="reward-week">
                  <Icon name={rewards.streak.doneThisWeek ? 'check_circle' : 'schedule'} size={17} />{' '}
                  {rewards.streak.doneThisWeek ? 'Votre preuve de cette semaine est publiée.' : rewards.streak.jokerHolds ? 'Votre joker du mois a sauvé votre série. Publiez avant dimanche soir pour la garder.' : 'Rien de publié cette semaine : vous avez jusqu’à dimanche soir.'}
                </p>
              )}
              {isMe && family.next && !(family.key === 'regularite' && rewards.streak.doneThisWeek) && <Link to={action.to} className="btn btn--primary btn--block"><Icon name={action.icon} /> {action.label}</Link>}
              {isMe && family.current && <Button block icon="ios_share" onClick={() => setSharing(true)}>Partager ma médaille</Button>}
              {!isMe && <Link to={user ? `/u/${user.id}/recompenses?famille=${family.key}` : '/connexion?mode=inscription'} className="btn btn--block">{user ? 'Voir mes récompenses' : 'Gagner mes médailles'}</Link>}
            </section>
            <ol className="reward-path">
              {family.levels.map((level) => <Level key={level.key} family={family} level={level} isMe={isMe} />)}
            </ol>
            {isMe && <ShareMedalSheet user={user} medal={sharing && family.current ? { family, level: family.current } : null} from=".reward-hero" onClose={() => setSharing(false)} />}
          </>
        )}
      </main>
    </>
  );
}
