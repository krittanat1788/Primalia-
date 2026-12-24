import { ABILITIES, ABILITY_LIST, abilityResetCost, freeAbilityPoints } from '../../configs/abilities.js';
import { db, runInTransaction } from '../../db/database.js';
import { getCharacterState } from '../auth/authService.js';

/** Spends points; adds holds how many levels go to each ability. */
export function learnAbilities(characterId: string, adds: Record<string, unknown>) {
  const { level, abilities } = getCharacterState(characterId);
  const free = freeAbilityPoints(level, abilities);
  let total = 0;
  for (const { id, nameTh, levels } of ABILITY_LIST) {
    const add = Number(adds[id] ?? 0);
    if (!Number.isInteger(add) || add < 0) throw new Error('จำนวนแต้มไม่ถูกต้อง');
    abilities[id] += add;
    total += add;
    if (abilities[id] > levels.length) throw new Error(`${nameTh} อัปได้สูงสุด Lv.${levels.length}`);
  }
  if (total === 0) throw new Error('ยังไม่ได้เลือกสกิลที่จะอัป');
  if (total > free) throw new Error('แต้มสกิลไม่พอ');
  for (const { id, needs } of ABILITY_LIST) {
    if (needs && abilities[id] > 0 && abilities[needs.id] < needs.level) {
      throw new Error(`ต้องอัป ${ABILITIES[needs.id].nameTh} ถึง Lv.${needs.level} ก่อน`);
    }
  }

  db.prepare('UPDATE characters SET abilities_json = ? WHERE id = ?').run(JSON.stringify(abilities), characterId);
  return { character: getCharacterState(characterId) };
}

/** Takes every point back, for Shells. */
export function resetAbilities(characterId: string) {
  return runInTransaction(() => {
    const { level, shells, abilities } = getCharacterState(characterId);
    const cost = abilityResetCost(level);
    if (ABILITY_LIST.every(({ id }) => abilities[id] === 0)) throw new Error('ยังไม่มีสกิลให้ล้าง');
    if (shells < cost) throw new Error(`ต้องใช้ ${cost} Shells`);
    db.prepare("UPDATE characters SET abilities_json = '{}', shells = shells - ? WHERE id = ?").run(cost, characterId);
    return { character: getCharacterState(characterId), cost };
  });
}
