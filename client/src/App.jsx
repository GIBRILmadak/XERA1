import { lazy, Suspense, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigate, useNavigationType, useParams } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { UiProvider, useUi } from './contexts/UiContext';
import { handleNativeAuthCallback } from './services/supabase';
import { apiFetch } from './services/api';
import { playMobileFeedback } from './services/mobileFeedback';
import { flushNativePushRevocation, isNativePushEnabled, NATIVE_PUSH_ERROR_EVENT, NATIVE_PUSH_RECEIVED_EVENT, NATIVE_PUSH_SETTING_EVENT, startNativePush, stopNativePush } from './services/nativePush';
import Shell, { TopBar } from './components/Shell';
import PushRuntime from './components/PushRuntime';
import MotionIllustration from './components/MotionIllustration';
import BrandLoader from './components/BrandLoader';
import { EmptyState } from './components/ui';

import { canUseAdvancedProfileCustomization } from './lib/planEntitlements';
import { hasProfileColors, normalizePrefs } from './lib/profilePrefs';
import { noteScreen } from './lib/visitSource';

const Home = lazy(() => import('./pages/Home'));
const Explore = lazy(() => import('./pages/Explore'));
const ArcDetail = lazy(() => import('./pages/ArcDetail'));
const Profile = lazy(() => import('./pages/Profile'));
const Fata = lazy(() => import('./pages/Fata'));
const CreateArc = lazy(() => import('./pages/CreateArc'));
const CreateProof = lazy(() => import('./pages/CreateProof'));
const Conversation = lazy(() => import('./pages/Messages').then((page) => ({ default: page.Conversation })));
const Inbox = lazy(() => import('./pages/Messages').then((page) => ({ default: page.Inbox })));
const Notifications = lazy(() => import('./pages/Notifications'));
const Settings = lazy(() => import('./pages/Settings'));
const Login = lazy(() => import('./pages/Login'));
const Plans = lazy(() => import('./pages/Plans'));
const Credits = lazy(() => import('./pages/Credits'));
const CreatorSpace = lazy(() => import('./pages/CreatorSpace'));
const Analytics = lazy(() => import('./pages/Analytics'));
const Live = lazy(() => import('./pages/Live'));
const LiveCreate = lazy(() => import('./pages/LiveCreate'));
const ProPage = lazy(() => import('./pages/ProPage'));
const PageCreate = lazy(() => import('./pages/PageCreate'));
const Partners = lazy(() => import('./pages/Partners'));
const Talents = lazy(() => import('./pages/Talents'));
const Admin = lazy(() => import('./pages/Admin'));
const PartnerApiDocs = lazy(() => import('./pages/PartnerApiDocs'));
const PostView = lazy(() => import('./pages/PostView'));
const Welcome = lazy(() => import('./pages/Welcome'));
const Encourage = lazy(() => import('./pages/Encourage'));
const RewardsPage = lazy(() => import('./pages/RewardsPage'));
const InviteFriends = lazy(() => import('./pages/InviteFriends'));
const FriendInvite = lazy(() => import('./pages/InviteLanding').then((page) => ({ default: page.FriendInvite })));
const ProjectInvite = lazy(() => import('./pages/InviteLanding').then((page) => ({ default: page.ProjectInvite })));
const MonthlyRecap = lazy(() => import('./pages/MonthlyRecap'));
const FridayShow = lazy(() => import('./pages/FridayShow'));
const MyTrial = lazy(() => import('./pages/MyTrial'));
const Challenges = lazy(() => import('./pages/Challenges'));
const StarterStory = lazy(() => import('./pages/StarterStory'));
const Legal = lazy(() => import('./pages/Legal'));
const ProfileSettings = lazy(() => import('./pages/ProfileSettings'));

function AccountAmbientTheme() {
  const { user } = useAuth();
  const { theme: uiTheme } = useUi();

  useEffect(() => {
    const eligible = canUseAdvancedProfileCustomization(user);
    const prefs = normalizePrefs(user?.profile_preferences, { allowAdvanced: eligible, uiTheme });
    const root = document.documentElement;

    if (eligible && hasProfileColors(prefs.appearance, uiTheme)) {
      root.style.setProperty('--profile-ambient-primary', prefs.appearance.accent);
      root.style.setProperty('--profile-ambient-secondary', prefs.appearance.secondary);
      root.classList.add('has-profile-ambient');
    } else {
      root.style.removeProperty('--profile-ambient-primary');
      root.style.removeProperty('--profile-ambient-secondary');
      root.classList.remove('has-profile-ambient');
    }

    return () => {
      root.style.removeProperty('--profile-ambient-primary');
      root.style.removeProperty('--profile-ambient-secondary');
      root.classList.remove('has-profile-ambient');
    };
  }, [user, uiTheme]);

  return null;
}

function AppLoading({ label = 'Chargement de la page…' }) {
  return (
    <main className="app-loading">
      <BrandLoader label={label} />
    </main>
  );
}

function NativeLaunchScreen() {
  const [visible, setVisible] = useState(() => Capacitor.isNativePlatform());
  const [leaving, setLeaving] = useState(false);
  const [minimumElapsed, setMinimumElapsed] = useState(false);
  const { loading } = useAuth();

  useEffect(() => {
    if (!visible) return undefined;
    const minimumTimer = window.setTimeout(() => setMinimumElapsed(true), 560);
    const safetyTimer = window.setTimeout(() => setLeaving(true), 3300);
    const removeTimer = window.setTimeout(() => setVisible(false), 3550);
    return () => {
      window.clearTimeout(minimumTimer);
      window.clearTimeout(safetyTimer);
      window.clearTimeout(removeTimer);
    };
  }, [visible]);

  useEffect(() => {
    if (!visible || !minimumElapsed || loading) return undefined;
    setLeaving(true);
    const timer = window.setTimeout(() => setVisible(false), 220);
    return () => window.clearTimeout(timer);
  }, [loading, minimumElapsed, visible]);

  if (!visible) return null;
  return (
    <div className={`native-launch${leaving ? ' is-leaving' : ''}`} role="status" aria-label="Ouverture de XERA1">
      <span className="native-launch__orbit" aria-hidden="true"><img src="/icons/logo-192x192.png" alt="" /></span>
      <strong>XERA1</strong>
      <span>{loading ? 'Préparation de ton espace' : 'Trace tes progrès, à ton rythme.'}</span>
      <span className="native-launch__progress" aria-hidden="true"><i /></span>
    </div>
  );
}

function NativeInteractionFeedback() {
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return undefined;
    const handleClick = (event) => {
      const target = event.target instanceof Element ? event.target : event.target?.parentElement;
      const control = target?.closest('button, a, [role="button"]');
      if (!control || control.matches(':disabled, [aria-disabled="true"]') || control.closest('[data-feedback="none"]')) return;
      playMobileFeedback(control.dataset.feedback || 'tap');
    };
    document.addEventListener('click', handleClick, true);
    return () => document.removeEventListener('click', handleClick, true);
  }, []);
  return null;
}

function NativePushRuntime() {
  const { user } = useAuth();
  const { toast } = useUi();

  useEffect(() => {
    if (!Capacitor.isNativePlatform() || !user?.id) return undefined;
    let active = true;
    const sync = () => {
      void flushNativePushRevocation(user.id);
      if (!isNativePushEnabled()) {
        void stopNativePush();
        return;
      }
      startNativePush(user.id).catch((error) => {
        if (active) toast('error', 'Notifications push indisponibles', error.message || 'Vérifiez la configuration de cet appareil.');
      });
    };
    const onError = (event) => toast('error', 'Notification non synchronisée', event.detail?.message || 'Réessayez plus tard.');
    const onReceived = (event) => {
      const notification = event.detail || {};
      toast('info', notification.title || 'XERA1', notification.body || 'Nouvelle activité sur votre compte.');
    };

    sync();
    window.addEventListener(NATIVE_PUSH_SETTING_EVENT, sync);
    window.addEventListener(NATIVE_PUSH_ERROR_EVENT, onError);
    window.addEventListener(NATIVE_PUSH_RECEIVED_EVENT, onReceived);
    window.addEventListener('online', sync);
    return () => {
      active = false;
      window.removeEventListener(NATIVE_PUSH_SETTING_EVENT, sync);
      window.removeEventListener(NATIVE_PUSH_ERROR_EVENT, onError);
      window.removeEventListener(NATIVE_PUSH_RECEIVED_EVENT, onReceived);
      window.removeEventListener('online', sync);
      void stopNativePush();
    };
  }, [user?.id, toast]);

  return null;
}

function readNetworkState() {
  if (typeof navigator === 'undefined' || navigator.onLine === false) return 'offline';
  const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  if (connection?.effectiveType === 'slow-2g' || connection?.effectiveType === '2g' || connection?.rtt >= 1600) return 'weak';
  return 'online';
}

function NetworkNotice() {
  const [state, setState] = useState(readNetworkState);

  useEffect(() => {
    let recoveryTimer;
    const update = () => {
      const next = readNetworkState();
      setState((current) => {
        if (next === 'online' && (current === 'offline' || current === 'weak')) return 'success';
        return next;
      });
      if (next === 'online') {
        window.clearTimeout(recoveryTimer);
        recoveryTimer = window.setTimeout(() => setState(readNetworkState()), 3600);
      } else {
        window.clearTimeout(recoveryTimer);
      }
    };
    const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    connection?.addEventListener?.('change', update);
    return () => {
      window.clearTimeout(recoveryTimer);
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
      connection?.removeEventListener?.('change', update);
    };
  }, []);

  if (state === 'online') return null;
  const isWeak = state === 'weak';
  const isSuccess = state === 'success';
  const message = isSuccess
    ? 'Connexion rétablie.'
    : isWeak
      ? 'Réseau lent. Certaines actions peuvent prendre plus de temps.'
      : 'Hors connexion. Les éléments déjà chargés restent disponibles.';

  return (
    <aside className={`network-notice network-notice--${state}`} role="status" aria-live="polite" aria-atomic="true">
      <MotionIllustration name="connection" size={38} decorative />
      <span>{message}</span>
    </aside>
  );
}

function RequireAuth({ children }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <AppLoading label="Vérification de la session…" />;
  if (!user) return <Navigate to={`/connexion?redirect=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  return children;
}

/**
 * /profile est l'adresse d'entrée convenue avec Fata
 * (https://xera1.xyz/profile?fata=success&challengeId=…, contrat §3) :
 * avec un contexte Fata on ouvre le challenge, sinon le profil de l'utilisateur.
 */
function ProfileEntry() {
  const { user, loading } = useAuth();
  const { search } = useLocation();
  const { id } = useParams();
  const params = new URLSearchParams(search);
  if (params.get('fata') || params.get('challengeId')) return <Navigate to={`/fata${search}`} replace />;
  // Anciens liens partagés : /profile?user=…&arc=…
  if (params.get('arc')) return <Navigate to={`/arc/${encodeURIComponent(params.get('arc'))}`} replace />;
  const target = id || params.get('user') || params.get('id');
  if (target) return <Navigate to={`/u/${encodeURIComponent(target)}`} replace />;
  if (loading) return null;
  return <Navigate to={user ? `/u/${user.id}` : '/connexion?redirect=/profile'} replace />;
}

/** Anciens liens de live : /stream?id=… */
function LegacyStream() {
  const { search } = useLocation();
  const id = new URLSearchParams(search).get('id');
  return <Navigate to={id ? `/live/${encodeURIComponent(id)}` : '/explorer'} replace />;
}

/** Anciens liens de pages pro : /pagepro?user=<id> ou /pagepro/<slug>. */
function LegacyProPage() {
  const { search } = useLocation();
  const { slug } = useParams();
  const params = new URLSearchParams(search);
  if (params.get('explorer') === '1') return <Navigate to="/talents" replace />;
  const target = slug || params.get('user') || params.get('id') || params.get('pro');
  return <Navigate to={target ? `/page/${encodeURIComponent(target)}` : '/explorer'} replace />;
}

function NotFound() {
  return (
    <>
      <TopBar back title="Page introuvable" />
      <main className="main">
        <EmptyState animation="empty-box" icon="explore_off" title="Cette page n’existe pas" text="Le lien est peut-être ancien ou mal copié." action={<a className="btn btn--primary" href="/">Retour à l’accueil</a>} />
      </main>
    </>
  );
}

function HorizontalWheelScroll() {
  useEffect(() => {
    const handleWheel = (event) => {
      if (event.ctrlKey || event.shiftKey || event.deltaX !== 0 || event.deltaY === 0 || !event.cancelable) return;

      let element = event.target instanceof Element ? event.target : event.target?.parentElement;
      while (element && element !== document.body) {
        const { overflowX } = window.getComputedStyle(element);
        const maxScroll = element.scrollWidth - element.clientWidth;
        if ((overflowX === 'auto' || overflowX === 'scroll') && maxScroll > 0) {
          const canScroll = event.deltaY > 0 ? element.scrollLeft < maxScroll : element.scrollLeft > 0;
          if (canScroll) {
            const multiplier = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? element.clientWidth : 1;
            element.scrollLeft = Math.max(0, Math.min(maxScroll, element.scrollLeft + event.deltaY * multiplier));
            event.preventDefault();
            return;
          }
        }
        element = element.parentElement;
      }
    };

    document.addEventListener('wheel', handleWheel, { passive: false });
    return () => document.removeEventListener('wheel', handleWheel);
  }, []);

  return null;
}

/** Retour de la connexion Google dans l'APK (com.xera.app://auth-callback). */
function NativeAuthReturn() {
  const navigate = useNavigate();
  const { toast } = useUi();
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return undefined;
    let active = true;
    const processed = new Set();
    const processUrl = async (url) => {
      if (!active || !url || processed.has(url)) return;
      processed.add(url);
      let res;
      try {
        res = await handleNativeAuthCallback(url);
      } catch (error) {
        if (active) toast('error', 'Authentification impossible', error?.message || 'La réponse de connexion n’a pas pu être traitée.');
        return;
      }
      if (!res.handled) return;
      if (!active) return;
      if (res.error) toast('error', 'Authentification impossible', res.error);
      else {
        if (res.next === 'reset') {
          toast('success', 'Lien confirmé', 'Choisis ton nouveau mot de passe.');
          navigate('/connexion?mode=nouveau', { replace: true });
        } else {
          toast('success', 'XERA1 est prêt');
          navigate(typeof res.next === 'string' && res.next.startsWith('/') && !res.next.startsWith('//') ? res.next : '/', { replace: true });
        }
      }
    };
    const handle = CapApp.addListener('appUrlOpen', ({ url }) => processUrl(url));
    // Android peut démarrer l'activité directement sur le lien de retour OAuth;
    // dans ce cas, l'événement appUrlOpen a déjà eu lieu avant le montage React.
    void handle.then(async () => {
      if (!active) return;
      const launch = await CapApp.getLaunchUrl();
      if (launch?.url) await processUrl(launch.url);
    });
    return () => {
      active = false;
      handle.then((h) => h.remove());
    };
  }, [navigate, toast]);
  return null;
}

/** Bouton retour Android dans l'APK. */
function NativeBackButton() {
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return undefined;
    const handle = CapApp.addListener('backButton', () => {
      // Une page peut garder le bouton pour elle : le live ferme d'abord ce qu'il a ouvert.
      if (!window.dispatchEvent(new Event('xera:back', { cancelable: true }))) return;
      if (location.pathname === '/') CapApp.exitApp();
      else navigate(-1);
    });
    return () => {
      handle.then((h) => h.remove());
    };
  }, [navigate, location.pathname]);
  return null;
}

/** La page arrive avec le titre du profil ou de la publication du lien ouvert : on le retire en changeant d'écran. */
function PageTitle() {
  const { pathname } = useLocation();
  const navigation = useNavigationType();
  useEffect(() => noteScreen(pathname), [pathname]);
  useEffect(() => {
    if (navigation === 'PUSH') document.title = 'XERA1 | Tracez votre progression';
  }, [pathname, navigation]);
  return null;
}

/** Affiche le statut après redirection depuis la page carte sécurisée MaishaPay. */
function PaymentReturnWatcher() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, refresh } = useAuth();
  const { toast } = useUi();

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const paymentStatus = params.get('payment_status');
    const txId = params.get('tx');
    if (!paymentStatus) return;

    let cancelled = false;
    const cleanSearch = () => {
      const next = new URLSearchParams(location.search);
      next.delete('payment_status');
      next.delete('tx');
      next.delete('payment_method');
      const qs = next.toString();
      navigate(`${location.pathname}${qs ? `?${qs}` : ''}${location.hash || ''}`, { replace: true });
    };

    const handleResult = async () => {
      let resolvedStatus = paymentStatus;
      let resolvedMessage = '';

      if (txId && user?.id) {
        try {
          const data = await apiFetch(`/api/payments/status/${encodeURIComponent(txId)}`);
          if (data?.status) resolvedStatus = data.status;
          if (data?.message) resolvedMessage = data.message;
        } catch {
          // fallback to callback query status
        }
      }

      if (cancelled) return;
      if (resolvedStatus === 'succeeded') {
        toast('success', 'Paiement confirmé', resolvedMessage || 'Votre paiement par carte a été validé.');
        refresh?.();
      } else if (resolvedStatus === 'failed') {
        toast('error', 'Paiement refusé', resolvedMessage || 'Le paiement par carte n’a pas abouti.');
      } else {
        toast('info', 'Paiement en cours', resolvedMessage || 'Votre paiement est en cours de vérification.');
      }
      cleanSearch();
    };

    handleResult();
    return () => { cancelled = true; };
  }, [location.search, location.pathname, location.hash, navigate, user?.id, refresh, toast]);

  return null;
}

export default function App() {
  return (
    <UiProvider>
      <AuthProvider>
        <BrowserRouter>
          <NativeInteractionFeedback />
          <NativePushRuntime />
          <PushRuntime />
          <NativeLaunchScreen />
          <AccountAmbientTheme />
          <HorizontalWheelScroll />
          <NativeBackButton />
          <NativeAuthReturn />
          <PageTitle />
          <PaymentReturnWatcher />
          <NetworkNotice />
          <Suspense
            fallback={<AppLoading />}
          >
          <Routes>
            <Route path="/connexion" element={<Login />} />
            <Route path="/login" element={<Navigate to="/connexion" replace />} />
            <Route element={<Shell />}>
              <Route index element={<Home />} />
              <Route path="explorer" element={<Explore />} />
              <Route path="arc/:id" element={<ArcDetail />} />
              <Route path="u/:id" element={<Profile />} />
              <Route path="u/:id/recompenses" element={<RewardsPage />} />
              <Route path="profile" element={<ProfileEntry />} />
              <Route path="profile/:id" element={<ProfileEntry />} />
              <Route path="fata" element={<Fata />} />
              <Route path="creer/arc" element={<RequireAuth><CreateArc /></RequireAuth>} />
              <Route path="creer/preuve" element={<RequireAuth><CreateProof /></RequireAuth>} />
              <Route path="bienvenue" element={<RequireAuth><Welcome /></RequireAuth>} />
              <Route path="encourager" element={<RequireAuth><Encourage /></RequireAuth>} />
              <Route path="inviter" element={<RequireAuth><InviteFriends /></RequireAuth>} />
              <Route path="i/:id" element={<FriendInvite />} />
              <Route path="invitation/:token" element={<ProjectInvite />} />
              <Route path="bilan" element={<RequireAuth><MonthlyRecap /></RequireAuth>} />
              <Route path="mon-essai" element={<RequireAuth><MyTrial /></RequireAuth>} />
              <Route path="vendredi" element={<FridayShow />} />
              <Route path="defis" element={<Challenges />} />
              <Route path="mes-debuts" element={<RequireAuth><StarterStory /></RequireAuth>} />
              <Route path="messages" element={<RequireAuth><Inbox /></RequireAuth>} />
              <Route path="messages/:id" element={<RequireAuth><Conversation /></RequireAuth>} />
              <Route path="notifications" element={<RequireAuth><Notifications /></RequireAuth>} />
              <Route path="reglages" element={<Settings />} />
              <Route path="reglages/profil" element={<RequireAuth><ProfileSettings /></RequireAuth>} />
              <Route path="abonnements" element={<Plans />} />
              <Route path="credits" element={<Credits />} />
              <Route path="espace-createur" element={<RequireAuth><CreatorSpace /></RequireAuth>} />
              <Route path="creator-dashboard" element={<Navigate to="/espace-createur" replace />} />
              <Route path="live/nouveau" element={<RequireAuth><LiveCreate /></RequireAuth>} />
              <Route path="live/:id" element={<Live />} />
              <Route path="stream" element={<LegacyStream />} />
              <Route path="create-stream" element={<Navigate to="/live/nouveau" replace />} />
              <Route path="page/:slug" element={<ProPage />} />
              <Route path="pages/nouvelle" element={<RequireAuth><PageCreate /></RequireAuth>} />
              <Route path="pagepro" element={<LegacyProPage />} />
              <Route path="pagepro/:slug" element={<LegacyProPage />} />
              <Route path="partenaires" element={<RequireAuth><Partners /></RequireAuth>} />
              <Route path="commissions" element={<Navigate to="/partenaires" replace />} />
              <Route path="talents" element={<Talents />} />
              <Route path="share/:id" element={<PostView />} />
              <Route path="share/content/:id" element={<PostView />} />
              <Route path="share/profile/:id" element={<ProfileEntry />} />
              <Route path="cgu" element={<Legal doc="cgu" />} />
              <Route path="politique-utilisation" element={<Legal doc="utilisation" />} />
              <Route path="privacy" element={<Legal doc="privacy" />} />
              <Route path="admin" element={<RequireAuth><Admin /></RequireAuth>} />
              <Route path="docs/api/partenaires" element={<PartnerApiDocs />} />
              <Route path="badges-admin" element={<RequireAuth><Admin initialTab="badges" /></RequireAuth>} />
              <Route path="statistiques" element={<RequireAuth><Analytics /></RequireAuth>} />
              <Route path="analytics" element={<Navigate to="/statistiques" replace />} />
              <Route path="verification" element={<Navigate to="/abonnements" replace />} />
              <Route path="subscription-plans" element={<Navigate to="/abonnements" replace />} />
              <Route path="premium-plans" element={<Navigate to="/abonnements" replace />} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Routes>
          </Suspense>
        </BrowserRouter>
      </AuthProvider>
    </UiProvider>
  );
}
