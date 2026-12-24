import * as PIXI from 'pixi.js';
import type { AbilityId } from '../../../shared/src/types';

const INK = 0x15100c;

/** A brush stroke: coloured, with an ink edge. */
const inked = (g: PIXI.Graphics, draw: () => void, color: number, width: number, alpha = 1) => {
  draw();
  g.stroke({ color: INK, width: width + 4, alpha: alpha * 0.85, cap: 'round' });
  draw();
  g.stroke({ color, width, alpha, cap: 'round' });
};

const arc = (g: PIXI.Graphics, r: number, from: number, to: number, squash = 1) => {
  for (let i = 0; i <= 10; i++) {
    const a = from + ((to - from) * i) / 10;
    if (i === 0) g.moveTo(Math.cos(a) * r, Math.sin(a) * r * squash);
    else g.lineTo(Math.cos(a) * r, Math.sin(a) * r * squash);
  }
};

/** The burst an ability makes the moment it is used, or null if it shows only while it lasts. */
export function drawAbilityBurst(id: AbilityId): PIXI.Graphics | null {
  const g = new PIXI.Graphics();
  if (id === 'smash') {
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + 0.2;
      const far = i % 2 ? 40 : 56;
      inked(g, () => g.moveTo(Math.cos(a) * 20, Math.sin(a) * 15).lineTo(Math.cos(a) * far, Math.sin(a) * far * 0.7), i % 2 ? 0xf3d27a : 0xd98a2b, 5);
    }
  } else if (id === 'whirl' || id === 'sweep') {
    const [r, color] = id === 'whirl' ? [95, 0xe4d3ad] : [120, 0x9db356];
    for (let i = 0; i < 3; i++) {
      const from = i * 2.094;
      inked(g, () => arc(g, r, from, from + 1.5, 0.6), color, 7);
      inked(g, () => arc(g, r - 18, from + 0.5, from + 1.4, 0.6), color, 3, 0.8);
    }
  } else {
    return null;
  }
  return g;
}

/** What shows round a player while abilities work on them. Drawn anew each frame. */
export function drawAura(g: PIXI.Graphics, effects: AbilityId[], t: number, heading: number) {
  g.clear();
  if (effects.includes('guard')) {
    for (let i = 0; i < 4; i++) {
      const a = t * 1.6 + (i * Math.PI) / 2;
      inked(g, () => arc(g, 42, a, a + 0.95, 0.42), 0xb98a52, 6);
    }
  }
  if (effects.includes('recover')) {
    for (let i = 0; i < 4; i++) {
      const rise = (t * 0.7 + i / 4) % 1;
      const x = Math.sin(i * 2.4 + t) * 26;
      const y = -8 - rise * 72;
      inked(g, () => g.moveTo(x - 5, y).lineTo(x + 5, y).moveTo(x, y - 5).lineTo(x, y + 5), 0x8fb35a, 3, 1 - rise);
    }
  }
  if (effects.includes('windrun') || effects.includes('dash')) {
    const back = heading + Math.PI;
    for (let i = 0; i < 4; i++) {
      const flow = (t * 2.6 + i * 0.27) % 1;
      const side = (i - 1.5) * 13;
      const x = Math.cos(back) * (14 + flow * 34) - Math.sin(back) * side * 0.5;
      const y = Math.sin(back) * (10 + flow * 24) - 32 + side;
      inked(g, () => g.moveTo(x, y).lineTo(x + Math.cos(back) * 20, y + Math.sin(back) * 14), 0xd8e0da, 2.5, (1 - flow) * 0.9);
    }
  }
}
