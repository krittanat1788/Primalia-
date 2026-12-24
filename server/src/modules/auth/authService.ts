import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { v4 as uuid } from 'uuid';
import { db, runInTransaction } from '../../db/database.js';
import { ITEMS } from '../../configs/items.js';
import { abilityResetCost, freeAbilityPoints, NO_ABILITIES } from '../../configs/abilities.js';
import { STARTER_ITEMS, STARTER_PATHS, STARTER_SKINS } from '../../configs/starters.js';
import { bareStats, freePoints, NO_STATS, resetCost } from '../../configs/stats.js';
import type { AbilityLevels, CharacterSkills, AutoFarmConfig, CharacterState, CharacterStats, InventoryItem, StarterItem } from '../../../../shared/src/types.js';

const JWT_SECRET = process.env.JWT_SECRET || 'wildveil-dev-secret-change-in-prod';

export interface AuthPayload {
  userId: string;
  characterId: string;
  username: string;
}

export function signToken(payload: AuthPayload): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '7d' });
}

export function verifyToken(token: string): AuthPayload | null {
  try {
    return jwt.verify(token, JWT_SECRET) as AuthPayload;
  } catch {
    return null;
  }
}

export function expForNextLevel(level: number): number {
  return Math.floor(100 * Math.pow(level, 1.35));
}

interface NewCharacter {
  name?: string;
  skin: string;
  path: string;
}

export function registerUser(usernameRaw: string, password: string, choice: NewCharacter) {
  const username = usernameRaw.trim().toLowerCase();
  const characterName = (choice.name || usernameRaw).trim();

  if (username.length < 3 || username.length > 24) {
    throw new Error('ชื่อผู้ใช้ต้องยาว 3–24 ตัวอักษร');
  }
  if (password.length < 4) {
    throw new Error('รหัสผ่านต้องมีอย่างน้อย 4 ตัวอักษร');
  }
  if (characterName.length < 2 || characterName.length > 20) {
    throw new Error('ชื่อตัวละครต้องยาว 2–20 ตัวอักษร');
  }

  const skin = STARTER_SKINS.find((s) => s.id === choice.skin);
  const path = STARTER_PATHS.find((p) => p.id === choice.path);
  if (!skin) throw new Error('กรุณาเลือกรูปลักษณ์');
  if (!path) throw new Error('กรุณาเลือกสายเริ่มต้น');

  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
  if (existing) {
    throw new Error('ชื่อผู้ใช้นี้ถูกใช้ไปแล้ว');
  }

  const existingChar = db.prepare('SELECT id FROM characters WHERE name = ?').get(characterName);
  if (existingChar) {
    throw new Error('ชื่อตัวละครนี้ถูกใช้ไปแล้ว');
  }

  const userId = uuid();
  const characterId = uuid();
  const passwordHash = bcrypt.hashSync(password, 8);
  const now = Date.now();

  const defaultSkills: CharacterSkills = {
    gather: { level: 1, exp: 0 },
    combat: { level: 1, exp: 0 },
    craft: { level: 1, exp: 0 },
  };

  const defaultAuto: AutoFarmConfig = {
    enabled: false,
    mode: 'both',
    autoEatThreshold: 40,
    autoHealThreshold: 55,
  };

  runInTransaction(() => {
    db.prepare(
      'INSERT INTO users (id, username, password_hash, amber, vip_expire_at, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(userId, username, passwordHash, 150, null, now);

    db.prepare(`
      INSERT INTO characters (
        id, user_id, name, level, exp, shells, bag_slots, skin,
        hp, max_hp, energy, max_energy, hunger, max_hunger, fatigue, max_fatigue,
        island_id, x, y, skills_json, autofarm_json, stats_json, abilities_json
      ) VALUES (?, ?, ?, 1, 0, 200, 24, ?, 120, 120, 100, 100, 100, 100, 100, 100, 'meadow', 680, 520, ?, ?, ?, ?)
    `).run(
      characterId,
      userId,
      characterName,
      skin.id,
      JSON.stringify(defaultSkills),
      JSON.stringify(defaultAuto),
      JSON.stringify(path.stats),
      JSON.stringify(path.abilities)
    );

    db.prepare('INSERT INTO unlocked_skins (user_id, skin_id) VALUES (?, ?)').run(userId, skin.id);

    // Starter items (bound)
    const addStarter = ({ itemId, quantity, equip }: StarterItem) => {
      const def = ITEMS[itemId];
      if (!def) return;
      db.prepare(`
        INSERT INTO inventory_items (uid, character_id, item_id, quantity, durability, max_durability, repair_count, max_repair, traits_json, is_bound, equipped_slot)
        VALUES (?, ?, ?, ?, ?, ?, 0, 3, '[]', 1, ?)
      `).run(uuid(), characterId, itemId, quantity, def.maxDurability ?? null, def.maxDurability ?? null, equip ?? null);
    };

    for (const item of STARTER_ITEMS) {
      const extra = path.items.find((i) => i.itemId === item.itemId)?.quantity ?? 0; // one stack, not two
      addStarter({ ...item, quantity: item.quantity + extra });
    }
    path.items.filter((i) => !STARTER_ITEMS.some((s) => s.itemId === i.itemId)).forEach(addStarter);

    // Starter campfire on Home Island
    db.prepare(
      'INSERT INTO structures (id, owner_id, island_id, type, name_th, x, y) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(uuid(), characterId, 'home', 'campfire', 'กองไฟเกาะบ้าน', 700, 500);
  });

  const token = signToken({ userId, characterId, username });
  return {
    token,
    character: getCharacterState(characterId),
    inventory: getInventory(characterId),
  };
}

export function loginUser(usernameRaw: string, password: string) {
  const username = usernameRaw.trim().toLowerCase();
  const user = db
    .prepare('SELECT id, username, password_hash FROM users WHERE username = ?')
    .get(username) as { id: string; username: string; password_hash: string } | undefined;

  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    throw new Error('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
  }

  const charRow = db
    .prepare('SELECT id FROM characters WHERE user_id = ?')
    .get(user.id) as { id: string } | undefined;

  if (!charRow) {
    throw new Error('ไม่พบข้อมูลตัวละคร');
  }

  const token = signToken({ userId: user.id, characterId: charRow.id, username: user.username });
  return {
    token,
    character: getCharacterState(charRow.id),
    inventory: getInventory(charRow.id),
  };
}

export function getInventory(characterId: string): InventoryItem[] {
  const rows = db
    .prepare('SELECT * FROM inventory_items WHERE character_id = ? ORDER BY rowid ASC')
    .all(characterId) as any[];

  return rows.map((r) => ({
    uid: r.uid,
    itemId: r.item_id,
    quantity: r.quantity,
    durability: r.durability ?? undefined,
    maxDurability: r.max_durability ?? undefined,
    repairCount: r.repair_count,
    maxRepair: r.max_repair,
    traits: JSON.parse(r.traits_json || '[]'),
    isBound: Boolean(r.is_bound),
    equippedSlot: r.equipped_slot ?? null,
  }));
}

export function computeDerivedStats(level: number, stats: CharacterStats, inventory: InventoryItem[]) {
  const bare = bareStats(level, stats);
  let { atk, def, gatherPower } = bare;
  let energySavePct = 0;

  for (const item of inventory) {
    if (!item.equippedSlot) continue;
    if (item.durability !== undefined && item.durability <= 0) continue;
    const defItem = ITEMS[item.itemId];
    if (!defItem?.baseStats) continue;

    let itemAtk = defItem.baseStats.atk ?? 0;
    let itemDef = defItem.baseStats.def ?? 0;
    let itemGather = defItem.baseStats.gatherPower ?? 0;

    for (const tr of item.traits) {
      if (tr.traitId === 'light') energySavePct += 15 * tr.tier;
      if (tr.traitId === 'sharp') itemAtk = Math.round(itemAtk * (1 + 0.08 * tr.tier));
      if (tr.traitId === 'sturdy') itemDef = Math.round(itemDef * (1 + 0.1 * tr.tier));
      if (tr.traitId === 'bountiful') itemGather = Math.round(itemGather * (1 + 0.15 * tr.tier));
    }

    atk += itemAtk;
    def += itemDef;
    gatherPower += itemGather;
  }

  return { ...bare, atk, def, gatherPower, energySavePct: Math.min(60, energySavePct) };
}

export function getCharacterState(characterId: string): CharacterState {
  const row = db
    .prepare(`
      SELECT c.*, u.amber, u.vip_expire_at
      FROM characters c
      JOIN users u ON u.id = c.user_id
      WHERE c.id = ?
    `)
    .get(characterId) as any;

  if (!row) throw new Error('Character not found');

  const inventory = getInventory(characterId);
  const stats: CharacterStats = { ...NO_STATS, ...JSON.parse(row.stats_json) };
  const abilities: AbilityLevels = { ...NO_ABILITIES, ...JSON.parse(row.abilities_json) };
  const derived = computeDerivedStats(row.level, stats, inventory);
  const isVip = Boolean(row.vip_expire_at && row.vip_expire_at > Date.now());
  const maxFatigue = isVip ? 160 : 100;

  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    level: row.level,
    exp: row.exp,
    nextLevelExp: expForNextLevel(row.level),
    shells: row.shells,
    amber: row.amber,
    vipExpireAt: row.vip_expire_at ?? null,
    bagSlots: row.bag_slots,
    skin: row.skin,
    hp: Math.min(row.hp, derived.maxHp),
    energy: row.energy,
    maxEnergy: row.max_energy,
    hunger: row.hunger,
    maxHunger: row.max_hunger,
    fatigue: Math.min(row.fatigue, maxFatigue),
    maxFatigue,
    ...derived,
    stats,
    statPoints: freePoints(row.level, stats),
    statResetCost: resetCost(row.level),
    abilities,
    abilityPoints: freeAbilityPoints(row.level, abilities),
    abilityResetCost: abilityResetCost(row.level),
    islandId: row.island_id,
    x: row.x,
    y: row.y,
    skills: JSON.parse(row.skills_json),
    autoFarm: JSON.parse(row.autofarm_json),
  };
}
