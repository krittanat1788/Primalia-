export interface MobDef {
  id: string;
  nameTh: string;
  level: number;
  maxHp: number;
  atk: number;
  expReward: number;
  shellsMin: number;
  shellsMax: number;
  isNightOnly?: boolean;
  /** Attacks anyone it sees within this many pixels; 0 = only fights back */
  sight: number;
  chaseSpeed: number; // pixels per second; players walk at 220, so running away always works
  attackEveryMs: number;
  drops: { itemId: string; chance: number; minQty: number; maxQty: number; traitPool?: string[] }[];
}

/** At most this many mobs pick a fight with one player at a time; those the player hits come on top. */
export const MAX_HUNTERS = 2;
export const MOB_MIN_HIT = 0.25; // of its attack gets through any armour
export const MOB_REACH = 75; // attacks from this close
export const MOB_LEASH = 700; // gives up this far from home
export const NOTICE_MS = 600; // stands and stares before it charges, so the player can react
export const GRUDGE_MS = 5000; // after being hit it follows even to the fire and past the leash

export const MOBS: Record<string, MobDef> = {
  dodo_boar: {
    id: 'dodo_boar',
    sight: 0,
    chaseSpeed: 130,
    attackEveryMs: 1500,
    nameTh: 'หมูป่าดึกดำบรรพ์',
    level: 2,
    maxHp: 55,
    atk: 7,
    expReward: 22,
    shellsMin: 6,
    shellsMax: 14,
    drops: [
      { itemId: 'raw_meat', chance: 0.85, minQty: 1, maxQty: 2, traitPool: ['savory'] },
      { itemId: 'leather', chance: 0.45, minQty: 1, maxQty: 1, traitPool: ['sturdy', 'light'] },
    ],
  },
  compysaur: {
    id: 'compysaur',
    sight: 170,
    chaseSpeed: 150,
    attackEveryMs: 1400,
    nameTh: 'คอมปี้แร็พเตอร์',
    level: 5,
    maxHp: 85,
    atk: 11,
    expReward: 38,
    shellsMin: 12,
    shellsMax: 24,
    drops: [
      { itemId: 'raw_meat', chance: 0.8, minQty: 1, maxQty: 2 },
      { itemId: 'leather', chance: 0.65, minQty: 1, maxQty: 2, traitPool: ['sturdy', 'swift'] },
      { itemId: 'fang', chance: 0.25, minQty: 1, maxQty: 1, traitPool: ['sharp'] },
    ],
  },
  wildwood_raptor: {
    id: 'wildwood_raptor',
    sight: 240,
    chaseSpeed: 185,
    attackEveryMs: 1500,
    nameTh: 'แร็พเตอร์ป่าทึบ',
    level: 12,
    maxHp: 170,
    atk: 20,
    expReward: 85,
    shellsMin: 25,
    shellsMax: 48,
    drops: [
      { itemId: 'raw_meat', chance: 0.9, minQty: 2, maxQty: 3 },
      { itemId: 'leather', chance: 0.8, minQty: 1, maxQty: 3, traitPool: ['sturdy', 'dense'] },
      { itemId: 'fang', chance: 0.55, minQty: 1, maxQty: 2, traitPool: ['sharp', 'swift'] },
    ],
  },
  shadow_stalker: {
    id: 'shadow_stalker',
    sight: 300,
    chaseSpeed: 195,
    attackEveryMs: 1700,
    nameTh: 'อสูรเงารัตติกาล',
    level: 16,
    maxHp: 240,
    atk: 28,
    expReward: 150,
    shellsMin: 55,
    shellsMax: 95,
    isNightOnly: true,
    drops: [
      { itemId: 'shadow_essence', chance: 0.75, minQty: 1, maxQty: 2, traitPool: ['sharp', 'light'] },
      { itemId: 'fang', chance: 0.6, minQty: 1, maxQty: 2, traitPool: ['sharp'] },
    ],
  },
};
