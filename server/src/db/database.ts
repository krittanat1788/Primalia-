import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, '../../data');
fs.mkdirSync(dataDir, { recursive: true });

const dbPath = path.join(dataDir, 'wildveil.db');
export const db = new DatabaseSync(dbPath);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    amber INTEGER NOT NULL DEFAULT 100,
    vip_expire_at INTEGER,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS characters (
    id TEXT PRIMARY KEY,
    user_id TEXT UNIQUE NOT NULL,
    name TEXT UNIQUE NOT NULL,
    level INTEGER NOT NULL DEFAULT 1,
    exp INTEGER NOT NULL DEFAULT 0,
    shells INTEGER NOT NULL DEFAULT 150,
    bag_slots INTEGER NOT NULL DEFAULT 24,
    skin TEXT NOT NULL DEFAULT 'default',
    hp INTEGER NOT NULL DEFAULT 120,
    max_hp INTEGER NOT NULL DEFAULT 120,
    energy INTEGER NOT NULL DEFAULT 100,
    max_energy INTEGER NOT NULL DEFAULT 100,
    hunger INTEGER NOT NULL DEFAULT 100,
    max_hunger INTEGER NOT NULL DEFAULT 100,
    fatigue INTEGER NOT NULL DEFAULT 100,
    max_fatigue INTEGER NOT NULL DEFAULT 100,
    island_id TEXT NOT NULL DEFAULT 'meadow',
    x REAL NOT NULL DEFAULT 600,
    y REAL NOT NULL DEFAULT 500,
    skills_json TEXT NOT NULL,
    autofarm_json TEXT NOT NULL,
    stats_json TEXT NOT NULL DEFAULT '{}',
    abilities_json TEXT NOT NULL DEFAULT '{}',
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS inventory_items (
    uid TEXT PRIMARY KEY,
    character_id TEXT NOT NULL,
    item_id TEXT NOT NULL,
    quantity INTEGER NOT NULL DEFAULT 1,
    durability INTEGER,
    max_durability INTEGER,
    repair_count INTEGER NOT NULL DEFAULT 0,
    max_repair INTEGER NOT NULL DEFAULT 3,
    traits_json TEXT NOT NULL DEFAULT '[]',
    is_bound INTEGER NOT NULL DEFAULT 0,
    equipped_slot TEXT,
    FOREIGN KEY (character_id) REFERENCES characters(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS structures (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    island_id TEXT NOT NULL,
    type TEXT NOT NULL,
    name_th TEXT NOT NULL,
    x REAL NOT NULL,
    y REAL NOT NULL
  );

  CREATE TABLE IF NOT EXISTS market_listings (
    id TEXT PRIMARY KEY,
    seller_id TEXT NOT NULL,
    seller_name TEXT NOT NULL,
    item_json TEXT NOT NULL,
    price_shells INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS trade_offers (
    id TEXT PRIMARY KEY,
    from_char_id TEXT NOT NULL,
    from_name TEXT NOT NULL,
    to_char_id TEXT NOT NULL,
    to_name TEXT NOT NULL,
    item_uid TEXT NOT NULL,
    item_json TEXT NOT NULL,
    request_shells INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS purchases (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    package_id TEXT NOT NULL,
    amount_thb INTEGER NOT NULL DEFAULT 0,
    amount_amber INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS unlocked_skins (
    user_id TEXT NOT NULL,
    skin_id TEXT NOT NULL,
    PRIMARY KEY (user_id, skin_id)
  );

  CREATE TABLE IF NOT EXISTS claimed_quests (
    character_id TEXT NOT NULL,
    quest_id TEXT NOT NULL,
    claimed_at INTEGER NOT NULL,
    PRIMARY KEY (character_id, quest_id)
  );

  CREATE TABLE IF NOT EXISTS explored_maps (
    character_id TEXT NOT NULL,
    island_id TEXT NOT NULL,
    bits TEXT NOT NULL,
    PRIMARY KEY (character_id, island_id)
  );
`);

// Databases made before characters had stats or abilities
const characterColumns = db.prepare('PRAGMA table_info(characters)').all() as { name: string }[];
for (const column of ['stats_json', 'abilities_json']) {
  if (!characterColumns.some((c) => c.name === column)) db.exec(`ALTER TABLE characters ADD COLUMN ${column} TEXT NOT NULL DEFAULT '{}'`);
}

export function runInTransaction<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
