import * as PIXI from 'pixi.js';
import { SEA_COLOR } from './islandGround';

const TILE = 512; // screen pixels per side, before the display's own scaling

/**
 * The ground is many large layers that never change, far too much to paint again every frame.
 * This paints it once in squares, as they come near the screen, and shows those pictures instead.
 */
export class GroundTiles extends PIXI.Container {
  private readonly shown = new Map<string, PIXI.Sprite>();
  private readonly spare: PIXI.Sprite[] = [];
  private readonly size: number; // in world pixels; a whole number of device pixels, so squares meet exactly
  private readonly bounds: PIXI.Bounds;
  private readonly easel: PIXI.RenderTexture; // the only one with smooth edges, which cost four times the memory
  private readonly easelView: PIXI.Sprite;

  constructor(
    private readonly renderer: PIXI.Renderer,
    private readonly ground: PIXI.Container
  ) {
    super();
    this.size = Math.ceil(TILE * renderer.resolution) / renderer.resolution;
    this.bounds = ground.getLocalBounds().clone();
    this.easel = this.createTexture(true);
    this.easelView = new PIXI.Sprite(this.easel);
  }

  /** Call every frame with the part of the world on screen. */
  show(left: number, top: number, width: number, height: number) {
    const { size, bounds } = this;
    const x0 = Math.floor(left / size);
    const y0 = Math.floor(top / size);
    const x1 = Math.floor((left + width) / size);
    const y1 = Math.floor((top + height) / size);

    for (const [key, tile] of this.shown) {
      const x = tile.x / size;
      const y = tile.y / size;
      if (x < x0 - 1.5 || x > x1 + 1.5 || y < y0 - 1.5 || y > y1 + 1.5) {
        tile.visible = false;
        this.shown.delete(key);
        this.spare.push(tile);
      }
    }

    let early = 1; // squares just off screen are painted ahead of time, one per frame
    for (let y = y0 - 1; y <= y1 + 1; y++) {
      for (let x = x0 - 1; x <= x1 + 1; x++) {
        const key = `${x},${y}`;
        if (this.shown.has(key)) continue;
        // Nothing but open sea, which is the canvas background
        if ((x + 1) * size < bounds.minX || x * size > bounds.maxX || (y + 1) * size < bounds.minY || y * size > bounds.maxY) continue;
        const onScreen = x >= x0 && x <= x1 && y >= y0 && y <= y1;
        if (!onScreen && early-- <= 0) continue;
        this.shown.set(key, this.paint(x * size, y * size));
      }
    }
  }

  /** Forget every picture, for when the graphics card has lost them. */
  clear() {
    for (const tile of this.shown.values()) {
      tile.visible = false;
      this.spare.push(tile);
    }
    this.shown.clear();
  }

  private paint(x: number, y: number): PIXI.Sprite {
    let tile = this.spare.pop();
    if (!tile) {
      tile = new PIXI.Sprite(this.createTexture(false));
      this.addChild(tile);
    }
    tile.position.set(x, y);
    tile.visible = true;
    this.renderer.render({
      container: this.ground,
      target: this.easel,
      clear: true,
      clearColor: SEA_COLOR,
      transform: new PIXI.Matrix().translate(-x, -y),
    });
    this.renderer.render({ container: this.easelView, target: tile.texture as PIXI.RenderTexture, clear: true });
    return tile;
  }

  private createTexture(antialias: boolean): PIXI.RenderTexture {
    const { size, renderer } = this;
    return PIXI.RenderTexture.create({ width: size, height: size, resolution: renderer.resolution, antialias, scaleMode: 'nearest' });
  }

  override destroy() {
    for (const tile of this.children) (tile as PIXI.Sprite).texture.destroy(true);
    this.easelView.destroy();
    this.easel.destroy(true);
    this.ground.destroy({ children: true });
    super.destroy({ children: true });
  }
}
