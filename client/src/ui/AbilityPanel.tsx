import React, { useState } from 'react';
import { ArrowRight, Lock, Minus, Plus } from 'lucide-react';
import type { AbilityDef, AbilityId, CharacterState } from '../../../shared/src/types';
import { ABILITY_KEYS, type AbilitySlots } from './AbilityBar';
import { AbilityIcon } from './AbilityIcon';
import { ConfirmPoints, ResetPoints } from './PointControls';

export type AbilityAdds = Partial<Record<AbilityId, number>>;

interface AbilityPanelProps {
  character: CharacterState;
  abilities: AbilityDef[];
  slots: AbilitySlots;
  onAssign: (index: number, id: AbilityId | null) => void;
  onLearn: (adds: AbilityAdds) => Promise<boolean>;
  onReset: () => void;
}

const BRANCHES: { id: AbilityDef['branch']; nameTh: string }[] = [
  { id: 'hunt', nameTh: 'ล่า' },
  { id: 'protect', nameTh: 'ป้องกัน' },
  { id: 'move', nameTh: 'เคลื่อนไหว' },
  { id: 'gather', nameTh: 'เก็บของ' },
];

export const AbilityPanel: React.FC<AbilityPanelProps> = ({ character: c, abilities, slots, onAssign, onLearn, onReset }) => {
  const [adds, setAdds] = useState<AbilityAdds>({});
  const [busy, setBusy] = useState(false);
  const chosen = Object.values(adds).reduce((a, b) => a + b, 0);
  const left = c.abilityPoints - chosen;
  const total = (id: AbilityId) => c.abilities[id] + (adds[id] ?? 0);
  const change = (id: AbilityId, by: number) => setAdds((a) => ({ ...a, [id]: (a[id] ?? 0) + by }));

  const card = (a: AbilityDef) => {
    const level = total(a.id);
    const base = a.needs && abilities.find((b) => b.id === a.needs!.id);
    const locked = Boolean(a.needs && total(a.needs.id) < a.needs.level);
    // The second ability of a branch leans on the first
    const holdsUp = abilities.some((b) => b.needs?.id === a.id && total(b.id) > 0 && level - 1 < b.needs.level);
    const now = a.levels[level - 1];
    const next = a.levels[level];
    return (
      <div className={`flex-1 min-w-0 rounded-xl border px-2.5 py-2 ${level > 0 ? 'border-amber-600/80 bg-amber-950/25' : 'border-stone-700/80 bg-black/25'}`}>
        <div className="flex items-start gap-2.5">
          <AbilityIcon id={a.id} size={46} className={level > 0 ? '' : 'opacity-60 grayscale'} />
          <div className="flex-1 min-w-0">
            <div className="flex items-baseline gap-1.5">
              <span className="text-sm font-bold text-amber-100">{a.nameTh}</span>
              {a.passive && <span className="text-[10px] text-sky-300">ติดตัว</span>}
            </div>
            <div className="text-[11px] leading-snug text-stone-400">{a.descriptionTh}</div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={() => change(a.id, -1)}
              disabled={busy || !adds[a.id] || holdsUp}
              aria-label={`ลด ${a.nameTh}`}
              className="dst-button rounded-lg p-1 disabled:opacity-35"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span className={`w-8 text-center text-sm font-bold ${adds[a.id] ? 'text-emerald-300' : 'text-amber-100'}`}>
              {level}
              <span className="text-[10px] font-normal text-stone-500">/{a.levels.length}</span>
            </span>
            <button
              onClick={() => change(a.id, 1)}
              disabled={busy || left <= 0 || locked || !next}
              aria-label={`เพิ่ม ${a.nameTh}`}
              className="dst-button rounded-lg p-1 disabled:opacity-35"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
        <div className="mt-1.5 text-[11px] leading-snug">
          {now && <div className="text-stone-200">{now.effectTh}</div>}
          {next && !locked && (
            <div className="text-emerald-300/90">
              Lv.{level + 1}: {next.effectTh}
            </div>
          )}
          {locked && base && (
            <div className="flex items-center gap-1 text-stone-400">
              <Lock className="w-3 h-3" /> ต้องมี {base.nameTh} Lv.{a.needs!.level}
            </div>
          )}
          {!a.passive && (
            <div className="text-stone-500">
              {a.energy} Energy • รอ {(now ?? a.levels[0]).cooldownMs / 1000} วิ
            </div>
          )}
        </div>
        {!a.passive && c.abilities[a.id] > 0 && (
          <div className="mt-1.5 flex items-center gap-1 text-[11px] text-stone-400">
            ปุ่ม
            {ABILITY_KEYS.map((key, i) => {
              const here = slots[i] === a.id;
              return (
                <button
                  key={key}
                  onClick={() => onAssign(i, here ? null : a.id)}
                  aria-pressed={here}
                  title={here ? 'เอาออกจากปุ่มนี้' : `ใส่ที่ปุ่ม ${key}`}
                  className={`w-6 h-6 rounded border font-bold ${
                    here
                      ? 'bg-amber-600 border-amber-300 text-white'
                      : slots[i]
                      ? 'bg-stone-800 border-stone-500 text-stone-200 hover:border-amber-400'
                      : 'bg-black/40 border-stone-700 text-stone-500 hover:border-amber-400'
                  }`}
                >
                  {key}
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3 text-xs">
      <div className="flex items-center justify-between gap-3">
        <span className="text-stone-300">ได้ 1 แต้มสกิลทุกครั้งที่เลเวลขึ้น แยกจากแต้มสเตตัส</span>
        <span className="text-sm font-bold text-amber-300" aria-live="polite">
          เหลือ {left} แต้ม
        </span>
      </div>

      {BRANCHES.map((b) => {
        const [first, second] = abilities.filter((a) => a.branch === b.id);
        if (!first || !second) return null;
        return (
          <div key={b.id}>
            <div className="mb-1 font-bold text-amber-200">{b.nameTh}</div>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-1.5">
              {card(first)}
              <ArrowRight className="hidden sm:block w-4 h-4 shrink-0 text-stone-500" />
              {card(second)}
            </div>
          </div>
        );
      })}

      {/* In reach wherever the window is scrolled to */}
      <div className="sticky -bottom-3.5 -mx-1 rounded-lg bg-[#1c1713] px-1 pt-1 pb-3">
        <ConfirmPoints
          chosen={chosen}
          busy={busy}
          onCancel={() => setAdds({})}
          onConfirm={async () => {
            setBusy(true);
            if (await onLearn(adds)) setAdds({});
            setBusy(false);
          }}
        />
      </div>

      {Object.values(c.abilities).some((n) => n > 0) && (
        <ResetPoints
          what="สกิล"
          hint="อยากลองสกิลอื่น? ล้างแล้วลงใหม่ได้ สเตตัสไม่หาย"
          cost={c.abilityResetCost}
          shells={c.shells}
          onReset={() => {
            setAdds({});
            onReset();
          }}
        />
      )}
    </div>
  );
};
