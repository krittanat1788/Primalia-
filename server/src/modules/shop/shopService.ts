import { v4 as uuid } from 'uuid';
import { db, runInTransaction } from '../../db/database.js';
import { SHOP_PACKAGES } from '../../configs/shop.js';
import { getCharacterState, getInventory } from '../auth/authService.js';
import { addItemToInventory } from '../crafting/craftService.js';

// There is no payment gateway yet, so real-money packages stay closed unless a developer opts in locally
const TEST_PURCHASES = process.env.ALLOW_TEST_PURCHASES === '1';

export function getShopState(userId: string) {
  const purchasedRows = db
    .prepare('SELECT DISTINCT package_id FROM purchases WHERE user_id = ?')
    .all(userId) as { package_id: string }[];
  const skinRows = db
    .prepare('SELECT skin_id FROM unlocked_skins WHERE user_id = ?')
    .all(userId) as { skin_id: string }[];

  return {
    packages: SHOP_PACKAGES,
    testPurchases: TEST_PURCHASES,
    purchasedOneTime: purchasedRows.map((r) => r.package_id),
    unlockedSkins: skinRows.map((r) => r.skin_id),
  };
}

export function purchasePackage(userId: string, characterId: string, packageId: string) {
  const pkg = SHOP_PACKAGES.find((p) => p.id === packageId);
  if (!pkg) throw new Error('ไม่พบแพคเกจนี้ในร้านค้า');
  if (pkg.priceThb && !TEST_PURCHASES) throw new Error('ระบบเติมเงินยังไม่เปิดให้บริการ');

  return runInTransaction(() => {
    if (pkg.oneTimeOnly) {
      const prev = db
        .prepare('SELECT id FROM purchases WHERE user_id = ? AND package_id = ?')
        .get(userId, packageId);
      if (prev) throw new Error('แพคเกจนี้ซื้อได้เพียงครั้งเดียวต่อบัญชี');
    }

    if (pkg.skinUnlock) {
      const ownedSkin = db
        .prepare('SELECT skin_id FROM unlocked_skins WHERE user_id = ? AND skin_id = ?')
        .get(userId, pkg.skinUnlock);
      if (ownedSkin) throw new Error('คุณมีสกินนี้แล้ว');
    }

    // Amber purchase check
    if (pkg.priceAmber && pkg.priceAmber > 0) {
      const user = db.prepare('SELECT amber FROM users WHERE id = ?').get(userId) as { amber: number };
      if (user.amber < pkg.priceAmber) {
        throw new Error(`เพชร Amber ไม่พอ (ต้องการ ${pkg.priceAmber} Amber)`);
      }
      db.prepare('UPDATE users SET amber = amber - ? WHERE id = ?').run(pkg.priceAmber, userId);
    }

    // Apply rewards
    if (pkg.amberGrant && pkg.amberGrant > 0) {
      db.prepare('UPDATE users SET amber = amber + ? WHERE id = ?').run(pkg.amberGrant, userId);
    }

    if (pkg.vipDays && pkg.vipDays > 0) {
      const user = db.prepare('SELECT vip_expire_at FROM users WHERE id = ?').get(userId) as {
        vip_expire_at: number | null;
      };
      const base = Math.max(Date.now(), user.vip_expire_at || 0);
      const nextExpire = base + pkg.vipDays * 24 * 60 * 60 * 1000;
      db.prepare('UPDATE users SET vip_expire_at = ? WHERE id = ?').run(nextExpire, userId);
      db.prepare('UPDATE characters SET fatigue = 160, max_fatigue = 160 WHERE id = ?').run(characterId);
    }

    if (pkg.bagSlotsAdd && pkg.bagSlotsAdd > 0) {
      db.prepare('UPDATE characters SET bag_slots = bag_slots + ? WHERE id = ?').run(pkg.bagSlotsAdd, characterId);
    }

    if (pkg.skinUnlock) {
      db.prepare('INSERT OR IGNORE INTO unlocked_skins (user_id, skin_id) VALUES (?, ?)').run(userId, pkg.skinUnlock);
      db.prepare('UPDATE characters SET skin = ? WHERE id = ?').run(pkg.skinUnlock, characterId);
    }

    if (pkg.items) {
      for (const item of pkg.items) {
        addItemToInventory(characterId, item.itemId, item.quantity, [], false);
      }
    }

    db.prepare(
      'INSERT INTO purchases (id, user_id, package_id, amount_thb, amount_amber, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(uuid(), userId, packageId, pkg.priceThb ?? 0, pkg.priceAmber ?? 0, Date.now());

    return {
      packageName: pkg.nameTh,
      character: getCharacterState(characterId),
      inventory: getInventory(characterId),
      shop: getShopState(userId),
    };
  });
}

export function equipSkin(userId: string, characterId: string, skinId: string) {
  const owned = db
    .prepare('SELECT skin_id FROM unlocked_skins WHERE user_id = ? AND skin_id = ?')
    .get(userId, skinId);
  if (!owned) throw new Error('คุณยังไม่ได้ปลดล็อกสกินนี้');

  db.prepare('UPDATE characters SET skin = ? WHERE id = ?').run(skinId, characterId);
  return { character: getCharacterState(characterId) };
}
