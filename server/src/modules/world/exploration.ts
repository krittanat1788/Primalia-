import { db } from '../../db/database.js';
import type { ExploredMap } from '../../../../shared/src/types.js';

// One fixed grid for every island, wide enough for all of them, so saved maps outlive a change of shoreline
const CELL = 160;
const SIZE = 96;
const ORIGIN = -40 * CELL;

/** Which cells of an island one character has seen. */
export class Exploration {
  private readonly bits: Buffer;

  constructor(
    private readonly characterId: string,
    public readonly islandId: string
  ) {
    const row = db
      .prepare('SELECT bits FROM explored_maps WHERE character_id = ? AND island_id = ?')
      .get(characterId, islandId) as { bits: string } | undefined;
    this.bits = Buffer.alloc((SIZE * SIZE) / 8);
    if (row) Buffer.from(row.bits, 'base64').copy(this.bits);
  }

  /** Marks every cell whose middle is within `radius`, and the one stood on; true when any was new. */
  reveal(x: number, y: number, radius: number): boolean {
    const col = Math.floor((x - ORIGIN) / CELL);
    const row = Math.floor((y - ORIGIN) / CELL);
    const reach = Math.ceil(radius / CELL);
    let opened = false;
    for (let r = Math.max(0, row - reach); r <= Math.min(SIZE - 1, row + reach); r++) {
      for (let c = Math.max(0, col - reach); c <= Math.min(SIZE - 1, col + reach); c++) {
        const far = Math.hypot(ORIGIN + (c + 0.5) * CELL - x, ORIGIN + (r + 0.5) * CELL - y) > radius;
        if (far && !(r === row && c === col)) continue;
        const i = r * SIZE + c;
        if (this.bits[i >> 3] & (1 << (i & 7))) continue;
        this.bits[i >> 3] |= 1 << (i & 7);
        opened = true;
      }
    }
    return opened;
  }

  save() {
    db.prepare(
      `INSERT INTO explored_maps (character_id, island_id, bits) VALUES (?, ?, ?)
       ON CONFLICT (character_id, island_id) DO UPDATE SET bits = excluded.bits`
    ).run(this.characterId, this.islandId, this.bits.toString('base64'));
  }

  toEvent(): ExploredMap {
    return { islandId: this.islandId, origin: ORIGIN, cell: CELL, size: SIZE, bits: this.bits.toString('base64') };
  }
}
