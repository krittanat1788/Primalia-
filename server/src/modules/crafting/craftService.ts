import { v4 as uuid } from 'uuid';
import { db, runInTransaction } from '../../db/database.js';
import { ITEMS } from '../../configs/items.js';
import { RECIPES } from '../../configs/recipes.js';
import { getCharacterState, getInventory } from '../auth/authService.js';
import type { InventoryItem, ItemTrait, SkillTree } from '../../../../shared/src/types.js';

export function addItemToInventory(
  characterId: string,
  itemId: string,
  quantity: number,
  traits: ItemTrait[] = [],
  isBound = false
): boolean {
  const def = ITEMS[itemId];
  if (!def || quantity <= 0) return false;

  const charRow = db.prepare('SELECT bag_slots FROM characters WHERE id = ?').get(characterId) as { bag_slots: number };
  const currentInv = getInventory(characterId);

  // Stackable items with no traits can merge into an existing stack
  if (def.maxStack > 1 && traits.length === 0) {
    const existing = currentInv.find(
      (i) => i.itemId === itemId && i.traits.length === 0 && i.isBound === isBound && i.quantity < def.maxStack
    );
    if (existing) {
      const canAdd = Math.min(quantity, def.maxStack - existing.quantity);
      db.prepare('UPDATE inventory_items SET quantity = quantity + ? WHERE uid = ?').run(canAdd, existing.uid);
      const remaining = quantity - canAdd;
      if (remaining > 0) {
        return addItemToInventory(characterId, itemId, remaining, traits, isBound);
      }
      return true;
    }
  }

  if (currentInv.length >= charRow.bag_slots) {
    return false; // Bag full
  }

  let maxDurability = def.maxDurability ?? null;
  if (maxDurability) {
    const denseTrait = traits.find((t) => t.traitId === 'dense');
    if (denseTrait) {
      maxDurability = Math.round(maxDurability * (1 + 0.25 * denseTrait.tier));
    }
  }

  db.prepare(`
    INSERT INTO inventory_items (uid, character_id, item_id, quantity, durability, max_durability, repair_count, max_repair, traits_json, is_bound, equipped_slot)
    VALUES (?, ?, ?, ?, ?, ?, 0, 3, ?, ?, NULL)
  `).run(uuid(), characterId, itemId, Math.min(quantity, def.maxStack), maxDurability, maxDurability, JSON.stringify(traits), isBound ? 1 : 0);

  return true;
}

/**
 * Hand over an item that already exists (market, trade, returns), keeping its wear and repair count.
 * `force` ignores the bag limit, for returning an owner's item that would otherwise be lost.
 */
export function transferItemToInventory(characterId: string, item: InventoryItem, force = false): boolean {
  const { bag_slots } = db.prepare('SELECT bag_slots FROM characters WHERE id = ?').get(characterId) as {
    bag_slots: number;
  };
  const isFull = getInventory(characterId).length >= bag_slots;

  // Plain stackables merge into existing stacks. A forced return into a full bag skips this,
  // because a partial merge followed by the insert below would duplicate items.
  if (item.maxDurability === undefined && item.traits.length === 0 && !(isFull && force)) {
    return addItemToInventory(characterId, item.itemId, item.quantity, [], false);
  }
  if (isFull && !force) return false;

  db.prepare(`
    INSERT INTO inventory_items (uid, character_id, item_id, quantity, durability, max_durability, repair_count, max_repair, traits_json, is_bound, equipped_slot)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL)
  `).run(
    uuid(),
    characterId,
    item.itemId,
    item.quantity,
    item.durability ?? null,
    item.maxDurability ?? null,
    item.repairCount,
    item.maxRepair,
    JSON.stringify(item.traits)
  );
  return true;
}

export function addSkillExp(characterId: string, tree: SkillTree, amount: number) {
  const row = db.prepare('SELECT skills_json FROM characters WHERE id = ?').get(characterId) as { skills_json: string };
  const skills = JSON.parse(row.skills_json);
  const s = skills[tree];
  s.exp += amount;
  let need = Math.floor(60 * Math.pow(s.level, 1.3));
  while (s.exp >= need) {
    s.exp -= need;
    s.level += 1;
    need = Math.floor(60 * Math.pow(s.level, 1.3));
  }
  db.prepare('UPDATE characters SET skills_json = ? WHERE id = ?').run(JSON.stringify(skills), characterId);
}

export function craftRecipe(characterId: string, recipeId: string) {
  const recipe = RECIPES.find((r) => r.id === recipeId);
  if (!recipe) throw new Error('ไม่พบสูตรคราฟต์นี้');

  const char = getCharacterState(characterId);
  if (char.skills.craft.level < recipe.requiredSkillLevel) {
    throw new Error(`ต้องมีเลเวลสาย Craft อย่างน้อย Lv.${recipe.requiredSkillLevel}`);
  }

  const resultDef = ITEMS[recipe.resultItemId];
  if (!resultDef) throw new Error('ข้อมูลไอเทมปลายทางไม่ถูกต้อง');

  return runInTransaction(() => {
    const inv = getInventory(characterId);
    const collectedTraits: ItemTrait[] = [];

    // Verify and consume ingredients
    for (const ing of recipe.ingredients) {
      let needed = ing.quantity;
      const matching = inv.filter((i) => i.itemId === ing.itemId && !i.equippedSlot);
      const totalAvail = matching.reduce((sum, i) => sum + i.quantity, 0);
      if (totalAvail < needed) {
        const ingName = ITEMS[ing.itemId]?.nameTh || ing.itemId;
        throw new Error(`วัตถุดิบไม่พอ: ต้องการ ${ingName} x${ing.quantity}`);
      }

      for (const stack of matching) {
        if (needed <= 0) break;
        if (stack.traits.length > 0) {
          collectedTraits.push(...stack.traits);
        }
        if (stack.quantity <= needed) {
          needed -= stack.quantity;
          db.prepare('DELETE FROM inventory_items WHERE uid = ?').run(stack.uid);
        } else {
          db.prepare('UPDATE inventory_items SET quantity = quantity - ? WHERE uid = ?').run(needed, stack.uid);
          needed = 0;
        }
      }
    }

    // Inherit up to 2 unique traits (highest tier) if recipe supports traits
    const inheritedTraits: ItemTrait[] = [];
    if (recipe.inheritsTraits && collectedTraits.length > 0) {
      const bestMap = new Map<string, number>();
      for (const t of collectedTraits) {
        bestMap.set(t.traitId, Math.max(bestMap.get(t.traitId) || 0, t.tier));
      }
      for (const [traitId, tier] of Array.from(bestMap.entries()).slice(0, 2)) {
        // Craft skill bonus: small chance to upgrade trait tier
        const upgradedTier = char.skills.craft.level >= 4 && Math.random() < 0.25 ? Math.min(3, tier + 1) : tier;
        inheritedTraits.push({ traitId, tier: upgradedTier });
      }
    }

    const added = addItemToInventory(characterId, recipe.resultItemId, recipe.resultQuantity, inheritedTraits, false);
    if (!added) {
      throw new Error('กระเป๋าเต็ม ไม่สามารถรับไอเทมที่คราฟต์ได้');
    }

    addSkillExp(characterId, 'craft', recipe.craftExp);

    return {
      craftedItem: resultDef.nameTh,
      traits: inheritedTraits,
      character: getCharacterState(characterId),
      inventory: getInventory(characterId),
    };
  });
}

export function equipItem(characterId: string, uid: string) {
  const inv = getInventory(characterId);
  const target = inv.find((i) => i.uid === uid);
  if (!target) throw new Error('ไม่พบไอเทมในกระเป๋า');

  const def = ITEMS[target.itemId];
  if (!def || !['weapon', 'tool', 'armor', 'light'].includes(def.category)) {
    throw new Error('ไอเทมนี้ไม่สามารถสวมใส่ได้');
  }

  const slot = def.category as 'weapon' | 'tool' | 'armor' | 'light';
  runInTransaction(() => {
    if (target.equippedSlot === slot) {
      db.prepare('UPDATE inventory_items SET equipped_slot = NULL WHERE uid = ?').run(uid);
    } else {
      db.prepare('UPDATE inventory_items SET equipped_slot = NULL WHERE character_id = ? AND equipped_slot = ?').run(
        characterId,
        slot
      );
      db.prepare('UPDATE inventory_items SET equipped_slot = ? WHERE uid = ?').run(slot, uid);
    }
  });

  return {
    character: getCharacterState(characterId),
    inventory: getInventory(characterId),
  };
}

export function useConsumableItem(characterId: string, uid: string) {
  const inv = getInventory(characterId);
  const target = inv.find((i) => i.uid === uid);
  if (!target) throw new Error('ไม่พบไอเทม');

  const def = ITEMS[target.itemId];
  if (!def || (def.category !== 'food' && def.category !== 'consumable')) {
    throw new Error('ไอเทมนี้ไม่สามารถกดใช้ได้');
  }

  const char = getCharacterState(characterId);
  const savoryBonus = target.traits.some((t) => t.traitId === 'savory') ? 1.25 : 1;
  const healHp = Math.round((def.baseStats?.healHp ?? 0) * savoryBonus);
  const restoreHunger = Math.round((def.baseStats?.restoreHunger ?? 0) * savoryBonus);
  const restoreEnergy = Math.round((def.baseStats?.restoreEnergy ?? 0) * savoryBonus);

  const newHp = Math.min(char.maxHp, char.hp + healHp);
  const newHunger = Math.min(char.maxHunger, char.hunger + restoreHunger);
  const newEnergy = Math.min(char.maxEnergy, char.energy + restoreEnergy);

  runInTransaction(() => {
    if (target.quantity <= 1) {
      db.prepare('DELETE FROM inventory_items WHERE uid = ?').run(uid);
    } else {
      db.prepare('UPDATE inventory_items SET quantity = quantity - 1 WHERE uid = ?').run(uid);
    }
    db.prepare('UPDATE characters SET hp = ?, hunger = ?, energy = ? WHERE id = ?').run(
      newHp,
      newHunger,
      newEnergy,
      characterId
    );
  });

  return {
    character: getCharacterState(characterId),
    inventory: getInventory(characterId),
  };
}

export function repairItem(characterId: string, uid: string) {
  const inv = getInventory(characterId);
  const target = inv.find((i) => i.uid === uid);
  if (!target || !target.maxDurability) throw new Error('ไอเทมนี้ไม่ต้องซ่อมแซม');
  if (target.repairCount >= target.maxRepair) {
    throw new Error('ไอเทมนี้ซ่อมครบจำนวนครั้งสูงสุดแล้ว (ต้องคราฟต์หรือซื้อใหม่)');
  }

  const char = getCharacterState(characterId);
  const cost = 25 + target.repairCount * 20;
  if (char.shells < cost) {
    throw new Error(`ต้องการ ${cost} Shells สำหรับค่าซ่อมแซม`);
  }

  runInTransaction(() => {
    db.prepare('UPDATE characters SET shells = shells - ? WHERE id = ?').run(cost, characterId);
    db.prepare(
      'UPDATE inventory_items SET durability = max_durability, repair_count = repair_count + 1 WHERE uid = ?'
    ).run(uid);
  });

  return {
    cost,
    character: getCharacterState(characterId),
    inventory: getInventory(characterId),
  };
}
