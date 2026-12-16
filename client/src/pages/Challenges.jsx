import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { TopBar } from '../components/Shell';
import Icon from '../components/Icon';
import { Button, CardSkeleton, EmptyState } from '../components/ui';
import { useAuth } from '../contexts/AuthContext';
import { useUi } from '../contexts/UiContext';
import { shareLink } from '../lib/share';
import { PUBLIC_SITE } from '../services/api';
import { fetchMySquads, fetchSquadBoard, inviteUrl, joinSquad, leaveSquad, searchSquads } from '../services/growth';

const KINDS = {
  city: { label: 'Villes', join: 'Choisir ma ville', field: 'Votre ville', example: 'Ex. Goma', empty: 'Aucune ville inscrite pour l’instant.' },
  school: { label: 'Écoles', join: 'Choisir mon école', field: 'Votre école ou université', example: 'Ex. Université de Goma', empty: 'Aucune école inscrite pour l’instant.' },
};

const monthName = (offset) => {
  const now = new Date();
  // Les défis suivent le mois UTC, comme le classement de la base.
  return new Date(now.getUTCFullYear(), now.getUTCMonth() + offset, 1).toLocaleDateString('fr-FR', { month: 'long' });
};
const pointsText = (points) => (points > 1 ? `${points} points` : `${points} point`);
const membersText = (members) => (members > 1 ? `${members} membres` : `${members} membre`);

function JoinForm({ kind, onJoined }) {
  const { toast } = useUi();
  const [name, setName] = useState('');
  const [matches, setMatches] = useState([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => searchSquads(kind, name).then((rows) => alive && setMatches(rows)).catch(() => {}), 250);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [kind, name]);

  async function join(value) {
    setBusy(true);
    try {
      await joinSquad(kind, value);
      toast('success', `Vous jouez pour ${value}`, 'Vos preuves comptent à partir d’aujourd’hui.');
      onJoined();
    } catch (error) {
      toast('error', 'Inscription impossible', error.message);
      setBusy(false);
    }
  }

  return (
    <form className="squad-form" onSubmit={(event) => { event.preventDefault(); join(name.trim()); }}>
      <label htmlFor="squad-name">{KINDS[kind].field}</label>
      <div className="squad-form-line">
        <input id="squad-name" className="input" value={name} onChange={(event) => setName(event.target.value)} placeholder={KINDS[kind].example} minLength={2} maxLength={60} autoComplete="off" required />
        <Button variant="primary" loading={busy} disabled={name.trim().length < 2}>Rejoindre</Button>
      </div>
      {matches.length > 0 && (
        <div className="squad-matches">
          {matches.map((row) => <button type="button" key={row.id} className="chip" disabled={busy} onClick={() => join(row.name)}>{row.name}</button>)}
        </div>
      )}
      <p className="muted">Ce choix n’est pas affiché sur votre profil.</p>
    </form>
  );
}

/** Les deux premiers, face à face. */
function Duel({ rows }) {
  const [first, second] = rows;
  const share = (first.points / (first.points + second.points)) * 100;
  return (
    <section className="card duel" aria-label="Le duel du mois">
      <span className="eyebrow">Le duel du mois</span>
      <div className="duel-names"><strong>{first.name}</strong><span>contre</span><strong>{second.name}</strong></div>
      <div className="duel-bar" aria-hidden="true"><i style={{ width: `${Math.min(88, share)}%` }} /></div>
      <div className="duel-points"><span>{first.points}</span><span>{second.points}</span></div>
      <p>{first.points === second.points ? 'Égalité parfaite : la prochaine preuve fait la différence.' : `${second.name} a ${pointsText(first.points - second.points)} de retard.`}</p>
    </section>
  );
}

/** Défis du mois entre écoles et entre villes. */
export default function Challenges() {
  const { user } = useAuth();
  const { toast } = useUi();
  const [kind, setKind] = useState('city');
  const [data, setData] = useState(undefined); // { board, mine, winner }
  const [changing, setChanging] = useState(false);
  const userId = user?.id;

  const load = useCallback(async () => {
    const [board, mine, last] = await Promise.all([fetchSquadBoard(kind), userId ? fetchMySquads(userId) : {}, fetchSquadBoard(kind, -1)]);
    return { board, mine, winner: last[0]?.points > 0 ? last[0] : null };
  }, [kind, userId]);

  useEffect(() => {
    let alive = true;
    setData(undefined);
    setChanging(false);
    load().then((value) => alive && setData(value)).catch(() => alive && setData(null));
    return () => {
      alive = false;
    };
  }, [load]);

  const refresh = () => load().then((value) => {
    setData(value);
    setChanging(false);
  }).catch(() => setData(null));

  const { board = [], mine = {}, winner } = data || {};
  const squad = mine[kind];
  const row = squad && board.find((item) => item.squad_id === squad.id);
  const active = board.filter((item) => item.points > 0);

  async function recruit() {
    try {
      const text = squad
        ? `${squad.name} a besoin de toi ce mois-ci sur XERA1 : publie ce que tu construis, chaque jour compte.`
        : 'Quelle ville construit le plus ce mois-ci ? Rejoins-nous sur XERA1 :';
      if ((await shareLink({ url: user ? inviteUrl(user.id) : `${PUBLIC_SITE}/defis`, text })) === 'copied') toast('success', 'Lien copié', 'Envoyez-le à votre groupe.');
    } catch {
      toast('error', 'Copie impossible');
    }
  }

  async function leave() {
    if (!window.confirm(`Ne plus jouer pour ${squad.name} ?`)) return;
    try {
      await leaveSquad(user.id, kind);
      await refresh();
    } catch (error) {
      toast('error', 'Action impossible', error.message);
    }
  }

  return (
    <>
      <TopBar back title="Défis du mois" />
      <main className="main growth-page">
        <div className="chip-row" role="tablist" aria-label="Type de défi">
          {Object.entries(KINDS).map(([key, info]) => (
            <button key={key} role="tab" aria-selected={key === kind} className={`chip${key === kind ? ' is-active' : ''}`} onClick={() => setKind(key)}>{info.label}</button>
          ))}
        </div>
        {data === undefined ? <CardSkeleton /> : data === null ? (
          <EmptyState art="connection" title="Défis indisponibles" text="Vérifiez votre connexion ou réessayez plus tard." />
        ) : (
          <>
            {active.length > 1 && <Duel rows={active} />}
            {!user ? (
              <section className="card growth-hero">
                <h1>Faites gagner votre ville</h1>
                <p>Chaque jour où vous publiez une preuve rapporte un point.</p>
                <Link to="/connexion?mode=inscription&redirect=%2Fdefis" className="btn btn--primary btn--block">Rejoindre le défi</Link>
              </section>
            ) : squad && !changing ? (
              <section className="card card--pad squad-mine">
                <span>
                  <small className="muted">Vous jouez pour</small>
                  <strong>{squad.name}</strong>
                  <span className="muted">{row?.points ? `${row.rank === 1 ? '1re place' : `${row.rank}e place`} · ${pointsText(row.points)} · ${membersText(row.members)}` : 'Pas encore de point ce mois-ci'}</span>
                </span>
                <div className="project-circle-actions">
                  <Link to="/creer/preuve" className="btn btn--primary"><Icon name="add_photo_alternate" /> Publier une preuve</Link>
                  <Button icon="group_add" onClick={recruit}>Appeler du renfort</Button>
                </div>
                <div className="squad-links">
                  <button type="button" onClick={() => setChanging(true)}>Changer</button>
                  <button type="button" onClick={leave}>Quitter</button>
                </div>
              </section>
            ) : (
              <section className="card card--pad">
                <h2 className="squad-title">{KINDS[kind].join}</h2>
                <JoinForm key={kind} kind={kind} onJoined={refresh} />
              </section>
            )}

            <div className="section-title"><h2>{`Classement de ${monthName(0)}`}</h2></div>
            {board.length === 0 ? <p className="muted">{KINDS[kind].empty}</p> : (
              <ol className="card squad-board">
                {board.map((item) => (
                  <li key={item.squad_id} className={item.squad_id === squad?.id ? 'is-mine' : ''}>
                    <b className={item.rank <= 3 && item.points ? `is-top-${item.rank}` : ''}>{item.rank}</b>
                    <span className="grow"><strong>{item.name}</strong><span className="muted">{membersText(item.members)}</span></span>
                    <span>{pointsText(item.points)}</span>
                  </li>
                ))}
              </ol>
            )}
            {winner && <p className="growth-note card"><Icon name="emoji_events" filled /><span>{`Vainqueur de ${monthName(-1)} : ${winner.name}, avec ${pointsText(winner.points)}.`}</span></p>}
            <p className="muted squad-rule">Un point par membre et par jour avec une preuve : publier dix fois le même jour ne rapporte rien de plus. Le compteur repart à zéro chaque mois.</p>
          </>
        )}
      </main>
    </>
  );
}
