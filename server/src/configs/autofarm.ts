import type { AutoFarmConfig, AutoFarmTarget } from '../../../shared/src/types.js';
import { MOBS } from './mobs.js';

const mob = (id: string, islands: string[]): AutoFarmTarget => ({
  id,
  kind: 'mob',
  nameTh: `Lv.${MOBS[id].level} ${MOBS[id].nameTh}`,
  islands,
  nightOnly: MOBS[id].isNightOnly,
  drops: MOBS[id].drops.map((d) => d.itemId),
});

const resource = (id: string, nameTh: string, drop: string, islands: string[]): AutoFarmTarget => ({
  id,
  kind: 'resource',
  nameTh,
  islands,
  drops: [drop],
});

/** Everything Auto-Farm can be told to go after. Keep in step with the spawns in worldManager. */
export const AUTOFARM_TARGETS: AutoFarmTarget[] = [
  mob('dodo_boar', ['meadow']),
  mob('compysaur', ['meadow', 'wildwood']),
  mob('wildwood_raptor', ['wildwood']),
  mob('shadow_stalker', ['wildwood']),
  resource('tree', 'ต้นสน', 'wood', ['meadow']),
  resource('rock', 'หินเหล็กไฟ', 'stone', ['meadow']),
  resource('berry_bush', 'พุ่มเบอร์รี่', 'berry', ['meadow', 'wildwood']),
  resource('fiber_plant', 'กอหญ้าเส้นใย', 'fiber', ['meadow', 'wildwood']),
  resource('hardwood', 'ไม้เนื้อแข็งโบราณ', 'hardwood', ['wildwood']),
  resource('iron_ore', 'สายแร่เหล็ก', 'iron_ore', ['wildwood']),
];

const clamp = (value: unknown, min: number, max: number, fallback: number) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
};

/** The config comes straight from the browser, so keep only known, in-range values. */
export function sanitizeAutoFarm(input: any): AutoFarmConfig {
  const cfg = input && typeof input === 'object' ? input : {};
  const skip: unknown[] = Array.isArray(cfg.skipTargets) ? cfg.skipTargets : [];
  return {
    enabled: cfg.enabled === true,
    mode: ['mobs', 'resources', 'both'].includes(cfg.mode) ? cfg.mode : 'both',
    autoEatThreshold: clamp(cfg.autoEatThreshold, 0, 100, 40),
    autoHealThreshold: clamp(cfg.autoHealThreshold, 0, 100, 55),
    skipTargets: AUTOFARM_TARGETS.map((t) => t.id).filter((id) => skip.includes(id)),
    priority: ['mobs', 'resources'].includes(cfg.priority) ? cfg.priority : 'nearest',
    radius: clamp(cfg.radius, 0, 3000, 0),
    stopWhenBagFull: cfg.stopWhenBagFull === true,
  };
}
