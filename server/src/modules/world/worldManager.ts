import { Server as SocketIOServer } from 'socket.io';
import { v4 as uuid } from 'uuid';
import { db } from '../../db/database.js';
import { ISLANDS, clampToLand, randomLandPoint } from '../../configs/islands.js';
import { ITEMS } from '../../configs/items.js';
import { MOBS, type MobDef } from '../../configs/mobs.js';
import { computeDerivedStats, expForNextLevel, getCharacterState, getInventory } from '../auth/authService.js';
import { addItemToInventory, addSkillExp, useConsumableItem } from '../crafting/craftService.js';
import { Exploration } from './exploration.js';
import type {
  AutoFarmConfig,
  CharacterState,
  DayPhase,
  FloatingTextEvent,
  ItemTrait,
  MobState,
  OtherPlayerState,
  ResourceNodeState,
  StructureState,
  WorldActionEvent,
  WorldSnapshot,
  WorldUpdate,
} from '../../../../shared/src/types.js';

interface InternalResource extends ResourceNodeState {
  respawnAt: number;
  dropItemId: string;
  traitPool: string[];
  expReward: number;
}

interface InternalMob extends MobState {
  respawnAt: number;
  homeX: number;
  homeY: number;
  wanderX: number | null;
  wanderY: number | null;
  lastAttackAt: number;
}

interface IslandRuntime {
  roomKey: string;
  islandId: string;
  resources: Map<string, InternalResource>;
  resourcesChanged: boolean; // since the last broadcast
  mobs: Map<string, InternalMob>;
  structures: Map<string, StructureState>;
}

interface AttackOrder {
  targetType: 'resource' | 'mob';
  targetId: string;
  repeat: boolean;
}

interface OnlinePlayer {
  socketId: string;
  characterId: string;
  userId: string;
  roomKey: string;
  islandId: string;
  name: string;
  level: number;
  skin: string;
  x: number;
  y: number;
  targetX: number | null;
  targetY: number | null;
  attackOrder: AttackOrder | null; // the clicked target, until hit once or gone
  hp: number;
  maxHp: number;
  energy: number;
  maxEnergy: number;
  hunger: number;
  maxHunger: number;
  fatigue: number;
  maxFatigue: number;
  autoFarm: AutoFarmConfig;
  autoAnchor: { x: number; y: number }; // where Auto was started; centre of its roaming radius
  lastActionAt: number;
  torch: boolean; // one is equipped
  lastTorchTick: number;
  exploration: Exploration | null; // of the island they are on; loaded on the first tick there
  lastHungerTick: number;
  lastSaveAt: number;
}

const DAY_CYCLE_MS = 180_000; // 3 minutes per full Day/Dusk/Night cycle for engaging web play
const SIGHT_BY_DAY = 650; // about half a screen
const SIGHT_BY_FIRE = 230;

export class WorldManager {
  private io: SocketIOServer;
  private islands = new Map<string, IslandRuntime>();
  private players = new Map<string, OnlinePlayer>(); // characterId -> OnlinePlayer
  private socketToChar = new Map<string, string>();
  private startTime = Date.now();
  private tickHandle: NodeJS.Timeout | null = null;
  private tickCounter = 0;

  constructor(io: SocketIOServer) {
    this.io = io;
    this.initWildIsland('meadow');
    this.initWildIsland('wildwood');
    this.startLoop();
  }

  public getDayState(): { dayTime: number; dayPhase: DayPhase; dayCount: number } {
    const elapsed = Date.now() - this.startTime;
    const dayCount = Math.floor(elapsed / DAY_CYCLE_MS) + 1;
    const dayTime = (elapsed % DAY_CYCLE_MS) / DAY_CYCLE_MS;
    let dayPhase: DayPhase = 'day';
    if (dayTime >= 0.72) dayPhase = 'night';
    else if (dayTime >= 0.58) dayPhase = 'dusk';
    return { dayTime, dayPhase, dayCount };
  }

  private initWildIsland(islandId: string) {
    const runtime: IslandRuntime = {
      roomKey: islandId,
      islandId,
      resources: new Map(),
      resourcesChanged: false,
      mobs: new Map(),
      structures: new Map(),
    };

    // Keep trees and rocks from growing into each other
    const randPos = () => {
      let pos = randomLandPoint(islandId);
      for (let tries = 0; tries < 12; tries++) {
        const crowded = Array.from(runtime.resources.values()).some((r) => Math.hypot(r.x - pos.x, r.y - pos.y) < 90);
        if (!crowded) break;
        pos = randomLandPoint(islandId);
      }
      return pos;
    };

    if (islandId === 'meadow') {
      this.spawnResourceBatch(runtime, 'tree', 'ต้นสน', 'wood', ['dense', 'light'], 85, 45, 14, randPos);
      this.spawnResourceBatch(runtime, 'rock', 'หินเหล็กไฟ', 'stone', ['sharp', 'dense'], 60, 55, 16, randPos);
      this.spawnResourceBatch(runtime, 'berry_bush', 'พุ่มเบอร์รี่', 'berry', ['savory'], 60, 30, 10, randPos);
      this.spawnResourceBatch(runtime, 'fiber_plant', 'กอหญ้าเส้นใย', 'fiber', ['light', 'bountiful'], 60, 28, 10, randPos);
      this.spawnMobBatch(runtime, MOBS.dodo_boar, 40, randPos);
      this.spawnMobBatch(runtime, MOBS.compysaur, 28, randPos);

      // Community spawn campfire
      runtime.structures.set('meadow_camp', {
        id: 'meadow_camp',
        type: 'campfire',
        nameTh: 'กองไฟค่ายสำรวจ',
        x: 680,
        y: 520,
        ownerId: 'system',
      });
    } else if (islandId === 'wildwood') {
      this.spawnResourceBatch(runtime, 'hardwood', 'ไม้เนื้อแข็งโบราณ', 'hardwood', ['dense', 'sturdy'], 90, 85, 28, randPos);
      this.spawnResourceBatch(runtime, 'iron_ore', 'สายแร่เหล็ก', 'iron_ore', ['sharp', 'dense', 'sturdy'], 70, 95, 34, randPos);
      this.spawnResourceBatch(runtime, 'berry_bush', 'พุ่มเบอร์รี่', 'berry', ['savory'], 40, 30, 12, randPos);
      this.spawnResourceBatch(runtime, 'fiber_plant', 'เถาวัลย์เหนียว', 'fiber', ['light', 'bountiful'], 50, 35, 14, randPos);
      this.spawnMobBatch(runtime, MOBS.compysaur, 24, randPos);
      this.spawnMobBatch(runtime, MOBS.wildwood_raptor, 40, randPos);
      this.spawnMobBatch(runtime, MOBS.shadow_stalker, 18, randPos);

      runtime.structures.set('wildwood_camp', {
        id: 'wildwood_camp',
        type: 'campfire',
        nameTh: 'กองไฟค่ายป่าทึบ',
        x: 680,
        y: 520,
        ownerId: 'system',
      });
    }

    this.islands.set(runtime.roomKey, runtime);
  }

  private getOrCreateHomeIsland(characterId: string): IslandRuntime {
    const roomKey = `home:${characterId}`;
    let runtime = this.islands.get(roomKey);
    if (!runtime) {
      runtime = {
        roomKey,
        islandId: 'home',
        resources: new Map(),
        resourcesChanged: false,
        mobs: new Map(),
        structures: new Map(),
      };
      // Load saved structures from DB
      const rows = db
        .prepare("SELECT * FROM structures WHERE owner_id = ? AND island_id = 'home'")
        .all(characterId) as any[];
      for (const r of rows) {
        runtime.structures.set(r.id, {
          id: r.id,
          type: r.type,
          nameTh: r.name_th,
          x: r.x,
          y: r.y,
          ownerId: r.owner_id,
        });
      }
      // Small starter trees/berries on home island
      const spots = [
        { x: 280, y: 260 },
        { x: 380, y: 220 },
        { x: 1080, y: 280 },
        { x: 1120, y: 740 },
        { x: 300, y: 760 },
        // Further out, clear of anything built before the island grew
        { x: -260, y: 180 },
        { x: -420, y: 620 },
        { x: -120, y: 980 },
        { x: 420, y: 1180 },
        { x: 960, y: 1240 },
        { x: 1500, y: 1020 },
        { x: 1760, y: 560 },
        { x: 1560, y: 60 },
        { x: 1020, y: -240 },
        { x: 380, y: -200 },
      ];
      spots.forEach((p, idx) => {
        const id = `home_res_${idx}`;
        runtime!.resources.set(id, {
          id,
          type: idx % 2 === 0 ? 'tree' : 'berry_bush',
          nameTh: idx % 2 === 0 ? 'ต้นสนเกาะบ้าน' : 'พุ่มเบอร์รี่เกาะบ้าน',
          x: p.x,
          y: p.y,
          hp: 40,
          maxHp: 40,
          depleted: false,
          respawnAt: 0,
          dropItemId: idx % 2 === 0 ? 'wood' : 'berry',
          traitPool: idx % 2 === 0 ? ['dense'] : ['savory'],
          expReward: 10,
        });
      });
      this.islands.set(roomKey, runtime);
    }
    return runtime;
  }

  private spawnResourceBatch(
    runtime: IslandRuntime,
    type: ResourceNodeState['type'],
    nameTh: string,
    dropItemId: string,
    traitPool: string[],
    count: number,
    maxHp: number,
    expReward: number,
    randPos: () => { x: number; y: number }
  ) {
    for (let i = 0; i < count; i++) {
      const pos = randPos();
      const id = `${runtime.islandId}_${type}_${i}`;
      runtime.resources.set(id, {
        id,
        type,
        nameTh,
        x: Math.round(pos.x),
        y: Math.round(pos.y),
        hp: maxHp,
        maxHp,
        depleted: false,
        respawnAt: 0,
        dropItemId,
        traitPool,
        expReward,
      });
    }
  }

  private spawnMobBatch(runtime: IslandRuntime, def: MobDef, count: number, randPos: () => { x: number; y: number }) {
    for (let i = 0; i < count; i++) {
      const pos = randPos();
      const id = `${runtime.islandId}_${def.id}_${i}`;
      runtime.mobs.set(id, {
        id,
        defId: def.id,
        nameTh: def.nameTh,
        x: Math.round(pos.x),
        y: Math.round(pos.y),
        homeX: Math.round(pos.x),
        homeY: Math.round(pos.y),
        wanderX: null,
        wanderY: null,
        hp: def.maxHp,
        maxHp: def.maxHp,
        level: def.level,
        isNightMob: def.isNightOnly,
        dead: false,
        respawnAt: 0,
        lastAttackAt: 0,
        targetPlayerId: null,
      });
    }
  }

  public joinPlayer(socketId: string, characterId: string): WorldSnapshot {
    const char = getCharacterState(characterId);
    const runtime = char.islandId === 'home' ? this.getOrCreateHomeIsland(characterId) : this.islands.get(char.islandId) || this.islands.get('meadow')!;

    const player: OnlinePlayer = {
      socketId,
      characterId,
      userId: char.userId,
      roomKey: runtime.roomKey,
      islandId: runtime.islandId,
      name: char.name,
      level: char.level,
      skin: char.skin,
      x: char.x,
      y: char.y,
      targetX: null,
      targetY: null,
      attackOrder: null,
      hp: char.hp,
      maxHp: char.maxHp,
      energy: char.energy,
      maxEnergy: char.maxEnergy,
      hunger: char.hunger,
      maxHunger: char.maxHunger,
      fatigue: char.fatigue,
      maxFatigue: char.maxFatigue,
      autoFarm: char.autoFarm,
      autoAnchor: { x: char.x, y: char.y },
      lastActionAt: 0,
      torch: this.getEquippedTorch(characterId) !== undefined,
      lastTorchTick: Date.now(),
      exploration: null,
      lastHungerTick: Date.now(),
      lastSaveAt: Date.now(),
    };

    this.players.set(characterId, player);
    this.socketToChar.set(socketId, characterId);
    return this.buildSnapshot(runtime);
  }

  public leavePlayer(socketId: string) {
    const charId = this.socketToChar.get(socketId);
    if (!charId) return;
    const p = this.players.get(charId);
    // A newer connection may already own this character
    if (p && p.socketId === socketId) {
      this.persistPlayer(p);
      this.players.delete(charId);
    }
    this.socketToChar.delete(socketId);
  }

  public getRoomKeyForPlayer(characterId: string): string | null {
    return this.players.get(characterId)?.roomKey ?? null;
  }

  public getSocketIdForPlayer(characterId: string): string | null {
    return this.players.get(characterId)?.socketId ?? null;
  }

  public syncCharacterFromDb(characterId: string) {
    const p = this.players.get(characterId);
    if (!p) return;
    const fresh = getCharacterState(characterId);
    p.level = fresh.level;
    p.skin = fresh.skin;
    p.hp = fresh.hp;
    p.maxHp = fresh.maxHp;
    p.energy = fresh.energy;
    p.maxEnergy = fresh.maxEnergy;
    p.hunger = fresh.hunger;
    p.maxHunger = fresh.maxHunger;
    p.fatigue = fresh.fatigue;
    p.maxFatigue = fresh.maxFatigue;
    p.autoFarm = fresh.autoFarm;
    p.torch = this.getEquippedTorch(characterId) !== undefined;
  }

  public setMoveTarget(characterId: string, x: number, y: number) {
    const p = this.players.get(characterId);
    if (!p || !Number.isFinite(x) || !Number.isFinite(y)) return;
    const land = clampToLand(p.islandId, x, y);
    p.attackOrder = null;
    p.targetX = land.x;
    p.targetY = land.y;
  }

  public updateAutoFarm(characterId: string, config: AutoFarmConfig): CharacterState {
    const p = this.players.get(characterId);
    if (p) {
      if (config.enabled && !p.autoFarm.enabled) {
        p.autoAnchor = { x: p.x, y: p.y };
        p.attackOrder = null;
      }
      p.autoFarm = config;
    }
    db.prepare('UPDATE characters SET autofarm_json = ? WHERE id = ?').run(JSON.stringify(config), characterId);
    return getCharacterState(characterId);
  }

  public travelToIsland(characterId: string, targetIslandId: string): { roomKey: string; snapshot: WorldSnapshot; character: CharacterState } {
    const def = Object.hasOwn(ISLANDS, targetIslandId) ? ISLANDS[targetIslandId] : undefined;
    if (!def) throw new Error('ไม่พบเกาะปลายทาง');

    const p = this.players.get(characterId);
    const runtime = targetIslandId === 'home' ? this.getOrCreateHomeIsland(characterId) : this.islands.get(targetIslandId)!;

    const spawnX = targetIslandId === 'home' ? 700 : 680;
    const spawnY = targetIslandId === 'home' ? 540 : 560;

    if (p) {
      p.roomKey = runtime.roomKey;
      p.islandId = targetIslandId;
      p.x = spawnX;
      p.y = spawnY;
      p.autoAnchor = { x: spawnX, y: spawnY };
      p.targetX = null;
      p.targetY = null;
      p.attackOrder = null;
      if (targetIslandId === 'home') {
        p.autoFarm.enabled = false;
      }
      this.persistPlayer(p);
    } else {
      db.prepare('UPDATE characters SET island_id = ?, x = ?, y = ? WHERE id = ?').run(
        targetIslandId,
        spawnX,
        spawnY,
        characterId
      );
    }

    return {
      roomKey: runtime.roomKey,
      snapshot: this.buildSnapshot(runtime),
      character: getCharacterState(characterId),
    };
  }

  public placeStructure(characterId: string, itemUid: string, x: number, y: number) {
    const p = this.players.get(characterId);
    if (!p || p.islandId !== 'home') {
      throw new Error('สามารถวางสิ่งปลูกสร้างได้เฉพาะบนเกาะบ้าน (Home Island) เท่านั้น');
    }

    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('ตำแหน่งที่วางไม่ถูกต้อง');
    const land = clampToLand('home', x, y);
    if (land.x !== x || land.y !== y) throw new Error('วางในน้ำไม่ได้ กรุณาเลือกจุดบนพื้นดิน');

    const inv = getInventory(characterId);
    const item = inv.find((i) => i.uid === itemUid);
    if (!item) throw new Error('ไม่พบชุดสิ่งปลูกสร้างในกระเป๋า');
    const def = ITEMS[item.itemId];
    if (!def || def.category !== 'structure' || !def.structureType) {
      throw new Error('ไอเทมนี้ไม่ใช่สิ่งปลูกสร้าง');
    }

    const runtime = this.getOrCreateHomeIsland(characterId);
    const id = uuid();
    const struct: StructureState = {
      id,
      type: def.structureType as StructureState['type'],
      nameTh: def.nameTh,
      x: Math.round(x),
      y: Math.round(y),
      ownerId: characterId,
    };

    if (item.quantity <= 1) {
      db.prepare('DELETE FROM inventory_items WHERE uid = ?').run(itemUid);
    } else {
      db.prepare('UPDATE inventory_items SET quantity = quantity - 1 WHERE uid = ?').run(itemUid);
    }

    db.prepare('INSERT INTO structures (id, owner_id, island_id, type, name_th, x, y) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      struct.id,
      characterId,
      'home',
      struct.type,
      struct.nameTh,
      struct.x,
      struct.y
    );

    runtime.structures.set(struct.id, struct);
    this.emitFloatingText(p.socketId, struct.x, struct.y - 30, `สร้าง ${struct.nameTh} สำเร็จ!`, '#facc15');

    return {
      character: getCharacterState(characterId),
      inventory: getInventory(characterId),
      snapshot: this.buildSnapshot(runtime),
    };
  }

  /** A click on a mob or resource: walk into range, then hit once, or keep hitting until it is gone. */
  public interactTarget(characterId: string, targetType: 'resource' | 'mob', targetId: string, repeat: boolean) {
    const p = this.players.get(characterId);
    if (!p) return;
    // Auto-Farm already keeps hitting by itself, so a click during it is only ever one hit
    p.attackOrder = { targetType, targetId, repeat: repeat && !p.autoFarm.enabled };
  }

  private runAttackOrder(p: OnlinePlayer, order: AttackOrder, runtime: IslandRuntime, dayPhase: DayPhase, now: number) {
    const mob = order.targetType === 'mob' ? runtime.mobs.get(order.targetId) : undefined;
    const node = order.targetType === 'resource' ? runtime.resources.get(order.targetId) : undefined;
    const target = mob ?? node;
    const gone = mob ? mob.dead || (mob.isNightMob && dayPhase !== 'night') : !node || node.depleted;
    if (!target || gone) {
      p.attackOrder = null;
      p.targetX = null;
      p.targetY = null;
      return;
    }

    if (Math.hypot(target.x - p.x, target.y - p.y) > (mob ? 115 : 110)) {
      p.targetX = target.x;
      p.targetY = target.y;
      return;
    }

    p.targetX = null;
    p.targetY = null;
    // Clicking fast stays quicker than letting one click repeat
    if (now - p.lastActionAt < (order.repeat ? 700 : 450)) return;
    if (!order.repeat) p.attackOrder = null;
    if (mob) this.hitMob(p, mob, false);
    else if (node) this.hitResource(p, node, false);
  }

  private hitResource(p: OnlinePlayer, node: InternalResource, isAuto: boolean) {
    const now = Date.now();
    p.lastActionAt = now;

    const inv = getInventory(p.characterId);
    const { gatherPower } = computeDerivedStats(p.level, inv);
    const dmg = Math.max(8, gatherPower + Math.floor(Math.random() * 6));
    node.hp -= dmg;
    const runtime = this.islands.get(p.roomKey);
    if (runtime) runtime.resourcesChanged = true;

    this.degradeEquipment(p.characterId, 'tool');
    this.emitAction(p.roomKey, {
      actorType: 'player',
      actorId: p.characterId,
      targetType: 'resource',
      targetId: node.id,
      targetX: node.x,
      targetY: node.y,
      kind: 'gather',
    });
    this.emitFloatingText(p.socketId, node.x, node.y - 28, `-${dmg}`, '#e2e8f0');

    if (node.hp <= 0) {
      node.depleted = true;
      node.hp = 0;
      node.respawnAt = now + 22_000;

      // Roll trait chance
      const traits: ItemTrait[] = [];
      const traitChance = isAuto ? 0.22 : 0.42;
      if (node.traitPool.length > 0 && Math.random() < traitChance) {
        const traitId = node.traitPool[Math.floor(Math.random() * node.traitPool.length)];
        const tier = p.islandId === 'wildwood' && Math.random() < 0.35 ? 2 : 1;
        traits.push({ traitId, tier });
      }

      const qty = Math.random() < 0.35 ? 2 : 1;
      const added = addItemToInventory(p.characterId, node.dropItemId, qty, traits, false);
      const itemName = ITEMS[node.dropItemId]?.nameTh || node.dropItemId;

      if (added) {
        const traitSuffix = traits.length > 0 ? ' ★' : '';
        this.emitFloatingText(p.socketId, node.x, node.y - 46, `+${qty} ${itemName}${traitSuffix}`, '#86efac');
      } else {
        this.emitFloatingText(p.socketId, p.x, p.y - 50, 'กระเป๋าเต็ม!', '#f87171');
        if (isAuto) this.stopAutoIfBagFull(p);
      }

      addSkillExp(p.characterId, 'gather', node.expReward);
      this.grantPlayerExpAndShells(p, Math.round(node.expReward * 0.7), 2);
      if (isAuto) {
        p.fatigue = Math.max(0, p.fatigue - 1);
      }
      this.pushPlayerUpdate(p);
    }
  }

  private hitMob(p: OnlinePlayer, mob: InternalMob, isAuto: boolean) {
    const now = Date.now();
    p.lastActionAt = now;

    const inv = getInventory(p.characterId);
    const { atk, def } = computeDerivedStats(p.level, inv);
    const crit = Math.random() < 0.18;
    const dmg = Math.max(5, Math.round((atk + Math.floor(Math.random() * 6)) * (crit ? 1.5 : 1)));
    mob.hp -= dmg;
    mob.targetPlayerId = p.characterId;

    this.degradeEquipment(p.characterId, 'weapon');
    this.emitAction(p.roomKey, {
      actorType: 'player',
      actorId: p.characterId,
      targetType: 'mob',
      targetId: mob.id,
      targetX: mob.x,
      targetY: mob.y,
      kind: 'attack',
    });
    this.emitFloatingText(p.socketId, mob.x, mob.y - 34, crit ? `CRIT -${dmg}!` : `-${dmg}`, crit ? '#fbbf24' : '#fca5a5');

    if (mob.hp <= 0) {
      mob.dead = true;
      mob.hp = 0;
      mob.targetPlayerId = null;
      mob.respawnAt = now + 26_000;

      const mobDef = MOBS[mob.defId];
      if (mobDef) {
        const shells = mobDef.shellsMin + Math.floor(Math.random() * (mobDef.shellsMax - mobDef.shellsMin + 1));
        const expBonus = isAuto ? mobDef.expReward : Math.round(mobDef.expReward * 1.2);
        this.grantPlayerExpAndShells(p, expBonus, shells);
        addSkillExp(p.characterId, 'combat', mobDef.expReward);

        let bagFull = false;
        for (const drop of mobDef.drops) {
          if (Math.random() <= drop.chance) {
            const qty = drop.minQty + Math.floor(Math.random() * (drop.maxQty - drop.minQty + 1));
            const traits: ItemTrait[] = [];
            if (drop.traitPool && drop.traitPool.length > 0 && Math.random() < (isAuto ? 0.25 : 0.45)) {
              const traitId = drop.traitPool[Math.floor(Math.random() * drop.traitPool.length)];
              traits.push({ traitId, tier: mobDef.level >= 12 ? 2 : 1 });
            }
            if (!addItemToInventory(p.characterId, drop.itemId, qty, traits, false)) bagFull = true;
          }
        }
        if (bagFull) {
          this.emitFloatingText(p.socketId, p.x, p.y - 50, 'กระเป๋าเต็ม!', '#f87171');
          if (isAuto) this.stopAutoIfBagFull(p);
        }

        this.emitFloatingText(p.socketId, mob.x, mob.y - 54, `+${expBonus} EXP  +${shells} Shells`, '#fde047');
        if (isAuto) {
          p.fatigue = Math.max(0, p.fatigue - 2);
        }
      }
      this.pushPlayerUpdate(p);
    } else if (now - mob.lastAttackAt >= 1200) {
      // Mob counterattack
      mob.lastAttackAt = now;
      const mobDef = MOBS[mob.defId];
      const rawDmg = mobDef ? mobDef.atk : 8;
      const taken = Math.max(2, rawDmg - Math.floor(def * 0.7));
      p.hp = Math.max(0, p.hp - taken);
      this.degradeEquipment(p.characterId, 'armor');
      this.emitAction(p.roomKey, {
        actorType: 'mob',
        actorId: mob.id,
        targetType: 'player',
        targetId: p.characterId,
        targetX: p.x,
        targetY: p.y,
        kind: 'attack',
      });
      this.emitFloatingText(p.socketId, p.x, p.y - 44, `-${taken}`, '#ef4444');

      if (p.hp <= 0) {
        // Knocked out -> respawn at camp with 60% HP
        p.hp = Math.round(p.maxHp * 0.6);
        p.x = 680;
        p.y = 520;
        p.targetX = null;
        p.targetY = null;
        p.attackOrder = null;
        p.autoFarm.enabled = false;
        this.emitFloatingText(p.socketId, p.x, p.y - 55, 'หมดสติ! ถูกส่งกลับค่าย', '#f87171');
      }
      this.pushPlayerUpdate(p);
    }
  }

  private stopAutoIfBagFull(p: OnlinePlayer) {
    if (!p.autoFarm.stopWhenBagFull) return;
    p.autoFarm.enabled = false;
    p.targetX = null;
    p.targetY = null;
    this.emitFloatingText(p.socketId, p.x, p.y - 70, 'หยุด Auto-Farm', '#fb923c');
  }

  private degradeEquipment(characterId: string, slot: 'weapon' | 'tool' | 'armor') {
    if (Math.random() > 0.35) return; // gentle durability loss
    db.prepare(
      'UPDATE inventory_items SET durability = MAX(0, durability - 1) WHERE character_id = ? AND equipped_slot = ? AND durability IS NOT NULL'
    ).run(characterId, slot);
  }

  /** Opens the map round the player: as far as they can see by day, only as far as firelight by night. */
  private explore(p: OnlinePlayer, runtime: IslandRuntime, dayPhase: DayPhase) {
    const arrived = p.exploration?.islandId !== p.islandId;
    const map = arrived ? new Exploration(p.characterId, p.islandId) : p.exploration!;
    p.exploration = map;

    let sight = SIGHT_BY_DAY;
    if (dayPhase === 'night') {
      const byFire = Array.from(runtime.structures.values()).some(
        (s) => (s.type === 'campfire' || s.type === 'torch_post') && Math.hypot(s.x - p.x, s.y - p.y) < SIGHT_BY_FIRE
      );
      sight = p.torch || byFire ? SIGHT_BY_FIRE : 0;
    }
    const opened = sight > 0 && map.reveal(p.x, p.y, sight);
    if (opened) map.save();
    if (opened || arrived) this.io.to(p.socketId).emit('world:explored', map.toEvent());
  }

  private getEquippedTorch(characterId: string): { uid: string; durability: number } | undefined {
    return db
      .prepare("SELECT uid, durability FROM inventory_items WHERE character_id = ? AND equipped_slot = 'light'")
      .get(characterId) as { uid: string; durability: number } | undefined;
  }

  /** A torch loses one durability per second of night, and is gone when it reaches zero. */
  private burnTorch(p: OnlinePlayer) {
    const torch = this.getEquippedTorch(p.characterId);
    if (!torch) {
      p.torch = false;
      return;
    }
    const left = torch.durability - 1;
    if (left <= 0) {
      db.prepare('DELETE FROM inventory_items WHERE uid = ?').run(torch.uid);
      p.torch = false;
      this.emitFloatingText(p.socketId, p.x, p.y - 60, 'คบเพลิงไหม้หมดแล้ว!', '#f87171');
    } else {
      db.prepare('UPDATE inventory_items SET durability = ? WHERE uid = ?').run(left, torch.uid);
      if (left === 15) this.emitFloatingText(p.socketId, p.x, p.y - 60, 'คบเพลิงใกล้หมด!', '#fb923c');
    }
    // The bar in the bag and hotbar does not need every second
    if (left <= 0 || left % 5 === 0) this.pushPlayerUpdate(p);
  }

  private grantPlayerExpAndShells(p: OnlinePlayer, expGain: number, shellsGain: number) {
    const row = db.prepare('SELECT level, exp, max_hp FROM characters WHERE id = ?').get(p.characterId) as {
      level: number;
      exp: number;
      max_hp: number;
    };
    let level = row.level;
    let exp = row.exp + expGain;
    let maxHp = row.max_hp;
    let leveledUp = false;

    while (exp >= expForNextLevel(level)) {
      exp -= expForNextLevel(level);
      level += 1;
      maxHp += 15;
      leveledUp = true;
    }

    p.level = level;
    p.maxHp = maxHp;
    if (leveledUp) {
      p.hp = maxHp;
      this.emitFloatingText(p.socketId, p.x, p.y - 64, `LEVEL UP! Lv.${level}`, '#fbbf24');
    }

    db.prepare('UPDATE characters SET level = ?, exp = ?, max_hp = ?, hp = ?, shells = shells + ? WHERE id = ?').run(
      level,
      exp,
      maxHp,
      p.hp,
      shellsGain,
      p.characterId
    );
  }

  private persistPlayer(p: OnlinePlayer) {
    db.prepare(
      'UPDATE characters SET island_id = ?, x = ?, y = ?, hp = ?, energy = ?, hunger = ?, fatigue = ?, autofarm_json = ? WHERE id = ?'
    ).run(p.islandId, p.x, p.y, p.hp, p.energy, p.hunger, p.fatigue, JSON.stringify(p.autoFarm), p.characterId);
  }

  private pushPlayerUpdate(p: OnlinePlayer) {
    this.persistPlayer(p);
    this.io.to(p.socketId).emit('player:update', {
      character: getCharacterState(p.characterId),
      inventory: getInventory(p.characterId),
    });
  }

  private emitFloatingText(socketId: string, x: number, y: number, text: string, color: string) {
    const ev: FloatingTextEvent = { x, y, text, color };
    this.io.to(socketId).emit('world:floatingText', ev);
  }

  private emitAction(roomKey: string, action: WorldActionEvent) {
    this.io.to(roomKey).emit('world:action', action);
  }

  private buildSnapshot(runtime: IslandRuntime): WorldSnapshot {
    const { dayTime, dayPhase, dayCount } = this.getDayState();
    const players: OtherPlayerState[] = [];
    for (const p of this.players.values()) {
      if (p.roomKey === runtime.roomKey) {
        players.push({
          id: p.characterId,
          name: p.name,
          level: p.level,
          x: Math.round(p.x),
          y: Math.round(p.y),
          hp: p.hp,
          maxHp: p.maxHp,
          skin: p.skin,
          torch: p.torch,
          autoFarming: p.autoFarm.enabled,
        });
      }
    }

    const mobs: MobState[] = [];
    for (const m of runtime.mobs.values()) {
      if (m.isNightMob && dayPhase !== 'night') continue;
      mobs.push({
        id: m.id,
        defId: m.defId,
        nameTh: m.nameTh,
        x: Math.round(m.x),
        y: Math.round(m.y),
        hp: m.hp,
        maxHp: m.maxHp,
        level: m.level,
        isNightMob: m.isNightMob,
        dead: m.dead,
        targetPlayerId: m.targetPlayerId,
      });
    }

    const resources: ResourceNodeState[] = Array.from(runtime.resources.values()).map((r) => ({
      id: r.id,
      type: r.type,
      nameTh: r.nameTh,
      x: r.x,
      y: r.y,
      hp: r.hp,
      maxHp: r.maxHp,
      depleted: r.depleted,
    }));

    return {
      island: ISLANDS[runtime.islandId],
      dayTime,
      dayPhase,
      dayCount,
      players,
      resources,
      mobs,
      structures: Array.from(runtime.structures.values()),
    };
  }

  private startLoop() {
    this.tickHandle = setInterval(() => this.tick(), 50);
  }

  private tick() {
    const now = Date.now();
    this.tickCounter++;
    const { dayPhase } = this.getDayState();

    // 1. Respawn resources & mobs
    for (const runtime of this.islands.values()) {
      for (const r of runtime.resources.values()) {
        if (r.depleted && now >= r.respawnAt) {
          r.depleted = false;
          r.hp = r.maxHp;
          runtime.resourcesChanged = true;
        }
      }
      for (const m of runtime.mobs.values()) {
        if (m.dead && now >= m.respawnAt) {
          m.dead = false;
          m.hp = m.maxHp;
          m.x = m.homeX;
          m.y = m.homeY;
          m.wanderX = null;
          m.wanderY = null;
        } else if (!m.dead && !m.targetPlayerId) {
          if (m.wanderX === null && this.tickCounter % 65 === 0 && Math.random() < 0.45) {
            const spot = clampToLand(
              runtime.islandId,
              m.homeX + (Math.random() - 0.5) * 140,
              m.homeY + (Math.random() - 0.5) * 110
            );
            m.wanderX = spot.x;
            m.wanderY = spot.y;
          }
          if (m.wanderX !== null && m.wanderY !== null) {
            const dx = m.wanderX - m.x;
            const dy = m.wanderY - m.y;
            const dist = Math.hypot(dx, dy);
            const mobSpeed = 3.2; // smooth 64px/s wander
            if (dist <= mobSpeed) {
              m.x = m.wanderX;
              m.y = m.wanderY;
              m.wanderX = null;
              m.wanderY = null;
            } else {
              m.x += (dx / dist) * mobSpeed;
              m.y += (dy / dist) * mobSpeed;
            }
          }
        }
      }
    }

    // 2. Update players (movement, hunger, camp healing, Server-side Auto-Farm)
    for (const p of this.players.values()) {
      const runtime = this.islands.get(p.roomKey);
      if (!runtime) continue;

      // Survival hunger & camp regen every 6 seconds
      if (now - p.lastHungerTick >= 6000) {
        p.lastHungerTick = now;
        const nearCamp = Array.from(runtime.structures.values()).some(
          (s) => (s.type === 'campfire' || s.type === 'tent') && Math.hypot(s.x - p.x, s.y - p.y) < 170
        );
        if (nearCamp) {
          p.hp = Math.min(p.maxHp, p.hp + 10);
          p.energy = Math.min(p.maxEnergy, p.energy + 12);
        } else {
          p.hunger = Math.max(0, p.hunger - 1);
          p.energy = Math.min(p.maxEnergy, p.energy + 3);
        }
      }

      if (now - p.lastTorchTick >= 1000) {
        p.lastTorchTick = now;
        if (p.torch && dayPhase === 'night') this.burnTorch(p);
      }

      // A clicked target comes before Auto-Farm's own choice
      if (p.attackOrder) {
        this.runAttackOrder(p, p.attackOrder, runtime, dayPhase, now);
      } else if (p.autoFarm.enabled && p.islandId !== 'home') {
        if (p.fatigue <= 0) {
          p.autoFarm.enabled = false;
          this.emitFloatingText(p.socketId, p.x, p.y - 50, 'Fatigue หมด! หยุด Auto-Farm', '#fb923c');
          this.pushPlayerUpdate(p);
        } else {
          this.runAutoFarmStep(p, runtime, dayPhase, now);
        }
      }

      // Smooth movement (20 Hz tick -> 11px/tick = 220px/s)
      if (p.targetX !== null && p.targetY !== null) {
        const dx = p.targetX - p.x;
        const dy = p.targetY - p.y;
        const dist = Math.hypot(dx, dy);
        const speed = 11;
        if (dist <= speed) {
          p.x = p.targetX;
          p.y = p.targetY;
          p.targetX = null;
          p.targetY = null;
        } else {
          // Follow the shore where the straight line would cross a bay
          const step = clampToLand(p.islandId, p.x + (dx / dist) * speed, p.y + (dy / dist) * speed);
          p.x = step.x;
          p.y = step.y;
        }
      }

      if (this.tickCounter % 5 === 0) this.explore(p, runtime, dayPhase);

      // Periodic DB save
      if (now - p.lastSaveAt >= 10_000) {
        p.lastSaveAt = now;
        this.persistPlayer(p);
      }
    }

    // 3. Broadcast snapshots at 20 Hz (every 50ms) for silky-smooth movement
    for (const runtime of this.islands.values()) {
      const hasPlayers = Array.from(this.players.values()).some((p) => p.roomKey === runtime.roomKey);
      if (hasPlayers) {
        const { island, resources, ...live } = this.buildSnapshot(runtime);
        const update: WorldUpdate = { ...live, islandId: island.id };
        if (runtime.resourcesChanged) update.resources = resources;
        runtime.resourcesChanged = false;
        this.io.to(runtime.roomKey).emit('world:update', update);
      }
    }
  }

  private runAutoFarmStep(p: OnlinePlayer, runtime: IslandRuntime, dayPhase: DayPhase, now: number) {
    // Auto-heal / Auto-eat check
    const hpPct = (p.hp / p.maxHp) * 100;
    const hungerPct = (p.hunger / p.maxHunger) * 100;

    const { autoHealThreshold, autoEatThreshold } = p.autoFarm;
    if (autoHealThreshold > 0 && hpPct <= autoHealThreshold) {
      const inv = getInventory(p.characterId);
      // Medicine first; food that heals only when there is none
      const salve =
        inv.find((i) => ITEMS[i.itemId]?.category === 'consumable') ??
        inv.find((i) => ITEMS[i.itemId]?.category === 'food' && ITEMS[i.itemId]?.baseStats?.healHp);
      if (salve) {
        try {
          useConsumableItem(p.characterId, salve.uid);
          this.syncCharacterFromDb(p.characterId);
          this.emitFloatingText(p.socketId, p.x, p.y - 42, 'Auto-Heal!', '#4ade80');
          this.pushPlayerUpdate(p);
        } catch {
          // ignore
        }
      }
    } else if (autoEatThreshold > 0 && hungerPct <= autoEatThreshold) {
      const inv = getInventory(p.characterId);
      const food = inv.find((i) => ITEMS[i.itemId]?.category === 'food');
      if (food) {
        try {
          useConsumableItem(p.characterId, food.uid);
          this.syncCharacterFromDb(p.characterId);
          this.emitFloatingText(p.socketId, p.x, p.y - 42, 'Auto-Eat!', '#fbbf24');
          this.pushPlayerUpdate(p);
        } catch {
          // ignore
        }
      }
    }

    // Nearest target among the chosen types, inside the roaming radius
    const { mode, skipTargets = [], priority = 'nearest', radius = 0 } = p.autoFarm;
    const wanted = (type: string, x: number, y: number) =>
      !skipTargets.includes(type) &&
      (radius === 0 || Math.hypot(x - p.autoAnchor.x, y - p.autoAnchor.y) <= radius);

    let bestMob: InternalMob | null = null;
    let mobDist = Infinity;
    if (mode !== 'resources') {
      for (const m of runtime.mobs.values()) {
        if (m.dead || (m.isNightMob && dayPhase !== 'night') || !wanted(m.defId, m.x, m.y)) continue;
        const d = Math.hypot(m.x - p.x, m.y - p.y);
        if (d < mobDist) {
          mobDist = d;
          bestMob = m;
        }
      }
    }

    let bestRes: InternalResource | null = null;
    let resDist = Infinity;
    if (mode !== 'mobs') {
      for (const r of runtime.resources.values()) {
        if (r.depleted || !wanted(r.type, r.x, r.y)) continue;
        const d = Math.hypot(r.x - p.x, r.y - p.y);
        if (d < resDist) {
          resDist = d;
          bestRes = r;
        }
      }
    }

    if (bestMob && bestRes) {
      const mobFirst = priority === 'nearest' ? mobDist <= resDist : priority === 'mobs';
      if (mobFirst) bestRes = null;
      else bestMob = null;
    }
    const bestDist = bestMob ? mobDist : resDist;

    if (bestMob) {
      if (bestDist > 85) {
        p.targetX = bestMob.x;
        p.targetY = bestMob.y;
      } else if (now - p.lastActionAt >= 750) {
        p.targetX = null;
        p.targetY = null;
        this.hitMob(p, bestMob, true);
      }
    } else if (bestRes) {
      if (bestDist > 80) {
        p.targetX = bestRes.x;
        p.targetY = bestRes.y;
      } else if (now - p.lastActionAt >= 700) {
        p.targetX = null;
        p.targetY = null;
        this.hitResource(p, bestRes, true);
      }
    } else if (radius > 0 && Math.hypot(p.autoAnchor.x - p.x, p.autoAnchor.y - p.y) > 60) {
      // Nothing to do right now: wait at the starting point
      p.targetX = p.autoAnchor.x;
      p.targetY = p.autoAnchor.y;
    }
  }
}
