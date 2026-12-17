import { createContext, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import Icon from './Icon';
import { Avatar, Button, IconButton, Sheet } from './ui';
import { useAuth } from '../contexts/AuthContext';
import { useUnread } from '../hooks/useUnread';
import { hideMenuDot, showMenuDot } from '../lib/menuDot';
import FataCelebration from './FataCelebration';
import { RewardCelebration } from './Rewards';
import { BonusCelebration } from './BonusNews';
import BrandLoader from './BrandLoader';
import SuspensionNotice from './SuspensionNotice';
import { isFeedScrollTrackingActive, pauseFeedScrollTracking, resumeFeedScrollTracking } from '../services/feedViewState';

const NAV = [
  { to: '/', icon: 'home', label: 'Accueil', end: true },
  { to: '/explorer', icon: 'explore', label: 'Explorer' },
  { to: '/messages', icon: 'chat_bubble', label: 'Messages', badgeKey: 'messages' },
  { to: '/notifications', icon: 'notifications', label: 'Notifications', badgeKey: 'notifications' },
];

/** Menu du téléphone : ce que la barre latérale offre sur ordinateur, et les pages des Réglages. */
const MENU = [
  { to: 'rewards', icon: 'workspace_premium', label: 'Mes récompenses', auth: true },
  { to: '/inviter', icon: 'group_add', label: 'Inviter des amis', auth: true },
  { to: '/defis', icon: 'groups', label: 'Défis du mois' },
  { to: '/vendredi', icon: 'campaign', label: 'Vendredi, je montre' },
  { to: '/bilan', icon: 'calendar_month', label: 'Bilan du mois', auth: true },
  { to: '/fata', icon: 'emoji_events', label: 'Challenge Fata' },
  { to: '/encourager', icon: 'favorite', label: 'Nouveaux bâtisseurs à encourager', auth: true },
  { to: '/talents', icon: 'person_search', label: 'Talent Explorer' },
  { to: '/statistiques', icon: 'insights', label: 'Statistiques', auth: true },
  { to: '/espace-createur', icon: 'account_balance_wallet', label: 'Espace créateur', auth: true },
  { to: '/abonnements', icon: 'verified', label: 'Abonnements' },
  { to: '/reglages', icon: 'settings', label: 'Réglages' },
];

const OpenMenuContext = createContext(null); // { open, dot }

export function Brand({ compact = false }) {
  return (
    <Link to="/" className="brand" aria-label="XERA1, accueil">
      <img src="/icons/logo.png" alt="" />
      {!compact && <span>XERA1</span>}
    </Link>
  );
}

/** Barre du haut : titre de page, retour éventuel et actions à droite. Sans retour, le téléphone y trouve aussi le menu. */
export function TopBar({ title, back, actions, brand = false, menu = !back }) {
  const navigate = useNavigate();
  const menuButton = useContext(OpenMenuContext);
  const [scrolled, setScrolled] = useState(false);
  const [hidden, setHidden] = useState(false);
  const topbarRef = useRef(null);
  useEffect(() => {
    let previousY = window.scrollY;
    let direction = 0;
    let distance = 0;
    let frame = 0;

    const updateScrollState = () => {
      frame = 0;
      // Le rebond en bout de page (iPhone) n'est pas un défilement.
      const currentY = Math.min(Math.max(0, window.scrollY), Math.max(0, document.documentElement.scrollHeight - window.innerHeight));
      const delta = currentY - previousY;
      previousY = currentY;
      setScrolled(currentY > 4);

      if (currentY <= 18 || topbarRef.current?.querySelector(':focus-visible')) {
        direction = 0;
        distance = 0;
        setHidden(false);
        return;
      }
      if (delta === 0) return;

      const nextDirection = Math.sign(delta);
      distance = nextDirection === direction ? distance + Math.abs(delta) : Math.abs(delta);
      direction = nextDirection;

      const threshold = nextDirection > 0 ? 14 : 7;
      if (distance >= threshold) {
        setHidden(nextDirection > 0);
        distance = 0;
      }
    };

    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(updateScrollState);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);
  useEffect(() => {
    const root = document.documentElement;
    if (hidden) root.setAttribute('data-topbar-hidden', 'true');
    else root.removeAttribute('data-topbar-hidden');
    return () => root.removeAttribute('data-topbar-hidden');
  }, [hidden]);
  return (
    <header
      ref={topbarRef}
      className={`topbar${scrolled ? ' is-scrolled' : ''}${hidden ? ' is-hidden' : ''}`}
      aria-hidden={hidden || undefined}
      inert={hidden}
    >
      {back && (
        <IconButton
          icon="arrow_back"
          label="Retour"
          onClick={() => (window.history.length > 1 ? navigate(-1) : navigate(typeof back === 'string' ? back : '/'))}
        />
      )}
      {brand ? (
        <div className="mobile-only" style={{ flex: 1 }}>
          <Brand />
        </div>
      ) : (
        <div className="page-title">{title}</div>
      )}
      {brand && <div className="page-title desktop-only">{title}</div>}
      {actions}
      {menu && menuButton && (
        <span className="menu-button mobile-only">
          <IconButton icon="apps" label={menuButton.dot ? 'Menu, un cadeau à découvrir' : 'Menu'} onClick={menuButton.open} />
          {menuButton.dot && <i className="menu-dot" aria-hidden="true" />}
        </span>
      )}
    </header>
  );
}

function CreateSheet({ open, onClose, feedUserId }) {
  const navigate = useNavigate();
  const go = (path) => {
    if (feedUserId) pauseFeedScrollTracking(feedUserId, window.scrollY);
    onClose();
    navigate(path);
  };
  return (
    <Sheet open={open} onClose={onClose} title="Créer">
      <div className="list">
        <button className="list-item" onClick={() => go('/creer/preuve')}>
          <span className="lead-icon">
            <Icon name="add_photo_alternate" />
          </span>
          <span className="grow">
            <span className="title" style={{ display: 'block' }}>Nouvelle preuve</span>
            <span className="sub">Montrez ce que vous avez fait aujourd'hui</span>
          </span>
          <Icon name="chevron_right" />
        </button>
        <button className="list-item" onClick={() => go('/creer/arc')}>
          <span className="lead-icon">
            <Icon name="flag" />
          </span>
          <span className="grow">
            <span className="title" style={{ display: 'block' }}>Nouvel ARC</span>
            <span className="sub">Lancez un projet avec ses jalons</span>
          </span>
          <Icon name="chevron_right" />
        </button>
        <button className="list-item" onClick={() => go('/live/nouveau')}>
          <span className="lead-icon">
            <Icon name="sensors" />
          </span>
          <span className="grow">
            <span className="title" style={{ display: 'block' }}>Lancer un live</span>
            <span className="sub">Construisez en direct avec votre communauté</span>
          </span>
          <Icon name="chevron_right" />
        </button>
      </div>
    </Sheet>
  );
}

function MenuSheet({ open, onClose, user }) {
  return (
    <Sheet open={open} onClose={onClose} title="Menu">
      <nav className="list" aria-label="Toutes les pages">
        {MENU.filter((item) => user || !item.auth).map((item) => (
          <Link key={item.to} to={item.to === 'rewards' ? `/u/${user.id}/recompenses` : item.to} className="list-item" onClick={onClose}>
            <span className="lead-icon"><Icon name={item.icon} /></span>
            <span className="grow title">{item.label}</span>
            {item.to === '/inviter' && <span className="menu-gift">Cadeau</span>}
            <Icon name="chevron_right" />
          </Link>
        ))}
      </nav>
    </Sheet>
  );
}

export default function Shell() {
  const { user } = useAuth();
  const location = useLocation();
  const unread = useUnread(user);
  const [createOpen, setCreateOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuDot, setMenuDot] = useState(false);
  const userId = user?.id;
  const openMenu = useCallback(() => {
    setMenuOpen(true);
    if (userId) hideMenuDot(userId);
    setMenuDot(false);
  }, [userId]);
  const menuButton = useMemo(() => ({ open: openMenu, dot: menuDot }), [openMenu, menuDot]);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const meHref = user ? `/u/${user.id}` : '/connexion';
  const previousPath = useRef(location.pathname);

  useEffect(() => {
    if (previousPath.current === '/' && location.pathname !== '/' && isFeedScrollTrackingActive()) {
      pauseFeedScrollTracking(user?.id, window.scrollY);
    } else if (location.pathname === '/') {
      resumeFeedScrollTracking();
    }
    previousPath.current = location.pathname;
    if (location.pathname !== '/') window.scrollTo({ top: 0 });
  }, [location.pathname, user?.id]);

  useEffect(() => {
    if (userId && location.pathname === '/inviter') hideMenuDot(userId, true);
    setMenuDot(showMenuDot(userId));
  }, [location.pathname, userId]);

  const pageClass = /^\/messages\/.+/.test(location.pathname) ? ' is-chat'
    : location.pathname === '/live/nouveau' ? ' is-live-setup'
      : location.pathname.startsWith('/live/') ? ' is-live' : '';

  // Rien ne s'ouvre par-dessus un live : les félicitations attendent qu'on en sorte.
  const celebrate = user && !pageClass.startsWith(' is-live');

  const requireAuth = (fn) => () => (user ? fn() : null);

  // Visiteur sur l'accueil : page de présentation plein écran, sans la navigation de l'appli.
  if (user === null && location.pathname === '/') return <Outlet />;

  return (
    <div className={`app shell${pageClass}`}>
      <aside className="sidebar">
        <Brand />
        <nav aria-label="Navigation principale">
          {NAV.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `side-link${isActive ? ' is-active' : ''}`}>
              {({ isActive }) => (
                <>
                  <Icon name={item.icon} filled={isActive} />
                  {item.label}
                  {item.badgeKey && unread[item.badgeKey] > 0 && <span className="count">{unread[item.badgeKey]}</span>}
                </>
              )}
            </NavLink>
          ))}
          {user && (
            <NavLink to={`/u/${user.id}/recompenses`} className={({ isActive }) => `side-link${isActive ? ' is-active' : ''}`}>
              {({ isActive }) => (
                <>
                  <Icon name="workspace_premium" filled={isActive} />
                  Mes récompenses
                </>
              )}
            </NavLink>
          )}
          <NavLink to="/defis" className={({ isActive }) => `side-link${isActive ? ' is-active' : ''}`}>
            {({ isActive }) => (
              <>
                <Icon name="groups" filled={isActive} />
                Défis du mois
              </>
            )}
          </NavLink>
          {user && (
            <NavLink to="/inviter" className={({ isActive }) => `side-link${isActive ? ' is-active' : ''}`}>
              {({ isActive }) => (
                <>
                  <Icon name="group_add" filled={isActive} />
                  Inviter des amis
                  <span className="menu-gift">Cadeau</span>
                </>
              )}
            </NavLink>
          )}
          <NavLink to="/fata" className={({ isActive }) => `side-link${isActive ? ' is-active' : ''}`}>
            {({ isActive }) => (
              <>
                <Icon name="emoji_events" filled={isActive} />
                Challenge Fata
              </>
            )}
          </NavLink>
          <NavLink to="/reglages" className={({ isActive }) => `side-link${isActive ? ' is-active' : ''}`}>
            {({ isActive }) => (
              <>
                <Icon name="settings" filled={isActive} />
                Réglages
              </>
            )}
          </NavLink>
        </nav>
        {user && (
          <Button variant="primary" size="lg" icon="add" className="create-btn" onClick={() => setCreateOpen(true)}>
            Créer
          </Button>
        )}
        <div className="me">
          {user ? (
            <NavLink to={meHref} end className={({ isActive }) => `side-link${isActive ? ' is-active' : ''}`} style={{ height: 60 }}>
              <Avatar user={user} size={34} />
              <span className="grow" style={{ overflow: 'hidden' }}>
                <span style={{ display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {user.name || 'Mon profil'}
                </span>
                <span className="muted" style={{ fontSize: 12, fontWeight: 500 }}>
                  Voir mon profil
                </span>
              </span>
            </NavLink>
          ) : (
            <Button variant="primary" block icon="login" onClick={() => (window.location.href = '/connexion')}>
              Se connecter
            </Button>
          )}
        </div>
      </aside>

      <div>
        <Suspense
          fallback={(
            <main className="main" role="status" aria-live="polite" aria-busy="true">
            <div className="shell-loading">
              <BrandLoader label="Chargement de la page…" />
            </div>
            </main>
          )}
        >
          {location.pathname === '/' && <div className="main suspension-slot"><SuspensionNotice user={user} /></div>}
          <OpenMenuContext.Provider value={menuButton}>
            <Outlet />
          </OpenMenuContext.Provider>
        </Suspense>
      </div>

      <nav className="bottombar" aria-label="Navigation principale">
        <NavLink to="/" end className={({ isActive }) => (isActive ? 'is-active' : '')}>
          {({ isActive }) => (
            <>
              <span className="pill">
                <Icon name="home" filled={isActive} />
              </span>
              Accueil
            </>
          )}
        </NavLink>
        <NavLink to="/explorer" className={({ isActive }) => (isActive ? 'is-active' : '')}>
          {({ isActive }) => (
            <>
              <span className="pill">
                <Icon name="explore" filled={isActive} />
              </span>
              Explorer
            </>
          )}
        </NavLink>
        {user ? (
          <button className="create" onClick={requireAuth(() => setCreateOpen(true))} aria-label="Créer">
            <span className="pill">
              <Icon name="add" />
            </span>
          </button>
        ) : (
          <NavLink to="/connexion" className="create" aria-label="Se connecter">
            <span className="pill">
              <Icon name="login" />
            </span>
          </NavLink>
        )}
        <NavLink to="/messages" className={({ isActive }) => (isActive ? 'is-active' : '')}>
          {({ isActive }) => (
            <>
              <span className="pill">
                <Icon name="chat_bubble" filled={isActive} />
              </span>
              {unread.messages > 0 && <span className="nav-dot" />}
              Messages
            </>
          )}
        </NavLink>
        {user && (
          <NavLink to="/notifications" aria-label="Notifications" className={({ isActive }) => (isActive ? 'is-active' : '')}>
            {({ isActive }) => (
              <>
                <span className="pill">
                  <Icon name="notifications" filled={isActive} />
                </span>
                {unread.notifications > 0 && <span className="nav-dot" />}
                Notifs
              </>
            )}
          </NavLink>
        )}
        <NavLink to={meHref} className={({ isActive }) => (isActive ? 'is-active' : '')}>
          {({ isActive }) => (
            <>
              <span className="pill">
                {user ? <Avatar user={user} size={26} ring={isActive} /> : <Icon name="person" />}
              </span>
              Profil
            </>
          )}
        </NavLink>
      </nav>

      <CreateSheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        feedUserId={location.pathname === '/' ? user?.id : null}
      />
      <MenuSheet open={menuOpen} onClose={closeMenu} user={user} />
      {celebrate && <FataCelebration />}
      {celebrate && <RewardCelebration user={user} />}
      {celebrate && <BonusCelebration user={user} />}
    </div>
  );
}
