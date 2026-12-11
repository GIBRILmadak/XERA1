import { useRef, useState } from 'react';
import Icon from './Icon';
import { IconButton } from './ui';
import { uploadMedia } from '../services/data';
import { inspectC2PAFile } from '../services/c2pa';
import { LIMITS, formatBytes } from '../lib/compress';
import { useAuth } from '../contexts/AuthContext';
import { useUi } from '../contexts/UiContext';
import C2PABadge from './C2PABadge';
import { isGifProfilePhoto, isSupportedProfilePhoto, profilePhotoAccept } from '../lib/profileMedia';

/** Choix d'une image/vidéo, envoi vers Supabase Storage et aperçu. */
export default function MediaPicker({ value, onChange, folder = 'content', label = 'Ajouter une photo ou une vidéo', allowGif = true, imageOnly = false }) {
  const { user } = useAuth();
  const { toast } = useUi();
  const input = useRef();
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [progress, setProgress] = useState(null);
  const [phase, setPhase] = useState(null);

  async function handle(file) {
    if (!file) return;
    if (!allowGif && isGifProfilePhoto(file)) {
      toast('info', 'GIF réservé aux abonnés Medium ou supérieurs', 'Un abonnement Medium, Pro ou Elite actif est nécessaire pour utiliser un GIF sur votre profil.');
      return;
    }
    if (imageOnly && !isSupportedProfilePhoto(file, allowGif)) {
      toast('info', 'Format photo non pris en charge', 'Choisissez une photo JPG, PNG, WebP ou AVIF. Les fichiers SVG ne sont pas acceptés.');
      return;
    }
    setBusy(true);
    setPhase('inspection');
    setProgress(null);
    try {
      const c2pa = await inspectC2PAFile(file);
      setPhase('upload');
      const big = file.type.startsWith('video/') && file.size > LIMITS.videoMaxBytes;
      if (big && c2pa.status === 'absent') {
        toast('info', 'Compression de la vidéo', `${formatBytes(file.size)} : elle est compressée avant l’envoi, gardez la page ouverte.`);
      }
      const uploaded = await uploadMedia(user.id, file, folder, {
        onProgress: big ? setProgress : undefined,
        preserveOriginal: c2pa.status !== 'absent',
      });
      onChange({
        ...uploaded,
        c2pa: c2pa.hasC2PA ? c2pa : null,
        c2paError: c2pa.status === 'error' ? c2pa.error : null,
      });
      if (c2pa.status === 'error') {
        toast('info', 'C2PA non vérifié', 'Le fichier original a été conservé, mais ses Content Credentials n’ont pas pu être vérifiés.');
      }
    } catch (error) {
      toast('error', 'Envoi impossible', error.message);
    } finally {
      setBusy(false);
      setPhase(null);
      setProgress(null);
    }
  }

  if (value?.url) {
    return (
      <div className="media-preview">
        {value.type === 'video' ? <video src={value.url} controls playsInline /> : <img src={value.url} alt="Aperçu" />}
        {value.c2pa && value.c2pa.isAI !== true && <C2PABadge value={value.c2pa} />}
        {value.c2paError && <p className="c2pa-warning" role="status">C2PA non vérifié. Le fichier original a été conservé.</p>}
        <IconButton icon="close" label="Retirer le média" onClick={() => onChange(null)} type="button" />
      </div>
    );
  }

  return (
    <div
      className={`dropzone${over ? ' is-over' : ''}`}
      role="button"
      tabIndex={0}
      onClick={() => input.current?.click()}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && input.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        handle(e.dataTransfer.files?.[0]);
      }}
    >
      {busy ? <span className="spinner" style={{ width: 30, height: 30 }} /> : <Icon name="add_photo_alternate" />}
      <strong>{busy ? (phase === 'inspection' ? 'Vérification C2PA…' : progress != null ? `Compression… ${Math.round(progress * 100)} %` : 'Envoi en cours…') : label}</strong>
      <span style={{ fontSize: 12.5 }}>
        {imageOnly
          ? `Photos : JPG, PNG, WebP ou AVIF${allowGif ? ', GIF' : ''}.`
          : 'Images et vidéos acceptées. Vidéos : 5 min maximum ; les fichiers volumineux peuvent être compressés à l’envoi.'}
      </span>
      <input
        ref={input}
        type="file"
        accept={imageOnly ? profilePhotoAccept(allowGif) : allowGif ? 'image/*,video/*' : 'image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif,video/*'}
        hidden
        onChange={(e) => { handle(e.target.files?.[0]); e.target.value = ''; }}
      />
    </div>
  );
}
