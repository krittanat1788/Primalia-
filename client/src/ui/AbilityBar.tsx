import React, { useEffect, useRef, useState } from 'react';
import type { AbilityCooldowns, AbilityDef, AbilityId, CharacterState } from '../../../shared/src/types';
import { AbilityIcon } from './AbilityIcon';

export const ABILITY_KEYS = ['Q', 'E', 'R', 'F'];
export type AbilitySlots = (AbilityId | null)[];
/** When each ability is ready again, by this computer's clock. */
export type AbilityTimers = Partial<Record<AbilityId, { readyAt: number; total: number }>>;

export const toTimers = (cooldowns: AbilityCooldowns): AbilityTimers =>
  Object.fromEntries(Object.entries(cooldowns).map(([id, { left, total }]) => [id, { readyAt: performance.now() + left, total }]));

const EMPTY: AbilitySlots = ABILITY_KEYS.map(() => null);

/** Which ability sits on which key, remembered per character in this browser. */
export function useAbilitySlots(character: CharacterState | null, abilities: AbilityDef[]) {
  const characterId = character?.id;
  const [state, setState] = useState<{ characterId: string; slots: AbilitySlots } | null>(null);
  const known = useRef<{ characterId: string; ids: Set<AbilityId> } | null>(null);
  const learned = character ? abilities.filter((a) => !a.passive && character.abilities[a.id] > 0).map((a) => a.id) : [];
  const learnedKey = learned.join();

  const save = (id: string, slots: AbilitySlots) => {
    localStorage.setItem(`primalia_abilities_${id}`, JSON.stringify(slots));
    setState({ characterId: id, slots });
  };

  useEffect(() => {
    if (!characterId || abilities.length === 0) return;
    let slots = state?.characterId === characterId ? state.slots : null;
    let before = known.current?.characterId === characterId ? known.current.ids : null;
    if (!slots) {
      let saved: unknown = null;
      try {
        saved = JSON.parse(localStorage.getItem(`primalia_abilities_${characterId}`) || 'null');
      } catch {
        // start afresh
      }
      if (Array.isArray(saved)) {
        slots = EMPTY.map((_, i) => (abilities.some((a) => a.id === saved[i]) ? saved[i] : null));
        before = new Set(learned); // one the player took off its key stays off
      }
    }
    // Whatever was just learned takes the first free key
    const next = (slots ?? EMPTY).map((id) => (id && learned.includes(id) ? id : null));
    for (const id of learned) {
      const free = next.indexOf(null);
      if (!before?.has(id) && !next.includes(id) && free >= 0) next[free] = id;
    }
    known.current = { characterId, ids: new Set(learned) };
    save(characterId, next);
  }, [characterId, abilities, learnedKey]);

  const slots = state && state.characterId === characterId ? state.slots : EMPTY;
  const assign = (index: number, id: AbilityId | null) => {
    if (characterId) save(characterId, slots.map((s, i) => (i === index ? id : s === id ? null : s)));
  };
  return { slots, assign };
}

interface AbilityBarProps {
  slots: AbilitySlots;
  abilities: AbilityDef[];
  character: CharacterState;
  timers: AbilityTimers;
  onUse: (id: AbilityId) => void;
  onEmpty: () => void;
}

export const AbilityBar: React.FC<AbilityBarProps> = (props) => {
  const { slots, abilities, character, timers } = props;
  const [pressed, setPressed] = useState<number | null>(null);
  const [now, setNow] = useState(() => performance.now());

  // Count down only while something is cooling
  useEffect(() => {
    const last = Math.max(0, ...Object.values(timers).map((t) => t.readyAt));
    setNow(performance.now());
    if (last <= performance.now()) return;
    const handle = setInterval(() => {
      setNow(performance.now());
      if (performance.now() >= last) clearInterval(handle);
    }, 100);
    return () => clearInterval(handle);
  }, [timers]);

  const activate = (index: number) => {
    setPressed(index);
    setTimeout(() => setPressed((cur) => (cur === index ? null : cur)), 130);
    const id = slots[index];
    if (!id) props.onEmpty();
    else if ((timers[id]?.readyAt ?? 0) <= performance.now()) props.onUse(id);
  };
  const latest = useRef(activate);
  latest.current = activate;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) return;
      // Physical key, so it also works with a Thai keyboard layout
      const index = ABILITY_KEYS.findIndex((key) => e.code === `Key${key}`);
      if (index < 0) return;
      e.preventDefault();
      latest.current(index);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="flex gap-1.5 dst-panel p-1.5 rounded-xl">
      {ABILITY_KEYS.map((key, i) => {
        const def = abilities.find((a) => a.id === slots[i]);
        const timer = def && timers[def.id];
        const left = timer ? Math.max(0, timer.readyAt - now) : 0;
        const cost = def ? Math.ceil(def.energy * (1 - character.energySavePct / 100)) : 0;
        const poor = character.energy < cost;
        return (
          <button
            key={key}
            onClick={(e) => {
              e.currentTarget.blur(); // keep Space/Enter from re-triggering the slot
              activate(i);
            }}
            title={
              def
                ? `${def.nameTh} Lv.${character.abilities[def.id]} — กด ${key} (${cost} Energy)\n${def.levels[character.abilities[def.id] - 1]?.effectTh ?? ''}`
                : `ช่องสกิล ${key} ว่าง — อัปสกิลได้จากหน้าต่างสกิล`
            }
            className={`relative w-10 h-10 sm:w-12 sm:h-12 rounded-full border-2 bg-black/50 flex items-center justify-center overflow-hidden transition ${
              def && !left && !poor ? 'border-amber-500 hover:border-amber-300' : 'border-stone-600 hover:border-stone-400'
            } ${pressed === i ? 'scale-90' : ''}`}
          >
            {def && <AbilityIcon id={def.id} size={36} className={poor ? 'opacity-40 grayscale' : ''} />}
            {timer && left > 0 && (
              <span
                className="absolute inset-0 flex items-center justify-center text-sm font-bold text-white [text-shadow:0_1px_2px_#000,0_0_4px_#000]"
                style={{ background: `conic-gradient(transparent ${(1 - left / timer.total) * 360}deg, rgba(10,8,6,0.78) 0deg)` }}
              >
                {left >= 1000 ? Math.ceil(left / 1000) : (left / 1000).toFixed(1)}
              </span>
            )}
            <span className="absolute bottom-0 inset-x-0 text-center text-[10px] leading-3 font-bold text-amber-200 [text-shadow:0_1px_2px_#000,0_0_3px_#000]">{key}</span>
          </button>
        );
      })}
    </div>
  );
};
