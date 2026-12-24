import * as PIXI from 'pixi.js';
import { DirectionalSprite, type Gait, type Sheet } from './directionalSprite';

export const SPRITE_MANIFEST: Record<string, string> = {
  res_tree: '/assets/sprites/res_tree.png',
  res_hardwood: '/assets/sprites/res_hardwood.png',
  res_rock: '/assets/sprites/res_rock.png',
  res_iron_ore: '/assets/sprites/res_iron_ore.png',
  res_berry_bush: '/assets/sprites/res_berry_bush.png',
  res_fiber_plant: '/assets/sprites/res_fiber_plant.png',
  struct_campfire: '/assets/sprites/struct_campfire.png',
  struct_workbench: '/assets/sprites/struct_workbench.png',
  struct_torch_post: '/assets/sprites/struct_torch_post.png',
  struct_tent: '/assets/sprites/struct_tent.png',
  held_torch: '/assets/sprites/held_torch.png',
  ground_meadow: '/assets/sprites/ground_meadow.png',
  ground_wildwood: '/assets/sprites/ground_wildwood.png',
};

const TORCH_HEIGHT = 40; // in world pixels, like the character heights below

const loadedTextures = new Map<string, PIXI.Texture>();
const loadedSheets = new Map<string, Sheet>();

/** People and mobs, seen from every side; cut by tools/sprites. */
async function loadSheets() {
  const all: Record<string, Omit<Sheet, 'source'>> = await (await fetch('/assets/sheets/sheets.json')).json();
  await Promise.all(
    Object.entries(all).map(async ([key, sheet]) => {
      const { source } = await PIXI.Assets.load<PIXI.Texture>(`/assets/sheets/${key}.png`);
      source.autoGenerateMipmaps = true; // drawn at less than half size on most screens
      source.updateMipmaps();
      loadedSheets.set(key, { ...sheet, source });
    })
  );
}
let loadPromise: Promise<void> | null = null;

export function preloadGameSprites(): Promise<void> {
  if (loadPromise) return loadPromise;
  loadPromise = Promise.all([
    loadSheets().catch((err) => console.error('Character sheets failed to load', err)),
    ...Object.entries(SPRITE_MANIFEST).map(async ([key, url]) => {
      try {
        const tex = await PIXI.Assets.load<PIXI.Texture>(url);
        if (tex) loadedTextures.set(key, tex);
      } catch {
        // fallback gracefully if missing
      }
    }),
  ]).then(() => {});
  return loadPromise;
}

export function getGroundTexture(biome: string): PIXI.Texture | null {
  if (biome === 'wildwood') return loadedTextures.get('ground_wildwood') || null;
  return loadedTextures.get('ground_meadow') || null;
}

function buildCutoutSprite(
  texKey: string,
  targetHeight: number,
  shadowRx: number,
  shadowRy: number
): PIXI.Container {
  const container = new PIXI.Container();

  // Soft ground shadow (gives 2.5D Don't Starve paper-cutout depth)
  const shadow = new PIXI.Graphics();
  shadow.ellipse(0, 4, shadowRx, shadowRy).fill({ color: 0x000000, alpha: 0.42 });
  container.addChild(shadow);

  const tex = loadedTextures.get(texKey);
  if (tex) {
    const sprite = new PIXI.Sprite(tex);
    sprite.anchor.set(0.5, 0.94);
    sprite.name = 'visual';
    const scale = targetHeight / Math.max(1, tex.height);
    sprite.scale.set(scale);
    (sprite as any).baseScale = scale;
    sprite.y = 4;
    container.addChild(sprite);
  } else {
    // Minimal fallback placeholder if texture failed to load
    const fallback = new PIXI.Graphics();
    fallback.roundRect(-16, -targetHeight, 32, targetHeight, 6).fill(0x6b5844).stroke({ color: 0x16110e, width: 2 });
    container.addChild(fallback);
  }

  return container;
}

const HUMAN: Gait = { stride: 8, lift: 6, bob: 2, sway: 4 };

function buildDirectionalSprite(key: string, gait: Gait, shadowRx: number, shadowRy: number): PIXI.Container {
  const sheet = loadedSheets.get(key);
  if (!sheet) return buildCutoutSprite(key, 80, shadowRx, shadowRy);
  const container = new PIXI.Container();
  const shadow = new PIXI.Graphics();
  shadow.ellipse(0, 2, shadowRx, shadowRy).fill({ color: 0x000000, alpha: 0.42 });
  const body = new DirectionalSprite(sheet, gait);
  body.name = 'visual';
  container.addChild(shadow, body);
  return container;
}

export function createPlayerSprite(skin: string, _isSelf: boolean): PIXI.Container {
  const key = skin === 'plague' ? 'player_plague' : skin === 'hunter' ? 'player_hunter' : 'player_default';
  return buildDirectionalSprite(key, HUMAN, 22, 9);
}

/** A torch for the free hand; it stands on the bottom of its handle. */
export function createTorchSprite(): PIXI.Container {
  const container = new PIXI.Container();
  container.name = 'torch';
  const tex = loadedTextures.get('held_torch');
  if (tex) {
    const stick = new PIXI.Sprite(tex);
    stick.anchor.set(0.5, 0.86);
    stick.scale.set(TORCH_HEIGHT / tex.height);
    container.addChild(stick);
  }
  const flame = new PIXI.Graphics();
  flame.name = 'flame';
  flame.y = -TORCH_HEIGHT * 0.76;
  container.addChild(flame);
  return container;
}

/** One frame of the flame: an ink outline, then orange, then a pale core, all licking upwards. */
export function drawFlame(flame: PIXI.Graphics, t: number) {
  flame.clear();
  const tongue = (w: number, h: number, sway: number) =>
    flame
      .moveTo(-w, 0)
      .bezierCurveTo(-w * 1.2, -h * 0.45, -w * 0.2 + sway * 0.4, -h * 0.6, sway, -h)
      .bezierCurveTo(w * 0.5 + sway * 0.4, -h * 0.65, w * 1.3, -h * 0.4, w, 0)
      .bezierCurveTo(w * 0.6, h * 0.16, -w * 0.6, h * 0.16, -w, 0);
  const h = 17 + Math.sin(t * 11) * 1.8 + Math.sin(t * 17.3) * 1.2;
  const sway = Math.sin(t * 7.1) * 2.2 + Math.sin(t * 12.7) * 1.1;
  tongue(6.6, h + 2.5, sway).fill(0x1a0f08);
  tongue(5.2, h, sway).fill(0xe2641a);
  tongue(3.6, h * 0.72, sway * 0.7).fill(0xf7a928);
  tongue(1.9, h * 0.42, sway * 0.4).fill(0xfff0b0);
}

export function createResourceSprite(type: string): PIXI.Container {
  switch (type) {
    case 'tree':
      return buildCutoutSprite('res_tree', 132, 30, 12);
    case 'hardwood':
      return buildCutoutSprite('res_hardwood', 148, 36, 14);
    case 'rock':
      return buildCutoutSprite('res_rock', 68, 28, 11);
    case 'iron_ore':
      return buildCutoutSprite('res_iron_ore', 74, 30, 12);
    case 'berry_bush':
      return buildCutoutSprite('res_berry_bush', 66, 26, 10);
    default:
      return buildCutoutSprite('res_fiber_plant', 58, 20, 8);
  }
}

export function createMobSprite(defId: string): PIXI.Container {
  switch (defId) {
    case 'compysaur':
      return buildDirectionalSprite('mob_compysaur', { stride: 8, lift: 6, bob: 2, sway: 5 }, 22, 9);
    case 'wildwood_raptor':
      return buildDirectionalSprite('mob_wildwood_raptor', { stride: 10, lift: 7, bob: 2.5, sway: 6 }, 32, 12);
    case 'shadow_stalker':
      return buildDirectionalSprite('mob_shadow_stalker', { stride: 0, lift: 0, bob: 0, sway: 2.2, smoke: true }, 26, 10);
    default:
      return buildDirectionalSprite('mob_dodo_boar', { stride: 5, lift: 4, bob: 1.5, sway: 3 }, 28, 11);
  }
}

export function createStructureSprite(type: string): PIXI.Container {
  switch (type) {
    case 'campfire':
      return buildCutoutSprite('struct_campfire', 68, 26, 11);
    case 'workbench':
      return buildCutoutSprite('struct_workbench', 82, 32, 12);
    case 'torch_post':
      return buildCutoutSprite('struct_torch_post', 96, 18, 8);
    case 'tent':
      return buildCutoutSprite('struct_tent', 108, 42, 15);
    default:
      return buildCutoutSprite('struct_workbench', 74, 26, 10);
  }
}
