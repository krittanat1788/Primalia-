import React, { useEffect, useRef, useState } from 'react';
import type { InventoryItem, ItemDef } from '../../../shared/src/types';
import { ItemIcon } from './ItemIcon';

export const HOTBAR_SIZE = 8;

export interface HotbarSlot {
  uid: string;
  itemId: string;
}
export type HotbarSlots = (HotbarSlot | null)[];

const EQUIP = ['weapon', 'tool', 'armor', 'light'];
const FILL_ORDER = [...EQUIP, 'consumable', 'food', 'structure'];

export const isHotbarItem = (def: ItemDef) => FILL_ORDER.includes(def.category);

/** Whether this slot already stands for the item; all stacks of one consumable share a slot. */
export const slotHolds = (slot: HotbarSlot | null, item: InventoryItem, def: ItemDef | undefined) =>
  Boolean(slot && (slot.uid === item.uid || (slot.itemId === item.itemId && def && !EQUIP.includes(def.category))));

/** The exact item if still owned, otherwise another stack of the same kind. */
export function resolveSlot(slot: HotbarSlot | null, inventory: InventoryItem[]): InventoryItem | null {
  if (!slot) return null;
  return inventory.find((i) => i.uid === slot.uid) ?? inventory.find((i) => i.itemId === slot.itemId) ?? null;
}

function loadSlots(key: string): HotbarSlots | null {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || 'null');
    if (!Array.isArray(saved)) return null;
    return Array.from({ length: HOTBAR_SIZE }, (_, i) => (saved[i]?.uid && saved[i]?.itemId ? saved[i] : null));
  } catch {
    return null;
  }
}

/** Slot layout, remembered per character in this browser. */
export function useHotbar(characterId: string | undefined, inventory: InventoryItem[], itemsMap: Record<string, ItemDef>) {
  const [state, setState] = useState<{ characterId: string; slots: HotbarSlots } | null>(null);
  const ready = Boolean(characterId && state?.characterId === characterId);

  useEffect(() => {
    if (!characterId || ready) return;
    const saved = loadSlots(`primalia_hotbar_${characterId}`);
    if (saved) {
      setState({ characterId, slots: saved });
      return;
    }
    // First visit: fill with whatever usable gear the player already carries
    if (inventory.length === 0 || Object.keys(itemsMap).length === 0) return;
    const usable = inventory
      .filter((i) => itemsMap[i.itemId] && isHotbarItem(itemsMap[i.itemId]))
      .sort((a, b) => FILL_ORDER.indexOf(itemsMap[a.itemId].category) - FILL_ORDER.indexOf(itemsMap[b.itemId].category))
      .filter((item, i, all) => !all.slice(0, i).some((prev) => slotHolds(prev, item, itemsMap[item.itemId])));
    setState({
      characterId,
      slots: Array.from({ length: HOTBAR_SIZE }, (_, i) => (usable[i] ? { uid: usable[i].uid, itemId: usable[i].itemId } : null)),
    });
  }, [characterId, ready, inventory, itemsMap]);

  const slots: HotbarSlots = ready ? state!.slots : Array(HOTBAR_SIZE).fill(null);

  const assign = (index: number, item: InventoryItem | null) => {
    if (!characterId) return;
    const next = slots.map((s, i) => {
      if (i === index) return item ? { uid: item.uid, itemId: item.itemId } : null;
      return item && slotHolds(s, item, itemsMap[item.itemId]) ? null : s; // an item sits in one slot only
    });
    localStorage.setItem(`primalia_hotbar_${characterId}`, JSON.stringify(next));
    setState({ characterId, slots: next });
  };

  return { slots, assign };
}

interface HotbarProps {
  slots: HotbarSlots;
  inventory: InventoryItem[];
  itemsMap: Record<string, ItemDef>;
  buildItemUid: string | null;
  onActivate: (item: InventoryItem, def: ItemDef) => void;
  onClear: (index: number) => void;
  onEmpty: () => void;
}

export const Hotbar: React.FC<HotbarProps> = (props) => {
  const { slots, inventory, itemsMap, buildItemUid } = props;
  const [pressed, setPressed] = useState<number | null>(null);

  const activate = (index: number) => {
    setPressed(index);
    setTimeout(() => setPressed((cur) => (cur === index ? null : cur)), 130);
    const item = resolveSlot(slots[index], inventory);
    const def = item && itemsMap[item.itemId];
    if (item && def) props.onActivate(item, def);
    else if (!slots[index]) props.onEmpty();
  };

  const latest = useRef(activate);
  latest.current = activate;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.altKey || e.metaKey) return;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) return;
      // Physical key, so it also works with a Thai keyboard layout
      const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
      const index = digit ? Number(digit[1]) - 1 : -1;
      if (index < 0 || index >= HOTBAR_SIZE) return;
      e.preventDefault();
      latest.current(index);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="flex gap-1.5 dst-panel p-1.5 rounded-xl">
      {slots.map((slot, i) => {
        const item = resolveSlot(slot, inventory);
        const def = slot ? itemsMap[slot.itemId] : undefined;
        const active = Boolean(item && (item.equippedSlot || item.uid === buildItemUid));
        const isGear = def && EQUIP.includes(def.category);
        const count = slot && !isGear ? inventory.filter((x) => x.itemId === slot.itemId).reduce((n, x) => n + x.quantity, 0) : 0;
        return (
          <button
            key={i}
            onClick={(e) => {
              e.currentTarget.blur(); // keep Space/Enter from re-triggering the slot
              activate(i);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              if (slot) props.onClear(i);
            }}
            title={def ? `${def.nameTh} — กด ${i + 1} (คลิกขวาเพื่อเอาออก)` : `ช่อง ${i + 1} ว่าง — ตั้งได้จากกระเป๋า`}
            className={`relative w-10 h-10 sm:w-12 sm:h-12 rounded-lg border-2 bg-black/50 flex items-center justify-center transition ${
              active ? 'border-amber-400 shadow-[0_0_10px_rgba(245,158,11,0.45)]' : 'border-stone-600 hover:border-stone-400'
            } ${pressed === i ? 'scale-90' : ''}`}
          >
            {def && <ItemIcon def={def} size={36} className={item ? '' : 'opacity-30 grayscale'} />}
            <span className="absolute top-0 left-1 text-[10px] font-bold text-amber-200 [text-shadow:0_1px_2px_#000,0_0_3px_#000]">{i + 1}</span>
            {def && !isGear && (
              <span className="absolute bottom-0 right-1 text-[11px] font-bold text-white [text-shadow:0_1px_2px_#000,0_0_3px_#000]">{count}</span>
            )}
            {item?.maxDurability ? (
              <span className="absolute bottom-0.5 inset-x-1 h-1 rounded bg-stone-900 overflow-hidden">
                <span
                  className={`block h-full ${(item.durability ?? 0) / item.maxDurability > 0.25 ? 'bg-emerald-400' : 'bg-red-500'}`}
                  style={{ width: `${((item.durability ?? 0) / item.maxDurability) * 100}%` }}
                />
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
};
