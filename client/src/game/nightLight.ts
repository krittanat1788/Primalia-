import type { StructureState, WorldSnapshot } from '../../../shared/src/types';

export interface Light {
  x: number;
  y: number;
  r: number;
  playerId?: string; // the torch bearer, for lights that move
}

// Only fire gives light, in world pixels. Keep in step with server/src/configs/survival.ts
const LIGHT_RADIUS: Partial<Record<StructureState['type'], number>> = { campfire: 230, torch_post: 270 };
const TORCH_RADIUS = 200;
const MOONLIT_NIGHT = 0.74; // 1 would be pitch black

/** 0 = daylight, 1 = deep night. Falls through late dusk and lifts just before dawn. */
export function getDarkness({ dayTime, dayPhase }: WorldSnapshot): number {
  if (dayPhase === 'dusk') return Math.max(0, Math.min(1, (dayTime - 0.66) / 0.06));
  if (dayPhase === 'night') return Math.min(1, (1 - dayTime) / 0.02);
  return 0;
}

export function getLights(snap: WorldSnapshot): Light[] {
  const lights: Light[] = [];
  for (const s of snap.structures) {
    const r = LIGHT_RADIUS[s.type];
    if (r) lights.push({ x: s.x, y: s.y - 16, r });
  }
  for (const p of snap.players) {
    if (p.torch) lights.push({ x: p.x, y: p.y - 30, r: TORCH_RADIUS, playerId: p.id });
  }
  return lights;
}

/** The server's own rule for who is safe from the dark. */
export function isInLight(snap: WorldSnapshot, x: number, y: number): boolean {
  return (
    snap.structures.some((s) => Math.hypot(s.x - x, s.y - y) < (LIGHT_RADIUS[s.type] ?? 0)) ||
    snap.players.some((p) => p.torch && Math.hypot(p.x - x, p.y - y) < TORCH_RADIUS)
  );
}

/**
 * How clearly a creature at this world position shows, 0 = not at all .. 1. Moonlight is enough to make out
 * the land, but whatever moves on it only shows near a fire.
 */
export function getVisibility(snap: WorldSnapshot, x: number, y: number): number {
  const darkness = getDarkness(snap);
  if (darkness === 0) return 1;
  const lit = Math.max(0, ...getLights(snap).map((l) => (1 - Math.hypot(l.x - x, l.y - y) / l.r) / 0.2));
  return 1 - darkness * (1 - Math.min(1, lit));
}

export const isVisible = (snap: WorldSnapshot, x: number, y: number) => getVisibility(snap, x, y) > 0.4;

/** Repaints the canvas as moonlit night with a soft, warm hole around each light (given in canvas pixels). */
export function paintDarkness(g: CanvasRenderingContext2D, darkness: number, lights: Light[]) {
  const { width, height } = g.canvas;
  g.globalCompositeOperation = 'source-over';
  g.clearRect(0, 0, width, height);
  g.fillStyle = `rgba(9,15,38,${MOONLIT_NIGHT * darkness})`;
  g.fillRect(0, 0, width, height);

  const glow = (l: Light, stops: [number, string][]) => {
    const grad = g.createRadialGradient(l.x, l.y, 0, l.x, l.y, l.r);
    for (const [at, color] of stops) grad.addColorStop(at, color);
    g.fillStyle = grad;
    g.fillRect(l.x - l.r, l.y - l.r, l.r * 2, l.r * 2);
  };
  g.globalCompositeOperation = 'destination-out';
  for (const l of lights) glow(l, [[0, 'rgba(0,0,0,1)'], [0.45, 'rgba(0,0,0,0.95)'], [1, 'rgba(0,0,0,0)']]);
  g.globalCompositeOperation = 'source-over';
  for (const l of lights) glow(l, [[0, `rgba(255,166,77,${0.24 * darkness})`], [0.8, 'rgba(255,140,50,0)']]);
}
