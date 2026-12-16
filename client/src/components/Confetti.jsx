import { useState } from 'react';

const COLORS = ['#f5c451', '#8b5cf6', '#ffffff', '#10b981'];

/** Pluie de confettis décorative, jouée une fois. */
export default function Confetti() {
  const [pieces] = useState(() => Array.from({ length: 36 }, (_, index) => ({
    left: `${2 + Math.random() * 96}%`,
    background: COLORS[index % COLORS.length],
    '--x': `${Math.round((Math.random() - 0.5) * 160)}px`,
    '--d': `${3 + Math.random() * 2}s`,
    '--delay': `${Math.random()}s`,
    '--r': `${Math.round(240 + Math.random() * 720)}deg`,
  })));
  return <div className="confetti" aria-hidden="true">{pieces.map((style, index) => <i key={index} style={style} />)}</div>;
}
