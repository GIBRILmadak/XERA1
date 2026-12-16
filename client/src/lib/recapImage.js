import { CARD_W, H, loadImage, startStory, toJpeg, W, wrap } from './starterStory';

const BODY = '"Inter Variable", Inter, sans-serif';

/** Image du bilan. `numbers` : [[valeur, libellé], …], quatre au plus ; le premier est affiché en grand. */
export async function drawRecapStory({ name, heading, numbers, bestLabel, best, link }) {
  const [picture, { canvas, ctx }] = await Promise.all([
    loadImage(best && best.type !== 'video' ? best.media_url : best?.metadata?.poster_url),
    startStory('#3b1f7a'),
  ]);
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#d9ccff';
  ctx.font = `600 42px ${BODY}`;
  ctx.fillText(wrap(ctx, name, CARD_W, 1)[0] || '', 80, 130);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 92px Outfit, sans-serif';
  wrap(ctx, heading, CARD_W, 2).forEach((line, index) => ctx.fillText(line, 80, 190 + index * 98));

  const [[value, label], ...others] = numbers;
  ctx.fillStyle = '#f5c451';
  ctx.font = '800 290px Outfit, sans-serif';
  ctx.fillText(value, 70, 420);
  const valueWidth = ctx.measureText(value).width;
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 56px Outfit, sans-serif';
  wrap(ctx, label, W - valueWidth - 190, 2).forEach((line, index) => ctx.fillText(line, 100 + valueWidth, 560 + index * 64));

  const width = CARD_W / Math.max(1, others.length);
  others.forEach(([count, text], index) => {
    const x = 80 + index * width;
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 92px Outfit, sans-serif';
    ctx.fillText(count, x, 800);
    ctx.fillStyle = '#c9c4d6';
    ctx.font = `500 34px ${BODY}`;
    wrap(ctx, text, width - 24, 2).forEach((line, row) => ctx.fillText(line, x, 908 + row * 42));
  });

  if (best) {
    const top = 1080;
    const height = 620;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(80, top, CARD_W, height, 40);
    ctx.clip();
    ctx.fillStyle = '#1c1530';
    ctx.fillRect(80, top, CARD_W, height);
    if (picture) {
      const scale = Math.max(CARD_W / picture.width, height / picture.height);
      ctx.drawImage(picture, 80 + (CARD_W - picture.width * scale) / 2, top + (height - picture.height * scale) / 2, picture.width * scale, picture.height * scale);
      const shade = ctx.createLinearGradient(0, top + 160, 0, top + height);
      shade.addColorStop(0, 'rgba(0,0,0,0)');
      shade.addColorStop(1, 'rgba(0,0,0,.92)');
      ctx.fillStyle = shade;
      ctx.fillRect(80, top, CARD_W, height);
    }
    ctx.restore();
    ctx.font = '700 50px Outfit, sans-serif';
    const lines = wrap(ctx, best.title, CARD_W - 100, 2);
    ctx.fillStyle = '#f5c451';
    ctx.font = `600 34px ${BODY}`;
    ctx.fillText(bestLabel, 130, top + height - 110 - lines.length * 60);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 50px Outfit, sans-serif';
    lines.forEach((line, index) => ctx.fillText(line, 130, top + height - 50 - (lines.length - index) * 60));
  }
  ctx.fillStyle = '#ffffff';
  ctx.font = '700 46px Outfit, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(link, W / 2, H - 140);
  return toJpeg(canvas);
}
