import { ISLANDS, clampToLand, shoreGap } from '../../configs/islands.js';
import type { IslandDef } from '../../../../shared/src/types.js';

export interface Point {
  x: number;
  y: number;
}

const CELL = 40;
const BODY = 18; // room kept between a walker and water or rock
const CAMP: Point = { x: 680, y: 520 };
const BLOCKED = 0;
const NARROW = 1; // walkable in the middle, but an edge is near
const OPEN = 2;

function distToSegment(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - ax - dx * t, y - ay - dy * t);
}

/** Distance to the outline of a hill, negative inside it. */
function hillGap(base: number[], x: number, y: number): number {
  let inside = false;
  let gap = Infinity;
  for (let i = 0, j = base.length - 2; i < base.length; j = i, i += 2) {
    const [ax, ay, bx, by] = [base[j], base[j + 1], base[i], base[i + 1]];
    gap = Math.min(gap, distToSegment(x, y, ax, ay, bx, by));
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside ? -gap : gap;
}

/** Priority queue of cell numbers, smallest key first. */
class Heap {
  private readonly items: number[] = [];
  private readonly keys: number[] = [];

  get size() {
    return this.items.length;
  }

  push(item: number, key: number) {
    let i = this.items.length;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (this.keys[up] <= key) break;
      this.items[i] = this.items[up];
      this.keys[i] = this.keys[up];
      i = up;
    }
    this.items[i] = item;
    this.keys[i] = key;
  }

  pop(): number {
    const first = this.items[0];
    const item = this.items.pop()!;
    const key = this.keys.pop()!;
    const n = this.items.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let down = 2 * i + 1;
        if (down >= n) break;
        if (down + 1 < n && this.keys[down + 1] < this.keys[down]) down++;
        if (this.keys[down] >= key) break;
        this.items[i] = this.items[down];
        this.keys[i] = this.keys[down];
        i = down;
      }
      this.items[i] = item;
      this.keys[i] = key;
    }
    return first;
  }
}

/** Where one can walk on an island, and how to get from one place to another. */
export class LandNav {
  private readonly cols: number;
  private readonly rows: number;
  private readonly cells: Uint8Array;
  private readonly fromCamp: Float32Array;

  constructor(private readonly island: IslandDef) {
    this.cols = Math.ceil(island.width / CELL);
    this.rows = Math.ceil(island.height / CELL);
    this.cells = new Uint8Array(this.cols * this.rows);
    for (let i = 0; i < this.cells.length; i++) {
      const { x, y } = this.centre(i);
      // Any point of a cell is within 29 pixels of its middle
      this.cells[i] = this.fits(x, y, BODY + 29) ? OPEN : this.fits(x, y, BODY) ? NARROW : BLOCKED;
    }
    this.fromCamp = this.distancesFrom(CAMP);
  }

  isWalkable(x: number, y: number): boolean {
    const i = this.cellAt(x, y);
    return i >= 0 && (this.cells[i] === OPEN || this.fits(x, y, BODY));
  }

  /** Walking distance to the camp, by way of the bridges. */
  distanceToCamp(p: Point): number {
    return this.lookUp(this.fromCamp, p);
  }

  /** A field of walking distances for `lookUp`; one call covers the whole island. */
  distancesFrom(from: Point): Float32Array {
    const cost = new Float32Array(this.cells.length).fill(Infinity);
    const start = this.nearestCell(from);
    if (start < 0) return cost;
    const heap = new Heap();
    cost[start] = 0;
    heap.push(start, 0);
    const done = new Uint8Array(this.cells.length);
    while (heap.size > 0) {
      const i = heap.pop();
      if (done[i]) continue;
      done[i] = 1;
      this.eachNeighbour(i, (n, step) => {
        if (cost[i] + step < cost[n]) {
          cost[n] = cost[i] + step;
          heap.push(n, cost[n]);
        }
      });
    }
    return cost;
  }

  lookUp(field: Float32Array, p: Point): number {
    const i = this.nearestCell(p);
    return i < 0 ? Infinity : field[i];
  }

  /** The spot itself, or when it is in water or on a hill, the edge of it on the walker's own side. */
  reachableSpot(from: Point, to: Point): Point {
    const land = clampToLand(this.island.id, to.x, to.y);
    if (this.isWalkable(land.x, land.y)) return land;
    const dist = Math.hypot(from.x - land.x, from.y - land.y);
    for (let d = 10; d < dist; d += 10) {
      const x = land.x + ((from.x - land.x) * d) / dist;
      const y = land.y + ((from.y - land.y) * d) / dist;
      if (this.isWalkable(x, y)) return { x, y };
    }
    return this.nearestWalkable(from);
  }

  nearestWalkable(p: Point): Point {
    if (this.isWalkable(p.x, p.y)) return p;
    for (let r = 10; r < 600; r += 10) {
      for (let a = 0; a < 24; a++) {
        const x = p.x + Math.cos((a * Math.PI) / 12) * r;
        const y = p.y + Math.sin((a * Math.PI) / 12) * r;
        if (this.isWalkable(x, y)) return { x, y };
      }
    }
    return { ...CAMP };
  }

  /** Corners to walk through, ending at `to`; null when there is no way. */
  findPath(from: Point, to: Point): Point[] | null {
    if (this.lineIsClear(from, to)) return [to];
    const start = this.nearestCell(from);
    const goal = this.nearestCell(to);
    if (start < 0 || goal < 0) return null;

    const cost = new Float32Array(this.cells.length).fill(Infinity);
    const cameFrom = new Int32Array(this.cells.length).fill(-1);
    const goalAt = this.centre(goal);
    const left = (i: number) => {
      const c = this.centre(i);
      return Math.hypot(c.x - goalAt.x, c.y - goalAt.y);
    };
    const done = new Uint8Array(this.cells.length);
    const heap = new Heap();
    cost[start] = 0;
    heap.push(start, left(start));
    while (heap.size > 0) {
      const i = heap.pop();
      if (i === goal) break;
      if (done[i]) continue;
      done[i] = 1;
      this.eachNeighbour(i, (n, step) => {
        if (cost[i] + step < cost[n]) {
          cost[n] = cost[i] + step;
          cameFrom[n] = i;
          heap.push(n, cost[n] + left(n));
        }
      });
    }
    if (cost[goal] === Infinity) return null;

    const route: Point[] = [to];
    for (let i = goal; i !== -1; i = cameFrom[i]) route.push(this.centre(i));
    route.reverse();

    // Cut the grid's zigzag down to the corners that matter
    const corners: Point[] = [];
    let at = from;
    let i = 0;
    while (i < route.length) {
      let next = i;
      while (next + 1 < route.length && this.lineIsClear(at, route[next + 1])) next++;
      at = route[next];
      corners.push(at);
      i = next + 1;
    }
    return corners;
  }

  /** One step towards a point without looking for a way round: slides along whatever is in front. */
  slide(from: Point, to: Point, speed: number): Point {
    if (!this.isWalkable(from.x, from.y)) return this.nearestWalkable(from);
    const straight = Math.atan2(to.y - from.y, to.x - from.x);
    for (const turn of [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.35, -1.35]) {
      const x = from.x + Math.cos(straight + turn) * speed;
      const y = from.y + Math.sin(straight + turn) * speed;
      if (this.isWalkable(x, y)) return { x, y };
    }
    return from;
  }

  /** An even scatter over the island: off the camp, off the bridges, in reach, and not hidden behind a hill. */
  randomSpot(): Point {
    const { left, top, width, height, hills } = this.island;
    for (;;) {
      const x = left + Math.random() * width;
      const y = top + Math.random() * height;
      if (
        this.canBuildAt(x, y) &&
        Math.hypot(x - CAMP.x, y - CAMP.y) > 130 &&
        Number.isFinite(this.distanceToCamp({ x, y })) &&
        hills.every((h) => hillGap(h.base, x, y + h.height * 0.6) > 20)
      ) {
        return { x, y };
      }
    }
  }

  canBuildAt(x: number, y: number): boolean {
    return this.isWalkable(x, y) && this.fits(x, y, 30, false);
  }

  lineIsClear(a: Point, b: Point): boolean {
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 12);
    for (let s = 1; s <= steps; s++) {
      if (!this.isWalkable(a.x + ((b.x - a.x) * s) / steps, a.y + ((b.y - a.y) * s) / steps)) return false;
    }
    return true;
  }

  /** Whether everything within `room` of a point is dry, level ground. A bridge counts when `useBridges`. */
  private fits(x: number, y: number, room: number, useBridges = true): boolean {
    const { id, rivers, bridges, hills } = this.island;
    if (shoreGap(id, x, y) < room - BODY) return false;
    for (const h of hills) {
      if (Math.abs(x - h.x) < 460 && Math.abs(y - h.y) < 260 && hillGap(h.base, x, y) < room) return false;
    }
    for (const { points, width } of rivers) {
      for (let i = 2; i < points.length; i += 2) {
        if (Math.abs(x - points[i]) > 260 || Math.abs(y - points[i + 1]) > 260) continue;
        if (distToSegment(x, y, points[i - 2], points[i - 1], points[i], points[i + 1]) >= width / 2 + room) continue;
        if (!useBridges) return false;
        return bridges.some((b) => {
          const along = (x - b.x) * Math.cos(b.angle) + (y - b.y) * Math.sin(b.angle);
          const across = (y - b.y) * Math.cos(b.angle) - (x - b.x) * Math.sin(b.angle);
          return Math.abs(along) <= b.length / 2 + BODY - room && Math.abs(across) <= b.width / 2 - 6 + BODY - room;
        });
      }
    }
    return true;
  }

  private centre(i: number): Point {
    return {
      x: this.island.left + ((i % this.cols) + 0.5) * CELL,
      y: this.island.top + (Math.floor(i / this.cols) + 0.5) * CELL,
    };
  }

  private cellAt(x: number, y: number): number {
    const c = Math.floor((x - this.island.left) / CELL);
    const r = Math.floor((y - this.island.top) / CELL);
    return c >= 0 && r >= 0 && c < this.cols && r < this.rows ? r * this.cols + c : -1;
  }

  /** The walkable cell a point belongs to, which beside water or rock may be the next one over. */
  private nearestCell(p: Point): number {
    let best = -1;
    let bestDist = Infinity;
    for (let reach = 0; reach <= 2 && best < 0; reach++) {
      for (let dr = -reach; dr <= reach; dr++) {
        for (let dc = -reach; dc <= reach; dc++) {
          const i = this.cellAt(p.x + dc * CELL, p.y + dr * CELL);
          if (i < 0 || this.cells[i] === BLOCKED) continue;
          const c = this.centre(i);
          const d = Math.hypot(c.x - p.x, c.y - p.y);
          if (d < bestDist) {
            bestDist = d;
            best = i;
          }
        }
      }
    }
    return best;
  }

  private eachNeighbour(i: number, visit: (n: number, step: number) => void) {
    const c = i % this.cols;
    const r = Math.floor(i / this.cols);
    const free = (dc: number, dr: number) =>
      c + dc >= 0 && c + dc < this.cols && r + dr >= 0 && r + dr < this.rows && this.cells[i + dr * this.cols + dc] !== BLOCKED;
    const [w, e, n, s] = [free(-1, 0), free(1, 0), free(0, -1), free(0, 1)];
    if (w) visit(i - 1, CELL);
    if (e) visit(i + 1, CELL);
    if (n) visit(i - this.cols, CELL);
    if (s) visit(i + this.cols, CELL);
    // Diagonals only where both sides are free, so nobody cuts the corner of a cliff
    const diagonal = CELL * Math.SQRT2;
    if (n && w && free(-1, -1)) visit(i - this.cols - 1, diagonal);
    if (n && e && free(1, -1)) visit(i - this.cols + 1, diagonal);
    if (s && w && free(-1, 1)) visit(i + this.cols - 1, diagonal);
    if (s && e && free(1, 1)) visit(i + this.cols + 1, diagonal);
  }
}

export const LAND: Record<string, LandNav> = Object.fromEntries(
  Object.values(ISLANDS).map((island) => [island.id, new LandNav(island)])
);
