import { useEffect, useState } from 'react';
import { DotLottieReact } from '@lottiefiles/dotlottie-react';

export default function DotLottieCanvas({ src, holdFrame, onReady, onError }) {
  const [player, setPlayer] = useState(null);

  useEffect(() => {
    if (!player) return undefined;
    const ready = () => onReady?.();
    const failed = () => onError?.();
    const complete = () => {
      player.pause();
      const lastFrame = Math.max(0, Math.ceil(player.totalFrames) - 1);
      const finalFrame = Math.min(lastFrame, Math.max(0, Math.trunc(holdFrame ?? lastFrame)));
      player.setFrame(finalFrame);
    };
    player.addEventListener('render', ready);
    player.addEventListener('complete', complete);
    player.addEventListener('loadError', failed);
    player.addEventListener('renderError', failed);
    return () => {
      player.removeEventListener('render', ready);
      player.removeEventListener('complete', complete);
      player.removeEventListener('loadError', failed);
      player.removeEventListener('renderError', failed);
    };
  }, [holdFrame, onError, onReady, player]);

  // dotLottie-web accepts hex colors here; the CSS keyword `transparent` is
  // not parsed and falls back to an opaque canvas background.
  return <DotLottieReact src={src} loop={false} autoplay backgroundColor="#00000000" dotLottieRefCallback={setPlayer} />;
}
