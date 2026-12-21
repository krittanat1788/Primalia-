import type { TraitDef } from '../../../shared/src/types.js';

export const TRAITS: Record<string, TraitDef> = {
  sharp: {
    id: 'sharp',
    name: 'Sharp',
    nameTh: 'คมกริบ',
    description: 'เพิ่มพลังโจมตี +8% ต่อระดับ',
    stat: 'atkPct',
    value: 8,
    color: '#ef4444',
  },
  dense: {
    id: 'dense',
    name: 'Dense',
    nameTh: 'เนื้อแน่น',
    description: 'เพิ่มความทนทานอุปกรณ์ +25% ต่อระดับ',
    stat: 'durabilityPct',
    value: 25,
    color: '#a8a29e',
  },
  sturdy: {
    id: 'sturdy',
    name: 'Sturdy',
    nameTh: 'แข็งแกร่ง',
    description: 'เพิ่มพลังป้องกัน +10% ต่อระดับ',
    stat: 'defPct',
    value: 10,
    color: '#60a5fa',
  },
  light: {
    id: 'light',
    name: 'Lightweight',
    nameTh: 'น้ำหนักเบา',
    description: 'ลดการใช้พลังงาน -15% ต่อระดับ',
    stat: 'energySavePct',
    value: 15,
    color: '#34d399',
  },
  bountiful: {
    id: 'bountiful',
    name: 'Bountiful',
    nameTh: 'อุดมสมบูรณ์',
    description: 'เพิ่มโอกาสได้ทรัพยากรเพิ่ม +15% ต่อระดับ',
    stat: 'gatherYieldPct',
    value: 15,
    color: '#facc15',
  },
  swift: {
    id: 'swift',
    name: 'Swift',
    nameTh: 'คล่องแคล่ว',
    description: 'เพิ่มความเร็วเคลื่อนที่ +6% ต่อระดับ',
    stat: 'moveSpeedPct',
    value: 6,
    color: '#38bdf8',
  },
  savory: {
    id: 'savory',
    name: 'Savory',
    nameTh: 'รสเลิศ',
    description: 'เพิ่มผลฟื้นฟูเลือด/อาหาร +20% ต่อระดับ',
    stat: 'healBonusPct',
    value: 20,
    color: '#fb923c',
  },
};

export const TRAIT_LIST = Object.values(TRAITS);
