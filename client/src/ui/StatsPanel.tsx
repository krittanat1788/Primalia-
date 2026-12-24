import React, { useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import type { CharacterState, CharacterStats, StatDef, StatId } from '../../../shared/src/types';
import { ConfirmPoints, ResetPoints } from './PointControls';

interface StatsPanelProps {
  character: CharacterState;
  stats: StatDef[];
  onAllocate: (adds: CharacterStats) => Promise<boolean>;
  onReset: () => void;
}

const NONE: CharacterStats = { power: 0, toughness: 0, agility: 0, craft: 0 };
const tidy = (n: number) => String(Math.round(n * 10) / 10);

const Total: React.FC<{ label: string; value: React.ReactNode }> = ({ label, value }) => (
  <div className="rounded-lg bg-black/30 border border-stone-700/80 px-2.5 py-1.5">
    <div className="text-[10px] text-stone-400">{label}</div>
    <div className="text-sm font-bold text-amber-100">{value}</div>
  </div>
);

export const StatsPanel: React.FC<StatsPanelProps> = ({ character: c, stats, onAllocate, onReset }) => {
  const [adds, setAdds] = useState(NONE);
  const [busy, setBusy] = useState(false);
  const chosen = Object.values(adds).reduce((a, b) => a + b, 0);
  const left = c.statPoints - chosen;
  const placed = Object.values(c.stats).some((n) => n > 0);
  const change = (id: StatId, by: number) => setAdds((a) => ({ ...a, [id]: a[id] + by }));

  return (
    <div className="space-y-3 text-xs">
      <div className="flex items-center justify-between gap-3">
        <span className="text-stone-300">ได้ 3 แต้มทุกครั้งที่เลเวลขึ้น</span>
        <span className="text-sm font-bold text-amber-300" aria-live="polite">
          เหลือ {left} แต้ม
        </span>
      </div>

      <div className="space-y-2">
        {stats.map((s) => {
          const value = c.stats[s.id] + adds[s.id];
          return (
            <div key={s.id} className="flex items-center gap-3 rounded-xl border border-stone-700/80 bg-black/25 px-3 py-2">
              <div className="flex-1 min-w-0">
                <div className="flex items-baseline gap-2">
                  <span className="text-sm font-bold text-amber-100">{s.nameTh}</span>
                  <span className="text-[11px] text-stone-400">{s.descriptionTh}</span>
                </div>
                <div className="mt-0.5 flex flex-wrap gap-x-3 text-[11px] text-stone-300">
                  {s.effects.map((e) => (
                    <span key={e.labelTh}>
                      {e.labelTh} +{tidy(value * e.perPoint)}
                      {e.unit}{' '}
                      <span className="text-stone-500">
                        ({tidy(e.perPoint)}
                        {e.unit}/แต้ม)
                      </span>
                    </span>
                  ))}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  onClick={() => change(s.id, -1)}
                  disabled={busy || adds[s.id] === 0}
                  aria-label={`ลด ${s.nameTh}`}
                  className="dst-button rounded-lg p-1.5 disabled:opacity-35"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className={`w-14 text-center text-sm font-bold ${adds[s.id] ? 'text-emerald-300' : 'text-amber-100'}`}>
                  {value}
                  <span className="text-[10px] font-normal text-stone-500">/{s.cap}</span>
                </span>
                <button
                  onClick={() => change(s.id, 1)}
                  disabled={busy || left <= 0 || value >= s.cap}
                  aria-label={`เพิ่ม ${s.nameTh}`}
                  className="dst-button rounded-lg p-1.5 disabled:opacity-35"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <ConfirmPoints
        chosen={chosen}
        busy={busy}
        onCancel={() => setAdds(NONE)}
        onConfirm={async () => {
          setBusy(true);
          if (await onAllocate(adds)) setAdds(NONE);
          setBusy(false);
        }}
      />

      <div>
        <div className="mb-1.5 font-bold text-amber-200">ค่าปัจจุบัน (รวมอุปกรณ์)</div>
        <div className="grid grid-cols-3 gap-1.5">
          <Total label="HP สูงสุด" value={c.maxHp} />
          <Total label="ATK" value={c.atk} />
          <Total label="DEF" value={c.def} />
          <Total label="พลังเก็บของ" value={c.gatherPower} />
          <Total label="เดินเร็ว" value={`+${tidy(c.moveSpeedPct)}%`} />
          <Total label="โจมตีเร็ว" value={`+${tidy(c.attackSpeedPct)}%`} />
        </div>
      </div>

      {placed && (
        <ResetPoints
          what="สเตตัส"
          hint="อยากเปลี่ยนสายเล่น? ล้างแต้มแล้วลงใหม่ได้"
          cost={c.statResetCost}
          shells={c.shells}
          onReset={() => {
            setAdds(NONE);
            onReset();
          }}
        />
      )}
    </div>
  );
};
