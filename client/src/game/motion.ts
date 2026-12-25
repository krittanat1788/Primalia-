import type { WorldSnapshot } from '../../../shared/src/types';

interface Point {
  x: number;
  y: number;
}

interface Sample {
  time: number;
  at: Map<string, Point>;
}

// The world is drawn this far in the past, so there is always a newer position to walk towards.
// It has to outlast the wait for one update (50-65 ms) plus an uneven network.
const DELAY_MS = 90;
const KEEP = 12;
const JUMP = 150; // further than anyone walks between two updates: moved by the server, not on foot

/** Turns the server's separate positions into steady movement. */
export class Motion {
  private samples: Sample[] = [];
  private islandId = '';
  private offset = 0; // local clock minus server clock, for the quickest updates

  add({ island, time, players, mobs }: WorldSnapshot, now: number) {
    const last = this.samples[this.samples.length - 1];
    const offset = now - time;
    if (!last || island.id !== this.islandId || Math.abs(offset - this.offset) > 1000) {
      this.samples = [];
      this.islandId = island.id;
      this.offset = offset;
    } else if (time <= last.time) {
      return;
    }
    // A late update says nothing about the clocks; follow it only slowly, in case they drift apart
    this.offset += (offset - this.offset) * (offset < this.offset ? 1 : 0.01);

    const at = new Map<string, Point>();
    for (const e of [...players, ...mobs]) at.set(e.id, e);
    this.samples.push({ time, at });
    if (this.samples.length > KEEP) this.samples.shift();
  }

  /** Where to draw things at this moment, by id. */
  at(now: number): (entity: Point & { id: string }) => Point {
    const { samples } = this;
    const time = now - this.offset - DELAY_MS;
    let i = samples.length - 1;
    while (i > 0 && samples[i].time > time) i--;
    const from = samples[i];
    const to = samples[i + 1] ?? from;
    return (entity) => {
      const b = to?.at.get(entity.id);
      const a = from?.at.get(entity.id) ?? b;
      if (!a || !b) return a ?? entity;
      if (to === from || Math.hypot(b.x - a.x, b.y - a.y) > JUMP) return a;
      const k = Math.max(0, Math.min(1, (time - from.time) / (to.time - from.time)));
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
    };
  }
}
