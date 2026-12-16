import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Code, GraduationCap, HardHat, HeartHandshake, Music, Palette, Scissors, Shapes, Sprout, Store } from 'lucide-react';
import { TopBar } from '../components/Shell';
import Icon from '../components/Icon';
import { Avatar, Button, Skeleton } from '../components/ui';
import { useAuth } from '../contexts/AuthContext';
import { useUi } from '../contexts/UiContext';
import { displayName } from '../lib/format';
import { DOMAINS, domainOf, markWelcomed } from '../lib/starterPath';
import { fetchActiveBuilders } from '../services/community';
import { setFollow, updateProfile } from '../services/data';

const PRESELECTED = 5;
const DOMAIN_ICONS = {
  code: Code, palette: Palette, store: Store, scissors: Scissors, sprout: Sprout,
  hardhat: HardHat, graduation: GraduationCap, music: Music, handshake: HeartHandshake, shapes: Shapes,
};

function DomainIcon({ name }) {
  const Glyph = DOMAIN_ICONS[name];
  return <Glyph size={21} aria-hidden="true" />;
}

/** Premiers pas : son domaine, quelques bâtisseurs à suivre, puis la première preuve. */
export default function Welcome() {
  const { user, setUser } = useAuth();
  const { toast } = useUi();
  const navigate = useNavigate();
  const [domain, setDomain] = useState(() => domainOf(user));
  const [step, setStep] = useState('domain');
  const [members, setMembers] = useState(null);
  const [selected, setSelected] = useState(new Set());
  const [busy, setBusy] = useState(false);

  // Proposé une seule fois, même si la personne s'arrête en route.
  useEffect(() => markWelcomed(user.id), [user.id]);

  useEffect(() => {
    if (step !== 'follow') return undefined;
    let alive = true;
    fetchActiveBuilders(user.id, domain)
      .catch(() => [])
      .then((list) => {
        if (!alive) return;
        setMembers(list.slice(0, 10));
        setSelected(new Set(list.slice(0, PRESELECTED).map((member) => member.id)));
      });
    return () => {
      alive = false;
    };
  }, [step, domain, user.id]);

  async function chooseDomain() {
    setBusy(true);
    try {
      const preferences = { ...(user.profile_preferences || {}), domain: domain.key };
      await updateProfile(user.id, { profile_preferences: preferences });
      setUser((current) => ({ ...current, profile_preferences: preferences }));
    } catch {
      /* le domaine sert seulement à personnaliser : on continue */
    } finally {
      setBusy(false);
      setStep('follow');
    }
  }

  const start = () => navigate('/creer/preuve?etape=1', { replace: true });

  async function follow() {
    setBusy(true);
    const results = await Promise.allSettled([...selected].map((id) => setFollow(user.id, id, true)));
    if (results.some((result) => result.status === 'rejected')) toast('info', 'Certains abonnements n’ont pas abouti', 'Vous pourrez réessayer depuis leur profil.');
    start();
  }

  function toggle(id) {
    setSelected((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  return (
    <>
      <TopBar brand menu={false} actions={<button className="btn btn--ghost btn--sm" onClick={() => navigate('/', { replace: true })}>Plus tard</button>} />
      <main className="main welcome">
        <span className="eyebrow">{step === 'domain' ? 'Bienvenue sur XERA1 · 1/2' : 'Bienvenue sur XERA1 · 2/2'}</span>
        {step === 'domain' ? (
          <>
            <h1>Que construisez-vous ?</h1>
            <p className="muted">Votre choix sert à vous proposer les bonnes personnes et des idées de preuves.</p>
            <div className="welcome-domains" role="radiogroup" aria-label="Votre domaine">
              {DOMAINS.map((item) => (
                <button key={item.key} type="button" role="radio" aria-checked={domain?.key === item.key} className={domain?.key === item.key ? 'is-active' : ''} onClick={() => setDomain(item)}>
                  <DomainIcon name={item.icon} /> {item.label}
                </button>
              ))}
            </div>
            <div className="sticky-actions">
              <Button variant="primary" size="lg" block disabled={!domain} loading={busy} onClick={chooseDomain}>Continuer</Button>
            </div>
          </>
        ) : (
          <>
            <h1>Suivez quelques bâtisseurs</h1>
            <p className="muted">Leurs avancées rempliront votre fil. Touchez une personne pour l’ajouter ou la retirer.</p>
            {members === null ? (
              <div className="stack"><Skeleton height={62} /><Skeleton height={62} /><Skeleton height={62} /></div>
            ) : members.length === 0 ? (
              <p className="muted">Personne à proposer pour le moment : commencez par votre première preuve.</p>
            ) : (
              <div className="list">
                {members.map((member) => (
                  <button key={member.id} type="button" className="list-item" aria-pressed={selected.has(member.id)} onClick={() => toggle(member.id)}>
                    <Avatar user={member} size={42} />
                    <span className="grow welcome-member"><strong>{displayName(member)}</strong>{member.title && <small>{member.title}</small>}</span>
                    <Icon name={selected.has(member.id) ? 'check_circle' : 'add'} filled={selected.has(member.id)} />
                  </button>
                ))}
              </div>
            )}
            <div className="sticky-actions">
              <Button variant="primary" size="lg" block loading={busy} disabled={members === null} onClick={selected.size ? follow : start}>
                {selected.size > 1 ? `Suivre ces ${selected.size} personnes` : selected.size ? 'Suivre cette personne' : 'Passer à ma première preuve'}
              </Button>
            </div>
          </>
        )}
      </main>
    </>
  );
}
