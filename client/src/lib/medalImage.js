import { CARD_W, H, loadImage, startStory, toJpeg, W, wrap } from './starterStory';

const ACCENTS = { copper: '#5a2512', bronze: '#55300c', silver: '#2b3646', gold: '#5c3a02', emerald: '#04402d', ruby: '#5b0a1c', sapphire: '#0c2c68', amethyst: '#32126e', onyx: '#3a2a08', diamond: '#2b2f7a' };

/** La médaille affichée à l'écran devient une image : mêmes dégradés, même gravure. */
export function medalPicture(svg) {
  const copy = svg.cloneNode(true);
  copy.querySelectorAll('.medal-shine').forEach((node) => node.remove());
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  copy.setAttribute('width', '760');
  copy.setAttribute('height', '760');
  copy.querySelectorAll('.medal-number').forEach((node) => node.setAttribute('style', 'font: 800 17px Outfit, Arial, sans-serif'));
  return loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`);
}

/** Image d'une médaille pour un statut WhatsApp ou LinkedIn. */
export async function drawMedalStory({ svg, metal, name, heading, title, text, link }) {
  const [medal, { canvas, ctx }] = await Promise.all([medalPicture(svg), startStory(ACCENTS[metal])]);
  if (!medal) throw new Error('medal');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#d9ccff';
  ctx.font = '600 44px "Inter Variable", Inter, sans-serif';
  ctx.fillText(wrap(ctx, name, CARD_W, 1)[0] || '', W / 2, 170);
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 54px Outfit, sans-serif';
  ctx.fillText(heading, W / 2, 240);

  const halo = ctx.createRadialGradient(W / 2, 800, 60, W / 2, 800, 560);
  halo.addColorStop(0, 'rgba(245,196,81,.34)');
  halo.addColorStop(1, 'rgba(245,196,81,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 240, W, 1120);
  ctx.drawImage(medal, (W - 760) / 2, 420, 760, 760);

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 104px Outfit, sans-serif';
  const lines = wrap(ctx, title, CARD_W, 2);
  lines.forEach((line, index) => ctx.fillText(line, W / 2, 1250 + index * 112));
  ctx.fillStyle = '#d6d3e0';
  ctx.font = '500 44px "Inter Variable", Inter, sans-serif';
  wrap(ctx, text, CARD_W - 60, 2).forEach((line, index) => ctx.fillText(line, W / 2, 1270 + lines.length * 112 + index * 58));
  ctx.fillStyle = '#f5c451';
  ctx.font = '700 46px Outfit, sans-serif';
  ctx.fillText(link, W / 2, H - 170);
  return toJpeg(canvas);
}
