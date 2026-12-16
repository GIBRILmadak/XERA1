import { useId } from 'react';
import { Anvil, Crown, DraftingCompass, Flame, Gem, Globe, Hammer, HandHeart, HeartHandshake, Landmark, Megaphone, Mountain, Rocket, Sparkle, TreePine, Users, Zap } from 'lucide-react';

const GLYPHS = {
  anvil: Anvil, compass: DraftingCompass, crown: Crown, flame: Flame, gem: Gem, globe: Globe, hammer: Hammer, hand: HandHeart,
  handshake: HeartHandshake, landmark: Landmark, megaphone: Megaphone, mountain: Mountain, rocket: Rocket, sparkle: Sparkle, tree: TreePine, users: Users, zap: Zap,
};

/** Par matière : reflet, teinte, ombre du cadre ; clair et foncé du cœur ; gravure. */
const METALS = {
  copper: ['#ffd9bd', '#c9764a', '#6b2f17', '#a9552f', '#5a2512', '#ffe9da'],
  bronze: ['#ffe2b0', '#c98a3d', '#6a3d10', '#a3682a', '#55300c', '#fff0d6'],
  silver: ['#ffffff', '#c3cddb', '#5f6b7d', '#a9b6c9', '#46536a', '#ffffff'],
  gold: ['#fff6c2', '#f0b429', '#8f5a05', '#d99614', '#7a4a02', '#fffbe0'],
  emerald: ['#d2ffe9', '#2fc48d', '#085c40', '#12936a', '#04402d', '#e6fff4'],
  ruby: ['#ffd9de', '#ee4f68', '#7c1027', '#c12844', '#5b0a1c', '#fff0f2'],
  sapphire: ['#d7ebff', '#4a98f7', '#123f8f', '#2468cf', '#0c2c68', '#eef6ff'],
  amethyst: ['#eeddff', '#a274f8', '#4a1f9c', '#7440d6', '#32126e', '#f7f0ff'],
  onyx: ['#ffeeb0', '#d9a32c', '#6f4a06', '#3a3640', '#0c0a10', '#ffdc7a'],
  diamond: ['#ffffff', '#a9e6ff', '#6c7bf0', '#7cc4f2', '#5b4fc4', '#ffffff'],
};

const polygon = (count, radius, turn = -90, dent = 0) =>
  Array.from({ length: count }, (_, index) => {
    const angle = ((turn + (index * 360) / count) * Math.PI) / 180;
    const r = dent && index % 2 ? radius - dent : radius;
    return [50 + r * Math.cos(angle), 50 + r * Math.sin(angle)];
  });

const SHAPES = {
  hexagon: polygon(6, 42),
  octagon: polygon(8, 42, -67.5),
  rosette: polygon(20, 44, -90, 5),
  round: polygon(16, 43, -78.75),
  shield: [[50, 7], [68, 15], [87, 16], [86, 48], [74, 73], [50, 93], [26, 73], [14, 48], [13, 16], [32, 15]],
};

const scaled = (points, ratio) => points.map(([x, y]) => [50 + (x - 50) * ratio, 50 + (y - 50) * ratio]);
const path = (points) => points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');

/**
 * Médaille dessinée : cadre biseauté, cœur à facettes, gravure et reflet qui passe.
 * Pas encore gagnée : la même, dans l'ombre.
 */
export default function Medal({ family, level, size = 48, locked = !level.earned, shine = true }) {
  const id = useId().replace(/[^\w-]/g, '');
  const [light, mid, dark, coreLight, coreDark, glyph] = METALS[level.metal];
  const outer = SHAPES[family.shape];
  const core = scaled(outer, 0.78);
  const Glyph = GLYPHS[level.icon];
  const number = family.key === 'regularite' ? level.goal : null;
  const glyphSize = number ? 32 : 36;
  const glyphAt = { x: 50 - glyphSize / 2, y: 50 - glyphSize / 2 - (number ? 6 : 0), width: glyphSize, height: glyphSize, 'aria-hidden': true };

  return (
    <svg className={`medal${locked ? ' is-locked' : ''}`} viewBox="0 0 100 100" width={size} height={size} role="img" aria-label={level.label}>
      <defs>
        <linearGradient id={`${id}r`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={light} />
          <stop offset=".38" stopColor={mid} />
          <stop offset=".62" stopColor={dark} />
          <stop offset="1" stopColor={mid} />
        </linearGradient>
        <linearGradient id={`${id}i`} x1="1" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor={light} />
          <stop offset=".5" stopColor={mid} />
          <stop offset="1" stopColor={dark} />
        </linearGradient>
        <radialGradient id={`${id}c`} cx=".35" cy=".25" r=".95">
          <stop offset="0" stopColor={coreLight} />
          <stop offset="1" stopColor={coreDark} />
        </radialGradient>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset=".5" stopColor="#fff" stopOpacity=".75" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <clipPath id={`${id}o`}><polygon points={path(outer)} /></clipPath>
        <clipPath id={`${id}k`}><polygon points={path(core)} /></clipPath>
      </defs>

      <polygon points={path(outer)} fill={`url(#${id}r)`} stroke={`url(#${id}r)`} strokeWidth="6" strokeLinejoin="round" />
      <polygon points={path(core)} fill={`url(#${id}c)`} stroke={`url(#${id}i)`} strokeWidth="3" strokeLinejoin="round" />
      <g clipPath={`url(#${id}k)`}>
        {core.map((point, index) => {
          const next = core[(index + 1) % core.length];
          // Les facettes tournées vers le haut à gauche prennent la lumière.
          const facing = (100 - (point[0] + next[0]) / 2 - (point[1] + next[1]) / 2) / 70;
          return <polygon key={index} points={path([[50, 50], point, next])} fill={facing > 0 ? '#fff' : '#000'} opacity={Math.min(0.26, Math.abs(facing) * 0.26) + (index % 2 ? 0.05 : 0)} />;
        })}
      </g>

      <Glyph {...glyphAt} y={glyphAt.y + 2} color={coreDark} strokeWidth={2.4} opacity=".75" />
      <Glyph {...glyphAt} color={glyph} strokeWidth={2.2} />
      {number && <text x="50" y="76" textAnchor="middle" className="medal-number" fill={glyph}>{number}</text>}

      {!locked && shine && (
        <g clipPath={`url(#${id}o)`}>
          <rect className="medal-shine" x="-40" y="-20" width="30" height="140" fill={`url(#${id}s)`} />
        </g>
      )}
    </svg>
  );
}
