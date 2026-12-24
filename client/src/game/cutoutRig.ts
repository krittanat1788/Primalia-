import * as PIXI from 'pixi.js';

/**
 * Animates a single side-view drawing by bending a mesh, so no per-angle or
 * per-frame art is needed. All drawings are expected to face RIGHT.
 * Rig coordinates are fractions of the image: u = left..right, v = top..bottom.
 */
interface Leg {
  u: number;
  phase: number;
}

export interface CutoutRig {
  legs: Leg[];
  legWidth: number; // horizontal reach of each leg's influence
  hipV: number; // legs bend below this line
  stride: number; // foot swing, fraction of image height
  lift: number; // foot raise, fraction of image height
  twist: number; // 0..1, how much the feet trail the head while turning
  trailU: number; // cape/tail: everything left of this trails behind
  trail: number; // cape/tail wave size, fraction of image height
  smoke?: boolean; // legless, wavy body
}

export interface CutoutPose {
  headTurn: number; // 0 = facing right, 1 = facing left
  feetTurn: number;
  walkPhase: number;
  move: number; // 0 = idle, 1 = walking
  depth: number; // 0 = moving sideways, 1 = moving straight up/down
  time: number;
}

const PI = Math.PI;
const biped = (a: number, b: number): Leg[] => [
  { u: a, phase: 0 },
  { u: b, phase: PI },
];

const HUMAN = { hipV: 0.76, stride: 0.09, lift: 0.085, twist: 1, trailU: 0.45, trail: 0.018 };

const RIGS: Record<string, CutoutRig> = {
  player_default: { ...HUMAN, legs: biped(0.31, 0.65), legWidth: 0.13 },
  player_hunter: { ...HUMAN, legs: biped(0.33, 0.62), legWidth: 0.12 },
  player_plague: { ...HUMAN, legs: biped(0.4, 0.62), legWidth: 0.09 },
  mob_dodo_boar: {
    legs: [
      { u: 0.17, phase: 0 },
      { u: 0.36, phase: PI },
      { u: 0.61, phase: PI },
      { u: 0.78, phase: 0 },
    ],
    legWidth: 0.09, hipV: 0.7, stride: 0.06, lift: 0.06, twist: 0.35, trailU: 0.2, trail: 0.04,
  },
  mob_compysaur: {
    legs: biped(0.45, 0.67),
    legWidth: 0.12, hipV: 0.62, stride: 0.09, lift: 0.08, twist: 0.35, trailU: 0.42, trail: 0.07,
  },
  mob_wildwood_raptor: {
    legs: biped(0.36, 0.67),
    legWidth: 0.14, hipV: 0.58, stride: 0.1, lift: 0.09, twist: 0.35, trailU: 0.4, trail: 0.08,
  },
  mob_shadow_stalker: {
    legs: [],
    legWidth: 0.1, hipV: 1, stride: 0, lift: 0, twist: 0.7, trailU: 0, trail: 0.03, smoke: true,
  },
};

const COLS = 17;
const ROWS = 17;
const MIN_WIDTH = 0.3;

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export class RiggedCutout extends PIXI.MeshPlane {
  readonly rig: CutoutRig;
  private readonly rest: Float32Array;
  private readonly texW: number;
  private readonly texH: number;
  private readonly plane: PIXI.Geometry;

  constructor(texture: PIXI.Texture, rig: CutoutRig, anchorX: number, anchorY: number) {
    super({ texture, verticesX: COLS, verticesY: ROWS });
    this.rig = rig;
    this.texW = texture.width;
    this.texH = texture.height;
    this.plane = this.geometry;
    this.rest = new Float32Array(this.geometry.getBuffer('aPosition').data as Float32Array);
    this.pivot.set(this.texW * anchorX, this.texH * anchorY);
  }

  pose(p: CutoutPose) {
    const { rig, rest, texW, texH } = this;
    const buffer = this.plane.getBuffer('aPosition');
    const out = buffer.data as Float32Array;
    const cx = this.pivot.x;
    const cy = this.pivot.y;
    const depthWidth = 1 - 0.14 * p.depth;

    for (let i = 0; i < rest.length; i += 2) {
      const u = rest[i] / texW;
      const v = rest[i + 1] / texH;
      let x = rest[i];
      let y = rest[i + 1];

      // Legs: the foot is lifted while swinging forward, planted while sliding back
      if (p.move > 0.001) {
        const bend = smoothstep(rig.hipV, 0.96, v) * p.move * texH;
        if (bend > 0) {
          for (const leg of rig.legs) {
            const d = (u - leg.u) / rig.legWidth;
            const w = Math.exp(-d * d) * bend;
            const a = p.walkPhase + leg.phase;
            x += Math.sin(a) * rig.stride * w;
            y -= Math.max(0, Math.cos(a)) * rig.lift * w;
          }
        }
      }

      if (rig.smoke) {
        const w = (0.35 + v) * rig.trail * texH;
        x += Math.sin(p.time * 3.2 + v * 7) * w - p.move * v * v * texH * 0.1;
        y += Math.cos(p.time * 2.6 + u * 6) * w * 0.5;
      } else if (u < rig.trailU) {
        // Cape / tail follows through, faster while walking
        const back = (rig.trailU - u) / rig.trailU;
        const above = 1 - smoothstep(rig.hipV - 0.08, rig.hipV + 0.08, v);
        const wave = Math.sin(p.time * 2.2 + p.walkPhase - back * 2);
        y += wave * back * back * above * rig.trail * texH * (0.4 + 0.6 * p.move);
      }

      // Turn like a card rotating in 3D; the head leads and the feet follow
      const lag = smoothstep(0.15, 0.95, v) * rig.twist;
      const angle = PI * (p.headTurn + (p.feetTurn - p.headTurn) * lag);
      const cos = Math.cos(angle);
      // Never fully edge-on, otherwise the character blinks out for a frame
      const width = Math.abs(cos) < MIN_WIDTH ? (cos < 0 ? -MIN_WIDTH : MIN_WIDTH) : cos;
      const dx = x - cx;
      const near = 1 + (dx / texW) * Math.sin(angle) * 0.22;
      out[i] = cx + dx * width * near * depthWidth;
      out[i + 1] = cy + (y - cy) * near;
    }
    buffer.update();
  }

  override destroy(options?: PIXI.DestroyOptions) {
    super.destroy(options);
    this.plane.destroy(true);
  }
}

export function getCutoutRig(texKey: string): CutoutRig | null {
  return RIGS[texKey] ?? null;
}
