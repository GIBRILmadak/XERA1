import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { TopBar } from '../components/Shell';
import Icon from '../components/Icon';
import Medal from '../components/Medal';
import ShareImageSheet from '../components/ShareImageSheet';
import { missingText, RewardBar, useRewards } from '../components/Rewards';
import { Avatar, Badge, Button, CardSkeleton, UserName } from '../components/ui';
import { useAuth } from '../contexts/AuthContext';
import { useUi } from '../contexts/UiContext';
import { ambassadorPoints, POINTS_PER_FRIEND, REWARDED_FRIENDS, rewardsLeft } from '../lib/ambassador';
import { displayName } from '../lib/format';
import { drawMedalStory } from '../lib/medalImage';
import { shareLink, whatsappUrl } from '../lib/share';
import { fetchMyReferrals, fetchPlanBonuses, fetchReferralCount, inviteUrl } from '../services/growth';

const INVITE_TEXT = 'Je montre ce que je construis sur XERA1, étape par étape. Rejoins-moi :';
const shortDate = (value) => new Date(value).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });

/** « Inviter des amis » : mon lien, la règle, mes invités et mes jours offerts. */
export default function InviteFriends() {
  const { user } = useAuth();
  const { toast } = useUi();
  const rewards = useRewards(user.id);
  const [friends, setFriends] = useState(undefined);
  const [bonuses, setBonuses] = useState([]);
  const [invited, setInvited] = useState(0);
  const [showing, setShowing] = useState(false);
  const url = inviteUrl(user.id);

  useEffect(() => {
    let alive = true;
    fetchMyReferrals(user.id).then((rows) => alive && setFriends(rows)).catch(() => alive && setFriends(null));
    fetchPlanBonuses(user.id).then((rows) => alive && setBonuses(rows));
    fetchReferralCount(user.id).then((count) => alive && setInvited(count || 0)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [user.id]);

  async function share() {
    try {
      if ((await shareLink({ url, text: INVITE_TEXT })) === 'copied') toast('success', 'Lien copié', 'Collez-le dans une conversation ou un statut.');
    } catch {
      toast('error', 'Copie impossible', url);
    }
  }

  const family = rewards?.families.find((item) => item.key === 'ambassadeur');
  const lastDay = bonuses.map((bonus) => bonus.ends_at).filter((end) => end && Date.parse(end) > Date.now()).sort().at(-1);
  const waiting = bonuses.filter((bonus) => !bonus.starts_at).reduce((days, bonus) => days + bonus.days, 0);
  const points = ambassadorPoints(invited);
  const left = rewardsLeft(bonuses);
  const drawCard = () => drawMedalStory({
    svg: document.querySelector('.ambassador-card svg.medal'),
    metal: family.current.metal,
    name: displayName(user),
    heading: 'Ambassadeur XERA1',
    title: `${points} points`,
    text: invited > 1 ? `${invited} personnes construisent sur XERA1 grâce à moi.` : 'Une personne construit sur XERA1 grâce à moi.',
    link: 'xera1.xyz',
  });
  return (
    <>
      <TopBar back title="Inviter des amis" />
      <main className="main growth-page">
        <section className="card growth-hero">
          <h1>{left > 0 ? '7 jours de Medium pour votre ami, 7 jours pour vous' : `7 jours de Medium pour votre ami, ${POINTS_PER_FRIEND} points pour vous`}</h1>
          <ol className="invite-steps">
            <li>Vous envoyez votre lien.</li>
            <li>Votre ami crée son compte et publie une première preuve.</li>
            <li>{left > 0 ? `Vous recevez tous les deux 7 jours de Medium, et vous gagnez ${POINTS_PER_FRIEND} points d’ambassadeur.` : `Votre ami reçoit 7 jours de Medium et vous gagnez ${POINTS_PER_FRIEND} points d’ambassadeur.`}</li>
          </ol>
          <div className="invite-link"><Icon name="link" /><span>{url.replace('https://', '')}</span></div>
          <Button variant="primary" size="lg" block icon="ios_share" onClick={share}>Partager mon lien</Button>
          <a className="btn btn--block" href={whatsappUrl(INVITE_TEXT, url)} target="_blank" rel="noreferrer"><Icon name="chat_bubble" /> Envoyer sur WhatsApp</a>
        </section>

        <section className="card ambassador-card">
          {family?.current && <Medal family={family} level={family.current} size={76} />}
          <div className="grow">
            <span className="eyebrow">Mes points d’ambassadeur</span>
            <strong className="ambassador-points">{points}</strong>
          </div>
          <div className="ambassador-slots" aria-hidden="true">
            {Array.from({ length: REWARDED_FRIENDS }, (_, index) => <i key={index} className={index < REWARDED_FRIENDS - left ? 'is-won' : ''} />)}
          </div>
          <p>{left > 1 ? `Encore ${left} récompenses de 7 jours à gagner.` : left === 1 ? 'Encore une récompense de 7 jours à gagner.' : 'Vos 3 récompenses de 7 jours sont gagnées. Vos points, eux, continuent de monter.'}</p>
          {family?.current && points > 0 && <Button block icon="ios_share" onClick={() => setShowing(true)}>Montrer ma carte d’ambassadeur</Button>}
        </section>

        {(lastDay || waiting > 0) && (
          <section className="card growth-note">
            <Icon name="verified" filled />
            <div>
              {lastDay && <strong>{`Jours offerts actifs jusqu’au ${shortDate(lastDay)}`}</strong>}
              {waiting > 0 && <p>{`${waiting} jours en réserve : ils démarrent à la fin de votre abonnement actuel.`}</p>}
            </div>
          </section>
        )}

        {family && (
          <Link to={`/u/${user.id}/recompenses?famille=ambassadeur`} className="starter-strip">
            <Medal family={family} level={family.current || family.next} size={48} />
            <span className="grow">
              <strong>{(family.next || family.current).label}</strong>
              {family.next && <span>{missingText(family)}</span>}
              {family.next && <RewardBar ratio={family.ratio} label="Progression" />}
            </span>
            <Icon name="chevron_right" />
          </Link>
        )}

        <div className="section-title"><h2>Mes invités</h2></div>
        {friends === undefined ? <CardSkeleton /> : friends === null ? (
          <p className="muted">La liste est indisponible pour le moment.</p>
        ) : friends.length === 0 ? (
          <p className="muted">Personne pour l’instant. Commencez par une personne qui construit déjà quelque chose.</p>
        ) : (
          <div className="card list growth-list">
            {friends.filter((row) => row.user).map((row) => (
              <Link key={row.user.id} to={`/u/${row.user.id}`} className="list-item">
                <Avatar user={row.user} size={40} />
                <span className="grow"><UserName user={row.user} /></span>
                {row.rewarded_at ? <Badge tone="success" icon="check_circle">A publié</Badge> : <Badge icon="schedule">Preuve attendue</Badge>}
              </Link>
            ))}
          </div>
        )}

        <section className="growth-rules">
          <h2>Les règles</h2>
          <ul>
            <li>Chaque ami compte une seule fois, même s’il recrée un compte.</li>
            <li>Vos 3 premiers amis qui publient vous donnent chacun 7 jours de Medium. C’est 3 fois en tout.</li>
            <li>{`Chaque ami qui publie vous donne ${POINTS_PER_FRIEND} points d’ambassadeur, sans limite. Les points servent à montrer votre rôle : ils ne s’échangent pas contre de l’argent.`}</li>
            <li>Votre ami reçoit toujours ses 7 jours, même s’il est votre dixième invité.</li>
            <li>Rien n’est facturé à la fin des jours offerts : le compte redevient simplement gratuit.</li>
            <li>Si vous avez déjà un autre abonnement, vos jours attendent sa fin.</li>
          </ul>
        </section>
        <ShareImageSheet open={showing} onClose={() => setShowing(false)} title="Ma carte d’ambassadeur" draw={drawCard} fileName="xera1-ambassadeur.jpg" link={url} />
      </main>
    </>
  );
}
