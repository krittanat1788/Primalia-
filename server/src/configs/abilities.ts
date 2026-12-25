import type { AbilityDef, AbilityId, AbilityLevel, AbilityLevels } from '../../../shared/src/types.js';

export const ABILITY_POINTS_PER_LEVEL = 1;
const MAX_LEVEL = 5;
const NEEDED = 3; // level of a branch's first ability that opens its second

export const SMASH_REACH = 130;
export const WHIRL_REACH = 140;
export const SWEEP_REACH = 170;
export const SWEEP_POWER = 1.5; // of a normal swing
export const DASH_SPEED = 900; // pixels per second
export const DASH_DODGE_MS = 450;
export const RECOVER_TICKS = 6; // one per second

const perLevel = (make: (level: number) => AbilityLevel) => Array.from({ length: MAX_LEVEL }, (_, i) => make(i + 1));

export const ABILITIES: Record<AbilityId, AbilityDef> = {
  smash: {
    id: 'smash',
    branch: 'hunt',
    nameTh: 'ฟาดหนัก',
    descriptionTh: 'ฟาดมอนสเตอร์ที่อยู่ใกล้อย่างแรงหนึ่งที',
    energy: 15,
    levels: perLevel((n) => ({ amount: 1.8 + 0.2 * n, cooldownMs: 8500 - 500 * n, effectTh: `ดาเมจ ${180 + 20 * n}%` })),
  },
  whirl: {
    id: 'whirl',
    branch: 'hunt',
    nameTh: 'กวาดรอบตัว',
    descriptionTh: 'ตีมอนสเตอร์ทุกตัวที่อยู่รอบตัวพร้อมกัน',
    energy: 25,
    needs: { id: 'smash', level: NEEDED },
    levels: perLevel((n) => ({ amount: 0.9 + 0.1 * n, cooldownMs: 15000 - 1000 * n, effectTh: `ดาเมจ ${90 + 10 * n}% ทุกตัว` })),
  },
  guard: {
    id: 'guard',
    branch: 'protect',
    nameTh: 'ตั้งรับ',
    descriptionTh: 'ลดดาเมจจากมอนสเตอร์ชั่วคราว',
    energy: 20,
    levels: perLevel((n) => ({ amount: 0.3 + 0.06 * n, seconds: 4, cooldownMs: 21000 - 1000 * n, effectTh: `ลดดาเมจ ${30 + 6 * n}% นาน 4 วิ` })),
  },
  recover: {
    id: 'recover',
    branch: 'protect',
    nameTh: 'ฟื้นใจ',
    descriptionTh: 'ฟื้น HP ต่อเนื่อง',
    energy: 25,
    needs: { id: 'guard', level: NEEDED },
    levels: perLevel((n) => ({ amount: 0.15 + 0.03 * n, seconds: RECOVER_TICKS, cooldownMs: 32000 - 2000 * n, effectTh: `ฟื้น ${15 + 3 * n}% ของ HP ใน ${RECOVER_TICKS} วิ` })),
  },
  dash: {
    id: 'dash',
    branch: 'move',
    nameTh: 'พุ่งหลบ',
    descriptionTh: 'พุ่งไปข้างหน้าและหลบการโจมตีระหว่างพุ่ง',
    energy: 12,
    levels: perLevel((n) => ({ amount: 160 + 20 * n, cooldownMs: 6500 - 500 * n, effectTh: `พุ่งไกล ${160 + 20 * n}` })),
  },
  windrun: {
    id: 'windrun',
    branch: 'move',
    nameTh: 'ฝีเท้าลม',
    descriptionTh: 'วิ่งเร็วขึ้นชั่วคราว',
    energy: 20,
    needs: { id: 'dash', level: NEEDED },
    levels: perLevel((n) => ({ amount: 0.25 + 0.05 * n, seconds: 6, cooldownMs: 24000 - 1000 * n, effectTh: `วิ่งเร็วขึ้น ${25 + 5 * n}% นาน 6 วิ` })),
  },
  sweep: {
    id: 'sweep',
    branch: 'gather',
    nameTh: 'เก็บกวาด',
    descriptionTh: 'ตัดและขุดทรัพยากรรอบตัวพร้อมกันหลายจุด',
    energy: 20,
    levels: perLevel((n) => ({ amount: 2 + n, cooldownMs: 13000 - 1000 * n, effectTh: `สูงสุด ${2 + n} จุด แรงขึ้น 50%` })),
  },
  keenEye: {
    id: 'keenEye',
    branch: 'gather',
    nameTh: 'ตาแหลม',
    descriptionTh: 'มีผลตลอดเวลา เพิ่มโอกาสได้ของที่มีคุณสมบัติพิเศษ (★)',
    passive: true,
    energy: 0,
    needs: { id: 'sweep', level: NEEDED },
    levels: perLevel((n) => ({ amount: 0.04 * n, cooldownMs: 0, effectTh: `โอกาส ★ +${4 * n}%` })),
  },
};
export const ABILITY_LIST = Object.values(ABILITIES);

export const NO_ABILITIES = Object.fromEntries(ABILITY_LIST.map((a) => [a.id, 0])) as AbilityLevels;

/** Points still to be spent. They follow from the level, level 1 included, so older characters get theirs too. */
export const freeAbilityPoints = (level: number, learned: AbilityLevels) =>
  Math.max(0, level * ABILITY_POINTS_PER_LEVEL - ABILITY_LIST.reduce((sum, { id }) => sum + learned[id], 0));

export const abilityResetCost = (level: number) => level * 50; // Shells
