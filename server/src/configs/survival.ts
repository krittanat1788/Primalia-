import type { StructureState } from '../../../shared/src/types.js';

/** How far each fire keeps the dark away, in world pixels. Keep in step with client/src/game/nightLight.ts. */
export const FIRE_LIGHT: Partial<Record<StructureState['type'], number>> = { campfire: 230, torch_post: 270 };
export const TORCH_LIGHT = 200;

// Night lasts about 50 seconds: long enough to be fatal, short enough to survive one mistake
export const DARK_GRACE_SECONDS = 7;
export const DARK_HIT_EVERY_SECONDS = 5;
export const DARK_HIT_PCT = 0.2; // of max HP

// Per 6-second hunger tick, so an empty stomach takes about two minutes to knock someone out
export const STARVE_HIT_PCT = 0.05; // of max HP

/** Nobody wakes up at camp hungrier than this, or starving would only repeat itself */
export const WAKE_HUNGER_PCT = 0.3;
