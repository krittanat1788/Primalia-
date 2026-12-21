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
  drops: { itemId: string; chance: number; minQty: number; maxQty: number; traitPool?: string[] }[];
}

export const MOBS: Record<string, MobDef> = {
  dodo_boar: {
    id: 'dodo_boar',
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
