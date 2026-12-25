export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic';
export type ItemCategory = 'resource' | 'weapon' | 'tool' | 'armor' | 'light' | 'food' | 'consumable' | 'structure' | 'cosmetic';
export type SkillTree = 'gather' | 'combat' | 'craft';
export type IslandType = 'home' | 'wild';
export type DayPhase = 'day' | 'dusk' | 'night';
export type AutoFarmMode = 'off' | 'mobs' | 'resources' | 'both';

export interface TraitDef {
  id: string;
  name: string;
  nameTh: string;
  description: string;
  stat: 'atkPct' | 'defPct' | 'durabilityPct' | 'energySavePct' | 'gatherYieldPct' | 'moveSpeedPct' | 'healBonusPct';
  value: number;
  color: string;
}

export interface ItemTrait {
  traitId: string;
  tier: number; // 1-3
}

export interface ItemDef {
  id: string;
  name: string;
  nameTh: string;
  category: ItemCategory;
  rarity: Rarity;
  maxStack: number;
  maxDurability?: number;
  baseStats?: {
    atk?: number;
    def?: number;
    gatherPower?: number;
    healHp?: number;
    restoreHunger?: number;
    restoreEnergy?: number;
  };
  structureType?: string;
  skinId?: string;
  sellPrice: number;
  tradeable: boolean;
  icon: string;
  description: string;
}

export interface InventoryItem {
  uid: string;
  itemId: string;
  quantity: number;
  durability?: number;
  maxDurability?: number;
  repairCount: number;
  maxRepair: number;
  traits: ItemTrait[];
  isBound: boolean;
  equippedSlot?: 'weapon' | 'tool' | 'armor' | 'light' | null;
}

export interface RecipeIngredient {
  itemId: string;
  quantity: number;
}

export interface RecipeDef {
  id: string;
  resultItemId: string;
  resultQuantity: number;
  ingredients: RecipeIngredient[];
  requiredSkillLevel: number;
  craftExp: number;
  inheritsTraits: boolean;
  station?: 'hand' | 'workbench' | 'campfire';
}

export interface AutoFarmConfig {
  enabled: boolean;
  mode: AutoFarmMode;
  autoEatThreshold: number; // 0-100 hunger %, 0 = off
  autoHealThreshold: number; // 0-100 hp %, 0 = off
  // Missing on characters saved before these options existed
  skipTargets?: string[]; // mob / resource types to leave alone
  priority?: 'nearest' | 'mobs' | 'resources';
  radius?: number; // how far to roam from where Auto was started, 0 = whole island
  stopWhenBagFull?: boolean;
}

export interface AutoFarmTarget {
  id: string; // mob defId or resource type
  kind: 'mob' | 'resource';
  nameTh: string;
  islands: string[];
  nightOnly?: boolean;
  drops: string[]; // item ids
}

export interface CharacterSkills {
  gather: { level: number; exp: number };
  combat: { level: number; exp: number };
  craft: { level: number; exp: number };
}

export type StatId = 'power' | 'toughness' | 'agility' | 'craft';
export type CharacterStats = Record<StatId, number>; // points placed in each

export interface StatDef {
  id: StatId;
  nameTh: string;
  descriptionTh: string;
  cap: number; // most points it takes
  effects: { labelTh: string; perPoint: number; unit?: '%' }[];
}

export type AbilityId = 'smash' | 'whirl' | 'guard' | 'recover' | 'dash' | 'windrun' | 'sweep' | 'keenEye';
export type AbilityLevels = Record<AbilityId, number>; // 0 = not learned

export interface AbilityLevel {
  amount: number; // what it means depends on the ability
  seconds?: number; // how long it lasts
  cooldownMs: number;
  effectTh: string;
}

export interface AbilityDef {
  id: AbilityId;
  branch: 'hunt' | 'protect' | 'move' | 'gather';
  nameTh: string;
  descriptionTh: string;
  passive?: boolean; // always on, so it needs no key
  energy: number;
  needs?: { id: AbilityId; level: number };
  levels: AbilityLevel[]; // [0] = level 1
}

/** Milliseconds until each ability is ready again, and how long the whole wait is. */
export type AbilityCooldowns = Partial<Record<AbilityId, { left: number; total: number }>>;

export interface StarterSkin {
  id: string;
  nameTh: string;
}

export interface StarterItem {
  itemId: string;
  quantity: number;
  equip?: 'weapon' | 'tool' | 'armor' | 'light';
}

/** What a new character may begin as. */
export interface StarterPath {
  id: string;
  nameTh: string;
  descriptionTh: string;
  stats: Partial<CharacterStats>;
  abilities: Partial<AbilityLevels>;
  items: StarterItem[]; // on top of what everybody gets
}

export interface StarterChoices {
  skins: StarterSkin[];
  paths: StarterPath[];
}

export interface CharacterState {
  id: string;
  userId: string;
  name: string;
  level: number;
  exp: number;
  nextLevelExp: number;
  shells: number;
  amber: number;
  vipExpireAt: number | null; // timestamp ms
  bagSlots: number;
  skin: string;
  hp: number;
  maxHp: number;
  energy: number;
  maxEnergy: number;
  hunger: number;
  maxHunger: number;
  fatigue: number;
  maxFatigue: number;
  atk: number;
  def: number;
  gatherPower: number;
  moveSpeedPct: number; // on top of the normal speed
  attackSpeedPct: number;
  extraYieldPct: number;
  stats: CharacterStats;
  statPoints: number; // not placed yet
  statResetCost: number; // Shells
  energySavePct: number; // taken off what abilities cost
  abilities: AbilityLevels;
  abilityPoints: number; // not spent yet
  abilityResetCost: number; // Shells
  islandId: string;
  x: number;
  y: number;
  skills: CharacterSkills;
  autoFarm: AutoFarmConfig;
}

export interface ResourceNodeState {
  id: string;
  type: 'tree' | 'hardwood' | 'rock' | 'iron_ore' | 'berry_bush' | 'fiber_plant';
  nameTh: string;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  depleted: boolean;
}

export interface MobState {
  id: string;
  defId: string;
  nameTh: string;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  level: number;
  isNightMob?: boolean;
  dead: boolean;
  targetPlayerId?: string | null;
}

export interface StructureState {
  id: string;
  type: 'campfire' | 'workbench' | 'chest' | 'tent' | 'torch_post';
  nameTh: string;
  x: number;
  y: number;
  ownerId: string;
}

export interface OtherPlayerState {
  id: string;
  name: string;
  level: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  skin: string;
  torch: boolean; // carrying a torch; it is lit from dusk to dawn
  autoFarming: boolean;
  effects: AbilityId[]; // abilities working on them right now
}

/** Water nobody can wade through. */
export interface RiverDef {
  width: number;
  points: number[]; // middle of the water as x0, y0, x1, y1, ...
}

export interface BridgeDef {
  x: number;
  y: number;
  angle: number; // the way one walks across, in radians
  length: number;
  width: number;
}

/** Too steep to climb, so everyone walks round it. */
export interface HillDef {
  x: number;
  y: number;
  height: number; // how far the top stands above the foot, in world pixels
  base: number[]; // outline of the foot as x0, y0, x1, y1, ...
}

export interface IslandDef {
  id: string;
  name: string;
  nameTh: string;
  type: IslandType;
  biome: 'meadow' | 'wildwood' | 'home';
  minLevel: number;
  maxLevel: number;
  // Bounds of the island and the sea round it, in world pixels; left/top can be negative
  left: number;
  top: number;
  width: number;
  height: number;
  coast: number[]; // shoreline polygon as x0, y0, x1, y1, ...
  rivers: RiverDef[];
  bridges: BridgeDef[];
  hills: HillDef[];
  description: string;
}

export interface WorldSnapshot {
  island: IslandDef;
  time: number; // server clock in ms when everyone stood here
  dayTime: number; // 0..1 (0-0.6 day, 0.6-0.75 dusk, 0.75-1.0 night)
  dayPhase: DayPhase;
  dayCount: number;
  players: OtherPlayerState[];
  resources: ResourceNodeState[];
  mobs: MobState[];
  structures: StructureState[];
}

/** The 20 Hz broadcast: the island never changes, and resources come only when one of them did. */
export interface WorldUpdate extends Omit<WorldSnapshot, 'island' | 'resources'> {
  islandId: string;
  resources?: ResourceNodeState[];
}

/** What a character has seen of one island: a square grid of cells, one bit each. */
export interface ExploredMap {
  islandId: string;
  origin: number; // world x and y of the grid's corner
  cell: number; // world pixels per cell
  size: number; // cells per side
  bits: string; // base64, row by row, lowest bit first
}

export interface FloatingTextEvent {
  x: number;
  y: number;
  text: string;
  color: string;
}

export interface WorldActionEvent {
  actorType: 'player' | 'mob';
  actorId: string;
  targetType?: 'mob' | 'resource' | 'player';
  targetId?: string;
  targetX: number;
  targetY: number;
  kind: 'attack' | 'gather' | 'ability';
  ability?: AbilityId;
}

export interface MarketListing {
  id: string;
  sellerId: string;
  sellerName: string;
  item: InventoryItem;
  priceShells: number;
  createdAt: number;
}

export interface ShopPackage {
  id: string;
  code: string;
  name: string;
  nameTh: string;
  description: string;
  category: 'pack' | 'pass' | 'convenience' | 'cosmetic' | 'topup';
  priceThb?: number;
  priceAmber?: number;
  amberGrant?: number;
  vipDays?: number;
  bagSlotsAdd?: number;
  skinUnlock?: string;
  items?: { itemId: string; quantity: number }[];
  oneTimeOnly?: boolean;
  badge?: string;
}

export interface ChatMessage {
  id: string;
  channel: 'global' | 'trade' | 'system';
  senderName: string;
  text: string;
  timestamp: number;
}

export interface P2PTradeOffer {
  id: string;
  fromCharId: string;
  fromName: string;
  toCharId: string;
  toName: string;
  itemUid: string;
  itemSnapshot: InventoryItem;
  requestShells: number;
  status: 'pending' | 'accepted' | 'declined' | 'cancelled';
  createdAt: number;
}

export interface QuestProgress {
  id: string;
  order: number;
  titleTh: string;
  descriptionTh: string;
  hintTh: string;
  rewardText: string;
  completed: boolean;
  claimed: boolean;
}
