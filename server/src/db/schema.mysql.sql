-- Wildveil: Primal Isles (v1.0) — XAMPP MySQL / MariaDB Schema
-- Import this file into phpMyAdmin when switching from built-in SQLite to MySQL.

CREATE DATABASE IF NOT EXISTS wildveil_game CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE wildveil_game;

CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(36) PRIMARY KEY,
  username VARCHAR(50) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  amber INT NOT NULL DEFAULT 100,
  vip_expire_at BIGINT NULL,
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS characters (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) UNIQUE NOT NULL,
  name VARCHAR(50) UNIQUE NOT NULL,
  level INT NOT NULL DEFAULT 1,
  exp INT NOT NULL DEFAULT 0,
  shells INT NOT NULL DEFAULT 150,
  bag_slots INT NOT NULL DEFAULT 24,
  skin VARCHAR(32) NOT NULL DEFAULT 'default',
  hp INT NOT NULL DEFAULT 120,
  max_hp INT NOT NULL DEFAULT 120,
  energy INT NOT NULL DEFAULT 100,
  max_energy INT NOT NULL DEFAULT 100,
  hunger INT NOT NULL DEFAULT 100,
  max_hunger INT NOT NULL DEFAULT 100,
  fatigue INT NOT NULL DEFAULT 100,
  max_fatigue INT NOT NULL DEFAULT 100,
  island_id VARCHAR(32) NOT NULL DEFAULT 'meadow',
  x DOUBLE NOT NULL DEFAULT 600,
  y DOUBLE NOT NULL DEFAULT 500,
  skills_json JSON NOT NULL,
  autofarm_json JSON NOT NULL,
  stats_json JSON NOT NULL,
  abilities_json JSON NOT NULL,
  CONSTRAINT fk_char_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS inventory_items (
  uid VARCHAR(36) PRIMARY KEY,
  character_id VARCHAR(36) NOT NULL,
  item_id VARCHAR(50) NOT NULL,
  quantity INT NOT NULL DEFAULT 1,
  durability INT NULL,
  max_durability INT NULL,
  repair_count INT NOT NULL DEFAULT 0,
  max_repair INT NOT NULL DEFAULT 3,
  traits_json JSON NOT NULL,
  is_bound TINYINT(1) NOT NULL DEFAULT 0,
  equipped_slot VARCHAR(20) NULL,
  INDEX idx_inv_char (character_id),
  CONSTRAINT fk_inv_char FOREIGN KEY (character_id) REFERENCES characters(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS structures (
  id VARCHAR(36) PRIMARY KEY,
  owner_id VARCHAR(36) NOT NULL,
  island_id VARCHAR(32) NOT NULL,
  type VARCHAR(32) NOT NULL,
  name_th VARCHAR(80) NOT NULL,
  x DOUBLE NOT NULL,
  y DOUBLE NOT NULL
);

CREATE TABLE IF NOT EXISTS market_listings (
  id VARCHAR(36) PRIMARY KEY,
  seller_id VARCHAR(36) NOT NULL,
  seller_name VARCHAR(50) NOT NULL,
  item_json JSON NOT NULL,
  price_shells INT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active',
  created_at BIGINT NOT NULL,
  INDEX idx_market_status (status)
);

CREATE TABLE IF NOT EXISTS purchases (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  package_id VARCHAR(50) NOT NULL,
  amount_thb INT NOT NULL DEFAULT 0,
  amount_amber INT NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL
);

CREATE TABLE IF NOT EXISTS explored_maps (
  character_id VARCHAR(36) NOT NULL,
  island_id VARCHAR(32) NOT NULL,
  bits TEXT NOT NULL,
  PRIMARY KEY (character_id, island_id)
);
