import { useEffect, useRef, useState } from 'react';
import { Button, Sheet } from './ui';
import { useUi } from '../contexts/UiContext';
import { shareImage } from '../lib/share';

/** Aperçu d'une image dessinée sur l'appareil, puis partage. `draw` renvoie le fichier image. */
export default function ShareImageSheet({ open, onClose, title, draw, fileName, link }) {
  const { toast } = useUi();
  const [image, setImage] = useState(null); // { file, url }
  const [failed, setFailed] = useState(false);
  const drawRef = useRef(draw);
  drawRef.current = draw;

  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    let url;
    setImage(null);
    setFailed(false);
    drawRef.current()
      .then((blob) => {
        if (!alive) return;
        url = URL.createObjectURL(blob);
        setImage({ url, file: new File([blob], fileName, { type: blob.type || 'image/jpeg' }) });
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [open, fileName]);

  async function share() {
    try {
      const result = await shareImage({ ...image, link });
      if (result === 'saved') toast('success', 'Image enregistrée', 'Le lien est copié : collez-le avec l’image.');
      if (result !== 'cancelled') onClose();
    } catch {
      toast('info', 'Partage indisponible', 'Appuyez longuement sur l’image pour l’enregistrer.');
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <div className="share-image">
        {failed ? <p className="muted">L’image n’a pas pu être créée. Réessayez dans un instant.</p> : image ? <img src={image.url} alt={title} /> : <span className="spinner" />}
        <Button variant="primary" size="lg" block icon="ios_share" disabled={!image} onClick={share}>Partager l’image</Button>
      </div>
    </Sheet>
  );
}
