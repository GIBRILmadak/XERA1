import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { TopBar } from '../components/Shell';
import Icon from '../components/Icon';
import Art from '../components/Illustrations';
import { Avatar, Button, EmptyState, IconButton, Sheet, Skeleton, UserName } from '../components/ui';
import { useAuth } from '../contexts/AuthContext';
import { useUi } from '../contexts/UiContext';
import { canReceiveSupport } from '../services/badges';
import { openSupport } from '../services/payments';
import { displayName } from '../lib/format';
import {
  composeScreenWithCamera,
  endSession,
  getStream,
  hostSignaling,
  isFollower,
  listViewers,
  loadChat,
  sendChat,
  startPresence,
  subscribeChat,
  takePreparedStream,
  videoConstraints,
  viewerSignaling,
  watchSession,
} from '../services/live';

const elapsed = (from) => {
  const s = Math.max(0, Math.floor((Date.now() - Date.parse(from || Date.now())) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h ? `${h}:` : ''}${String(m).padStart(h ? 2 : 1, '0')}:${String(s % 60).padStart(2, '0')}`;
};

function Chat({ streamId, user, host, ended = false }) {
  const { toast } = useUi();
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const log = useRef();
  useEffect(() => {
    let active = true;
    loadChat(streamId).then((rows) => active && setMessages(rows)).catch((error) => {
      if (active) toast('error', 'Chat indisponible', error.message);
    });
    const unsubscribe = subscribeChat(streamId, (m) => setMessages((list) => (list.some((x) => x.id === m.id) ? list : [...list.slice(-199), m])));
    return () => {
      active = false;
      unsubscribe();
    };
  }, [streamId, toast]);
  useEffect(() => {
    const el = log.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 120) el.scrollTop = el.scrollHeight;
  }, [messages.length]);
  async function send(e) {
    e.preventDefault();
    if (!user) return toast('info', 'Connectez-vous pour discuter');
    if (ended) return toast('info', 'Chat fermé', 'Ce live est terminé.');
    const body = text.trim();
    if (!body) return;
    setText('');
    try {
      const row = await sendChat(streamId, user.id, body);
      if (row) setMessages((list) => (list.some((x) => x.id === row.id) ? list : [...list, { ...row, users: row.users || { name: user.name, avatar: user.avatar } }]));
    } catch (err) {
      setText(body);
      toast('error', 'Message non envoyé', err.message);
    }
  }
  return (
    <section className="live-chat">
      <header>
        <Icon name="forum" size={18} /> Chat en direct
      </header>
      <div className="live-chat-log" ref={log}>
        {messages.length === 0 ? (
          <p className="muted" style={{ fontSize: 13, textAlign: 'center', padding: 20 }}>Soyez le premier à écrire.</p>
        ) : (
          messages.map((m) => (
            <div key={m.id} className="live-msg">
              <Avatar user={m.users || {}} size={26} />
              <p>
                <strong className={m.user_id === host?.id ? 'is-host' : ''}>
                  {displayName(m.users || {})}
                  {m.user_id === host?.id && <span className="host-tag">Hôte</span>}
                </strong>{' '}
                {m.message}
              </p>
            </div>
          ))
        )}
      </div>
      <form className="live-chat-form" onSubmit={send}>
        <input className="input" placeholder={ended ? 'Live terminé · chat fermé' : user ? 'Écrire un message…' : 'Connectez-vous pour discuter'} value={text} onChange={(e) => setText(e.target.value)} maxLength={500} disabled={!user || ended} aria-label="Message du chat" />
        <IconButton icon="send" label="Envoyer" type="submit" filled disabled={!text.trim() || ended} />
      </form>
    </section>
  );
}

export default function Live() {
  const { id } = useParams();
  const location = useLocation();
  const preparedRouteStream = location.state?.stream?.id === id ? location.state.stream : null;
  const { user, loading } = useAuth();
  const { toast } = useUi();
  const navigate = useNavigate();
  const video = useRef();
  const host = useRef({ media: null, signaling: null });
  const [stream, setStream] = useState(preparedRouteStream || undefined);
  const [viewers, setViewers] = useState(0);
  const [, tick] = useState(0);
  const [locked, setLocked] = useState(false);
  const [accessChecked, setAccessChecked] = useState(false);
  const [waiting, setWaiting] = useState(true);
  const [muted, setMuted] = useState(true);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [signalState, setSignalState] = useState('connecting');
  const [turnLimited, setTurnLimited] = useState(false);
  const [connectionTimedOut, setConnectionTimedOut] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [viewerList, setViewerList] = useState(null);
  const [endConfirmOpen, setEndConfirmOpen] = useState(false);
  const [ending, setEnding] = useState(false);
  const viewerSignal = useRef(null);

  const isHost = Boolean(user && stream && user.id === stream.user_id);
  const ownedLive = useRef(null);
  const liveMount = useRef(null);
  ownedLive.current = isHost && stream?.status === 'live' ? { stream, userId: user.id } : null;
  const screenShareSupported = !Capacitor.isNativePlatform()
    && typeof navigator.mediaDevices?.getDisplayMedia === 'function';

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
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => {
      active = false;
      stop();
      clearInterval(t);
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
        if (video.current) {
          video.current.srcObject = remote;
          video.current.play().catch(() => {});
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
  }, [loading, stream?.id, stream?.status, stream?.is_private, isHost, user, id]); // eslint-disable-line react-hooks/exhaustive-deps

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

  async function openViewers() {
    setViewerList([]);
    setViewerList(await listViewers(id));
  }

  if (stream === undefined)
    return (
      <>
        <TopBar back title="Live" />
        <main className="main main--wide">
          <Skeleton height={360} radius={12} />
        </main>
      </>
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

  const ended = stream.status !== 'live';
  const hostUser = stream.users || (isHost ? user : { id: stream.user_id });

  return (
    <>
      <TopBar back title={stream.title} />
      <main className="main main--wide">
        <div className="live-layout">
          <div>
            <div className="live-stage">
              {ended ? (
                <div className="live-stage-empty">
                  <Art name="live" size={150} />
                  <strong>Ce live est terminé</strong>
                  {stream.ended_at && <span>Durée : {Math.max(1, Math.round((Date.parse(stream.ended_at) - Date.parse(stream.started_at || stream.created_at)) / 60000))} min</span>}
                </div>
              ) : locked ? (
                <div className="live-stage-empty">
                  <Icon name="lock" size={34} />
                  <strong>Live privé</strong>
                  <span>Réservé aux abonnés de {displayName(hostUser)}.</span>
                  <Link to={`/u/${stream.user_id}`} className="btn btn--primary btn--sm">Voir le profil</Link>
                </div>
              ) : (
                <>
                  <video ref={video} autoPlay playsInline muted={isHost || muted} className={isHost && !sharing ? 'is-mirror' : ''} />
                  {waiting && (
                    <div className="live-stage-empty">
                    {connectionTimedOut && !isHost ? (
                      <>
                        <Icon name="wifi_off" size={30} />
                        <strong>Connexion lente</strong>
                        <span>{turnLimited ? 'Le relais vidéo n’est pas disponible. Essaie un autre réseau ou vérifie la configuration TURN.' : 'Le réseau tarde à rejoindre ce live.'}</span>
                        <button className="btn btn--sm" type="button" onClick={() => {
                          setConnectionTimedOut(false);
                          setSignalState('connecting');
                          viewerSignal.current?.rejoin();
                        }}>Réessayer</button>
                      </>
                    ) : (
                      <>
                        <span className="spinner" style={{ width: 28, height: 28 }} />
                        <span>{isHost ? 'Préparation de la diffusion…' : signalState === 'error' ? 'Reconnexion au live…' : 'Connexion au live…'}</span>
                      </>
                    )}
                    </div>
                  )}
                  {!isHost && !waiting && muted && (
                    <button className="live-unmute" onClick={() => setMuted(false)}>
                      <Icon name="volume_up" /> Activer le son
                    </button>
                  )}
                </>
              )}
              {!ended && (
                <div className="live-overlay">
                  <span className="live-badge">
                    <i /> EN DIRECT
                  </span>
                  {isHost && signalState === 'error' && <span className="live-pill live-pill--warning"><Icon name="wifi_off" size={14} /> Connexion instable</span>}
                  {turnLimited && <span className="live-pill live-pill--warning"><Icon name="wifi_off" size={14} /> Réseau limité</span>}
                  <span className="live-pill">{elapsed(stream.started_at || stream.created_at)}</span>
                  <button className="live-pill" onClick={isHost ? openViewers : undefined} disabled={!isHost}>
                    <Icon name="visibility" size={15} /> {viewers || stream.viewer_count || 0}
                  </button>
                  {stream.quality === 'hd' && <span className="live-pill">HD</span>}
                  {stream.is_private && (
                    <span className="live-pill">
                      <Icon name="lock" size={14} /> Privé
                    </span>
                  )}
                </div>
              )}
            </div>

            {isHost && !ended && (
              <div className="live-controls">
                <button className={micOn ? '' : 'is-off'} onClick={toggleMic} aria-label={micOn ? 'Couper le micro' : 'Activer le micro'}>
                  <Icon name={micOn ? 'mic' : 'mic_off'} />
                  <span>{micOn ? 'Micro' : 'Muet'}</span>
                </button>
                <button className={camOn ? '' : 'is-off'} onClick={toggleCam} aria-label={camOn ? 'Couper la vidéo' : 'Activer la vidéo'}>
                  <Icon name={camOn ? 'videocam' : 'videocam_off'} />
                  <span>Vidéo</span>
                </button>
                {screenShareSupported && (
                  <button className={sharing ? 'is-on' : ''} onClick={toggleScreen} aria-label={sharing ? 'Arrêter le partage d’écran' : 'Partager l’écran'}>
                    <Icon name="screen_share" />
                    <span>{sharing ? 'Arrêter' : 'Écran'}</span>
                  </button>
                )}
                <button onClick={openViewers} aria-label="Spectateurs">
                  <Icon name="group" />
                  <span>{viewers}</span>
                </button>
                <button className="is-end" onClick={() => setEndConfirmOpen(true)}>
                  <Icon name="call_end" />
                  <span>Terminer</span>
                </button>
              </div>
            )}

            <div className="live-info">
              <Link to={`/u/${stream.user_id}`} className="row" style={{ gap: 10, minWidth: 0 }}>
                <Avatar user={hostUser} size={44} />
                <span style={{ display: 'grid', minWidth: 0 }}>
                  <UserName user={hostUser} />
                  <span className="muted" style={{ fontSize: 12.5 }}>{ended ? 'Live terminé' : 'En direct maintenant'}</span>
                </span>
              </Link>
              {!isHost && canReceiveSupport(hostUser) && (
                <Button
                  size="sm"
                  icon="favorite"
                  className="support-btn"
                  onClick={async () => {
                    if (!user) return navigate(`/connexion?redirect=${encodeURIComponent(`/live/${id}`)}`);
                    try {
                      await openSupport({ creatorId: stream.user_id, creatorName: displayName(hostUser), onSuccess: () => toast('success', 'Soutien envoyé', 'Merci !') });
                    } catch (e) {
                      toast('error', 'Soutien indisponible', e.message);
                    }
                  }}
                >
                  Soutenir
                </Button>
              )}
            </div>
            <h1 className="live-title">{stream.title}</h1>
            {stream.description && <p className="muted" style={{ whiteSpace: 'pre-line' }}>{stream.description}</p>}
          </div>
          {!accessChecked && stream.is_private ? (
            <section className="live-chat live-chat--locked" role="status"><span className="spinner" /><span>Vérification de l’accès au live…</span></section>
          ) : locked ? (
            <section className="live-chat live-chat--locked" aria-label="Chat privé">
              <Icon name="lock" size={24} />
              <strong>Chat réservé aux abonnés</strong>
              <span className="muted">Rejoins les abonnés de {displayName(hostUser)} pour voir et rejoindre le chat.</span>
            </section>
          ) : <Chat streamId={id} user={user} host={hostUser} ended={ended} />}
        </div>
      </main>

      <Sheet open={viewerList !== null} onClose={() => setViewerList(null)} title={`Spectateurs (${viewerList?.length || 0})`}>
        {viewerList?.length ? (
          <div className="list">
            {viewerList.map((v) => (
              <Link key={v.id} to={`/u/${v.id}`} className="list-item">
                <Avatar user={v} size={36} />
                <UserName user={v} className="title grow" />
              </Link>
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
    </>
  );
}
