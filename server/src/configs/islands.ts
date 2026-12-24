import type { IslandDef } from '../../../shared/src/types.js';

/** An island is a wobbly ellipse round its camp. */
interface Shape {
  x: number;
  y: number;
  rx: number;
  ry: number;
  seed: number;
}

const SHAPES: Record<string, Shape> = {
  home: { x: 700, y: 500, rx: 1750, ry: 1080, seed: 4 },
  meadow: { x: 680, y: 520, rx: 2950, ry: 1700, seed: 1 },
  wildwood: { x: 680, y: 520, rx: 3300, ry: 1900, seed: 2.6 },
};

/** How far the shore is in direction t, as a fraction of the ellipse: bays below 1, headlands above */
const shoreAt = (seed: number, t: number) =>
  1 +
  0.08 * Math.sin(2 * t + seed * 5) +
  0.08 * Math.sin(3 * t + seed * 11) +
  0.05 * Math.sin(5 * t + seed * 3) +
  0.025 * Math.sin(9 * t + seed * 7) +
  0.012 * Math.sin(17 * t + seed * 13);

const COAST_POINTS = 160;
const SEA_MARGIN = 220;
const BEACH = 60; // nothing walks or grows closer to the water than this

function outline(islandId: string): Pick<IslandDef, 'left' | 'top' | 'width' | 'height' | 'coast'> {
  const s = SHAPES[islandId];
  const coast: number[] = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < COAST_POINTS; i++) {
    const t = (i / COAST_POINTS) * Math.PI * 2;
    const r = shoreAt(s.seed, t);
    const x = Math.round(s.x + Math.cos(t) * s.rx * r);
    const y = Math.round(s.y + Math.sin(t) * s.ry * r);
    coast.push(x, y);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  return {
    left: minX - SEA_MARGIN,
    top: minY - SEA_MARGIN,
    width: maxX - minX + SEA_MARGIN * 2,
    height: maxY - minY + SEA_MARGIN * 2,
    coast,
  };
}

/** The point itself when it is on dry land, otherwise the nearest dry spot towards the camp. */
export function clampToLand(islandId: string, x: number, y: number): { x: number; y: number } {
  const s = SHAPES[islandId];
  const nx = (x - s.x) / s.rx;
  const ny = (y - s.y) / s.ry;
  const limit = shoreAt(s.seed, Math.atan2(ny, nx)) - BEACH / s.ry;
  const dist = Math.hypot(nx, ny);
  if (dist <= limit) return { x, y };
  return { x: s.x + (nx / dist) * limit * s.rx, y: s.y + (ny / dist) * limit * s.ry };
}

/** An even scatter over the whole island, kept off the camp in the middle. */
export function randomLandPoint(islandId: string): { x: number; y: number } {
  const s = SHAPES[islandId];
  for (;;) {
    const x = s.x + (Math.random() * 2 - 1) * s.rx * 1.25;
    const y = s.y + (Math.random() * 2 - 1) * s.ry * 1.25;
    const land = clampToLand(islandId, x, y);
    if (land.x === x && land.y === y && Math.hypot(x - s.x, y - s.y) > 130) return { x, y };
  }
}

export const ISLANDS: Record<string, IslandDef> = {
  home: {
    id: 'home',
    name: 'Home Sanctuary',
    nameTh: 'เกาะบ้านส่วนตัว',
    type: 'home',
    biome: 'home',
    minLevel: 1,
    maxLevel: 99,
    ...outline('home'),
    description: 'พื้นที่ปลอดภัยสำหรับสร้างฐาน วางโต๊ะคราฟต์ ก่อกองไฟ และพักฟื้นพลังงาน',
  },
  meadow: {
    id: 'meadow',
    name: 'Meadow Isle',
    nameTh: 'เกาะทุ่งหญ้าดึกดำบรรพ์ (Lv.1–10)',
    type: 'wild',
    biome: 'meadow',
    minLevel: 1,
    maxLevel: 10,
    ...outline('meadow'),
    description: 'เกาะเริ่มต้นอุดมไปด้วยไม้สน หินเหล็กไฟ เบอร์รี่ และสัตว์ป่าขนาดเล็ก เหมาะสำหรับเปิด Auto-Farm',
  },
  wildwood: {
    id: 'wildwood',
    name: 'Wildwood Isle',
    nameTh: 'เกาะป่าทึบแร็พเตอร์ (Lv.11–20)',
    type: 'wild',
    biome: 'wildwood',
    minLevel: 11,
    maxLevel: 20,
    ...outline('wildwood'),
    description: 'ป่าลึกอันตรายที่มีไม้เนื้อแข็ง แร่เหล็ก แร็พเตอร์ป่าทึบ และอสูรเงากลางคืน',
  },
};

export const ISLAND_LIST = Object.values(ISLANDS);
