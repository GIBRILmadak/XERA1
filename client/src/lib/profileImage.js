import { medalPicture } from './medalImage';
import { CARD_W, H, loadImage, startStory, toJpeg, W, wrap } from './starterStory';

const BODY = '"Inter Variable", Inter, sans-serif';
const FACE = { y: 350, r: 165 };
const ROW_H = 372;

/**
 * Profil et médailles en une image. `medals` : [{ svg, label }], cinq au plus ;
 * `numbers` : [[valeur, libellé], …], trois au plus.
 */
export async function drawProfileStory({ name, title, avatar, initials, heading, medals, numbers, link }) {
  const [face, pictures, { canvas, ctx }] = await Promise.all([
    loadImage(avatar),
    Promise.all(medals.map((medal) => medalPicture(medal.svg))),
    startStory('#3b1f7a'),
  ]);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  // Photo, cerclée d'or. Sans photo : les initiales.
  ctx.fillStyle = '#f5c451';
  ctx.beginPath();
  ctx.arc(W / 2, FACE.y, FACE.r + 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.save();
  ctx.beginPath();
  ctx.arc(W / 2, FACE.y, FACE.r, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = '#2a1a52';
  ctx.fillRect(W / 2 - FACE.r, FACE.y - FACE.r, FACE.r * 2, FACE.r * 2);
  if (face?.width) {
    const scale = (FACE.r * 2) / Math.min(face.width, face.height);
    ctx.drawImage(face, W / 2 - (face.width * scale) / 2, FACE.y - (face.height * scale) / 2, face.width * scale, face.height * scale);
  } else {
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 120px Outfit, sans-serif';
    ctx.fillText(initials, W / 2, FACE.y - 56);
  }
  ctx.restore();

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 80px Outfit, sans-serif';
  ctx.fillText(wrap(ctx, name, CARD_W, 1)[0] || '', W / 2, 560, CARD_W);
  ctx.fillStyle = '#d6d3e0';
  ctx.font = `500 40px ${BODY}`;
  ctx.fillText(wrap(ctx, title, CARD_W, 1)[0] || '', W / 2, 662, CARD_W);

  ctx.fillStyle = '#f5c451';
  ctx.font = '700 44px Outfit, sans-serif';
  ctx.fillText(heading, W / 2, 770);

  // Trois médailles par ligne ; une ligne incomplète reste centrée.
  const perRow = medals.length === 4 ? 2 : 3;
  const rows = Math.ceil(medals.length / perRow);
  const top = 850 + (rows === 1 ? ROW_H / 2 - 40 : 0);
  const size = rows === 1 ? 290 : 240;
  medals.forEach(({ label }, index) => {
    const row = Math.floor(index / perRow);
    const inRow = Math.min(perRow, medals.length - row * perRow);
    const x = W / 2 + ((index % perRow) - (inRow - 1) / 2) * 310;
    const y = top + row * ROW_H;
    if (pictures[index]) ctx.drawImage(pictures[index], x - size / 2, y, size, size);
    ctx.fillStyle = '#ffffff';
    ctx.font = `600 34px ${BODY}`;
    ctx.fillText(wrap(ctx, label, 296, 1)[0] || '', x, y + size + 22, 296);
  });

  const width = CARD_W / Math.max(1, numbers.length);
  numbers.forEach(([value, label], index) => {
    const x = 80 + width * (index + 0.5);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 68px Outfit, sans-serif';
    ctx.fillText(value, x, 1610);
    ctx.fillStyle = '#c9c4d6';
    ctx.font = `500 32px ${BODY}`;
    ctx.fillText(label, x, 1692, width - 20);
  });

  ctx.fillStyle = '#f5c451';
  ctx.font = '700 46px Outfit, sans-serif';
  ctx.fillText(link, W / 2, H - 130);
  return toJpeg(canvas);
}
