import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { Mic, MicOff, SwitchCamera } from 'lucide-react';
import { TopBar } from '../components/Shell';
import Icon from '../components/Icon';
import Art from '../components/Illustrations';
import { Badge, Button } from '../components/ui';
import { useAuth } from '../contexts/AuthContext';
import { useUi } from '../contexts/UiContext';
import { composeScreenWithCamera, createSession, hasHD, hasPrivateLive, notifyFollowers, setPreparedStream, videoConstraints } from '../services/live';

const SOURCES = [
  { id: 'camera', icon: 'videocam', label: 'Caméra' },
  { id: 'screen', icon: 'screen_share', label: 'Écran' },
  { id: 'pip', icon: 'picture_in_picture', label: 'Écran + caméra' },
];

function mediaErrorMessage(error, source = 'camera') {
  if ((source === 'screen' || source === 'pip') && error?.name === 'NotAllowedError') {
    return 'Autorise le partage d’écran dans la boîte de dialogue système, puis réessaie.';
  }
  if (error?.name === 'NotAllowedError' || error?.name === 'PermissionDeniedError') {
    return Capacitor.isNativePlatform()
      ? 'Autorise la caméra et le micro pour XERA1 dans les réglages Android, puis réessaie.'
      : 'Autorise la caméra et le micro dans les permissions du navigateur, puis réessaie.';
  }
  if (error?.name === 'NotFoundError' || error?.name === 'DevicesNotFoundError') return 'Aucune caméra ou aucun micro compatible n’a été détecté.';
  if (error?.name === 'NotReadableError' || error?.name === 'TrackStartError') return 'La caméra est déjà utilisée par une autre application. Ferme-la puis réessaie.';
  if (error?.name === 'SecurityError') return 'L’accès à la caméra est bloqué par le contexte de sécurité de cette page.';
  return error?.message || 'Impossible d’accéder à la caméra ou au micro.';
}

export default function LiveCreate() {
  const { user } = useAuth();
  const { toast } = useUi();
  const navigate = useNavigate();
  const video = useRef();
  const stage = useRef();
  const gesture = useRef(null);
  const prepareGeneration = useRef(0);
  const media = useRef({ camera: null, screen: null, composite: null, out: null });
  const [source, setSource] = useState('camera');
  const [quality, setQuality] = useState('auto');
  const [cameras, setCameras] = useState([]);
  const [cameraId, setCameraId] = useState('');
  const [micOn, setMicOn] = useState(true);
  const [facing, setFacing] = useState('user');
  const [upright, setUpright] = useState(false);
  const [ready, setReady] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);
  const [busy, setBusy] = useState(false);
  const initialCameraLayout = { x: 0.74, y: 0.74, size: 0.24 };
  const [cameraLayout, setCameraLayout] = useState(initialCameraLayout);
  const cameraLayoutRef = useRef(initialCameraLayout);
  const [screenDimensions, setScreenDimensions] = useState({ width: 16, height: 9 });
  const [cameraDimensions, setCameraDimensions] = useState({ width: 16, height: 9 });
  const [stageDimensions, setStageDimensions] = useState({ width: 0, height: 0 });
  const secure = window.isSecureContext && navigator.mediaDevices?.getUserMedia;
  const screenShareSupported = !Capacitor.isNativePlatform() && typeof navigator.mediaDevices?.getDisplayMedia === 'function';
  const availableSources = screenShareSupported ? SOURCES : SOURCES.filter((item) => item.id === 'camera');

  useEffect(() => {
    if (!stage.current || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(([entry]) => {
      setStageDimensions({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(stage.current);
    return () => observer.disconnect();
  }, []);

  // L'aperçu prend la forme de l'image envoyée : debout au téléphone, large sur ordinateur.
  useEffect(() => {
    const el = video.current;
    if (!el) return undefined;
    const onSize = () => el.videoWidth && setUpright(el.videoHeight > el.videoWidth);
    el.addEventListener('loadedmetadata', onSize);
    el.addEventListener('resize', onSize);
    return () => {
      el.removeEventListener('loadedmetadata', onSize);
      el.removeEventListener('resize', onSize);
    };
  }, []);

  function containFrame(width, height, mediaWidth, mediaHeight) {
    if (!width || !height || !mediaWidth || !mediaHeight) return { left: 0, top: 0, width, height };
    const aspect = mediaWidth / mediaHeight;
    const boxAspect = width / height;
    const frameWidth = aspect > boxAspect ? width : height * aspect;
    const frameHeight = aspect > boxAspect ? width / aspect : height;
    return {
      left: (width - frameWidth) / 2,
      top: (height - frameHeight) / 2,
      width: frameWidth,
      height: frameHeight,
    };
  }

  const previewFrame = containFrame(stageDimensions.width, stageDimensions.height, screenDimensions.width, screenDimensions.height);
  const cameraAspect = cameraDimensions.width / cameraDimensions.height || 16 / 9;
  const cameraBox = {
    left: previewFrame.left + cameraLayout.x * previewFrame.width,
    top: previewFrame.top + cameraLayout.y * previewFrame.height,
    width: cameraLayout.size * previewFrame.width,
    height: cameraLayout.size * previewFrame.width / cameraAspect,
  };

  function constrainCameraLayout(layout, sourceShape = screenDimensions, cameraShape = cameraDimensions) {
    const size = Math.max(0.12, Math.min(0.5, layout.size));
    const sourceAspect = sourceShape.width / sourceShape.height || 16 / 9;
    const sourceCameraAspect = cameraShape.width / cameraShape.height || 16 / 9;
    const height = size * sourceAspect / sourceCameraAspect;
    return {
      size,
      x: Math.max(0, Math.min(1 - size, layout.x)),
      y: Math.max(0, Math.min(Math.max(0, 1 - height), layout.y)),
    };
  }

  function updateCameraLayout(nextLayout) {
    const layout = constrainCameraLayout(nextLayout);
    cameraLayoutRef.current = layout;
    media.current.cameraLayout = layout;
    media.current.composite?.setLayout(layout);
    setCameraLayout(layout);
  }

  function startCameraGesture(event, kind) {
    event.preventDefault();
    event.stopPropagation();
    const rect = stage.current?.getBoundingClientRect();
    if (!rect) return;
    const frame = containFrame(rect.width, rect.height, screenDimensions.width, screenDimensions.height);
    gesture.current = {
      pointerId: event.pointerId,
      kind,
      startX: event.clientX,
      startY: event.clientY,
      layout: cameraLayoutRef.current,
      frame: { ...frame, left: rect.left + frame.left, top: rect.top + frame.top },
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function moveCameraGesture(event) {
    const current = gesture.current;
    if (!current || current.pointerId !== event.pointerId) return;
    const dx = (event.clientX - current.startX) / current.frame.width;
    const dy = (event.clientY - current.startY) / current.frame.height;
    if (current.kind === 'resize') {
      updateCameraLayout({ ...current.layout, size: current.layout.size + dx });
      return;
    }
    updateCameraLayout({ ...current.layout, x: current.layout.x + dx, y: current.layout.y + dy });
  }

  function endCameraGesture(event) {
    if (!gesture.current || gesture.current.pointerId !== event.pointerId) return;
    gesture.current = null;
  }

  function stopAll() {
    const m = media.current;
    m.composite?.stop();
    const tracks = new Set([m.camera, m.screen, m.out].flatMap((s) => s?.getTracks() || []));
    tracks.forEach((track) => {
      track.onended = null;
      track.stop();
    });
    if (video.current) video.current.srcObject = null;
    m.camera = m.screen = m.composite = m.out = null;
  }

  async function prepare(nextSource = source, deviceId = cameraId, nextQuality = quality, side = facing) {
    const generation = ++prepareGeneration.current;
    const isStale = () => generation !== prepareGeneration.current;
    setError('');
    setReady(false);
    setPreparing(true);
    const m = media.current;
    let nextCameraDimensions = cameraDimensions;
    let nextScreenDimensions = screenDimensions;
    try {
      stopAll();
      m.camera = m.screen = m.composite = m.out = null;
      const audio = { echoCancellation: true, noiseSuppression: true };
      if (nextSource === 'camera' || nextSource === 'pip') {
        m.camera = await navigator.mediaDevices.getUserMedia({
          video: deviceId ? { ...videoConstraints(user, side, nextQuality), deviceId: { exact: deviceId } } : videoConstraints(user, side, nextQuality),
          audio,
        });
        if (isStale()) {
          m.camera.getTracks().forEach((track) => track.stop());
          return;
        }
        const cameraSettings = m.camera.getVideoTracks()[0]?.getSettings();
        if (cameraSettings?.width && cameraSettings?.height) {
          nextCameraDimensions = { width: cameraSettings.width, height: cameraSettings.height };
          setCameraDimensions(nextCameraDimensions);
        }
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (isStale()) return;
        setCameras(devices.filter((d) => d.kind === 'videoinput'));
      }
      if (nextSource === 'screen' || nextSource === 'pip') {
        if (!screenShareSupported) throw new Error('Le partage d’écran n’est pas disponible dans cette version de l’application.');
        m.screen = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true });
        if (isStale()) {
          m.screen.getTracks().forEach((track) => track.stop());
          return;
        }
        const screenSettings = m.screen.getVideoTracks()[0]?.getSettings();
        if (screenSettings?.width && screenSettings?.height) {
          nextScreenDimensions = { width: screenSettings.width, height: screenSettings.height };
          setScreenDimensions(nextScreenDimensions);
        }
      }
      let videoTrack;
      if (nextSource === 'pip') {
        const layout = constrainCameraLayout(cameraLayoutRef.current, nextScreenDimensions, nextCameraDimensions);
        cameraLayoutRef.current = layout;
        m.cameraLayout = layout;
        setCameraLayout(layout);
        m.composite = composeScreenWithCamera(m.screen, m.camera, { layout });
        videoTrack = m.composite.track;
      } else {
        videoTrack = (m.screen || m.camera).getVideoTracks()[0];
      }
      // Son : micro (caméra) sinon son de l'écran partagé.
      const audioTrack = m.camera?.getAudioTracks()[0] || m.screen?.getAudioTracks()[0] || null;
      if (!audioTrack && nextSource === 'screen') {
        try {
          const mic = await navigator.mediaDevices.getUserMedia({ audio });
          if (isStale()) {
            mic.getTracks().forEach((track) => track.stop());
            return;
          }
          m.camera = mic;
        } catch {
          /* live sans micro */
        }
      }
      const finalAudio = m.camera?.getAudioTracks()[0] || m.screen?.getAudioTracks()[0];
      if (finalAudio) finalAudio.enabled = micOn;
      if (isStale()) return;
      if (videoTrack) videoTrack.enabled = true;
      m.out = new MediaStream([videoTrack, finalAudio].filter(Boolean));
      if (video.current) video.current.srcObject = m.out;
      setReady(true);
    } catch (e) {
      if (!isStale()) {
        stopAll();
        setError(mediaErrorMessage(e, nextSource));
      }
    } finally {
      if (!isStale()) setPreparing(false);
    }
  }

  useEffect(() => {
    const activeMedia = media.current;
    if (secure) prepare('camera');
    return () => {
      // Arrêt seulement si on quitte sans lancer le live.
      prepareGeneration.current += 1;
      if (!activeMedia.launched) stopAll();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function toggleMic() {
    const next = !micOn;
    setMicOn(next);
    media.current.out?.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
  }

  function flip() {
    const side = facing === 'user' ? 'environment' : 'user';
    setFacing(side);
    setCameraId('');
    prepare(source, '', quality, side);
  }

  async function start(e) {
    e.preventDefault();
    if (!title.trim()) return toast('error', 'Titre requis', 'Donnez un titre à votre live.');
    if (!ready) return toast('error', 'Aperçu indisponible', 'Autorisez la caméra ou le partage d’écran.');
    setBusy(true);
    try {
      const stream = await createSession(user, { title, description, private: isPrivate, hd: quality !== 'standard' });
      notifyFollowers(user, stream).catch(() => {});
      media.current.launched = true;
      setPreparedStream({ ...media.current, facing });
      navigate(`/live/${stream.id}`, { replace: true, state: { stream } });
    } catch (err) {
      toast('error', 'Live impossible', err.message);
      setBusy(false);
    }
  }

  return (
    <>
      <TopBar back title="Lancer un live" />
      <main className="main main--wide">
        {!secure ? (
          <div className="card card--pad" style={{ textAlign: 'center' }}>
            <Art name="live" size={180} />
            <p className="muted">Le live nécessite une connexion sécurisée (https) et un navigateur compatible.</p>
          </div>
        ) : (
          <div className="live-create">
            <section>
              <div
                className={`live-stage${upright && source === 'camera' ? ' is-upright' : ''}`}
                ref={stage}
                onPointerMove={moveCameraGesture}
                onPointerUp={endCameraGesture}
                onPointerCancel={endCameraGesture}
              >
                <video ref={video} autoPlay playsInline muted className={source === 'camera' && facing === 'user' ? 'is-mirror' : ''} />
                {source === 'pip' && ready && stageDimensions.width > 0 && (
                  <div
                    className="live-camera-placement"
                    style={{ left: cameraBox.left, top: cameraBox.top, width: cameraBox.width, height: cameraBox.height }}
                    onPointerDown={(event) => startCameraGesture(event, 'move')}
                    onLostPointerCapture={() => { gesture.current = null; }}
                    aria-label="Position de la caméra sur l’écran partagé"
                  >
                    <span className="live-camera-placement__move" aria-hidden="true">
                      <Icon name="drag_indicator" size={16} />
                      <span>Déplacer</span>
                    </span>
                    <button
                      type="button"
                      className="live-camera-placement__resize"
                      aria-label="Redimensionner la caméra par glissement"
                      title="Glissez pour redimensionner"
                      onClick={(event) => event.preventDefault()}
                      onPointerDown={(event) => startCameraGesture(event, 'resize')}
                      onKeyDown={(event) => {
                        if (event.key === 'ArrowUp' || event.key === 'ArrowRight') {
                          event.preventDefault();
                          updateCameraLayout({ ...cameraLayoutRef.current, size: cameraLayoutRef.current.size + 0.02 });
                        }
                        if (event.key === 'ArrowDown' || event.key === 'ArrowLeft') {
                          event.preventDefault();
                          updateCameraLayout({ ...cameraLayoutRef.current, size: cameraLayoutRef.current.size - 0.02 });
                        }
                      }}
                    >
                      <Icon name="open_in_full" size={15} />
                    </button>
                  </div>
                )}
                {!ready && (
                  <div className="live-stage-empty">
                    {error ? (
                      <>
                        <Icon name="videocam_off" size={34} />
                        <span>{error}</span>
                        <Button size="sm" loading={preparing} onClick={() => prepare(source)}>Réessayer</Button>
                      </>
                    ) : (
                      <span className="spinner" style={{ width: 28, height: 28 }} />
                    )}
                  </div>
                )}
                <span className="live-preview-tag">Aperçu</span>
                <div className="live-preview-controls">
                  <button type="button" className={`lv-ctl${micOn ? '' : ' is-off'}`} onClick={toggleMic} disabled={preparing} aria-pressed={!micOn} aria-label={micOn ? 'Couper le micro' : 'Activer le micro'}>
                    {micOn ? <Mic size={22} /> : <MicOff size={22} />}
                  </button>
                  {source !== 'screen' && cameras.length > 1 && window.matchMedia('(pointer: coarse)').matches && (
                    <button type="button" className="lv-ctl" onClick={flip} disabled={preparing} aria-label="Changer de caméra"><SwitchCamera size={22} /></button>
                  )}
                </div>
              </div>
              {availableSources.length > 1 && <div className="live-sources" role="radiogroup" aria-label="Source vidéo">
                {availableSources.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    role="radio"
                    aria-checked={source === s.id}
                    className={source === s.id ? 'is-on' : ''}
                    disabled={preparing}
                    onClick={() => {
                      setSource(s.id);
                      prepare(s.id);
                    }}
                  >
                    <Icon name={s.icon} />
                    {s.label}
                  </button>
                ))}
              </div>}
              {source === 'pip' && (
                <div className="live-pip-controls">
                  <div className="live-pip-controls__heading">
                    <span className="live-pip-controls__title"><Icon name="picture_in_picture_alt" size={18} /> Position et taille de la caméra</span>
                    <span className="live-pip-controls__hint">Glissez la fenêtre dans l’aperçu pour la placer. Tirez son coin pour la redimensionner.</span>
                  </div>
                  <label className="live-pip-controls__size" htmlFor="lv-camera-size">
                    <span>Taille de la caméra</span>
                    <output htmlFor="lv-camera-size">{Math.round(cameraLayout.size * 100)} %</output>
                  </label>
                  <input
                    id="lv-camera-size"
                    className="live-pip-controls__range"
                    type="range"
                    min="12"
                    max="50"
                    step="1"
                    value={Math.round(cameraLayout.size * 100)}
                    onChange={(event) => updateCameraLayout({ ...cameraLayoutRef.current, size: Number(event.target.value) / 100 })}
                    aria-label="Taille de la caméra dans l’écran partagé"
                  />
                  <div className="live-pip-controls__range-labels" aria-hidden="true"><span>Petite</span><span>Grande</span></div>
                </div>
              )}
              <details className="live-options">
                <summary><Icon name="tune" size={18} /> Réglages vidéo <Icon name="expand_more" size={20} /></summary>
                <div className="row" style={{ flexWrap: 'wrap' }}>
                {cameras.length > 1 && source !== 'screen' && (
                  <select
                    className="select"
                    style={{ width: 'auto', minHeight: 34, padding: '4px 10px' }}
                    value={cameraId}
                    disabled={preparing}
                    onChange={(e) => {
                      setCameraId(e.target.value);
                      prepare(source, e.target.value);
                    }}
                    aria-label="Caméra"
                  >
                    <option value="">Caméra par défaut</option>
                    {cameras.map((c, i) => (
                      <option key={c.deviceId} value={c.deviceId}>
                        {c.label || `Caméra ${i + 1}`}
                      </option>
                    ))}
                  </select>
                )}
                <label className="live-quality-select">
                  <span>Qualité vidéo</span>
                  <select
                    className="select"
                    value={quality}
                    disabled={preparing || source !== 'camera'}
                    onChange={(event) => {
                      const nextQuality = event.target.value;
                      setQuality(nextQuality);
                      prepare(source, cameraId, nextQuality);
                    }}
                    aria-label="Qualité de la vidéo en direct"
                  >
                    <option value="auto">Automatique</option>
                    <option value="standard">Standard · 360p</option>
                    <option value="hd" disabled={!hasHD(user)}>HD · 720p{!hasHD(user) ? ' · Pro' : ''}</option>
                  </select>
                  {source !== 'camera' && <small>La résolution suit la source vidéo sélectionnée.</small>}
                </label>
                <Badge tone={quality === 'hd' || (quality === 'auto' && hasHD(user)) ? 'gold' : undefined} icon="hd">
                  {quality === 'hd' || (quality === 'auto' && hasHD(user)) ? 'Jusqu’à 720p' : 'Jusqu’à 360p'}
                </Badge>
                </div>
              </details>
            </section>

            <form className="card card--pad stack" onSubmit={start}>
              <div className="field">
                <label htmlFor="lv-title">Titre du live *</label>
                <input id="lv-title" className="input" placeholder="Ex. Je code la synchronisation en direct" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required />
              </div>
              <div className="field">
                <label htmlFor="lv-desc">Description</label>
                <textarea id="lv-desc" className="textarea" placeholder="Ce que vous allez construire, ce qu’on peut vous demander…" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={600} />
              </div>
              <button type="button" className="list-item" disabled={!hasPrivateLive(user)} aria-pressed={isPrivate} onClick={() => setIsPrivate((v) => !v)} style={{ padding: '10px 4px', opacity: hasPrivateLive(user) ? 1 : 0.6 }}>
                <span className="lead-icon"><Icon name="lock" /></span>
                <span className="grow">
                  <span className="title" style={{ display: 'block' }}>Live privé</span>
                  <span className="sub">{hasPrivateLive(user) ? 'Réservé à vos abonnés' : 'Disponible avec le plan Pro'}</span>
                </span>
                <span className={`switch${isPrivate ? ' is-on' : ''}`} role="switch" aria-checked={isPrivate} />
              </button>
              {!hasHD(user) && (
                <p className="muted" style={{ fontSize: 12.5 }}>
                  Lives HD et privés avec le plan <Link to="/abonnements" style={{ textDecoration: 'underline' }}>Pro</Link>.
                </p>
              )}
              <div className="live-launch">
                <Button variant="primary" size="lg" block icon="sensors" loading={busy} disabled={!ready}>
                  Démarrer le live
                </Button>
                <p className="muted">Vos abonnés sont prévenus au lancement.</p>
              </div>
            </form>
          </div>
        )}
      </main>
    </>
  );
}
