import type { BridgeDef, HillDef, IslandDef, RiverDef } from '../../../shared/src/types.js';

type Point = [x: number, y: number];

interface RiverSpec {
  width: number;
  course: Point[]; // rough bends; an end out at sea is a mouth, an end on land is a spring
  bridgesAt: number[]; // y of each bridge, or x for a river that runs east-west
  eastWest?: boolean;
}

type HillSpec = [x: number, y: number, rx: number, ry: number, height: number];

/**
 * Obstacles of each island. Every river that cuts an island in two needs a bridge.
 * Home keeps clear of x 0-1400, y 0-1000, where players built before the island grew.
 */
const SPECS: Record<string, { rivers: RiverSpec[]; hills: HillSpec[] }> = {
  home: {
    rivers: [
      { width: 90, course: [[1500, -1000], [1590, -400], [1500, 100], [1640, 560], [1520, 1050], [1600, 1900]], bridgesAt: [330, 1120] },
    ],
    hills: [
      [-420, 260, 210, 120, 85],
      [420, -330, 230, 105, 75],
      [1960, 240, 170, 105, 80],
    ],
  },
  meadow: {
    rivers: [
      {
        width: 130,
        course: [[1750, -1600], [1620, -900], [1330, -380], [1480, 250], [1240, 820], [1500, 1400], [1350, 2700]],
        bridgesAt: [-620, 420, 1340],
      },
      { width: 95, course: [[-640, -330], [-960, 100], [-780, 640], [-1220, 1240], [-1120, 2700]], bridgesAt: [420, 1290] },
    ],
    hills: [
      [-600, -470, 300, 150, 110],
      [180, -120, 230, 110, 80],
      [600, 1120, 260, 120, 85],
      [120, 1290, 190, 95, 70],
      [2150, -120, 300, 150, 105],
      [2560, 40, 210, 115, 80],
      [2050, 980, 260, 125, 90],
      [-1500, 420, 260, 130, 95],
      [-300, 1500, 210, 105, 75],
      [900, -620, 220, 110, 80],
      [2850, 760, 200, 110, 75],
    ],
  },
  wildwood: {
    rivers: [
      {
        width: 150,
        course: [[1450, -1900], [1400, -900], [1760, -220], [1420, 480], [1720, 1180], [1500, 3000]],
        bridgesAt: [-760, 260, 1300],
      },
      {
        width: 125,
        course: [[-650, -1900], [-460, -900], [-900, -240], [-580, 460], [-960, 1180], [-700, 3000]],
        bridgesAt: [-620, 380, 1330],
      },
      { width: 100, course: [[2620, 420], [3000, 720], [3420, 560], [5200, 760]], bridgesAt: [3150], eastWest: true },
    ],
    hills: [
      [2520, 300, 320, 160, 120],
      [130, 60, 250, 120, 95],
      [470, -60, 200, 110, 80],
      [1080, 1130, 260, 130, 100],
      [240, 1190, 300, 135, 105],
      [-140, 1310, 200, 110, 80],
      [480, -860, 290, 140, 105],
      [2180, -640, 280, 140, 105],
      [2480, -510, 220, 120, 85],
      [2260, 1240, 300, 145, 110],
      [3380, -220, 250, 130, 95],
      [-1500, -260, 290, 145, 110],
      [-1760, 760, 270, 135, 100],
      [-1430, 880, 200, 105, 75],
      [560, 1850, 240, 120, 85],
    ],
  },
};

/** A smooth line through the bends (Catmull-Rom), one point every 40 pixels or so. */
function smooth(course: Point[]): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < course.length - 1; i++) {
    const [a, b, c, d] = [course[Math.max(0, i - 1)], course[i], course[i + 1], course[Math.min(course.length - 1, i + 2)]];
    const steps = Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / 40);
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const at = (k: 0 | 1) =>
        0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3);
      out.push([at(0), at(1)]);
    }
  }
  out.push(course[course.length - 1]);
  return out;
}

function bridgeOver(line: Point[], width: number, at: number, axis: 0 | 1): BridgeDef {
  let i = 1;
  while (i < line.length - 2 && line[i][axis] < at) i++;
  const flow = Math.atan2(line[i + 1][1] - line[i - 1][1], line[i + 1][0] - line[i - 1][0]);
  return {
    x: Math.round(line[i][0]),
    y: Math.round(line[i][1]),
    angle: flow - Math.PI / 2, // straight across the water
    length: width + 110,
    width: 96,
  };
}

function hillBase([x, y, rx, ry]: HillSpec): number[] {
  const base: number[] = [];
  const seed = x * 0.013 + y * 0.007;
  for (let i = 0; i < 40; i++) {
    const t = (i / 40) * Math.PI * 2;
    const r = 1 + 0.06 * Math.sin(3 * t + seed) + 0.045 * Math.sin(5 * t + seed * 2) + 0.02 * Math.sin(11 * t + seed * 3);
    base.push(Math.round(x + Math.cos(t) * rx * r), Math.round(y + Math.sin(t) * ry * r));
  }
  return base;
}

/** `seaDepth` says how far out at sea a point is, so that rivers stop just past the shore. */
export function buildTerrain(
  islandId: string,
  seaDepth: (x: number, y: number) => number
): Pick<IslandDef, 'rivers' | 'bridges' | 'hills'> {
  const rivers: RiverDef[] = [];
  const bridges: BridgeDef[] = [];
  for (const { width, course, bridgesAt, eastWest } of SPECS[islandId].rivers) {
    const line = smooth(course).filter(([x, y]) => seaDepth(x, y) < 90);
    rivers.push({ width, points: line.flatMap(([x, y]) => [Math.round(x), Math.round(y)]) });
    for (const at of bridgesAt) bridges.push(bridgeOver(line, width, at, eastWest ? 0 : 1));
  }
  const hills: HillDef[] = SPECS[islandId].hills.map((h) => ({ x: h[0], y: h[1], height: h[4], base: hillBase(h) }));
  return { rivers, bridges, hills };
}
