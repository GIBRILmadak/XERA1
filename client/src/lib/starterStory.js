/** Images verticales (1080 × 1920) dessinées sur l'appareil et prêtes à partager : débuts, médaille, bilan. */
export const W = 1080;
export const H = 1920;
export const CARD_W = W - 160;
const CARD_H = 410;
const TONES = { success: '#10b981', failure: '#ef4444', pause: '#6366f1' };

const FONTS = ['500 40px "Inter Variable"', '600 40px "Inter Variable"', '700 40px Outfit', '800 40px Outfit'];

export function loadImage(src) {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const image = new Image();
    const timer = setTimeout(() => resolve(null), 8000);
    const finish = (value) => {
      clearTimeout(timer);
      resolve(value);
    };
    image.crossOrigin = 'anonymous';
    image.onload = () => finish(image);
    image.onerror = () => finish(null);
    image.src = src;
  });
}

export function wrap(ctx, text, width, maxLines) {
  const lines = [];
  let line = '';
  for (const word of String(text || '').split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= width || !line) line = next;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines - 1] = `${lines[maxLines - 1].replace(/[\s.,;:]+$/, '')}…`;
  }
  return lines;
}

/** Toile vide au fond XERA1. `accent` teinte le haut. */
export async function startStory(accent = '#2a1a52') {
  // Une police pas encore utilisée à l'écran n'est pas chargée : on la demande avant de dessiner.
  await Promise.all(FONTS.map((font) => document.fonts?.load(font))).catch(() => {});
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const background = ctx.createLinearGradient(0, 0, W, H);
  background.addColorStop(0, accent);
  background.addColorStop(0.45, '#0b0812');
  background.addColorStop(1, '#050505');
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, W, H);
  return { canvas, ctx };
}

export const toJpeg = (canvas) => new Promise((resolve, reject) => {
  canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('canvas'))), 'image/jpeg', 0.9);
});

function drawProof(ctx, post, picture, index) {
  const x = 80;
  const y = 390 + index * 440;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, CARD_W, CARD_H, 36);
  ctx.clip();
  ctx.fillStyle = '#1a1526';
  ctx.fillRect(x, y, CARD_W, CARD_H);
  if (picture) {
    const scale = Math.max(CARD_W / picture.width, CARD_H / picture.height);
    const width = picture.width * scale;
    const height = picture.height * scale;
    ctx.drawImage(picture, x + (CARD_W - width) / 2, y + (CARD_H - height) / 2, width, height);
    const shade = ctx.createLinearGradient(0, y + 90, 0, y + CARD_H);
    shade.addColorStop(0, 'rgba(0,0,0,0)');
    shade.addColorStop(1, 'rgba(0,0,0,.9)');
    ctx.fillStyle = shade;
    ctx.fillRect(x, y, CARD_W, CARD_H);
  }
  ctx.restore();
  ctx.fillStyle = TONES[post.state] || TONES.success;
  ctx.beginPath();
  ctx.arc(x + 66, y + 66, 36, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 40px Outfit, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(String(index + 1), x + 66, y + 46);
  ctx.textAlign = 'left';
  ctx.font = '600 40px "Inter Variable", Inter, sans-serif';
  const lines = wrap(ctx, post.title, CARD_W - 80, 3);
  lines.forEach((line, n) => ctx.fillText(line, x + 40, y + CARD_H - 38 - (lines.length - n) * 50));
}

export async function drawStarterStory({ posts, name, heading, badge }) {
  const pictures = await Promise.all(posts.map((post) => loadImage(post.metadata?.poster_url || (post.type === 'video' ? null : post.media_url))));
  const { canvas, ctx } = await startStory();
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 76px Outfit, sans-serif';
  wrap(ctx, heading, CARD_W, 2).forEach((line, index) => ctx.fillText(line, 80, 110 + index * 86));
  ctx.fillStyle = '#c4b5fd';
  ctx.font = '600 38px "Inter Variable", Inter, sans-serif';
  ctx.fillText(wrap(ctx, name, CARD_W, 1)[0] || '', 80, 300);
  posts.forEach((post, index) => drawProof(ctx, post, pictures[index], index));

  ctx.fillStyle = '#f5c451';
  ctx.font = '700 42px Outfit, sans-serif';
  ctx.fillText(badge, 80, 1750);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'right';
  ctx.fillText('xera1.xyz', W - 80, 1750);
  return toJpeg(canvas);
}
