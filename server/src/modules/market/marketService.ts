import { v4 as uuid } from 'uuid';
import { db, runInTransaction } from '../../db/database.js';
import { ITEMS } from '../../configs/items.js';
import { getCharacterState, getInventory } from '../auth/authService.js';
import { transferItemToInventory } from '../crafting/craftService.js';
import type { InventoryItem, MarketListing, P2PTradeOffer } from '../../../../shared/src/types.js';

export function listMarketItems(search?: string, category?: string): MarketListing[] {
  const rows = db
    .prepare("SELECT * FROM market_listings WHERE status = 'active' ORDER BY created_at DESC LIMIT 100")
    .all() as any[];

  return rows
    .map((r) => ({
      id: r.id,
      sellerId: r.seller_id,
      sellerName: r.seller_name,
      item: JSON.parse(r.item_json) as InventoryItem,
      priceShells: r.price_shells,
      createdAt: r.created_at,
    }))
    .filter((l) => {
      const def = ITEMS[l.item.itemId];
      if (!def) return false;
      if (category && category !== 'all' && def.category !== category) return false;
      if (search) {
        const q = search.toLowerCase();
        const matchName = def.name.toLowerCase().includes(q) || def.nameTh.toLowerCase().includes(q);
        const matchTrait = l.item.traits.some((t) => t.traitId.includes(q));
        return matchName || matchTrait;
      }
      return true;
    });
}

export function createMarketListing(characterId: string, uid: string, priceShells: number) {
  if (!Number.isInteger(priceShells) || priceShells < 5 || priceShells > 999999) {
    throw new Error('ราคาต้องอยู่ระหว่าง 5 – 999,999 Shells');
  }

  const char = getCharacterState(characterId);
  const inv = getInventory(characterId);
  const target = inv.find((i) => i.uid === uid);

  if (!target) throw new Error('ไม่พบไอเทมในกระเป๋า');
  if (target.isBound) throw new Error('ไอเทมผูกมัด (Bound) ไม่สามารถวางขายได้');
  if (target.equippedSlot) throw new Error('กรุณาถอดอุปกรณ์ก่อนวางขาย');

  const def = ITEMS[target.itemId];
  if (!def?.tradeable) throw new Error('ไอเทมนี้ไม่สามารถซื้อขายได้');

  const isVip = Boolean(char.vipExpireAt && char.vipExpireAt > Date.now());
  const maxListings = isVip ? 15 : 5;
  const currentListings = db
    .prepare("SELECT COUNT(*) as cnt FROM market_listings WHERE seller_id = ? AND status = 'active'")
    .get(characterId) as { cnt: number };

  if (currentListings.cnt >= maxListings) {
    throw new Error(`ตั้งขายได้สูงสุด ${maxListings} รายการพร้อมกัน`);
  }

  runInTransaction(() => {
    db.prepare('DELETE FROM inventory_items WHERE uid = ?').run(uid);
    db.prepare(`
      INSERT INTO market_listings (id, seller_id, seller_name, item_json, price_shells, status, created_at)
      VALUES (?, ?, ?, ?, ?, 'active', ?)
    `).run(uuid(), characterId, char.name, JSON.stringify(target), priceShells, Date.now());
  });

  return {
    character: getCharacterState(characterId),
    inventory: getInventory(characterId),
    listings: listMarketItems(),
  };
}

export function buyMarketListing(buyerId: string, listingId: string) {
  return runInTransaction(() => {
    const row = db
      .prepare("SELECT * FROM market_listings WHERE id = ? AND status = 'active'")
      .get(listingId) as any;
    if (!row) throw new Error('รายการนี้ถูกซื้อหรือยกเลิกไปแล้ว');
    if (row.seller_id === buyerId) throw new Error('ไม่สามารถซื้อของตัวเองได้ (ใช้ปุ่มยกเลิกแทน)');

    const buyer = getCharacterState(buyerId);
    if (buyer.shells < row.price_shells) {
      throw new Error('เงิน Shells ไม่เพียงพอ');
    }

    const item = JSON.parse(row.item_json) as InventoryItem;
    const added = transferItemToInventory(buyerId, item);
    if (!added) throw new Error('กระเป๋าเต็ม กรุณาเคลียร์ช่องก่อนซื้อ');

    // Calculate Market Tax (7% normal, 5% Monthly Pass)
    const sellerRow = db
      .prepare('SELECT u.vip_expire_at FROM characters c JOIN users u ON u.id = c.user_id WHERE c.id = ?')
      .get(row.seller_id) as { vip_expire_at: number | null } | undefined;

    const sellerIsVip = Boolean(sellerRow?.vip_expire_at && sellerRow.vip_expire_at > Date.now());
    const taxRate = sellerIsVip ? 0.05 : 0.07;
    const sellerReceives = Math.max(1, Math.floor(row.price_shells * (1 - taxRate)));

    db.prepare('UPDATE characters SET shells = shells - ? WHERE id = ?').run(row.price_shells, buyerId);
    db.prepare('UPDATE characters SET shells = shells + ? WHERE id = ?').run(sellerReceives, row.seller_id);
    db.prepare("UPDATE market_listings SET status = 'sold' WHERE id = ?").run(listingId);

    return {
      sellerId: row.seller_id,
      sellerReceives,
      taxRate,
      character: getCharacterState(buyerId),
      inventory: getInventory(buyerId),
      listings: listMarketItems(),
    };
  });
}

export function cancelMarketListing(characterId: string, listingId: string) {
  return runInTransaction(() => {
    const row = db
      .prepare("SELECT * FROM market_listings WHERE id = ? AND seller_id = ? AND status = 'active'")
      .get(listingId, characterId) as any;
    if (!row) throw new Error('ไม่พบรายการขายของคุณ');

    const item = JSON.parse(row.item_json) as InventoryItem;
    const added = transferItemToInventory(characterId, item);
    if (!added) throw new Error('กระเป๋าเต็ม ไม่สามารถรับของคืนได้');

    db.prepare("UPDATE market_listings SET status = 'cancelled' WHERE id = ?").run(listingId);

    return {
      character: getCharacterState(characterId),
      inventory: getInventory(characterId),
      listings: listMarketItems(),
    };
  });
}

// === P2P Direct Trade Offers ===
export function listTradeOffers(characterId: string): P2PTradeOffer[] {
  const rows = db
    .prepare(
      "SELECT * FROM trade_offers WHERE (from_char_id = ? OR to_char_id = ?) AND status = 'pending' ORDER BY created_at DESC"
    )
    .all(characterId, characterId) as any[];

  return rows.map((r) => ({
    id: r.id,
    fromCharId: r.from_char_id,
    fromName: r.from_name,
    toCharId: r.to_char_id,
    toName: r.to_name,
    itemUid: r.item_uid,
    itemSnapshot: JSON.parse(r.item_json),
    requestShells: r.request_shells,
    status: r.status,
    createdAt: r.created_at,
  }));
}

export function sendP2PTradeOffer(fromCharId: string, targetName: string, itemUid: string, requestShells: number) {
  if (!Number.isInteger(requestShells) || requestShells < 0) {
    throw new Error('จำนวน Shells ที่ขอแลกไม่ถูกต้อง');
  }

  const fromChar = getCharacterState(fromCharId);
  const toRow = db.prepare('SELECT id, name FROM characters WHERE name = ?').get(targetName.trim()) as
    | { id: string; name: string }
    | undefined;
  if (!toRow) throw new Error(`ไม่พบผู้เล่นชื่อ "${targetName}"`);
  if (toRow.id === fromCharId) throw new Error('ไม่สามารถส่งคำขอเทรดให้ตัวเองได้');

  const inv = getInventory(fromCharId);
  const item = inv.find((i) => i.uid === itemUid);
  if (!item) throw new Error('ไม่พบไอเทมในกระเป๋า');
  if (item.isBound || item.equippedSlot) throw new Error('ไอเทมนี้ไม่สามารถเทรดได้ (ผูกมัดหรือกำลังสวมใส่)');

  const offerId = uuid();
  runInTransaction(() => {
    db.prepare('DELETE FROM inventory_items WHERE uid = ?').run(itemUid);
    db.prepare(`
      INSERT INTO trade_offers (id, from_char_id, from_name, to_char_id, to_name, item_uid, item_json, request_shells, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
    `).run(offerId, fromCharId, fromChar.name, toRow.id, toRow.name, itemUid, JSON.stringify(item), requestShells, Date.now());
  });

  return {
    offerId,
    toCharId: toRow.id,
    character: getCharacterState(fromCharId),
    inventory: getInventory(fromCharId),
    offers: listTradeOffers(fromCharId),
  };
}

export function respondP2PTradeOffer(characterId: string, offerId: string, accept: boolean) {
  return runInTransaction(() => {
    const row = db
      .prepare("SELECT * FROM trade_offers WHERE id = ? AND status = 'pending'")
      .get(offerId) as any;
    if (!row) throw new Error('ไม่พบคำขอเทรดนี้แล้ว');

    const item = JSON.parse(row.item_json) as InventoryItem;

    if (!accept) {
      if (row.to_char_id !== characterId && row.from_char_id !== characterId) {
        throw new Error('ไม่มีสิทธิ์ยกเลิกคำขอนี้');
      }
      // The sender may be offline or full, so a declined item always goes back, even over the bag limit
      const senderCancels = row.from_char_id === characterId;
      if (!transferItemToInventory(row.from_char_id, item, !senderCancels)) {
        throw new Error('กระเป๋าเต็ม ไม่สามารถรับของคืนได้');
      }
      db.prepare("UPDATE trade_offers SET status = 'declined' WHERE id = ?").run(offerId);
      return {
        fromCharId: row.from_char_id,
        toCharId: row.to_char_id,
        accepted: false,
        character: getCharacterState(characterId),
        inventory: getInventory(characterId),
        offers: listTradeOffers(characterId),
      };
    }

    if (row.to_char_id !== characterId) throw new Error('มีเพียงผู้รับคำขอเท่านั้นที่กดยืนยันได้');
    const receiver = getCharacterState(characterId);
    if (receiver.shells < row.request_shells) {
      throw new Error('เงิน Shells ของคุณไม่พอสำหรับแลกเปลี่ยน');
    }

    const added = transferItemToInventory(characterId, item);
    if (!added) throw new Error('กระเป๋าของคุณเต็ม');

    if (row.request_shells > 0) {
      db.prepare('UPDATE characters SET shells = shells - ? WHERE id = ?').run(row.request_shells, characterId);
      db.prepare('UPDATE characters SET shells = shells + ? WHERE id = ?').run(row.request_shells, row.from_char_id);
    }
    db.prepare("UPDATE trade_offers SET status = 'accepted' WHERE id = ?").run(offerId);

    return {
      fromCharId: row.from_char_id,
      toCharId: row.to_char_id,
      accepted: true,
      character: getCharacterState(characterId),
      inventory: getInventory(characterId),
      offers: listTradeOffers(characterId),
    };
  });
}
