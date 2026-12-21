import type { IslandDef } from '../../../shared/src/types.js';

export const ISLANDS: Record<string, IslandDef> = {
  home: {
    id: 'home',
    name: 'Home Sanctuary',
    nameTh: 'เกาะบ้านส่วนตัว',
    type: 'home',
    biome: 'home',
    minLevel: 1,
    maxLevel: 99,
    width: 1400,
    height: 1000,
    description: 'พื้นที่ปลอดภัยสำหรับสร้างฐาน วางโต๊ะคราฟต์ ก่อกองไฟ และพักฟื้นพลังงาน',
  },
  meadow: {
    id: 'meadow',
    name: 'Meadow Isle',
    nameTh: 'เกาะทุ่งหญ้าดึกดำบรรพ์ (Lv.1–10)',
    type: 'wild',
    biome: 'meadow',
    minLevel: 1,
    maxLevel: 10,
    width: 1800,
    height: 1300,
    description: 'เกาะเริ่มต้นอุดมไปด้วยไม้สน หินเหล็กไฟ เบอร์รี่ และสัตว์ป่าขนาดเล็ก เหมาะสำหรับเปิด Auto-Farm',
  },
  wildwood: {
    id: 'wildwood',
    name: 'Wildwood Isle',
    nameTh: 'เกาะป่าทึบแร็พเตอร์ (Lv.11–20)',
    type: 'wild',
    biome: 'wildwood',
    minLevel: 11,
    maxLevel: 20,
    width: 2000,
    height: 1450,
    description: 'ป่าลึกอันตรายที่มีไม้เนื้อแข็ง แร่เหล็ก แร็พเตอร์ป่าทึบ และอสูรเงากลางคืน',
  },
};

export const ISLAND_LIST = Object.values(ISLANDS);
