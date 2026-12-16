import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Icon from './Icon';
import { isShowTime, monthKey, recapIsWaiting } from '../lib/recap';
import { fetchMemory, fetchRecap } from '../services/moments';

/** Un seul moment à la fois en tête du fil : bilan du mois, souvenir, puis rendez-vous du vendredi. */
export default function HomeMoment({ userId }) {
  const [moment, setMoment] = useState(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      if (recapIsWaiting(userId)) {
        const recap = await fetchRecap(userId, monthKey(-1)).catch(() => null);
        if (recap?.proofs) return { kind: 'recap' };
      }
      const memory = await fetchMemory(userId).catch(() => null);
      if (memory) return { kind: 'memory', memory };
      return isShowTime() ? { kind: 'friday' } : null;
    })().then((value) => alive && setMoment(value));
    return () => {
      alive = false;
    };
  }, [userId]);

  if (!moment) return null;
  if (moment.kind === 'memory') {
    const { memory } = moment;
    return (
      <Link to={`/share/${memory.id}`} className="starter-strip">
        {memory.media_url && memory.type !== 'video' ? <img className="strip-thumb" src={memory.media_url} alt="" /> : <span className="starter-strip-icon"><Icon name="history" /></span>}
        <span className="grow"><strong>Il y a 3 mois, vous en étiez là</strong><span className="strip-line">{memory.title}</span></span>
        <Icon name="chevron_right" />
      </Link>
    );
  }
  const recap = moment.kind === 'recap';
  return (
    <Link to={recap ? `/bilan?mois=${monthKey(-1)}` : '/vendredi'} className="starter-strip">
      <span className="starter-strip-icon"><Icon name={recap ? 'insights' : 'campaign'} filled /></span>
      <span className="grow">
        <strong>{recap ? 'Votre bilan du mois est prêt' : 'Vendredi, je montre'}</strong>
        <span>{recap ? 'Vos chiffres et une image à partager.' : 'Montrez votre avancée de la semaine et découvrez celles des autres.'}</span>
      </span>
      <Icon name="chevron_right" />
    </Link>
  );
}
