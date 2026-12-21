import { db, runInTransaction } from '../db/database.js';
import { getCharacterState, getInventory } from '../modules/auth/authService.js';
import { addItemToInventory } from '../modules/crafting/craftService.js';
import type { QuestProgress } from '../../../shared/src/types.js';

interface QuestDef {
  id: string;
  order: number;
  titleTh: string;
  descriptionTh: string;
  hintTh: string;
  rewardText: string;
  rewardShells: number;
  rewardAmber?: number;
  rewardItems?: { itemId: string; quantity: number }[];
  check: (characterId: string) => boolean;
}

const countItem = (characterId: string, itemId: string) =>
  getInventory(characterId)
    .filter((i) => i.itemId === itemId)
    .reduce((s, i) => s + i.quantity, 0);

export const QUESTS: QuestDef[] = [
  {
    id: 'q1_gather_starter',
    order: 1,
    titleTh: '1. เก็บทรัพยากรเอาชีวิตรอด',
    descriptionTh: 'ตัดไม้สน 3 ชิ้น และเก็บหินเหล็กไฟ 2 ชิ้น',
    hintTh: 'คลิกที่ต้นสน/หิน หรือกดปุ่ม AUTO ด้านล่าง',
    rewardText: '+80 Shells, สเต็กย่าง x3',
    rewardShells: 80,
    rewardItems: [{ itemId: 'roasted_meat', quantity: 3 }],
    check: (charId) => countItem(charId, 'wood') >= 3 && countItem(charId, 'stone') >= 2,
  },
  {
    id: 'q2_level_up',
    order: 2,
    titleTh: '2. ล่าสัตว์ป่า & อัปเลเวล',
    descriptionTh: 'ฟาร์มมอนสเตอร์จนตัวละครถึง Lv.2',
    hintTh: 'เปิด AUTO หรือคลิกตีหมูป่า/คอมปี้แร็พเตอร์',
    rewardText: '+120 Shells, หนังสัตว์เหนียว x4',
    rewardShells: 120,
    rewardItems: [{ itemId: 'leather', quantity: 4 }],
    check: (charId) => getCharacterState(charId).level >= 2,
  },
  {
    id: 'q3_first_craft',
    order: 3,
    titleTh: '3. คราฟต์ไอเทมชิ้นแรก',
    descriptionTh: 'เปิดเมนู "คราฟต์" และคราฟต์ไอเทมอะไรก็ได้ 1 ชิ้น',
    hintTh: 'กดปุ่ม "คราฟต์" ด้านล่างเพื่อสร้างอุปกรณ์หรือยา',
    rewardText: '+150 Shells, โต๊ะคราฟต์ช่าง x1',
    rewardShells: 150,
    rewardItems: [{ itemId: 'workbench_kit', quantity: 1 }],
    check: (charId) => {
      const c = getCharacterState(charId);
      return c.skills.craft.level > 1 || c.skills.craft.exp > 0;
    },
  },
  {
    id: 'q4_home_build',
    order: 4,
    titleTh: '4. สร้างฐานบนเกาะบ้าน',
    descriptionTh: 'ไป "เกาะบ้านส่วนตัว" แล้ววางสิ่งปลูกสร้างเพิ่ม 1 ชิ้น',
    hintTh: 'กดปุ่ม "เกาะ" → เกาะบ้าน → เปิดกระเป๋า → กดวางชุดก่อกองไฟ/โต๊ะคราฟต์',
    rewardText: '+200 Shells, 💎 50 Amber',
    rewardShells: 200,
    rewardAmber: 50,
    check: (charId) => {
      const row = db
        .prepare("SELECT COUNT(*) as cnt FROM structures WHERE owner_id = ? AND island_id = 'home'")
        .get(charId) as { cnt: number };
      return row.cnt >= 2; // starter campfire is 1
    },
  },
  {
    id: 'q5_market_trade',
    order: 5,
    titleTh: '5. ทดลองค้าขายในตลาดกลาง',
    descriptionTh: 'วางขายไอเทมในตลาดกลาง 1 รายการ',
    hintTh: 'เปิดกระเป๋า → เลือกวัตถุดิบ → ใส่ราคา Shells แล้วกด "ตั้งขาย"',
    rewardText: '+250 Shells, ยาสมุนไพร x5',
    rewardShells: 250,
    rewardItems: [{ itemId: 'healing_salve', quantity: 5 }],
    check: (charId) => {
      const row = db
        .prepare('SELECT COUNT(*) as cnt FROM market_listings WHERE seller_id = ?')
        .get(charId) as { cnt: number };
      return row.cnt >= 1;
    },
  },
  {
    id: 'q6_wildwood',
    order: 6,
    titleTh: '6. บุกเกาะป่าทึบแร็พเตอร์',
    descriptionTh: 'เดินทางไปยัง "เกาะป่าทึบแร็พเตอร์ (Lv.11–20)"',
    hintTh: 'เตรียมอาวุธ/ยาให้พร้อม แล้วกดปุ่ม "เกาะ" เพื่อวาร์ปไปป่าทึบ',
    rewardText: '+400 Shells, 💎 100 Amber',
    rewardShells: 400,
    rewardAmber: 100,
    check: (charId) => getCharacterState(charId).islandId === 'wildwood',
  },
];

export function getQuestProgress(characterId: string): QuestProgress[] {
  const claimedRows = db
    .prepare('SELECT quest_id FROM claimed_quests WHERE character_id = ?')
    .all(characterId) as { quest_id: string }[];
  const claimedSet = new Set(claimedRows.map((r) => r.quest_id));

  return QUESTS.map((q) => ({
    id: q.id,
    order: q.order,
    titleTh: q.titleTh,
    descriptionTh: q.descriptionTh,
    hintTh: q.hintTh,
    rewardText: q.rewardText,
    completed: claimedSet.has(q.id) || q.check(characterId),
    claimed: claimedSet.has(q.id),
  }));
}

export function claimQuestReward(userId: string, characterId: string, questId: string) {
  const q = QUESTS.find((x) => x.id === questId);
  if (!q) throw new Error('ไม่พบภารกิจนี้');

  return runInTransaction(() => {
    const already = db
      .prepare('SELECT quest_id FROM claimed_quests WHERE character_id = ? AND quest_id = ?')
      .get(characterId, questId);
    if (already) throw new Error('รับรางวัลภารกิจนี้ไปแล้ว');
    if (!q.check(characterId)) throw new Error('ยังทำเงื่อนไขภารกิจไม่ครบ');

    db.prepare('INSERT INTO claimed_quests (character_id, quest_id, claimed_at) VALUES (?, ?, ?)').run(
      characterId,
      questId,
      Date.now()
    );
    db.prepare('UPDATE characters SET shells = shells + ? WHERE id = ?').run(q.rewardShells, characterId);
    if (q.rewardAmber && q.rewardAmber > 0) {
      db.prepare('UPDATE users SET amber = amber + ? WHERE id = ?').run(q.rewardAmber, userId);
    }
    if (q.rewardItems) {
      for (const it of q.rewardItems) {
        addItemToInventory(characterId, it.itemId, it.quantity, [], false);
      }
    }

    return {
      questTitle: q.titleTh,
      character: getCharacterState(characterId),
      inventory: getInventory(characterId),
      quests: getQuestProgress(characterId),
    };
  });
}
