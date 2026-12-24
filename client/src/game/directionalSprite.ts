import * as PIXI from 'pixi.js';

/**
 * A person or mob drawn from eight sides, like the sprites of Ragnarok Online, and moved like the
 * paper puppets of Don't Starve: loose legs swing behind a body that bends.
 * tools/sprites cuts the sheets. Views: right, front right, front, back, back right; the three
 * left-hand ones are mirrored. Positions are in sheet pixels from the spot the figure stands on.
 */
interface Piece {
  frame: [number, number, number, number]; // in the sheet
  x: number;
  y: number;
}

export interface Sheet {
  source: PIXI.TextureSource;
  detail: number; // sheet pixels per world pixel
  views: {
    body: Piece;
    legs: (Piece & { joint: [number, number] })[];
    hand?: [number, number, number]; // the free one; 1 = nearer than the body
  }[];
}

/** How a kind of creature moves. Sizes are world pixels. */
export interface Gait {
  stride: number; // how far a foot reaches forward and back
  lift: number;
  bob: number;
  sway: number; // waving of the cloak, tail or smoke
  smoke?: boolean; // no legs, all of it waves
}

export interface Pose {
  heading: number; // 0 = right, PI / 2 = towards the viewer
  walkPhase: number;
  move: number; // 0 = standing .. 1 = walking
  strike: number; // -1 = drawn back .. 1 = lunging forward
  time: number;
}

const TURN = Math.PI / 4;
const KEEP_VIEW = TURN * 0.65; // past the halfway point, so walking along a border does not flicker
/** Clockwise on screen from "right": [view, mirrored] */
const SIDES: [number, boolean][] = [[0, false], [1, false], [2, false], [1, true], [0, true], [4, true], [3, false], [4, false]];
const SWING = [1, 0.8, 0.12, 0.12, 0.8]; // per view, how much of a stride goes sideways
const STEP_PHASES: Record<number, number[]> = { 1: [0], 2: [0, Math.PI], 3: [0, Math.PI, 0], 4: [0, Math.PI, Math.PI, 0] };
const FAR_LEG = 0xa8a0a0;
const COLUMNS = 13;
const ROWS = 13;

/** From one heading to another the short way round, -PI..PI. */
export const angleTo = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

const textures = new WeakMap<Piece, PIXI.Texture>();

function textureOf(sheet: Sheet, piece: Piece): PIXI.Texture {
  let texture = textures.get(piece);
  if (!texture) {
    texture = new PIXI.Texture({ source: sheet.source, frame: new PIXI.Rectangle(...piece.frame) });
    textures.set(piece, texture);
  }
  return texture;
}

interface Leg {
  sprite: PIXI.Sprite;
  phase: number;
  reach: number; // joint to sole
  joint: [number, number];
}

/** One side of a figure. */
class Puppet extends PIXI.Container {
  private readonly legs: Leg[] = [];
  private readonly body: PIXI.MeshPlane;
  private readonly plane: PIXI.Geometry;
  private readonly rest: Float32Array;

  constructor(
    sheet: Sheet,
    private readonly view: number,
    private readonly gait: Gait
  ) {
    super();
    const { body, legs } = sheet.views[view];
    // Seen from the side a person shows one leg, so the far one is the same drawing in shade
    const drawn = legs.length === 1 ? [legs[0], legs[0]] : legs;
    drawn.forEach((leg, i) => {
      const sprite = new PIXI.Sprite(textureOf(sheet, leg));
      sprite.pivot.set(leg.joint[0] - leg.x, leg.joint[1] - leg.y);
      if (drawn !== legs && i === 0) sprite.tint = FAR_LEG;
      this.legs.push({ sprite, phase: STEP_PHASES[drawn.length][i], reach: leg.y + leg.frame[3] - leg.joint[1], joint: leg.joint });
      this.addChild(sprite);
    });
    this.body = new PIXI.MeshPlane({ texture: textureOf(sheet, body), verticesX: COLUMNS, verticesY: ROWS });
    this.plane = this.body.geometry;
    this.rest = new Float32Array(this.plane.getBuffer('aPosition').data as Float32Array);
    for (let i = 0; i < this.rest.length; i += 2) {
      this.rest[i] += body.x;
      this.rest[i + 1] += body.y;
    }
    this.addChild(this.body);
  }

  pose(p: Pose, detail: number) {
    const { gait } = this;
    const swing = SWING[this.view];
    for (const { sprite, phase, reach, joint } of this.legs) {
      const a = p.walkPhase + phase;
      // Planted while it slides back, lifted while it swings forward
      const forward = Math.cos(a) * gait.stride * detail * p.move;
      const up = Math.max(0, -Math.sin(a)) * gait.lift * detail * p.move;
      const reachOut = p.strike * gait.stride * 0.5 * detail * (phase ? 1 : -1);
      sprite.position.set(joint[0], joint[1] - up * (swing < 0.5 ? 1 : 0.7));
      sprite.rotation = -Math.asin(Math.max(-0.9, Math.min(0.9, ((forward + reachOut) * swing) / reach)));
      // Walking towards or away from the viewer, a raised foot only looks shorter
      sprite.scale.y = swing < 0.5 ? 1 - (up / reach) * 0.5 : 1;
    }

    const bob = (Math.abs(Math.sin(p.walkPhase)) * gait.bob * p.move + Math.sin(p.time * 2.4) * 0.35 * (1 - p.move)) * detail;
    const buffer = this.plane.getBuffer('aPosition');
    const out = buffer.data as Float32Array;
    const top = this.rest[1];
    const bottom = this.rest[this.rest.length - 1];
    const left = this.rest[0];
    const sideways = swing > 0.5;
    const pace = p.walkPhase * 2;
    for (let i = 0; i < out.length; i += 2) {
      const x = this.rest[i];
      const y = this.rest[i + 1];
      const height = (bottom - y) / (bottom - top); // 0 = hem .. 1 = crown
      const low = 1 - height;
      let dx = 0;
      let dy = -bob * (0.4 + 0.6 * height);
      const wave = Math.sin(p.time * 2.2 + pace - height * 3);
      if (gait.smoke) {
        dx += Math.sin(p.time * 3 + height * 7) * gait.sway * detail * (0.35 + low);
        dy += Math.cos(p.time * 2.5 + x * 0.03) * gait.sway * 0.5 * detail;
        dx -= p.move * low * low * 7 * detail * swing;
      } else if (sideways) {
        const behind = x < 0 ? x / left : 0; // cloak or tail
        dy += wave * behind * behind * gait.sway * detail * (0.35 + 0.65 * p.move);
        dx += (p.move * 2.2 + Math.sin(p.walkPhase) * 0.5 * p.move) * height * detail; // leans into the walk
      } else {
        dx += Math.sin(p.walkPhase) * p.move * 1.8 * detail * (0.3 + 0.7 * low); // hips roll from step to step
        dx += wave * low * low * gait.sway * 0.3 * detail;
      }
      if (sideways) {
        dx += p.strike * 11 * height * height * detail;
        dy += Math.max(0, p.strike) * 4 * height * detail;
      } else {
        // Towards the viewer a lunge comes down and swells, away from them it shrinks
        const near = this.view === 2 ? 1 : -1;
        dx += p.strike * x * 0.07 * near;
        dy += p.strike * 6 * height * detail;
      }
      out[i] = x + dx;
      out[i + 1] = y + dy;
    }
    buffer.update();
  }

  override destroy(options?: PIXI.DestroyOptions) {
    super.destroy(options);
    this.plane.destroy(true);
  }
}

export class DirectionalSprite extends PIXI.Container {
  private side = 1;
  private readonly puppets: (Puppet | undefined)[] = [];
  private current: Puppet | null = null;

  constructor(
    private readonly sheet: Sheet,
    private readonly gait: Gait
  ) {
    super();
  }

  pose(p: Pose) {
    // The heading keeps adding up as a figure turns, so it can be many rounds either way
    if (Math.abs(angleTo(this.side * TURN, p.heading)) > KEEP_VIEW) this.side = ((Math.round(p.heading / TURN) % 8) + 8) % 8;
    const view = SIDES[this.side][0];
    let puppet = this.puppets[view];
    if (!puppet) {
      puppet = this.puppets[view] = new Puppet(this.sheet, view, this.gait);
      this.addChild(puppet);
    }
    if (this.current !== puppet) {
      if (this.current) this.current.visible = false;
      puppet.visible = true;
      this.current = puppet;
    }
    puppet.pose(p, this.sheet.detail);
  }

  stretch(x: number, y: number) {
    this.scale.set((x / this.sheet.detail) * (SIDES[this.side][1] ? -1 : 1), y / this.sheet.detail);
  }

  /** Where the free hand is, in the parent's coordinates. */
  hand(): { at: PIXI.Point; inFront: boolean } | null {
    const hand = this.sheet.views[SIDES[this.side][0]].hand;
    if (!hand) return null;
    this.updateLocalTransform();
    return { at: this.localTransform.apply(new PIXI.Point(hand[0], hand[1])), inFront: hand[2] === 1 };
  }
}
