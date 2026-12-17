import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { ArrowLeft, ChevronDown, Maximize, MessageSquare, MessageSquareOff, Mic, MicOff, Minimize, MonitorUp, PanelRightOpen, PhoneOff, PictureInPicture2, RectangleHorizontal, SwitchCamera, Users, Video, VideoOff, Volume2, VolumeX, WifiOff } from 'lucide-react';
import { TopBar } from '../components/Shell';
import Icon from '../components/Icon';
import Art from '../components/Illustrations';
import LiveRail from '../components/LiveRail';
import LiveChat from '../components/live/LiveChat';
import { useFullscreen, useKeepAwake, useKeyboardFit } from '../components/live/useLiveScreen';
import { Avatar, Button, EmptyState, Sheet, Skeleton, UserName } from '../components/ui';
import { useAuth } from '../contexts/AuthContext';
import { useUi } from '../contexts/UiContext';
import { PUBLIC_SITE } from '../services/api';
import { canReceiveSupport } from '../services/badges';
import { isFollowing, setFollow } from '../services/data';
import { openSupport } from '../services/payments';
import { displayName } from '../lib/format';
import { shareLink } from '../lib/share';
import {
  composeScreenWithCamera,
  endSession,
  getStream,
  hostSignaling,
  isFollower,
  listViewers,
  startPresence,
  takePreparedStream,
  videoConstraints,
  viewerSignaling,
  watchSession,
} from '../services/live';

const VOLUME_KEY = 'xera1-live-volume';
const CONTROLS_DELAY = 3200;

const elapsed = (from) => {
  const s = Math.max(0, Math.floor((Date.now() - Date.parse(from || Date.now())) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h ? `${h}:` : ''}${String(m).padStart(h ? 2 : 1, '0')}:${String(s % 60).padStart(2, '0')}`;
};

/** Compteur à part : la vidéo et le chat ne sont pas redessinés chaque seconde. */
function Uptime({ from }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return <span className="live-pill">{elapsed(from)}</span>;
}

function readVolume() {
  try {
    const value = Number(localStorage.getItem(VOLUME_KEY) ?? 1);
    return value > 0 && value <= 1 ? value : 1;
  } catch {
    return 1;
  }
}

/** D'un live à l'autre, on repart d'une page neuve : connexion, chat et lecteur. */
export default function Live() {
  const { id } = useParams();
  return <LiveRoom key={id} id={id} />;
}

function LiveRoom({ id }) {
  const location = useLocation();
  const preparedRouteStream = location.state?.stream?.id === id ? location.state.stream : null;
  const { user, loading } = useAuth();
  const { toast } = useUi();
  const navigate = useNavigate();
  const root = useRef();
  const video = useRef();
  const host = useRef({ media: null, signaling: null });
  const [stream, setStream] = useState(preparedRouteStream || undefined);
  const [viewers, setViewers] = useState(0);
  const [locked, setLocked] = useState(false);
  const [accessChecked, setAccessChecked] = useState(false);
  const [accessTry, setAccessTry] = useState(0);
  const [waiting, setWaiting] = useState(true);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(readVolume);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [facing, setFacing] = useState('user');
  const [canFlip, setCanFlip] = useState(false);
  const [flipping, setFlipping] = useState(false);
  const [signalState, setSignalState] = useState('connecting');
  const [turnLimited, setTurnLimited] = useState(false);
  const [connectionTimedOut, setConnectionTimedOut] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [viewerList, setViewerList] = useState(null);
  const [endConfirmOpen, setEndConfirmOpen] = useState(false);
  const [ending, setEnding] = useState(false);
  const [following, setFollowing] = useState(null);
  const [followBusy, setFollowBusy] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(true);
  const [theatre, setTheatre] = useState(false);
  const [controls, setControls] = useState(true);
  // null tant que l'image n'est pas là : l'hôte au téléphone filme d'abord debout.
  const [portrait, setPortrait] = useState(null);
  const viewerSignal = useRef(null);
  const controlsTimer = useRef(null);

  const isHost = Boolean(user && stream && user.id === stream.user_id);
  const live = stream?.status === 'live';
  const hosting = isHost && live;
  const ownedLive = useRef(null);
  const liveMount = useRef(null);
  ownedLive.current = hosting ? { stream, userId: user.id } : null;
  const screenShareSupported = !Capacitor.isNativePlatform()
    && typeof navigator.mediaDevices?.getDisplayMedia === 'function';
  const { active: fullscreen, toggle: toggleFullscreen, exit: exitFullscreen } = useFullscreen(root, video);
  const typing = useKeyboardFit(root);
  useKeepAwake(Boolean(live && !locked));

  useEffect(() => {
    liveMount.current = {};
    return () => {
      liveMount.current = null;
      const owned = ownedLive.current;
      // React StrictMode rejoue les effets en développement. Le délai laisse
      // le nouvel effet s'enregistrer avant d'arrêter un vrai départ de page.
      window.setTimeout(() => {
        if (liveMount.current === null && owned) void endSession(owned.stream, owned.userId).catch(() => {});
      }, 40);
    };
  }, []);

  useEffect(() => {
    let active = true;
    getStream(id)
      .then((s) => {
        if (!active) return;
        setTurnLimited(false);
        if (s) setStream((current) => current?.id === id ? { ...current, ...s } : s);
        else if (!preparedRouteStream) setStream(null);
      })
      .catch((error) => {
        if (!active) return;
        if (!preparedRouteStream) setStream(null);
        toast('error', 'Live indisponible', error.message || 'Impossible de récupérer le live.');
      });
    const stop = watchSession(id, (row) => setStream((s) => (s ? { ...s, ...row } : s)));
    return () => {
      active = false;
      stop();
    };
  }, [id, preparedRouteStream, toast]);

  // ---------------- Hôte : diffusion
  useEffect(() => {
    if (!isHost || stream?.status !== 'live') return undefined;
    let cancelled = false;
    const liveSession = host.current;
    (async () => {
      let prepared = takePreparedStream();
      if (!prepared?.out) {
        try {
          const cam = await navigator.mediaDevices.getUserMedia({ video: videoConstraints(user, 'user', stream.quality === 'hd' ? 'auto' : 'standard'), audio: { echoCancellation: true, noiseSuppression: true } });
          prepared = { camera: cam, out: cam };
        } catch (error) {
          if (!cancelled) {
            toast('error', 'Caméra indisponible', error?.name === 'NotAllowedError'
              ? 'Autorise la caméra et le micro de XERA1 dans les réglages de ton appareil.'
              : error?.message || 'Impossible de reprendre la caméra et le micro.');
            void endSession(stream, user.id)
              .then(() => setStream((current) => current ? { ...current, status: 'ended', ended_at: new Date().toISOString() } : current))
              .catch(() => {});
          }
          return;
        }
      }
      if (cancelled) return;
      liveSession.media = prepared;
      setSharing(Boolean(prepared.screen));
      setFacing(prepared.facing || 'user');
      navigator.mediaDevices.enumerateDevices()
        .then((devices) => !cancelled && setCanFlip(window.matchMedia('(pointer: coarse)').matches && devices.filter((d) => d.kind === 'videoinput').length > 1))
        .catch(() => {});
      if (video.current) video.current.srcObject = prepared.out;
      setSignalState('connecting');
      liveSession.signaling = hostSignaling(id, user.id, () => liveSession.media?.out, (status) => {
        if (cancelled) return;
        if (status === 'network-limited') {
          setTurnLimited(true);
          return;
        }
        setSignalState(status === 'SUBSCRIBED' ? 'ready' : ['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status) ? 'error' : 'connecting');
      });
      setWaiting(false);
    })();
    const stopPresence = startPresence(id, user.id, setViewers, { isHost: true });
    const onUnload = () => { void endSession(stream, user.id).catch(() => {}); };
    window.addEventListener('beforeunload', onUnload);
    return () => {
      cancelled = true;
      stopPresence();
      window.removeEventListener('beforeunload', onUnload);
      liveSession.signaling?.close();
      const m = liveSession.media;
      liveSession.media = null;
      m?.composite?.stop();
      [m?.camera, m?.screen].forEach((s) => s?.getTracks().forEach((t) => t.stop()));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHost, stream?.status, id]);

  // ---------------- Spectateur : réception
  useEffect(() => {
    if (loading || !stream) return undefined;
    let sig = null;
    let stopPresence = () => {};
    let retry = null;
    let connectionTimeout = null;
    let cancelled = false;
    setAccessChecked(false);
    (async () => {
      if (isHost) {
        setLocked(false);
        setAccessChecked(true);
        return;
      }
      if (stream.is_private) {
        let allowed = false;
        try {
          allowed = Boolean(user && await isFollower(user.id, stream.user_id));
        } catch {
          allowed = false;
        }
        if (cancelled) return;
        setLocked(!allowed);
        setAccessChecked(true);
        if (!allowed) return;
      } else {
        setLocked(false);
        setAccessChecked(true);
      }
      if (stream.status !== 'live') return;
      if (cancelled) return;
      const viewerId = user?.id || `invite-${Math.random().toString(36).slice(2, 10)}`;
      setConnectionTimedOut(false);
      setSignalState('connecting');
      const startConnectionTimeout = () => {
        clearTimeout(connectionTimeout);
        connectionTimeout = setTimeout(() => !cancelled && setConnectionTimedOut(true), 18000);
      };
      startConnectionTimeout();
      sig = viewerSignaling(id, viewerId, (remote) => {
        clearTimeout(connectionTimeout);
        if (cancelled) return;
        // Le son et l'image arrivent en deux fois, avec le même flux.
        if (video.current && video.current.srcObject !== remote) {
          video.current.srcObject = remote;
          video.current.play().catch((error) => {
            // Le navigateur refuse le son avant un premier geste : on démarre en muet.
            if (error?.name !== 'NotAllowedError' || !video.current) return;
            setMuted(true);
            video.current.muted = true;
            video.current.play().catch(() => {});
          });
        }
        setConnectionTimedOut(false);
        setSignalState('connected');
        setWaiting(false);
      }, (status) => {
        if (cancelled) return;
        if (status === 'network-limited') {
          setTurnLimited(true);
          return;
        }
        if (status === 'SUBSCRIBED') setSignalState('connecting');
        else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') setSignalState('error');
        else if (status === 'reconnecting') {
          setSignalState(status);
          setConnectionTimedOut(false);
          if (video.current) video.current.srcObject = null;
          setWaiting(true);
          startConnectionTimeout();
        } else if (status === 'connected' || status === 'connecting') setSignalState(status);
      });
      viewerSignal.current = sig;
      // L'hôte n'a peut-être pas encore entendu notre arrivée : on la redit tant que rien n'arrive.
      retry = setInterval(() => {
        if (!video.current?.srcObject) sig?.rejoin();
      }, 6000);
      if (user) stopPresence = startPresence(id, user.id, setViewers);
    })();
    return () => {
      cancelled = true;
      clearTimeout(connectionTimeout);
      clearInterval(retry);
      if (viewerSignal.current === sig) viewerSignal.current = null;
      sig?.close();
      stopPresence();
    };
  }, [loading, stream?.id, stream?.status, stream?.is_private, isHost, user, id, accessTry]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------------- Commandes de l'hôte
  const toggleMic = () => {
    const next = !micOn;
    setMicOn(next);
    host.current.media?.out?.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
  };
  const toggleCam = () => {
    const next = !camOn;
    setCamOn(next);
    host.current.media?.out?.getVideoTracks().forEach((t) => {
      t.enabled = next;
    });
  };
  /** Téléphone : caméra avant ou arrière. Android n'en ouvre qu'une à la fois. */
  async function flipCamera() {
    const m = host.current.media;
    if (!m?.camera || sharing || flipping) return;
    setFlipping(true);
    const open = (side) => navigator.mediaDevices.getUserMedia({ video: videoConstraints(user, side, stream.quality === 'hd' ? 'auto' : 'standard'), audio: false });
    m.camera.getVideoTracks().forEach((track) => track.stop());
    try {
      let side = facing === 'user' ? 'environment' : 'user';
      let next;
      try {
        next = await open(side);
      } catch {
        side = facing;
        next = await open(side);
        toast('info', 'Changement de caméra impossible', 'L’autre caméra n’est pas disponible.');
      }
      const track = next.getVideoTracks()[0];
      if (host.current.media !== m) {
        track.stop();
        return;
      }
      track.enabled = camOn;
      m.camera = new MediaStream([track, ...m.camera.getAudioTracks()]);
      m.out = new MediaStream([track, ...(m.out?.getAudioTracks() || [])]);
      if (video.current) video.current.srcObject = m.out;
      host.current.signaling?.replaceVideoTrack(track);
      setFacing(side);
    } catch (error) {
      toast('error', 'Caméra indisponible', error?.message || 'Impossible de reprendre la caméra.');
    } finally {
      setFlipping(false);
    }
  }
  const stopScreenShare = useCallback(async () => {
    const m = host.current.media;
    if (!m?.screen) return;
    try {
      const screenTracks = m.screen.getTracks();
      screenTracks.forEach((track) => { track.onended = null; });
      m.composite?.stop();
      m.composite = null;
      screenTracks.forEach((track) => track.stop());
      m.screen = null;

      let cameraTrack = m.camera?.getVideoTracks()[0];
      if (!cameraTrack) {
        const camera = await navigator.mediaDevices.getUserMedia({ video: videoConstraints(user), audio: false });
        const audioTracks = m.camera?.getAudioTracks() || [];
        m.camera = new MediaStream([...camera.getVideoTracks(), ...audioTracks]);
        cameraTrack = m.camera.getVideoTracks()[0];
        setFacing('user');
      }
      let audioTracks = (m.camera?.getAudioTracks() || []).filter((track) => track.readyState === 'live');
      if (!audioTracks.length) {
        try {
          const microphone = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
          audioTracks = microphone.getAudioTracks();
          m.camera = new MediaStream([...(m.camera?.getVideoTracks() || [cameraTrack]), ...audioTracks]);
        } catch {
          /* Reprendre la caméra sans audio si le micro est indisponible. */
        }
      }
      cameraTrack.enabled = camOn;
      audioTracks.forEach((track) => { track.enabled = micOn; });
      m.out = new MediaStream([cameraTrack, ...audioTracks]);
      if (video.current) video.current.srcObject = m.out;
      host.current.signaling?.replaceVideoTrack(cameraTrack);
    } catch (error) {
      toast('error', 'Caméra indisponible', error?.message || 'Impossible de reprendre la caméra après le partage.');
    } finally {
      setSharing(false);
    }
  }, [camOn, micOn, toast, user]);

  const toggleScreen = useCallback(async () => {
    if (!screenShareSupported) {
      toast('info', 'Partage d’écran indisponible', 'Cette fonction est proposée dans la version navigateur de XERA1.');
      return;
    }
    const m = host.current.media;
    if (!m) return;
    if (sharing) {
      await stopScreenShare();
      return;
    }
    try {
      m.screen = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true });
      let track;
      if (m.camera?.getVideoTracks().length) {
        m.composite = composeScreenWithCamera(
          m.screen,
          m.camera,
          m.cameraLayout ? { layout: m.cameraLayout } : undefined,
        );
        track = m.composite.track;
      } else track = m.screen.getVideoTracks()[0];
      const screenTrack = m.screen.getVideoTracks()[0];
      if (screenTrack) screenTrack.onended = () => { void stopScreenShare(); };
      if (track) track.enabled = camOn;
      const audio = m.out?.getAudioTracks() || [];
      m.out = new MediaStream([track, ...audio].filter(Boolean));
      if (video.current) video.current.srcObject = m.out;
      if (track) host.current.signaling?.replaceVideoTrack(track);
      setSharing(true);
    } catch (error) {
      m.screen?.getTracks().forEach((track) => { track.onended = null; track.stop(); });
      m.screen = null;
      m.composite?.stop();
      m.composite = null;
      toast('error', 'Partage d’écran impossible', error?.message || 'Autorise le partage d’écran dans ton navigateur.');
    }
  }, [camOn, screenShareSupported, sharing, stopScreenShare, toast]);

  async function end() {
    setEnding(true);
    try {
      await endSession(stream, user.id);
      setStream((s) => ({ ...s, status: 'ended', ended_at: new Date().toISOString() }));
      setEndConfirmOpen(false);
      toast('success', 'Live terminé', 'Merci d’avoir construit en direct !');
    } catch (error) {
      toast('error', 'Impossible de terminer le live', error.message);
    } finally {
      setEnding(false);
    }
  }


  // ---------------- Lecteur
  useEffect(() => {
    if (!video.current) return;
    video.current.muted = isHost || muted;
    video.current.volume = volume;
  }, [isHost, muted, volume, live, locked]);

  useEffect(() => {
    const el = video.current;
    if (!el) return undefined;
    const onSize = () => el.videoWidth && setPortrait(el.videoHeight > el.videoWidth);
    el.addEventListener('loadedmetadata', onSize);
    el.addEventListener('resize', onSize);
    return () => {
      el.removeEventListener('loadedmetadata', onSize);
      el.removeEventListener('resize', onSize);
    };
  }, [live, locked, stream?.id]);

  function changeVolume(value) {
    setVolume(value || volume);
    setMuted(value === 0);
    try {
      if (value) localStorage.setItem(VOLUME_KEY, String(value));
    } catch {
      /* volume non mémorisé */
    }
  }

  const showControls = useCallback(() => {
    clearTimeout(controlsTimer.current);
    setControls(true);
    controlsTimer.current = setTimeout(() => setControls(false), CONTROLS_DELAY);
  }, []);
  useEffect(() => {
    if (!waiting) showControls();
    return () => clearTimeout(controlsTimer.current);
  }, [waiting, showControls]);

  // Plein écran : la vidéo d'abord, le chat revient d'un geste. La sortie rend l'écran d'avant.
  const chatOpenRef = useRef(true);
  chatOpenRef.current = chatOpen;
  const chatBefore = useRef(true);
  const wasFullscreen = useRef(false);
  useEffect(() => {
    if (fullscreen === wasFullscreen.current) return;
    wasFullscreen.current = fullscreen;
    if (fullscreen) chatBefore.current = chatOpenRef.current;
    setChatOpen(fullscreen ? false : chatBefore.current);
  }, [fullscreen]);

  // Le menu du site disparaît en mode cinéma, et pour l'hôte : changer de page couperait son live.
  const solo = hosting || theatre;
  useEffect(() => {
    if (!solo) return undefined;
    document.documentElement.dataset.liveSolo = 'true';
    return () => { delete document.documentElement.dataset.liveSolo; };
  }, [solo]);

  const canPip = !isHost && Boolean(document.pictureInPictureEnabled);
  const togglePip = useCallback(async () => {
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await video.current?.requestPictureInPicture();
    } catch {
      toast('info', 'Mini-lecteur indisponible', 'Attendez que la vidéo démarre, puis réessayez.');
    }
  }, [toast]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || !live || locked) return;
      if (e.target.closest?.('input, textarea, select, [contenteditable], [role="dialog"]')) return;
      const key = e.key.toLowerCase();
      if (key === 'f') void toggleFullscreen();
      else if (key === 'm' && !isHost) setMuted((v) => !v);
      else if (key === 't') setTheatre((v) => !v);
      else if (key === 'escape') setTheatre(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isHost, live, locked, toggleFullscreen]);

  // Bouton retour d'Android : il sort du plein écran, et ne coupe jamais un live sans demander.
  useEffect(() => {
    const onBack = (e) => {
      if (fullscreen) void exitFullscreen();
      else if (hosting) setEndConfirmOpen(true);
      else return;
      e.preventDefault();
    };
    window.addEventListener('xera:back', onBack);
    return () => window.removeEventListener('xera:back', onBack);
  }, [exitFullscreen, fullscreen, hosting]);

  // ---------------- Abonnement, soutien, partage
  const hostId = stream?.user_id;
  const userId = user?.id;
  useEffect(() => {
    if (!userId || !hostId || userId === hostId) return undefined;
    let active = true;
    isFollowing(userId, hostId).then((on) => active && setFollowing(on)).catch(() => {});
    return () => { active = false; };
  }, [hostId, userId]);

  const goLogin = () => navigate(`/connexion?redirect=${encodeURIComponent(`/live/${id}`)}`);

  async function toggleFollow() {
    if (!user) return goLogin();
    const next = !following;
    setFollowBusy(true);
    setFollowing(next);
    try {
      await setFollow(user.id, stream.user_id, next);
      if (next && locked) setAccessTry((n) => n + 1);
    } catch (error) {
      setFollowing(!next);
      toast('error', 'Action impossible', error.message);
    } finally {
      setFollowBusy(false);
    }
  }

  async function support() {
    if (!user) return goLogin();
    try {
      await openSupport({ creatorId: stream.user_id, creatorName: displayName(stream.users), onSuccess: () => toast('success', 'Soutien envoyé', 'Merci !') });
    } catch (e) {
      toast('error', 'Soutien indisponible', e.message);
    }
  }

  async function share() {
    try {
      const result = await shareLink({ url: `${PUBLIC_SITE}/live/${id}`, text: `${stream.title} en direct sur XERA1` });
      if (result === 'copied') toast('success', 'Lien copié', 'Collez-le où vous voulez.');
    } catch {
      toast('error', 'Partage impossible', 'Le lien n’a pas pu être copié.');
    }
  }

  async function openViewers() {
    setViewerList([]);
    setViewerList(await listViewers(id));
  }
  const hideChat = useCallback(() => setChatOpen(false), []);

  if (stream === undefined)
    return (
      <div className="lv" ref={root} aria-busy="true">
        <div className="lv-main"><div className="lv-player"><div className="live-stage-empty"><span className="spinner" style={{ width: 28, height: 28 }} /></div></div></div>
        <aside className="lv-chat"><Skeleton height={14} width="60%" style={{ margin: 16 }} /></aside>
      </div>
    );
  if (!stream)
    return (
      <>
        <TopBar back title="Live" />
        <main className="main">
          <EmptyState art="live" title="Live introuvable" action={<Link to="/explorer" className="btn">Voir les lives</Link>} />
        </main>
      </>
    );

  const ended = !live;
  const playing = live && !locked;
  const hostUser = stream.users || (isHost ? user : { id: stream.user_id });
  const count = viewers || stream.viewer_count || 0;
  const startsUpright = isHost && window.matchMedia('(max-width: 899px) and (orientation: portrait)').matches;
  const vertical = playing && (portrait ?? startsUpright);
  const classes = [
    'lv',
    isHost ? 'is-host' : 'is-viewer',
    vertical && 'is-vertical',
    !chatOpen && 'is-chat-hidden',
    theatre && 'is-theatre',
    fullscreen && 'is-fullscreen',
    typing && 'is-typing',
    ended && 'is-ended',
  ].filter(Boolean).join(' ');
  const back = () => {
    if (fullscreen) void exitFullscreen();
    else if (hosting) setEndConfirmOpen(true);
    else if (window.history.length > 1) navigate(-1);
    else navigate('/');
  };

  const actions = !isHost && (
    <>
      <Button size="sm" variant={following ? undefined : 'primary'} icon={following ? 'check' : 'person_add'} disabled={followBusy} aria-pressed={Boolean(following)} onClick={toggleFollow}>
        {following ? 'Suivi' : 'Suivre'}
      </Button>
      {canReceiveSupport(hostUser) && <Button size="sm" icon="favorite" className="support-btn" onClick={support}>Soutenir</Button>}
    </>
  );

  return (
    <div className={classes} ref={root}>
      <div className="lv-main">
        <div
          className={`lv-player${controls || waiting || !playing ? ' is-awake' : ''}`}
          onPointerMove={(e) => e.pointerType === 'mouse' && showControls()}
          onPointerLeave={(e) => e.pointerType === 'mouse' && !waiting && setControls(false)}
          onFocus={(e) => e.target.matches?.(':focus-visible') && showControls()}
        >
          {playing && (
            <>
              <video
                ref={video}
                autoPlay
                playsInline
                className={isHost && !sharing && facing === 'user' ? 'is-mirror' : ''}
                onClick={() => {
                  if (window.matchMedia('(hover: hover)').matches) return;
                  if (controls) setControls(false);
                  else showControls();
                }}
                onDoubleClick={() => window.matchMedia('(hover: hover)').matches && toggleFullscreen()}
              />
              {isHost && !camOn && !waiting && (
                <div className="live-stage-empty"><VideoOff size={34} /><strong>Votre caméra est coupée</strong></div>
              )}
              {waiting && (
                <div className="live-stage-empty">
                  {connectionTimedOut && !isHost ? (
                    <>
                      <WifiOff size={30} />
                      <strong>Connexion lente</strong>
                      <span>{turnLimited ? 'Le relais vidéo n’est pas disponible. Essayez un autre réseau.' : 'Le réseau tarde à rejoindre ce live.'}</span>
                      <button className="btn btn--sm" type="button" onClick={() => {
                        setConnectionTimedOut(false);
                        setSignalState('connecting');
                        viewerSignal.current?.rejoin();
                      }}>Réessayer</button>
                    </>
                  ) : (
                    <>
                      <span className="spinner" style={{ width: 28, height: 28 }} />
                      <span>{isHost ? 'Préparation de la diffusion…' : signalState === 'error' || signalState === 'reconnecting' ? 'Reconnexion au live…' : 'Connexion au live…'}</span>
                    </>
                  )}
                </div>
              )}
            </>
          )}
          {ended && (
            <div className="live-stage-empty">
              <Art name="live" size={120} />
              <strong>Ce live est terminé</strong>
              {stream.ended_at && <span>Durée : {Math.max(1, Math.round((Date.parse(stream.ended_at) - Date.parse(stream.started_at || stream.created_at)) / 60000))} min</span>}
              <Link to="/explorer" className="btn btn--sm">Voir les lives</Link>
            </div>
          )}
          {live && locked && (
            <div className="live-stage-empty">
              <Icon name="lock" size={34} />
              <strong>Live privé</strong>
              <span>Réservé aux abonnés de {displayName(hostUser)}.</span>
            </div>
          )}

          <div className="lv-top">
            <button type="button" className="lv-ctl lv-back" onClick={back} aria-label={hosting ? 'Terminer le live' : 'Retour'}><ArrowLeft size={22} /></button>
            {live && (
              <div className="lv-status">
                <span className="live-badge"><i /> EN DIRECT</span>
                <button type="button" className="live-pill" onClick={isHost ? openViewers : undefined} disabled={!isHost} aria-label={`Spectateurs : ${count}`}>
                  <Icon name="visibility" size={15} /> {count}
                </button>
                <Uptime from={stream.started_at || stream.created_at} />
                {stream.quality === 'hd' && <span className="live-pill lv-hd">HD</span>}
                {stream.is_private && <span className="live-pill"><Icon name="lock" size={14} /> Privé</span>}
                {isHost && signalState === 'error' && <span className="live-pill live-pill--warning"><WifiOff size={14} /> Connexion instable</span>}
                {turnLimited && (isHost || waiting) && <span className="live-pill live-pill--warning"><WifiOff size={14} /> Réseau limité</span>}
              </div>
            )}
            {!chatOpen && (
              <button type="button" className="lv-ctl lv-chat-reopen" onClick={() => setChatOpen(true)} aria-label="Afficher le chat" title="Afficher le chat"><PanelRightOpen size={20} /></button>
            )}
          </div>

          {playing && !isHost && !waiting && muted && (
            <button type="button" className="live-unmute" onClick={() => setMuted(false)}>
              <Icon name="volume_up" /> Activer le son
            </button>
          )}

          {playing && (
            <div className="lv-bar">
              {!isHost && (
                <div className="lv-volume">
                  <button type="button" className="lv-ctl" onClick={() => setMuted(!muted)} aria-label={muted ? 'Activer le son' : 'Couper le son'} title={muted ? 'Activer le son (M)' : 'Couper le son (M)'}>{muted ? <VolumeX size={22} /> : <Volume2 size={22} />}</button>
                  <input type="range" min="0" max="1" step="0.05" value={muted ? 0 : volume} onChange={(e) => changeVolume(Number(e.target.value))} aria-label="Volume" />
                </div>
              )}
              <span className="grow" />
              <button type="button" className="lv-ctl lv-chat-toggle" onClick={() => setChatOpen(!chatOpen)} aria-label={chatOpen ? 'Masquer le chat' : 'Afficher le chat'}>{chatOpen ? <MessageSquareOff size={21} /> : <MessageSquare size={21} />}</button>
              {canPip && <button type="button" className="lv-ctl" onClick={togglePip} aria-label="Mini-lecteur" title="Mini-lecteur"><PictureInPicture2 size={21} /></button>}
              <button type="button" className={`lv-ctl lv-theatre${theatre ? ' is-on' : ''}`} onClick={() => setTheatre(!theatre)} aria-pressed={theatre} aria-label="Mode cinéma" title="Mode cinéma (T)"><RectangleHorizontal size={22} /></button>
              <button type="button" className="lv-ctl lv-full" onClick={toggleFullscreen} aria-label={fullscreen ? 'Quitter le plein écran' : 'Plein écran'} title={fullscreen ? 'Quitter le plein écran (F)' : 'Plein écran (F)'}>{fullscreen ? <Minimize size={22} /> : <Maximize size={22} />}</button>
            </div>
          )}
        </div>

        {hosting && (
          <div className="lv-studio" role="toolbar" aria-label="Commandes du live">
            <button type="button" className={micOn ? '' : 'is-off'} onClick={toggleMic} aria-label={micOn ? 'Couper le micro' : 'Activer le micro'}>
              {micOn ? <Mic size={22} /> : <MicOff size={22} />}
              <span>{micOn ? 'Micro' : 'Muet'}</span>
            </button>
            <button type="button" className={camOn ? '' : 'is-off'} onClick={toggleCam} aria-label={camOn ? 'Couper la vidéo' : 'Activer la vidéo'}>
              {camOn ? <Video size={22} /> : <VideoOff size={22} />}
              <span>Vidéo</span>
            </button>
            {canFlip && !sharing && (
              <button type="button" onClick={flipCamera} disabled={flipping} aria-label="Changer de caméra">
                <SwitchCamera size={22} />
                <span>Tourner</span>
              </button>
            )}
            {screenShareSupported && (
              <button type="button" className={sharing ? 'is-on' : ''} onClick={toggleScreen} aria-label={sharing ? 'Arrêter le partage d’écran' : 'Partager l’écran'}>
                <MonitorUp size={22} />
                <span>{sharing ? 'Arrêter' : 'Écran'}</span>
              </button>
            )}
            <button type="button" className="lv-studio-chat" onClick={() => setChatOpen(!chatOpen)} aria-label={chatOpen ? 'Masquer le chat' : 'Afficher le chat'}>
              {chatOpen ? <MessageSquareOff size={22} /> : <MessageSquare size={22} />}
              <span>Chat</span>
            </button>
            <button type="button" className="lv-studio-viewers" onClick={openViewers} aria-label={`Spectateurs : ${count}`}>
              <Users size={22} />
              <span>{count}</span>
            </button>
            <button type="button" className="is-end" onClick={() => setEndConfirmOpen(true)}>
              <PhoneOff size={22} />
              <span>Terminer</span>
            </button>
          </div>
        )}

        <div className="lv-info">
          {hosting ? (
            <span className="lv-host-avatar is-live"><Avatar user={hostUser} size={44} /></span>
          ) : (
            <Link to={`/u/${stream.user_id}`} className={`lv-host-avatar${live ? ' is-live' : ''}`} aria-label="Voir le profil"><Avatar user={hostUser} size={44} /></Link>
          )}
          <button type="button" className="lv-info-text" onClick={() => setDetailsOpen(true)} aria-label="À propos de ce live">
            <UserName user={hostUser} />
            <span className="lv-title"><span>{stream.title}</span><ChevronDown size={14} /></span>
          </button>
          <div className="lv-info-wide">
            <UserName user={hostUser} />
            <h1>{stream.title}</h1>
          </div>
          <div className="lv-actions">
            {actions}
            <Button size="sm" icon="share" className="lv-share" aria-label="Partager" onClick={share}><span>Partager</span></Button>
          </div>
        </div>
        <div className="lv-about">
          {stream.description && <p>{stream.description}</p>}
          {!hosting && <LiveRail title="Autres lives" exclude={id} />}
        </div>
      </div>

      <aside className="lv-chat">
        {!accessChecked && stream.is_private ? (
          <div className="lv-chat-locked" role="status"><span className="spinner" /><span>Vérification de l’accès au live…</span></div>
        ) : locked ? (
          <div className="lv-chat-locked">
            <Icon name="lock" size={24} />
            <strong>Chat réservé aux abonnés</strong>
            <span className="muted">Suivez {displayName(hostUser)} pour voir le live et son chat.</span>
          </div>
        ) : <LiveChat streamId={id} user={user} hostId={stream.user_id} hostName={displayName(hostUser)} hosting={hosting} ended={ended} onCollapse={hideChat} />}
      </aside>

      <Sheet open={detailsOpen} onClose={() => setDetailsOpen(false)} title="À propos de ce live">
        <div className="stack">
          <div className="row"><Avatar user={hostUser} size={48} /><UserName user={hostUser} className="title grow" /></div>
          <h3>{stream.title}</h3>
          {stream.description && <p className="muted" style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{stream.description}</p>}
          <div className="row" style={{ flexWrap: 'wrap' }}>
            {actions}
            <Button size="sm" icon="share" onClick={share}>Partager</Button>
            {!hosting && <Link to={`/u/${stream.user_id}`} className="btn btn--sm">Voir le profil</Link>}
          </div>
        </div>
      </Sheet>

      <Sheet open={viewerList !== null} onClose={() => setViewerList(null)} title={`Spectateurs (${viewerList?.length || 0})`}>
        {viewerList?.length ? (
          <div className="list">
            {/* Sans lien : ouvrir un profil quitterait la page et couperait le live. */}
            {viewerList.map((v) => (
              <div key={v.id} className="list-item">
                <Avatar user={v} size={36} />
                <UserName user={v} className="title grow" />
              </div>
            ))}
          </div>
        ) : (
          <p className="muted" style={{ padding: 12 }}>Aucun spectateur connecté pour l’instant.</p>
        )}
      </Sheet>

      <Sheet open={endConfirmOpen} onClose={() => !ending && setEndConfirmOpen(false)} title="Terminer le live ?">
        <div className="stack">
          <p className="muted">La diffusion s’arrêtera pour tout le monde et le chat passera en lecture seule.</p>
          <div className="row" style={{ justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            <Button variant="ghost" disabled={ending} onClick={() => setEndConfirmOpen(false)}>Continuer le live</Button>
            <Button variant="primary" className="btn--danger" icon="call_end" loading={ending} onClick={end}>Terminer</Button>
          </div>
        </div>
      </Sheet>
    </div>
  );
}
