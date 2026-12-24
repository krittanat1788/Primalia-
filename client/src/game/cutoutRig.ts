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

/** Where the head and the torso sit in the drawing: centre line and half width, in u */
interface BodyVolume {
  neckV: number;
  headU: number;
  headR: number;
  bodyU: number;
  bodyR: number;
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
  volume?: BodyVolume; // upright characters: turned as a round body rather than a flat card
}

export interface CutoutPose {
  headTurn: number; // 0 = facing right, 1 = facing left
  feetTurn: number;
  walkPhase: number;
  move: number; // 0 = idle, 1 = walking
  pitch: number; // 0 = moving sideways, 1 = straight towards the viewer, -1 = straight away
  time: number;
}

const PI = Math.PI;
const biped = (a: number, b: number): Leg[] => [
  { u: a, phase: 0 },
  { u: b, phase: PI },
];

const HUMAN = { hipV: 0.76, stride: 0.09, lift: 0.085, twist: 1, trailU: 0.45, trail: 0.018 };

const RIGS: Record<string, CutoutRig> = {
  player_default: { ...HUMAN, legs: biped(0.31, 0.65), legWidth: 0.13, volume: { neckV: 0.42, headU: 0.42, headR: 0.42, bodyU: 0.45, bodyR: 0.3 } },
  player_hunter: { ...HUMAN, legs: biped(0.33, 0.62), legWidth: 0.12, volume: { neckV: 0.42, headU: 0.42, headR: 0.42, bodyU: 0.45, bodyR: 0.3 } },
  player_plague: { ...HUMAN, legs: biped(0.4, 0.62), legWidth: 0.09, volume: { neckV: 0.42, headU: 0.42, headR: 0.42, bodyU: 0.45, bodyR: 0.3 } },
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

const COLS = 25;
const ROWS = 17;
const MIN_WIDTH = 0.5;
const FRONT_YAW = 0.4; // how far the drawing slides to face the viewer
const AWAY_YAW = 0.4; // and to look away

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
    const { volume } = rig;
    const bodyTurn = (p.headTurn + p.feetTurn) / 2;
    const mirror = bodyTurn < 0.5 ? 1 : -1;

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

      const lag = smoothstep(0.15, 0.95, v) * rig.twist;
      const turn = p.headTurn + (p.feetTurn - p.headTurn) * lag;
      if (volume) {
        // The body keeps its width while the drawing slides round it: three-quarter -> front ->
        // mirrored three-quarter. A held spear or cape is drawn in instead of sliding.
        const below = smoothstep(volume.neckV - 0.05, volume.neckV + 0.07, v);
        const radius = texW * (volume.headR + (volume.bodyR - volume.headR) * below);
        const axis = texW * (volume.headU + (volume.bodyU - volume.headU) * below);
        const side = Math.sign(x - axis) * Math.max(0, Math.abs(x - axis) - radius);
        const s = (x - axis - side) / radius;
        const toFront = bodyTurn < 0.5 ? Math.min(1, turn * 2) : Math.min(1, (1 - turn) * 2);
        const sway = Math.sin(p.walkPhase) * 0.09 * p.move * (0.5 - below) * 2;
        const yaw = Math.max(-0.45, Math.min(0.45, FRONT_YAW * Math.max(toFront, p.pitch) + AWAY_YAW * Math.min(0, p.pitch) * (1 - toFront) + sway));
        const body = axis - cx + radius * (s - yaw * (1 - s * s));
        const swing = Math.max(0.65, Math.abs(Math.cos(PI * bodyTurn))); // thinner and a spear becomes a thread
        out[i] = cx + mirror * (body + side * swing);
        out[i + 1] = y;
      } else {
        // Long animals foreshorten like a solid body: never thinner than their own chest
        const cos = Math.cos(PI * turn);
        const width = Math.sign(cos || 1) * Math.sqrt(cos * cos + MIN_WIDTH * MIN_WIDTH * (1 - cos * cos));
        const dx = x - cx;
        const near = 1 + (dx / texW) * Math.sin(PI * turn) * 0.45;
        out[i] = cx + dx * width * near * (1 - 0.14 * Math.abs(p.pitch));
        out[i + 1] = cy + (y - cy) * near;
      }
    }
    buffer.update();
  }

  /** Where a point of the drawing (as fractions of it) is right now, in the parent's coordinates. */
  locate(u: number, v: number): PIXI.Point {
    const i = Math.round(v * (ROWS - 1)) * COLS + Math.round(u * (COLS - 1));
    const at = this.plane.getBuffer('aPosition').data as Float32Array;
    this.updateLocalTransform();
    return this.localTransform.apply(new PIXI.Point(at[i * 2], at[i * 2 + 1]));
  }

  override destroy(options?: PIXI.DestroyOptions) {
    super.destroy(options);
    this.plane.destroy(true);
  }
}

export function getCutoutRig(texKey: string): CutoutRig | null {
  return RIGS[texKey] ?? null;
}
