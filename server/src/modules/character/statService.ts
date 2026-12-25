import { freePoints, resetCost, STAT_LIST } from '../../configs/stats.js';
import { db, runInTransaction } from '../../db/database.js';
import { getCharacterState } from '../auth/authService.js';

/** Places points; adds holds how many go to each stat. */
export function allocateStats(characterId: string, adds: Record<string, unknown>) {
  const { level, stats } = getCharacterState(characterId);
  let total = 0;
  for (const { id, nameTh, cap } of STAT_LIST) {
    const add = Number(adds[id] ?? 0);
    if (!Number.isInteger(add) || add < 0) throw new Error('จำนวนแต้มไม่ถูกต้อง');
    if (stats[id] + add > cap) throw new Error(`${nameTh} อัปได้สูงสุด ${cap} แต้ม`);
    total += add;
  }
  if (total === 0) throw new Error('ยังไม่ได้เลือกแต้มที่จะอัป');
  if (total > freePoints(level, stats)) throw new Error('แต้มไม่พอ');

  for (const { id } of STAT_LIST) stats[id] += Number(adds[id] ?? 0);
  db.prepare('UPDATE characters SET stats_json = ? WHERE id = ?').run(JSON.stringify(stats), characterId);
  return { character: getCharacterState(characterId) };
}

/** Takes every point back, for Shells. */
export function resetStats(characterId: string) {
  return runInTransaction(() => {
    const { level, shells, stats } = getCharacterState(characterId);
    const cost = resetCost(level);
    if (STAT_LIST.every(({ id }) => stats[id] === 0)) throw new Error('ยังไม่มีแต้มให้ล้าง');
    if (shells < cost) throw new Error(`ต้องใช้ ${cost} Shells`);
    db.prepare("UPDATE characters SET stats_json = '{}', shells = shells - ? WHERE id = ?").run(cost, characterId);
    return { character: getCharacterState(characterId), cost };
  });
}
