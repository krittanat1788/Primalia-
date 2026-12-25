import { Server as SocketIOServer } from 'socket.io';
import { v4 as uuid } from 'uuid';
import { db } from '../../db/database.js';
import { ISLANDS } from '../../configs/islands.js';
import { ITEMS } from '../../configs/items.js';
import {
  ABILITIES,
  ABILITY_POINTS_PER_LEVEL,
  DASH_DODGE_MS,
  DASH_SPEED,
  RECOVER_TICKS,
  SMASH_REACH,
  SWEEP_POWER,
  SWEEP_REACH,
  WHIRL_REACH,
} from '../../configs/abilities.js';
import { bareStats, STAT_POINTS_PER_LEVEL } from '../../configs/stats.js';
import {
  GRUDGE_MS,
  MAX_HUNTERS,
  MOBS,
  MOB_LEASH,
  MOB_MIN_HIT,
  MOB_REACH,
  NOTICE_MS,
  type MobDef,
} from '../../configs/mobs.js';
import {
  DARK_GRACE_SECONDS,
  DARK_HIT_EVERY_SECONDS,
  DARK_HIT_PCT,
  FIRE_LIGHT,
  STARVE_HIT_PCT,
  TORCH_LIGHT,
  WAKE_HUNGER_PCT,
} from '../../configs/survival.js';
import { computeDerivedStats, expForNextLevel, getCharacterState, getInventory } from '../auth/authService.js';
import { addItemToInventory, addSkillExp, equipItem, useConsumableItem } from '../crafting/craftService.js';
import { Exploration } from './exploration.js';
import { LAND, type Point } from './landNav.js';
import type {
  AbilityCooldowns,
  AbilityId,
  AbilityLevels,
  AutoFarmConfig,
  CharacterState,
  CharacterStats,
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
  chargeAt: number; // has seen its target, and stands still until then
  grudgeUntil: number; // was hit a moment ago
  goingHome: boolean; // gave up a chase; ignores everyone on the way
  route: Route | null;
  nextSearchAt: number; // no new way round obstacles before this
}

interface Route {
  goal: Point;
  corners: Point[];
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
  stats: CharacterStats;
  walkSpeed: number; // pixels per second
  actionRate: number; // 1 = the normal pace of hitting and gathering
  skin: string;
  x: number;
  y: number;
  targetX: number | null;
  targetY: number | null;
  direct: boolean; // steering by keyboard: slide along obstacles, look for no way round
  route: Route | null; // the way to the target, found when it is first needed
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
  autoSearchTick: number; // no new search before this tick
  autoTargetId: string | null; // what Auto is after; kept until it is gone, so a detour does not change its mind
  autoAnchor: { x: number; y: number }; // where Auto was started; centre of its roaming radius
  lastActionAt: number;
  torch: boolean; // one is equipped
  lastSecondTick: number;
  darkSeconds: number; // spent in the dark without a break
  sheltering: boolean; // Auto-Farm is sitting out the night at camp
  exploration: Exploration | null; // of the island they are on; loaded on the first tick there
  lastHungerTick: number;
  lastSaveAt: number;
  abilities: AbilityLevels;
  effects: Map<AbilityId, { until: number; amount: number }>; // abilities working on them
  recoverTicks: number; // seconds of healing still to come
  dash: { dx: number; dy: number; left: number } | null; // direction, and pixels to go
  facing: number; // the way they last moved or hit
  safeUntil: number; // mobs leave them alone while the game is still loading
}

const DAY_CYCLE_MS = 180_000; // 3 minutes per full Day/Dusk/Night cycle for engaging web play
const NIGHT_AT = 0.72; // of the cycle
const WALK_SPEED = 220; // pixels per second
const MOB_SPEED = 64;
const TICK_MS = 50; // asked for; Windows timers make it about 62, so movement goes by the time that really passed
const LOADING_GRACE_MS = 4000;
const SIGHT_BY_DAY = 650; // about half a screen
const SIGHT_BY_FIRE = 230;

const paceOf = (c: CharacterState) => ({
  walkSpeed: WALK_SPEED * (1 + c.moveSpeedPct / 100),
  actionRate: 1 + c.attackSpeedPct / 100,
});

// Whole pixels would make a slow walk uneven
const tenth = (n: number) => Math.round(n * 10) / 10;

export class WorldManager {
  private io: SocketIOServer;
  private islands = new Map<string, IslandRuntime>();
  private players = new Map<string, OnlinePlayer>(); // characterId -> OnlinePlayer
  private socketToChar = new Map<string, string>();
  private startTime = Date.now();
  private readyAt = new Map<string, Partial<Record<AbilityId, number>>>(); // by character, so reconnecting skips no wait
  private tickHandle: NodeJS.Timeout | null = null;
  private tickCounter = 0;
  private lastTickAt = Date.now();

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
    if (dayTime >= NIGHT_AT) dayPhase = 'night';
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
      let pos = LAND[islandId].randomSpot();
      for (let tries = 0; tries < 12; tries++) {
        const crowded = Array.from(runtime.resources.values()).some((r) => Math.hypot(r.x - pos.x, r.y - pos.y) < 90);
        if (!crowded) break;
        pos = LAND[islandId].randomSpot();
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
        { x: -160, y: 120 },
        { x: -420, y: 620 },
        { x: -120, y: 980 },
        { x: 420, y: 1180 },
        { x: 960, y: 1240 },
        { x: 1330, y: 1080 },
        { x: 1760, y: 560 },
        { x: 1720, y: 20 },
        { x: 1020, y: -240 },
        { x: 400, y: -140 },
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
        chargeAt: 0,
        grudgeUntil: 0,
        goingHome: false,
        route: null,
        nextSearchAt: 0,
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
      stats: char.stats,
      ...paceOf(char),
      skin: char.skin,
      ...LAND[runtime.islandId].nearestWalkable({ x: char.x, y: char.y }), // the land may have changed since
      targetX: null,
      targetY: null,
      direct: false,
      route: null,
      autoTargetId: null,
      autoSearchTick: 0,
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
      lastSecondTick: Date.now(),
      darkSeconds: 0,
      sheltering: false,
      exploration: null,
      lastHungerTick: Date.now(),
      lastSaveAt: Date.now(),
      abilities: char.abilities,
      effects: new Map(),
      recoverTicks: 0,
      dash: null,
      facing: 0,
      safeUntil: Date.now() + LOADING_GRACE_MS,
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
    p.stats = fresh.stats;
    p.abilities = fresh.abilities;
    Object.assign(p, paceOf(fresh));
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

  public setMoveTarget(characterId: string, x: number, y: number, direct: boolean) {
    const p = this.players.get(characterId);
    if (!p || !Number.isFinite(x) || !Number.isFinite(y)) return;
    const spot = direct ? { x, y } : LAND[p.islandId].reachableSpot(p, { x, y });
    p.attackOrder = null;
    p.direct = direct;
    p.targetX = spot.x;
    p.targetY = spot.y;
  }

  public updateAutoFarm(characterId: string, config: AutoFarmConfig): CharacterState {
    const p = this.players.get(characterId);
    if (p) {
      if (config.enabled && !p.autoFarm.enabled) {
        p.autoAnchor = { x: p.x, y: p.y };
        p.attackOrder = null;
      }
      p.autoFarm = config;
      p.autoTargetId = null;
      p.autoSearchTick = 0;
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
      p.dash = null;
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
    if (!LAND.home.canBuildAt(x, y)) throw new Error('วางในน้ำ บนสะพาน หรือบนเนินไม่ได้ กรุณาเลือกพื้นราบ');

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
    if (now - p.lastActionAt < (order.repeat ? 700 : 450) / p.actionRate) return;
    if (!order.repeat) p.attackOrder = null;
    if (mob) this.hitMob(p, mob, false);
    else if (node) this.hitResource(p, node, false);
  }

  public getCooldowns(characterId: string): AbilityCooldowns {
    const p = this.players.get(characterId);
    const now = Date.now();
    const out: AbilityCooldowns = {};
    for (const [id, at] of Object.entries(this.readyAt.get(characterId) ?? {}) as [AbilityId, number][]) {
      if (p && at > now) out[id] = { left: at - now, total: this.abilityLevel(p, id)?.cooldownMs ?? at - now };
    }
    return out;
  }

  /** The numbers of an ability at the level this player has, if learned. */
  private abilityLevel(p: OnlinePlayer, id: AbilityId) {
    return ABILITIES[id].levels[p.abilities[id] - 1];
  }

  /** How strongly an ability is working on this player right now, 0 = not at all. */
  private effect(p: OnlinePlayer, id: AbilityId, now: number): number {
    const e = p.effects.get(id);
    return e && now < e.until ? e.amount : 0;
  }

  public useAbility(characterId: string, id: string) {
    const p = this.players.get(characterId);
    const runtime = p && this.islands.get(p.roomKey);
    if (!p || !runtime || !Object.hasOwn(ABILITIES, id)) return;
    const def = ABILITIES[id as AbilityId];
    const level = this.abilityLevel(p, def.id);
    if (!level) throw new Error('ยังไม่ได้เรียนสกิลนี้');
    if (def.passive) return;

    const now = Date.now();
    const readyAt = this.readyAt.get(characterId) ?? {};
    if (now < (readyAt[def.id] ?? 0)) return;
    const { energySavePct } = computeDerivedStats(p.level, p.stats, getInventory(characterId));
    const cost = Math.ceil(def.energy * (1 - energySavePct / 100));
    if (p.energy < cost) throw new Error('Energy ไม่พอ กินอาหารหรือพักใกล้กองไฟ');

    const cast = this.prepareAbility(p, runtime, def.id, level.amount, now);
    p.energy -= cost;
    this.readyAt.set(characterId, { ...readyAt, [def.id]: now + level.cooldownMs });
    if (level.seconds) p.effects.set(def.id, { until: now + level.seconds * 1000, amount: level.amount });
    cast();
    this.emitAction(p.roomKey, {
      actorType: 'player',
      actorId: characterId,
      targetX: p.x + Math.cos(p.facing) * 50, // cast() turned them to what they hit
      targetY: p.y + Math.sin(p.facing) * 50,
      kind: 'ability',
      ability: def.id,
    });
    this.io.to(p.socketId).emit('ability:cooldowns', this.getCooldowns(characterId));
    this.pushPlayerUpdate(p);
  }

  /** Finds what an ability would hit, and returns what it then does. Throws when there is nothing in reach. */
  private prepareAbility(p: OnlinePlayer, runtime: IslandRuntime, id: AbilityId, amount: number, now: number): () => void {
    const inReach = <T extends Point>(list: Iterable<T>, reach: number, ok: (t: T) => boolean) =>
      Array.from(list)
        .filter((t) => ok(t) && Math.hypot(t.x - p.x, t.y - p.y) <= reach)
        .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));
    const { dayPhase } = this.getDayState();
    const mobsWithin = (reach: number) => inReach(runtime.mobs.values(), reach, (m) => !m.dead && !(m.isNightMob && dayPhase !== 'night'));

    switch (id) {
      case 'smash': {
        const near = mobsWithin(SMASH_REACH);
        // The one that was clicked, then one that is attacking, then simply the nearest
        const mob = near.find((m) => m.id === p.attackOrder?.targetId) ?? near.find((m) => m.targetPlayerId === p.characterId) ?? near[0];
        if (!mob) throw new Error('ไม่มีมอนสเตอร์ในระยะ');
        return () => this.hitMob(p, mob, false, amount);
      }
      case 'whirl': {
        const near = mobsWithin(WHIRL_REACH);
        if (near.length === 0) throw new Error('ไม่มีมอนสเตอร์ในระยะ');
        return () => near.forEach((mob) => this.hitMob(p, mob, false, amount));
      }
      case 'sweep': {
        const near = inReach(runtime.resources.values(), SWEEP_REACH, (r) => !r.depleted).slice(0, amount);
        if (near.length === 0) throw new Error('ไม่มีทรัพยากรในระยะ');
        return () => near.forEach((node) => this.hitResource(p, node, false, SWEEP_POWER));
      }
      case 'recover':
        return () => {
          p.recoverTicks = RECOVER_TICKS;
        };
      case 'dash':
        return () => {
          p.dash = { dx: Math.cos(p.facing), dy: Math.sin(p.facing), left: amount };
          p.effects.set('dash', { until: now + DASH_DODGE_MS, amount: 1 });
        };
      default:
        return () => {}; // works through effect() for as long as it lasts
    }
  }

  private hitResource(p: OnlinePlayer, node: InternalResource, isAuto: boolean, power = 1) {
    const now = Date.now();
    p.lastActionAt = now;
    p.facing = Math.atan2(node.y - p.y, node.x - p.x);

    const inv = getInventory(p.characterId);
    const { gatherPower, extraYieldPct } = computeDerivedStats(p.level, p.stats, inv);
    const dmg = Math.max(8, Math.round((gatherPower + Math.floor(Math.random() * 6)) * power));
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
      const traitChance = (isAuto ? 0.22 : 0.42) + (this.abilityLevel(p, 'keenEye')?.amount ?? 0);
      if (node.traitPool.length > 0 && Math.random() < traitChance) {
        const traitId = node.traitPool[Math.floor(Math.random() * node.traitPool.length)];
        const tier = p.islandId === 'wildwood' && Math.random() < 0.35 ? 2 : 1;
        traits.push({ traitId, tier });
      }

      const qty = Math.random() < 0.35 + extraYieldPct / 100 ? 2 : 1;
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

  private hitMob(p: OnlinePlayer, mob: InternalMob, isAuto: boolean, power = 1) {
    const now = Date.now();
    p.lastActionAt = now;
    p.facing = Math.atan2(mob.y - p.y, mob.x - p.x);

    const inv = getInventory(p.characterId);
    const { atk } = computeDerivedStats(p.level, p.stats, inv);
    const crit = Math.random() < 0.18;
    const dmg = Math.max(5, Math.round((atk + Math.floor(Math.random() * 6)) * (crit ? 1.5 : 1) * power));
    mob.hp -= dmg;
    if (mob.targetPlayerId === null) mob.lastAttackAt = now - MOBS[mob.defId].attackEveryMs + 500; // surprised
    mob.targetPlayerId = p.characterId;
    mob.chargeAt = 0;
    mob.grudgeUntil = now + GRUDGE_MS;
    mob.goingHome = false;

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

        const traitChance = (isAuto ? 0.25 : 0.45) + (this.abilityLevel(p, 'keenEye')?.amount ?? 0);
        let bagFull = false;
        for (const drop of mobDef.drops) {
          if (Math.random() <= drop.chance) {
            const qty = drop.minQty + Math.floor(Math.random() * (drop.maxQty - drop.minQty + 1));
            const traits: ItemTrait[] = [];
            if (drop.traitPool && drop.traitPool.length > 0 && Math.random() < traitChance) {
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
    }
  }

  private mobAttack(mob: InternalMob, p: OnlinePlayer, now: number) {
    mob.lastAttackAt = now;
    if (this.effect(p, 'dash', now)) {
      this.emitFloatingText(p.socketId, p.x, p.y - 44, 'หลบได้!', '#7dd3fc');
      return;
    }
    const { def } = computeDerivedStats(p.level, p.stats, getInventory(p.characterId));
    const { atk } = MOBS[mob.defId];
    const taken = Math.max(Math.ceil(atk * MOB_MIN_HIT), atk - Math.floor(def * 0.7));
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
    this.hurtPlayer(p, Math.max(1, Math.round(taken * (1 - this.effect(p, 'guard', now)))));
  }

  /** Animals and shadows alike keep out of the light of a fire; a torch does not stop them. */
  private isByFire(p: Point, runtime: IslandRuntime): boolean {
    for (const s of runtime.structures.values()) {
      if (Math.hypot(s.x - p.x, s.y - p.y) < (FIRE_LIGHT[s.type] ?? 0)) return true;
    }
    return false;
  }

  /** Lets idle mobs notice players who come too close. */
  private lookForPrey(runtime: IslandRuntime, dayPhase: DayPhase, now: number) {
    for (const p of this.players.values()) {
      if (p.roomKey !== runtime.roomKey || now < p.safeUntil || this.isByFire(p, runtime)) continue;
      let hunters = 0;
      const seen: { mob: InternalMob; dist: number }[] = [];
      for (const mob of runtime.mobs.values()) {
        if (mob.dead) continue;
        if (mob.targetPlayerId) {
          if (mob.targetPlayerId === p.characterId) hunters++;
          continue;
        }
        if (mob.goingHome || (mob.isNightMob && dayPhase !== 'night')) continue;
        const dist = Math.hypot(mob.x - p.x, mob.y - p.y);
        if (dist < MOBS[mob.defId].sight) seen.push({ mob, dist });
      }
      seen.sort((a, b) => a.dist - b.dist);
      for (const { mob } of seen) {
        if (hunters >= MAX_HUNTERS) break;
        if (!LAND[runtime.islandId].lineIsClear(mob, p)) continue; // across a river, or behind a hill
        mob.targetPlayerId = p.characterId;
        mob.chargeAt = now + NOTICE_MS;
        mob.wanderX = null;
        mob.wanderY = null;
        mob.route = null;
        hunters++;
      }
    }
  }

  private tickMob(m: InternalMob, runtime: IslandRuntime, dayPhase: DayPhase, now: number, seconds: number) {
    if (m.isNightMob && dayPhase !== 'night') {
      // Nobody sees it by day; it is back in its place by the next night
      m.targetPlayerId = null;
      m.goingHome = false;
      m.route = null;
      m.x = m.homeX;
      m.y = m.homeY;
      m.hp = m.maxHp;
      return;
    }
    if (m.targetPlayerId) this.chase(m, runtime, now, seconds);
    else if (m.goingHome) this.goHome(m, runtime, now, seconds);
    else this.wander(m, runtime, seconds);
  }

  private chase(m: InternalMob, runtime: IslandRuntime, now: number, seconds: number) {
    const def = MOBS[m.defId];
    const p = this.players.get(m.targetPlayerId!);
    const dist = p && p.roomKey === runtime.roomKey ? Math.hypot(p.x - m.x, p.y - m.y) : Infinity;
    const grudge = now < m.grudgeUntil;
    const tooFar = dist > Math.max(def.sight, 200) * 2;
    const strayed = Math.hypot(m.x - m.homeX, m.y - m.homeY) > MOB_LEASH;
    if (!p || tooFar || (!grudge && (strayed || this.isByFire(p, runtime)))) {
      this.giveUp(m);
      return;
    }
    if (now < m.chargeAt) return;
    if (dist > MOB_REACH) {
      if (!this.walkMob(m, p, def.chaseSpeed * seconds, runtime, now)) this.giveUp(m);
    } else if (now - m.lastAttackAt >= def.attackEveryMs) {
      this.mobAttack(m, p, now);
    }
  }

  private giveUp(m: InternalMob) {
    m.targetPlayerId = null;
    m.goingHome = true;
    m.route = null;
    m.nextSearchAt = 0;
    m.wanderX = null;
    m.wanderY = null;
  }

  private goHome(m: InternalMob, runtime: IslandRuntime, now: number, seconds: number) {
    const home = { x: m.homeX, y: m.homeY };
    const arrived = Math.hypot(home.x - m.x, home.y - m.y) < 5;
    if (!arrived && this.walkMob(m, home, MOB_SPEED * 2 * seconds, runtime, now)) return;
    m.x = home.x;
    m.y = home.y;
    m.hp = m.maxHp;
    m.goingHome = false;
    m.route = null;
  }

  /** Steps towards a point, round rivers and hills. False when there is no way there. */
  private walkMob(m: InternalMob, goal: Point, stride: number, runtime: IslandRuntime, now: number): boolean {
    const nav = LAND[runtime.islandId];
    const to = { x: goal.x, y: goal.y };
    if (nav.lineIsClear(m, to)) {
      m.route = { goal: to, corners: [to] };
    } else if ((!m.route || Math.hypot(m.route.goal.x - to.x, m.route.goal.y - to.y) > 40) && now >= m.nextSearchAt) {
      m.nextSearchAt = now + 500; // a search covers much of the island
      const corners = nav.findPath(m, to);
      if (!corners) return false;
      m.route = { goal: to, corners };
    }
    if (m.route) this.followRoute(m, m.route.corners, stride);
    return true;
  }

  private wander(m: InternalMob, runtime: IslandRuntime, seconds: number) {
    if (m.wanderX === null && this.tickCounter % 65 === 0 && Math.random() < 0.45) {
      const spot = { x: m.homeX + (Math.random() - 0.5) * 140, y: m.homeY + (Math.random() - 0.5) * 110 };
      if (LAND[runtime.islandId].lineIsClear(m, spot)) {
        m.wanderX = spot.x;
        m.wanderY = spot.y;
      }
    }
    if (m.wanderX !== null && m.wanderY !== null) {
      const dx = m.wanderX - m.x;
      const dy = m.wanderY - m.y;
      const dist = Math.hypot(dx, dy);
      const mobSpeed = MOB_SPEED * seconds;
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

  private hurtPlayer(p: OnlinePlayer, damage: number) {
    p.hp = Math.max(0, p.hp - damage);
    this.emitFloatingText(p.socketId, p.x, p.y - 44, `-${damage}`, '#ef4444');

    if (p.hp <= 0) {
      // Knocked out -> respawn at camp with 60% HP
      p.hp = Math.round(p.maxHp * 0.6);
      p.hunger = Math.max(p.hunger, Math.round(p.maxHunger * WAKE_HUNGER_PCT));
      p.x = 680;
      p.y = 520;
      p.targetX = null;
      p.targetY = null;
      p.attackOrder = null;
      p.autoFarm.enabled = false;
      p.darkSeconds = 0;
      p.dash = null;
      p.effects.clear();
      p.recoverTicks = 0;
      for (const m of this.islands.get(p.roomKey)?.mobs.values() ?? []) {
        if (m.targetPlayerId === p.characterId) this.giveUp(m);
      }
      this.emitFloatingText(p.socketId, p.x, p.y - 55, 'หมดสติ! ถูกส่งกลับค่าย', '#f87171');
    }
    this.pushPlayerUpdate(p);
  }

  /** Whether a fire, or a torch in anyone's hand, reaches this player. */
  private inLight(p: OnlinePlayer, runtime: IslandRuntime): boolean {
    if (p.torch) return true;
    if (this.isByFire(p, runtime)) return true;
    for (const o of this.players.values()) {
      if (o.torch && o.roomKey === p.roomKey && Math.hypot(o.x - p.x, o.y - p.y) < TORCH_LIGHT) return true;
    }
    return false;
  }

  /** Runs once a second. Home is the one place where the dark is only dark. */
  private tickDarkness(p: OnlinePlayer, runtime: IslandRuntime, dayPhase: DayPhase) {
    if (dayPhase !== 'night' || p.islandId === 'home' || this.inLight(p, runtime)) {
      p.darkSeconds = 0;
      return;
    }
    p.darkSeconds += 1;
    const past = p.darkSeconds - DARK_GRACE_SECONDS;
    if (past >= 0 && past % DARK_HIT_EVERY_SECONDS === 0) this.hurtPlayer(p, Math.ceil(p.maxHp * DARK_HIT_PCT));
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
      sight = this.inLight(p, runtime) ? SIGHT_BY_FIRE : 0;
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
    const row = db.prepare('SELECT level, exp FROM characters WHERE id = ?').get(p.characterId) as {
      level: number;
      exp: number;
    };
    let level = row.level;
    let exp = row.exp + expGain;
    const before = level;

    while (exp >= expForNextLevel(level)) {
      exp -= expForNextLevel(level);
      level += 1;
    }

    p.level = level;
    p.maxHp = bareStats(level, p.stats).maxHp;
    if (level > before) {
      p.hp = p.maxHp;
      this.emitFloatingText(p.socketId, p.x, p.y - 64, `LEVEL UP! Lv.${level} (+${(level - before) * STAT_POINTS_PER_LEVEL} สเตตัส +${(level - before) * ABILITY_POINTS_PER_LEVEL} สกิล)`, '#fbbf24');
    }

    db.prepare('UPDATE characters SET level = ?, exp = ?, max_hp = ?, hp = ?, shells = shells + ? WHERE id = ?').run(
      level,
      exp,
      p.maxHp,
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
          x: tenth(p.x),
          y: tenth(p.y),
          hp: p.hp,
          maxHp: p.maxHp,
          skin: p.skin,
          torch: p.torch,
          autoFarming: p.autoFarm.enabled,
          effects: Array.from(p.effects.keys()).filter((id) => this.effect(p, id, this.lastTickAt) > 0),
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
        x: tenth(m.x),
        y: tenth(m.y),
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
      time: this.lastTickAt,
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
    this.tickHandle = setInterval(() => this.tick(), TICK_MS);
  }

  private tick() {
    const now = Date.now();
    const seconds = Math.min(250, Math.max(0, now - this.lastTickAt)) / 1000;
    this.lastTickAt = now;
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
          m.goingHome = false;
          m.route = null;
        } else if (!m.dead) {
          this.tickMob(m, runtime, dayPhase, now, seconds);
        }
      }
    }

    if (this.tickCounter % 5 === 0) {
      for (const runtime of this.islands.values()) this.lookForPrey(runtime, dayPhase, now);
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
          // Rest does not heal an empty stomach, but nobody starves beside a fire
          if (p.hunger > 0) p.hp = Math.min(p.maxHp, p.hp + 10);
          p.energy = Math.min(p.maxEnergy, p.energy + 12);
        } else {
          p.hunger = Math.max(0, p.hunger - 1);
          p.energy = Math.min(p.maxEnergy, p.energy + 6);
        }
        if (p.hunger <= 0 && !nearCamp && p.islandId !== 'home') {
          this.hurtPlayer(p, Math.ceil(p.maxHp * STARVE_HIT_PCT));
        } else {
          this.pushPlayerUpdate(p);
        }
      }

      if (now - p.lastSecondTick >= 1000) {
        p.lastSecondTick = now;
        if (p.torch && dayPhase === 'night') this.burnTorch(p);
        this.tickDarkness(p, runtime, dayPhase);
        if (p.recoverTicks > 0) this.tickRecovery(p);
      }

      // A clicked target comes before Auto-Farm's own choice
      if (p.attackOrder) {
        p.direct = false;
        this.runAttackOrder(p, p.attackOrder, runtime, dayPhase, now);
      } else if (p.autoFarm.enabled && p.islandId !== 'home') {
        if (p.fatigue <= 0) {
          p.autoFarm.enabled = false;
          this.emitFloatingText(p.socketId, p.x, p.y - 50, 'Fatigue หมด! หยุด Auto-Farm', '#fb923c');
          this.pushPlayerUpdate(p);
        } else {
          p.direct = false;
          this.runAutoFarmStep(p, runtime, dayPhase, now);
        }
      }

      const from = { x: p.x, y: p.y };
      if (p.dash) this.tickDash(p, DASH_SPEED * seconds);
      else this.walk(p, p.walkSpeed * (1 + this.effect(p, 'windrun', now)) * seconds);
      if (p.x !== from.x || p.y !== from.y) p.facing = Math.atan2(p.y - from.y, p.x - from.x);

      if (this.tickCounter % 5 === 0) this.explore(p, runtime, dayPhase);

      // Periodic DB save
      if (now - p.lastSaveAt >= 10_000) {
        p.lastSaveAt = now;
        this.persistPlayer(p);
      }
    }

    // 3. Broadcast where everyone is; clients draw the way in between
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

  private tickDash(p: OnlinePlayer, stride: number) {
    const dash = p.dash!;
    const nav = LAND[p.islandId];
    // In short steps, so that nobody lands on the far side of a river
    for (let left = Math.min(stride, dash.left); left > 0; left -= 12) {
      const step = Math.min(12, left);
      const next = { x: p.x + dash.dx * step, y: p.y + dash.dy * step };
      if (!nav.isWalkable(next.x, next.y)) {
        dash.left = 0;
        break;
      }
      p.x = next.x;
      p.y = next.y;
      dash.left -= step;
    }
    if (dash.left <= 0) {
      p.dash = null;
      p.route = null; // it started somewhere else
      // Nobody turns back for a spot the dash went past
      if (p.targetX !== null && p.targetY !== null && (p.targetX - p.x) * dash.dx + (p.targetY - p.y) * dash.dy <= 0) {
        p.targetX = null;
        p.targetY = null;
      }
    }
  }

  private tickRecovery(p: OnlinePlayer) {
    p.recoverTicks -= 1;
    const amount = p.effects.get('recover')?.amount ?? 0;
    const heal = Math.min(p.maxHp - p.hp, Math.round((p.maxHp * amount) / RECOVER_TICKS));
    if (heal <= 0) return;
    p.hp += heal;
    this.emitFloatingText(p.socketId, p.x, p.y - 44, `+${heal}`, '#4ade80');
    this.pushPlayerUpdate(p);
  }

  /** Walks this many pixels towards the target, round rivers and hills. */
  private walk(p: OnlinePlayer, stride: number) {
    if (p.targetX === null || p.targetY === null) {
      p.route = null;
      return;
    }
    const nav = LAND[p.islandId];
    const target = { x: p.targetX, y: p.targetY };
    const moveTo = (to: Point) => {
      p.x = to.x;
      p.y = to.y;
    };
    const stop = () => {
      p.targetX = null;
      p.targetY = null;
      p.route = null;
    };

    if (p.direct) {
      const near = Math.hypot(target.x - p.x, target.y - p.y) <= stride;
      const step = near && nav.isWalkable(target.x, target.y) ? target : nav.slide(p, target, stride);
      if (near || (step.x === p.x && step.y === p.y)) stop();
      moveTo(step);
      return;
    }

    // A mob moves while it is being chased; a few steps do not call for a new route
    if (!p.route || Math.hypot(p.route.goal.x - target.x, p.route.goal.y - target.y) > 40) {
      const corners = nav.findPath(p, target);
      if (!corners) {
        stop();
        return;
      }
      p.route = { goal: target, corners };
    }
    if (this.followRoute(p, p.route.corners, stride)) stop();
  }

  /** Moves someone along the corners, dropping those passed. True at the end. */
  private followRoute(who: Point, corners: Point[], stride: number): boolean {
    let left = stride;
    while (corners.length > 0) {
      const [next] = corners;
      const dist = Math.hypot(next.x - who.x, next.y - who.y);
      if (dist > left) {
        who.x += ((next.x - who.x) / dist) * left;
        who.y += ((next.y - who.y) / dist) * left;
        return false;
      }
      who.x = next.x;
      who.y = next.y;
      corners.shift();
      left -= dist;
    }
    return true;
  }

  /**
   * Keeps Auto-Farm alive while nobody is watching: it lights a torch from the bag for the night, waits at the
   * campfire when its torches will not last, and gives up at camp when starving. True = no farming this tick.
   */
  private autoTakeShelter(p: OnlinePlayer, runtime: IslandRuntime): boolean {
    const camp = Array.from(runtime.structures.values()).find((s) => s.type === 'campfire');
    if (!camp) return false;
    const dist = Math.hypot(camp.x - p.x, camp.y - p.y);
    const starving = p.hunger <= 0;

    if (!starving) {
      // Looks through the bag, so once a second is enough
      if (this.tickCounter % 20 === 0) p.sheltering = !this.canStayOut(p);
      if (!p.sheltering) return false;
    }

    if (dist > 140) {
      p.targetX = camp.x;
      p.targetY = camp.y;
      return true;
    }
    p.targetX = null;
    p.targetY = null;
    if (starving) {
      p.autoFarm.enabled = false;
      this.emitFloatingText(p.socketId, p.x, p.y - 70, 'หิวเกินไป! หยุด Auto-Farm', '#fb923c');
      this.pushPlayerUpdate(p);
    }
    return true;
  }

  /** Whether daylight and the torches carried still leave time to walk back to camp. */
  private canStayOut(p: OnlinePlayer): boolean {
    const { dayTime } = this.getDayState();
    const msToNight = Math.max(0, NIGHT_AT - dayTime) * DAY_CYCLE_MS;
    const msNeeded = (LAND[p.islandId].distanceToCamp(p) / p.walkSpeed) * 1000 + 3000;
    if (msToNight > msNeeded) return true;

    if (!p.torch) this.lightSpareTorch(p);
    // A torch burns one durability per second of night
    const { seconds } = db
      .prepare("SELECT COALESCE(SUM(durability), 0) AS seconds FROM inventory_items WHERE character_id = ? AND item_id = 'torch'")
      .get(p.characterId) as { seconds: number };
    return msToNight + seconds * 1000 > msNeeded;
  }

  private lightSpareTorch(p: OnlinePlayer) {
    const spare = db
      .prepare("SELECT uid FROM inventory_items WHERE character_id = ? AND item_id = 'torch' AND equipped_slot IS NULL LIMIT 1")
      .get(p.characterId) as { uid: string } | undefined;
    if (!spare) return;
    equipItem(p.characterId, spare.uid);
    p.torch = true;
    this.emitFloatingText(p.socketId, p.x, p.y - 60, 'จุดคบเพลิง!', '#fbbf24');
    this.pushPlayerUpdate(p);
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
    }
    if (autoEatThreshold > 0 && hungerPct <= autoEatThreshold) {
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

    if (this.autoTakeShelter(p, runtime)) return;

    const attacker = this.nearestAttacker(p, runtime);
    const { mob, res } = attacker ? { mob: attacker, res: undefined } : this.pickAutoTarget(p, runtime, dayPhase);
    const { radius = 0 } = p.autoFarm;
    const target = mob ?? res;

    if (target) {
      if (Math.hypot(target.x - p.x, target.y - p.y) > (mob ? 85 : 80)) {
        p.targetX = target.x;
        p.targetY = target.y;
      } else if (now - p.lastActionAt >= (mob ? 750 : 700) / p.actionRate) {
        p.targetX = null;
        p.targetY = null;
        if (mob) this.hitMob(p, mob, true);
        else if (res) this.hitResource(p, res, true);
      }
    } else if (radius > 0 && Math.hypot(p.autoAnchor.x - p.x, p.autoAnchor.y - p.y) > 60) {
      // Nothing to do right now: wait at the starting point
      p.targetX = p.autoAnchor.x;
      p.targetY = p.autoAnchor.y;
    }
  }

  /** Auto-Farm defends itself, even against mobs it was told to leave alone. */
  private nearestAttacker(p: OnlinePlayer, runtime: IslandRuntime): InternalMob | undefined {
    let best: InternalMob | undefined;
    let bestDist = 130;
    for (const m of runtime.mobs.values()) {
      if (m.dead || m.targetPlayerId !== p.characterId) continue;
      const d = Math.hypot(m.x - p.x, m.y - p.y);
      if (d < bestDist) {
        bestDist = d;
        best = m;
      }
    }
    return best;
  }

  /** Auto-Farm's target: the one it is already after, or the nearest on foot among the chosen types. */
  private pickAutoTarget(p: OnlinePlayer, runtime: IslandRuntime, dayPhase: DayPhase): { mob?: InternalMob; res?: InternalResource } {
    const { mode, skipTargets = [], priority = 'nearest', radius = 0 } = p.autoFarm;
    const wanted = (type: string, x: number, y: number) =>
      !skipTargets.includes(type) &&
      (radius === 0 || Math.hypot(x - p.autoAnchor.x, y - p.autoAnchor.y) <= radius);
    const mobOk = (m: InternalMob) =>
      mode !== 'resources' && !m.dead && !(m.isNightMob && dayPhase !== 'night') && wanted(m.defId, m.x, m.y);
    const resOk = (r: InternalResource) => mode !== 'mobs' && !r.depleted && wanted(r.type, r.x, r.y);

    if (p.autoTargetId) {
      const mob = runtime.mobs.get(p.autoTargetId);
      if (mob && mobOk(mob)) return { mob };
      const res = runtime.resources.get(p.autoTargetId);
      if (res && resOk(res)) return { res };
      p.autoTargetId = null;
    }
    // Waiting for something to respawn needs no answer 20 times a second
    if (this.tickCounter < p.autoSearchTick) return {};

    const nav = LAND[p.islandId];
    const field = nav.distancesFrom(p);
    // With a radius set, something just over the river can be a long way off by the bridge
    const reach = radius > 0 ? radius * 2 : Infinity;
    const nearest = <T extends Point>(list: Iterable<T>, ok: (t: T) => boolean) => {
      let best: T | undefined;
      let dist = reach;
      for (const t of list) {
        if (!ok(t)) continue;
        const d = nav.lookUp(field, t);
        if (d < dist) {
          dist = d;
          best = t;
        }
      }
      return { best, dist };
    };
    const mob = nearest(runtime.mobs.values(), mobOk);
    const res = nearest(runtime.resources.values(), resOk);
    const mobFirst = mob.best && (!res.best || (priority === 'nearest' ? mob.dist <= res.dist : priority === 'mobs'));
    const chosen = mobFirst ? mob.best : res.best;
    p.autoTargetId = chosen?.id ?? null;
    if (!chosen) p.autoSearchTick = this.tickCounter + 20;
    return mobFirst ? { mob: mob.best } : { res: res.best };
  }
}
