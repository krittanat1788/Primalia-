import * as PIXI from 'pixi.js';
import type { IslandDef } from '../../../shared/src/types';
import { drawBridge, drawHill, drawRivers } from './islandTerrain';

export const SEA_COLOR = 0x2c4a4c;
export const GROUND_INSET = 75; // width of the beach
const INK = 0x16110e;

const FALLBACK_GROUND: Record<IslandDef['biome'], number> = { meadow: 0x3f4e2c, wildwood: 0x253022, home: 0x4b5432 };

/** The shoreline moved inland by d world pixels (or out to sea when negative). `ripple` makes it uneven. */
export function insetCoast({ coast }: IslandDef, d: number, ripple = 0): number[] {
  const n = coast.length / 2;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const prev = ((i - 1 + n) % n) * 2;
    const next = ((i + 1) % n) * 2;
    // The outline runs clockwise on screen, so inland is to the right of its direction
    const dx = coast[next] - coast[prev];
    const dy = coast[next + 1] - coast[prev + 1];
    const len = Math.hypot(dx, dy) || 1;
    const by = d + ripple * (Math.sin(i * 1.7) + Math.sin(i * 0.63 + 2));
    out.push(coast[i * 2] - (dy / len) * by, coast[i * 2 + 1] + (dx / len) * by);
  }
  return out;
}

/** Sea, surf, beach, ground, rivers and bridges of one island, in world coordinates. The open sea is the canvas background. */
export function drawIsland(island: IslandDef, groundTex: PIXI.Texture | null): PIXI.Container {
  const layer = new PIXI.Container();

  const shore = new PIXI.Graphics();
  shore.poly(insetCoast(island, -150, 12)).fill(0x365a5a);
  shore.poly(insetCoast(island, -75, 9)).fill(0x44706c);
  shore.poly(insetCoast(island, -34, 6)).stroke({ color: 0xd9e4d2, width: 5, alpha: 0.55 });
  shore.poly(insetCoast(island, -12, 4)).stroke({ color: 0xe9efdc, width: 7, alpha: 0.7 });
  shore.poly(island.coast).fill(0xc8b37e).stroke({ color: INK, width: 9 });
  layer.addChild(shore);

  const inland = insetCoast(island, GROUND_INSET, 9);
  // Also under the texture, whose tiles meet with a hairline gap
  layer.addChild(new PIXI.Graphics().poly(inland).fill(FALLBACK_GROUND[island.biome]));
  if (groundTex) {
    const { left, top, width, height } = island;
    const tiling = new PIXI.TilingSprite({ texture: groundTex, width, height });
    tiling.position.set(left, top);
    tiling.tileScale.set(0.65, 0.65);
    if (island.biome === 'home') tiling.tint = 0xf6ebd2;
    const mask = new PIXI.Graphics().poly(inland).fill(0xffffff);
    tiling.mask = mask;
    layer.addChild(tiling, mask);
  }
  layer.addChild(new PIXI.Graphics().poly(inland).stroke({ color: INK, width: 5, alpha: 0.7 }));
  layer.addChild(drawRivers(island), ...island.bridges.map(drawBridge));

  // Short ink strokes for waves, scattered round the shore
  const waves = new PIXI.Graphics();
  const n = island.coast.length / 2;
  for (const [ring, step] of [[-230, 3], [-360, 4], [-520, 5]]) {
    const line = insetCoast(island, ring, 26);
    for (let i = 0; i < n; i += step) {
      const x = line[i * 2];
      const y = line[i * 2 + 1];
      waves.moveTo(x - 22, y).quadraticCurveTo(x - 11, y - 9, x, y).quadraticCurveTo(x + 11, y - 9, x + 22, y);
    }
  }
  waves.stroke({ color: 0x14282a, width: 3.5, alpha: 0.7 });
  layer.addChild(waves);
  return layer;
}

/** The hills stand among the players and trees, so each is a thing of its own to be sorted by depth. */
export const drawHills = ({ hills, biome }: IslandDef, groundTex: PIXI.Texture | null): PIXI.Container[] =>
  hills.map((h) => drawHill(h, biome, FALLBACK_GROUND[biome], groundTex));
