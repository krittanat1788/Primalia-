import type { CharacterStats, StatDef, StatId } from '../../../shared/src/types.js';

export const STAT_POINTS_PER_LEVEL = 3;
const CAP = 50; // about 17 levels of one stat, after which the rest has to go elsewhere

// What one point is worth
const ATK = 1;
const HP = 6;
const DEF = 0.2;
const MOVE_PCT = 0.5;
const ATTACK_SPEED_PCT = 0.6;
const GATHER = 1;
const EXTRA_YIELD_PCT = 1;

export const STATS: Record<StatId, StatDef> = {
  power: {
    id: 'power',
    nameTh: 'พลัง',
    descriptionTh: 'ตีแรงขึ้น เหมาะกับสายล่า',
    cap: CAP,
    effects: [{ labelTh: 'ATK', perPoint: ATK }],
  },
  toughness: {
    id: 'toughness',
    nameTh: 'อึด',
    descriptionTh: 'รับดาเมจได้มากขึ้น เหมาะกับการบุกป่าทึบ',
    cap: CAP,
    effects: [
      { labelTh: 'HP', perPoint: HP },
      { labelTh: 'DEF', perPoint: DEF },
    ],
  },
  agility: {
    id: 'agility',
    nameTh: 'คล่อง',
    descriptionTh: 'เดินและลงมือเร็วขึ้น เหมาะกับสายหนีและสำรวจ',
    cap: CAP,
    effects: [
      { labelTh: 'เดินเร็ว', perPoint: MOVE_PCT, unit: '%' },
      { labelTh: 'โจมตีเร็ว', perPoint: ATTACK_SPEED_PCT, unit: '%' },
    ],
  },
  craft: {
    id: 'craft',
    nameTh: 'ช่าง',
    descriptionTh: 'เก็บของแรงขึ้นและได้มากขึ้น เหมาะกับสายคราฟต์และค้าขาย',
    cap: CAP,
    effects: [
      { labelTh: 'พลังเก็บของ', perPoint: GATHER },
      { labelTh: 'โอกาสได้ของ x2', perPoint: EXTRA_YIELD_PCT, unit: '%' },
    ],
  },
};
export const STAT_LIST = Object.values(STATS);

export const NO_STATS: CharacterStats = { power: 0, toughness: 0, agility: 0, craft: 0 };

const spent = (stats: CharacterStats) => STAT_LIST.reduce((sum, { id }) => sum + stats[id], 0);

/** Points still to be placed. They follow from the level, level 1 included, so older characters get theirs too. */
export const freePoints = (level: number, stats: CharacterStats) => Math.max(0, level * STAT_POINTS_PER_LEVEL - spent(stats));

export const resetCost = (level: number) => level * 50; // Shells

/** What a character is worth without any equipment. */
export function bareStats(level: number, stats: CharacterStats) {
  return {
    maxHp: 112 + level * 8 + stats.toughness * HP,
    atk: 9 + level + stats.power * ATK,
    def: Math.floor(2 + level * 0.4 + stats.toughness * DEF),
    gatherPower: Math.floor(8.5 + level * 0.5) + stats.craft * GATHER,
    moveSpeedPct: stats.agility * MOVE_PCT,
    attackSpeedPct: Math.round(stats.agility * ATTACK_SPEED_PCT * 10) / 10,
    extraYieldPct: stats.craft * EXTRA_YIELD_PCT,
  };
}
