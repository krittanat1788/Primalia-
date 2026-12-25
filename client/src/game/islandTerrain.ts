import * as PIXI from 'pixi.js';
import type { BridgeDef, HillDef, IslandDef } from '../../../shared/src/types';

const INK = 0x16110e;
const MUD = 0x6b5330;
const STRAW = [0x8c7a3e, 0x6f6a35, 0xa08a4a];

/** Always the same "random" number 0..1 for the same input, so a river looks alike on every visit. */
const chance = (n: number) => {
  const v = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return v - Math.floor(v);
};

interface Course {
  x: number;
  y: number;
  dx: number; // direction of the current, length 1
  dy: number;
}

/** The river's middle line as evenly spaced steps. */
function walkCourse(points: number[], spacing: number): Course[] {
  const out: Course[] = [];
  let left = 0;
  for (let i = 2; i < points.length; i += 2) {
    const [ax, ay, bx, by] = points.slice(i - 2, i + 2);
    const len = Math.hypot(bx - ax, by - ay) || 1;
    // Turn gradually from one piece to the next
    const before = i >= 4 ? [points[i - 4], points[i - 3]] : [ax, ay];
    const after = i + 3 < points.length ? [points[i + 2], points[i + 3]] : [bx, by];
    for (; left < len; left += spacing) {
      const t = left / len;
      const dx = (bx - before[0]) * (1 - t) + (after[0] - ax) * t;
      const dy = (by - before[1]) * (1 - t) + (after[1] - ay) * t;
      const d = Math.hypot(dx, dy) || 1;
      out.push({ x: ax + (bx - ax) * t, y: ay + (by - ay) * t, dx: dx / d, dy: dy / d });
    }
    left -= len;
  }
  return out;
}

/** A band along the river with shaky edges, as if drawn by hand. */
function band(course: Course[], half: number, shake: number, seed: number): number[] {
  const edge = (side: 1 | -1) =>
    course.map(({ x, y, dx, dy }, i) => {
      const k = i + seed + (side > 0 ? 0 : 500);
      const reach = half + shake * (Math.sin(k * 0.31) * 0.6 + Math.sin(k * 0.83 + seed) * 0.5 + (chance(k) - 0.5) * 0.7);
      return [x - dy * reach * side, y + dx * reach * side];
    });
  return [...edge(1), ...edge(-1).reverse()].flat();
}

let washTexture: PIXI.Texture | null = null;

/** Blotches of diluted paint with paper grain, repeating every 512 pixels. */
function getWash(): PIXI.Texture {
  if (washTexture) return washTexture;
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  const everywhere = (x: number, y: number, draw: (x: number, y: number) => void) => {
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) draw(x + ox, y + oy);
  };
  for (let i = 0; i < 70; i++) {
    const r = 25 + chance(i) * 75;
    const color = chance(i + 0.5) < 0.55 ? '12,22,22' : '150,170,140';
    everywhere(chance(i + 100) * size, chance(i + 200) * size, (x, y) => {
      const blot = g.createRadialGradient(x, y, r * 0.2, x, y, r);
      blot.addColorStop(0, `rgba(${color},0.16)`);
      blot.addColorStop(0.85, `rgba(${color},0.2)`); // paint gathers at the edge as it dries
      blot.addColorStop(1, `rgba(${color},0)`);
      g.fillStyle = blot;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    });
  }
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = chance(i + 0.3) < 0.7 ? 'rgba(14,18,16,0.35)' : 'rgba(205,205,170,0.22)';
    g.fillRect(chance(i + 3000) * size, chance(i + 6000) * size, 1 + chance(i) * 2, 1 + chance(i + 9) * 1.5);
  }
  washTexture = PIXI.Texture.from(canvas);
  washTexture.source.addressMode = 'repeat';
  return washTexture;
}

/** A brush stroke: thick in the middle, running out to nothing, bent by `bend`. */
function brush(g: PIXI.Graphics, x: number, y: number, dx: number, dy: number, length: number, thick: number, bend: number) {
  const h = length / 2;
  g.moveTo(x - dx * h, y - dy * h)
    .quadraticCurveTo(x - dy * (bend + thick), y + dx * (bend + thick), x + dx * h, y + dy * h)
    .quadraticCurveTo(x - dy * (bend - thick), y + dx * (bend - thick), x - dx * h, y - dy * h);
}

function drawStone(g: PIXI.Graphics, x: number, y: number, size: number, seed: number) {
  const outline: number[] = [];
  for (let i = 0; i < 8; i++) {
    const t = (i / 8) * Math.PI * 2;
    const r = size * (0.8 + chance(seed + i) * 0.4);
    outline.push(x + Math.cos(t) * r, y + Math.sin(t) * r * 0.65);
  }
  g.poly(outline).fill(0x5a5750).stroke({ color: INK, width: 3.5, join: 'round' });
  g.poly([x - size * 0.6, y - size * 0.1, x - size * 0.1, y - size * 0.45, x + size * 0.4, y - size * 0.3, x - size * 0.1, y - size * 0.05]).fill(0x8b867a);
  g.moveTo(x + size * 0.15, y - size * 0.1).lineTo(x + size * 0.3, y + size * 0.35).stroke({ color: INK, width: 2 });
}

/** Grass at the water's edge, now and then with cattails. */
function drawReeds(g: PIXI.Graphics, x: number, y: number, seed: number) {
  const blades = 5 + Math.floor(chance(seed) * 4);
  for (let i = 0; i < blades; i++) {
    const lean = (i / (blades - 1) - 0.5) * 34 + (chance(seed + i) - 0.5) * 8;
    const tall = 20 + chance(seed + i * 3) * 24;
    const foot = x + (i - blades / 2) * 3;
    g.moveTo(foot - 3, y)
      .quadraticCurveTo(foot, y - tall * 0.6, foot + lean, y - tall)
      .quadraticCurveTo(foot + 4, y - tall * 0.5, foot + 3, y)
      .fill(STRAW[i % 3])
      .stroke({ color: INK, width: 2, join: 'round' });
  }
  if (chance(seed + 40) < 0.45) {
    for (const side of [-5, 7]) {
      const top = y - 46 - chance(seed + side) * 12;
      g.moveTo(x + side * 0.4, y).lineTo(x + side, top).stroke({ color: INK, width: 2.5 });
      g.roundRect(x + side - 3.5, top - 4, 7, 16, 3.5).fill(0x4e3118).stroke({ color: INK, width: 2 });
    }
  }
}

/** Muddy banks and painted water in the same ink and wash as the ground. Everything stops at the shore. */
export function drawRivers({ rivers, coast, bridges, biome }: IslandDef): PIXI.Container {
  const layer = new PIXI.Container();
  const g = new PIXI.Graphics();
  const wash = getWash();

  rivers.forEach(({ points, width }, r) => {
    const course = walkCourse(points, 13);
    const half = width / 2;
    const seed = r * 97;
    const across = ({ x, y, dx, dy }: Course, off: number): [number, number] => [x - dy * off, y + dx * off];
    const nearBridge = (x: number, y: number) => bridges.some((b) => Math.hypot(b.x - x, b.y - y) < b.length * 0.62);

    // Damp earth, then an ink line that swells and thins
    g.poly(band(course, half + 26, 9, seed + 1)).fill({ color: INK, alpha: 0.22 });
    g.poly(band(course, half + 19, 8, seed + 2)).fill(MUD);
    g.poly(band(course, half + 19, 8, seed + 2)).fill({ texture: wash, textureSpace: 'global', alpha: 0.6 });
    g.poly(band(course, half + 5, 5, seed + 3)).fill(INK);

    // Three washes, darkest where the water is deep
    g.poly(band(course, half, 4, seed + 3)).fill(0x566a57);
    g.poly(band(course, half * 0.8, 8, seed + 4)).fill(0x40574c);
    g.poly(band(course, half * 0.48, 11, seed + 5)).fill(0x2d443f);
    g.poly(band(course, half, 4, seed + 3)).fill({ texture: wash, textureSpace: 'global' });
    if (biome === 'wildwood') g.poly(band(course, half, 4, seed + 3)).fill({ color: 0x0a1614, alpha: 0.38 }); // in the shade of the trees

    course.forEach((c, i) => {
      const k = i * 7 + seed;
      for (const side of [-1, 1]) {
        const n = k + side;
        // Hatching: scratches down the bank and shade under the edge of the water
        if (chance(n) < 0.75) {
          const [x, y] = across(c, side * (half + 9 + chance(n + 1) * 7));
          brush(g, x, y, -c.dy, c.dx, 9 + chance(n + 2) * 11, 1.3, 2);
          g.fill({ color: INK, alpha: 0.75 });
        }
        if (chance(n + 3) < 0.8) {
          const [x, y] = across(c, side * (half - 7));
          brush(g, x, y, -c.dy, c.dx, 9 + chance(n + 4) * 13, 1.4, 1);
          g.fill({ color: INK, alpha: 0.55 });
        }
      }
      // The current
      for (let lane = 0; lane < 2; lane++) {
        const n = k + 1000 + lane * 31;
        if (chance(n) > 0.5) continue;
        const [x, y] = across(c, (chance(n + 1) - 0.5) * (width - 44));
        const pale = chance(n + 2) < 0.3;
        brush(g, x, y, c.dx, c.dy, 22 + chance(n + 3) * 44, pale ? 1.6 : 2, (chance(n + 4) - 0.5) * 14);
        g.fill(pale ? { color: 0xc9cfb0, alpha: 0.6 } : { color: 0x101a1a, alpha: 0.7 });
      }
    });

    // Stones in the stream with water parting round them, and growth along both banks
    course.forEach((c, i) => {
      const k = i * 13 + seed + 5000;
      if (chance(k) < 0.035) {
        const [x, y] = across(c, (chance(k + 1) - 0.5) * width * 0.6);
        if (!nearBridge(x, y)) {
          const size = 9 + chance(k + 2) * 9;
          g.ellipse(x, y + 3, size * 1.5, size * 0.95).stroke({ color: 0xc9cfb0, width: 2, alpha: 0.55 });
          drawStone(g, x, y, size, k);
        }
      }
      for (const side of [-1, 1]) {
        const n = k + side * 3;
        const [x, y] = across(c, side * (half + 10 + chance(n + 1) * 10));
        if (nearBridge(x, y)) continue;
        const roll = chance(n + 2);
        if (roll < 0.09) drawReeds(g, x, y, n);
        else if (roll < 0.15) drawStone(g, x, y, 5 + chance(n + 3) * 7, n);
      }
    });
  });

  const mask = new PIXI.Graphics().poly(coast).fill(0xffffff);
  g.mask = mask;
  layer.addChild(g, mask);
  return layer;
}

export function drawBridge({ x, y, angle, length, width }: BridgeDef): PIXI.Container {
  const g = new PIXI.Graphics();
  const half = width / 2;
  // Shadow on the water, straight down whichever way the bridge runs
  g.rect(-length / 2 + 40 + Math.sin(angle) * 12, -half + Math.cos(angle) * 12, length - 80, width).fill({ color: 0x0b1414, alpha: 0.45 });

  const planks = Math.round(length / 17);
  const step = length / planks;
  for (let i = 0; i < planks; i++) {
    const uneven = Math.sin(i * 12.9) * 4;
    g.rect(-length / 2 + i * step, -half + uneven, step - 1.5, width + Math.sin(i * 7.7) * 4)
      .fill([0x8a6840, 0x7a5a36, 0x967349][i % 3])
      .stroke({ color: INK, width: 3 });
    // Grain
    const left = -length / 2 + i * step;
    brush(g, left + step * 0.35, Math.sin(i * 5.1) * half * 0.4, 0, 1, width * 0.45, 0.9, 2);
    brush(g, left + step * 0.65, Math.sin(i * 3.3) * half * 0.5, 0, 1, width * 0.3, 0.8, -2);
    g.fill({ color: INK, alpha: 0.6 });
  }
  for (const side of [-half + 7, half - 7]) {
    g.moveTo(-length / 2, side).lineTo(length / 2, side).stroke({ color: INK, width: 9 });
    g.moveTo(-length / 2, side).lineTo(length / 2, side).stroke({ color: 0xa88455, width: 4.5 });
    for (let i = 0; i <= 4; i++) {
      g.circle(-length / 2 + 5 + (i * (length - 10)) / 4, side, 7.5).fill(0x5d4327).stroke({ color: INK, width: 3 });
    }
  }
  g.position.set(x, y);
  g.rotation = angle;
  return g;
}

const ROCK: Record<IslandDef['biome'], [light: number, mid: number, dark: number]> = {
  meadow: [0x86734f, 0x6d5b3f, 0x524430],
  wildwood: [0x5f5a4b, 0x4a463b, 0x36332c],
  home: [0x9a8258, 0x7d6846, 0x5e4d35],
};

const TURF: Record<IslandDef['biome'], number> = { meadow: 0x5d6328, wildwood: 0x343d22, home: 0x6b6330 };

/** A hill standing up from the ground; what is behind it disappears behind its top. */
export function drawHill(hill: HillDef, biome: IslandDef['biome'], ground: number, groundTex: PIXI.Texture | null): PIXI.Container {
  const c = new PIXI.Container();
  c.position.set(hill.x, hill.y);
  c.zIndex = hill.y;

  const n = hill.base.length / 2;
  const foot: [number, number][] = [];
  const rim: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const x = hill.base[i * 2] - hill.x;
    const y = hill.base[i * 2 + 1] - hill.y;
    const ragged = 0.76 + Math.sin(i * 2.1) * 0.02 + Math.sin(i * 5.3) * 0.015;
    foot.push([x, y]);
    rim.push([x * ragged, y * ragged - hill.height]);
  }
  const slope = (i: number) => [...foot[i], ...foot[(i + 1) % n], ...rim[(i + 1) % n], ...rim[i]];

  const g = new PIXI.Graphics();
  g.poly(foot.flatMap(([x, y]) => [x * 1.05 + 8, y * 1.05 + 10])).fill({ color: 0x0c0a07, alpha: 0.35 });
  // One thick line behind everything leaves an ink outline round the whole hill
  for (let i = 0; i < n; i++) g.poly(slope(i)).stroke({ color: INK, width: 9, join: 'round' });
  const [light, mid, dark] = ROCK[biome];
  for (let i = 0; i < n; i++) {
    const across = foot[i][0] / Math.max(...foot.map(([x]) => x));
    const shade = across < -0.45 ? light : across < 0.4 ? mid : dark; // lit from the left
    g.poly(slope(i)).fill(shade).stroke({ color: shade, width: 1.5 });
  }
  const front = foot.map((_, i) => i).filter((i) => foot[i][1] > 0);
  const wash = getWash();
  for (let i = 0; i < n; i++) g.poly(slope(i)).fill({ texture: wash, textureSpace: 'global', color: 0xc8a878, alpha: 0.7 });

  // Rock drawn with the pen: long cracks, short scratches, and ledges across them
  const seed = hill.x + hill.y * 3;
  for (const i of front) {
    const next = (i + 1) % n;
    for (let part = 0; part < 4; part++) {
      const k = seed + i * 11 + part;
      const t = (part + chance(k)) / 4;
      const [rx, ry] = [rim[i][0] + (rim[next][0] - rim[i][0]) * t, rim[i][1] + (rim[next][1] - rim[i][1]) * t];
      const [fx, fy] = [foot[i][0] + (foot[next][0] - foot[i][0]) * t, foot[i][1] + (foot[next][1] - foot[i][1]) * t];
      const len = Math.hypot(fx - rx, fy - ry) || 1;
      const [dx, dy] = [(fx - rx) / len, (fy - ry) / len];
      const long = part === 0;
      const reach = len * (long ? 0.5 + chance(k + 1) * 0.4 : 0.15 + chance(k + 1) * 0.25);
      const from = long ? 0 : chance(k + 2) * (len - reach);
      brush(g, rx + dx * (from + reach / 2), ry + dy * (from + reach / 2), dx, dy, reach, long ? 3 : 1.5, (chance(k + 3) - 0.5) * 16);
      g.fill({ color: INK, alpha: long ? 0.85 : 0.6 });
      if (part === 1 && chance(k + 4) < 0.6) {
        const down = len * (0.3 + chance(k + 5) * 0.45);
        brush(g, rx + dx * down, ry + dy * down, 1, (chance(k + 6) - 0.5) * 0.4, 22 + chance(k + 7) * 20, 1.8, 4);
        g.fill({ color: INK, alpha: 0.7 });
        brush(g, rx + dx * down, ry + dy * down - 5, 1, 0, 18, 1.6, 3);
        g.fill({ color: 0xe8d9ae, alpha: 0.28 });
      }
    }
  }

  const top = rim.flat();
  g.poly(top).fill(ground);
  if (groundTex) {
    groundTex.source.addressMode = 'repeat';
    g.poly(top).fill({ texture: groundTex, matrix: new PIXI.Matrix().scale(0.65, 0.65), textureSpace: 'global' });
  }
  g.poly(top).fill({ color: 0xf3e3a8, alpha: biome === 'wildwood' ? 0.07 : 0.13 }).stroke({ color: INK, width: 5, join: 'round' });

  // Turf hanging over the edge
  for (const i of front) {
    const next = (i + 1) % n;
    for (let part = 0; part < 3; part++) {
      const k = seed + i * 17 + part;
      const t = (part + chance(k)) / 3;
      const x = rim[i][0] + (rim[next][0] - rim[i][0]) * t;
      const y = rim[i][1] + (rim[next][1] - rim[i][1]) * t;
      const drop = 9 + chance(k + 1) * 14;
      g.poly([x - 9, y - 4, x - 6, y + drop * 0.6, x - 2, y + 2, x + 1, y + drop, x + 4, y + 1, x + 8, y + drop * 0.5, x + 10, y - 4])
        .fill(TURF[biome])
        .stroke({ color: INK, width: 2, join: 'round' });
    }
  }
  // Something growing on top, and boulders that rolled to the foot
  const width = Math.max(...foot.map(([x]) => x));
  for (let i = 0; i < 5; i++) {
    const k = seed + i * 23;
    const x = (chance(k) - 0.5) * width * 1.1;
    const y = -hill.height + (chance(k + 1) - 0.5) * width * 0.35;
    if (i < 3) drawReeds(g, x, y, k + 60);
    else drawStone(g, x, y, 9 + chance(k + 2) * 7, k);
  }
  for (const i of front) {
    const k = seed + i * 29;
    if (chance(k) < 0.4) drawStone(g, foot[i][0] * 0.98, foot[i][1] * 0.98, 7 + chance(k + 1) * 10, k);
  }
  c.addChild(g);
  return c;
}
