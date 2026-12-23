import * as PIXI from 'pixi.js';
import { getCutoutRig, RiggedCutout } from './cutoutRig';

export const SPRITE_MANIFEST: Record<string, string> = {
  player_default: '/assets/sprites/player_default.png',
  player_plague: '/assets/sprites/player_plague.png',
  player_hunter: '/assets/sprites/player_hunter.png',
  mob_dodo_boar: '/assets/sprites/mob_dodo_boar.png',
  mob_compysaur: '/assets/sprites/mob_compysaur.png',
  mob_wildwood_raptor: '/assets/sprites/mob_wildwood_raptor.png',
  mob_shadow_stalker: '/assets/sprites/mob_shadow_stalker.png',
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
  ground_meadow: '/assets/sprites/ground_meadow.png',
  ground_wildwood: '/assets/sprites/ground_wildwood.png',
};

const loadedTextures = new Map<string, PIXI.Texture>();
let loadPromise: Promise<void> | null = null;

export function preloadGameSprites(): Promise<void> {
  if (loadPromise) return loadPromise;
  loadPromise = Promise.all(
    Object.entries(SPRITE_MANIFEST).map(async ([key, url]) => {
      try {
        const tex = await PIXI.Assets.load<PIXI.Texture>(url);
        if (tex) loadedTextures.set(key, tex);
      } catch {
        // fallback gracefully if missing
      }
    })
  ).then(() => {});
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
    const rig = getCutoutRig(texKey);
    let sprite: PIXI.Sprite | RiggedCutout;
    if (rig) {
      sprite = new RiggedCutout(tex, rig, 0.5, 0.94);
    } else {
      sprite = new PIXI.Sprite(tex);
      sprite.anchor.set(0.5, 0.94);
    }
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

export function createPlayerSprite(skin: string, _isSelf: boolean): PIXI.Container {
  const key = skin === 'plague' ? 'player_plague' : skin === 'hunter' ? 'player_hunter' : 'player_default';
  return buildCutoutSprite(key, 86, 22, 9);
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
    case 'dodo_boar':
      return buildCutoutSprite('mob_dodo_boar', 64, 24, 10);
    case 'compysaur':
      return buildCutoutSprite('mob_compysaur', 66, 22, 9);
    case 'wildwood_raptor':
      return buildCutoutSprite('mob_wildwood_raptor', 90, 28, 11);
    case 'shadow_stalker':
      return buildCutoutSprite('mob_shadow_stalker', 102, 26, 10);
    default:
      return buildCutoutSprite('mob_dodo_boar', 64, 24, 10);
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
