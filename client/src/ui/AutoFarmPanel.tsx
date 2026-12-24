import React from 'react';
import { Check, Sparkles } from 'lucide-react';
import type { AutoFarmConfig, AutoFarmTarget, CharacterState, IslandDef, ItemDef } from '../../../shared/src/types';
import { ItemIcon } from './ItemIcon';

interface AutoFarmPanelProps {
  character: CharacterState;
  targets: AutoFarmTarget[];
  islands: IslandDef[];
  itemsMap: Record<string, ItemDef>;
  isVip: boolean;
  onUpdate: (cfg: AutoFarmConfig) => void;
}

const isWanted = (cfg: AutoFarmConfig, t: AutoFarmTarget) =>
  !cfg.skipTargets?.includes(t.id) && cfg.mode !== (t.kind === 'mob' ? 'resources' : 'mobs');

/** True when Auto would find something to do on this island. */
export const hasAutoWork = (cfg: AutoFarmConfig, targets: AutoFarmTarget[], islandId: string) =>
  targets.some((t) => t.islands.includes(islandId) && isWanted(cfg, t));

const optionClass = (active: boolean) =>
  `px-3 py-2 rounded-lg border text-xs font-semibold transition ${
    active ? 'bg-amber-900/60 border-amber-400 text-amber-100' : 'bg-black/40 border-stone-700 text-stone-300 hover:border-stone-500'
  }`;

const Choice = <T extends string | number>(props: {
  title: string;
  hint?: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) => (
  <div>
    <div className="text-xs font-bold text-amber-200 mb-1.5">{props.title}</div>
    <div className="flex flex-wrap gap-1.5">
      {props.options.map((o) => (
        <button key={o.value} onClick={() => props.onChange(o.value)} className={optionClass(props.value === o.value)}>
          {o.label}
        </button>
      ))}
    </div>
    {props.hint && <div className="text-[11px] text-stone-400 mt-1">{props.hint}</div>}
  </div>
);

const Threshold: React.FC<{ label: string; color: string; value: number; max: number; onChange: (v: number) => void }> = (props) => (
  <label className="block text-xs text-stone-300">
    <span className="flex justify-between">
      <span>{props.label}</span>
      <span className="font-bold" style={{ color: props.color }}>
        {props.value === 0 ? 'ปิด' : `ต่ำกว่า ${props.value}%`}
      </span>
    </span>
    <input
      type="range"
      min={0}
      max={props.max}
      step={5}
      value={props.value}
      onChange={(e) => props.onChange(Number(e.target.value))}
      onPointerUp={(e) => e.currentTarget.blur()} // give the walking keys back
      className="w-full mt-2"
      style={{ accentColor: props.color }}
    />
  </label>
);

export const AutoFarmPanel: React.FC<AutoFarmPanelProps> = ({ character, targets, islands, itemsMap, isVip, onUpdate }) => {
  const cfg = character.autoFarm;
  const update = (patch: Partial<AutoFarmConfig>) => onUpdate({ ...cfg, ...patch });

  // The old mob/resource mode is folded into the per-target choice
  const choose = (wanted: (t: AutoFarmTarget) => boolean) =>
    update({ mode: 'both', skipTargets: targets.filter((t) => !wanted(t)).map((t) => t.id) });
  const toggle = (id: string) => choose((t) => (t.id === id ? !isWanted(cfg, t) : isWanted(cfg, t)));
  const matches = (wanted: (t: AutoFarmTarget) => boolean) => targets.every((t) => isWanted(cfg, t) === wanted(t));

  const presets: { label: string; wanted: (t: AutoFarmTarget) => boolean }[] = [
    { label: 'ทำทุกอย่าง', wanted: () => true },
    { label: 'ล่ามอนสเตอร์อย่างเดียว', wanted: (t) => t.kind === 'mob' },
    { label: 'เก็บทรัพยากรอย่างเดียว', wanted: (t) => t.kind === 'resource' },
  ];

  const atHome = character.islandId === 'home';
  const hasWork = hasAutoWork(cfg, targets, character.islandId);
  const canStart = cfg.enabled || hasWork;

  const renderTarget = (t: AutoFarmTarget) => {
    const on = isWanted(cfg, t);
    const here = t.islands.includes(character.islandId);
    return (
      <button
        key={t.id}
        role="checkbox"
        aria-checked={on}
        onClick={() => toggle(t.id)}
        className={`p-2 rounded-xl border flex items-center gap-2.5 text-left transition ${
          on ? 'bg-amber-900/40 border-amber-500' : 'bg-black/40 border-stone-700 hover:border-stone-500'
        }`}
      >
        <img
          src={`/assets/sprites/${t.kind === 'mob' ? 'mob' : 'res'}_${t.id}.png`}
          alt=""
          draggable={false}
          className={`w-11 h-11 object-contain shrink-0 ${on ? '' : 'opacity-40 grayscale'}`}
        />
        <span className="min-w-0 flex-1">
          <span className={`block text-xs font-bold leading-snug ${on ? 'text-amber-100' : 'text-stone-400'}`}>{t.nameTh}</span>
          <span className="flex items-center gap-1 mt-0.5">
            {t.drops.map((id) => itemsMap[id] && (
              <span key={id} title={itemsMap[id].nameTh}>
                <ItemIcon def={itemsMap[id]} size={20} className="block" />
              </span>
            ))}
            {t.nightOnly && <span className="text-[10px] text-purple-300">กลางคืน</span>}
          </span>
          {!here && !atHome && (
            <span className="block text-[10px] text-stone-500 truncate">
              ไม่มีบนเกาะนี้
            </span>
          )}
        </span>
        <span
          className={`w-5 h-5 rounded border flex items-center justify-center shrink-0 ${
            on ? 'bg-amber-500 border-amber-300 text-black' : 'border-stone-600'
          }`}
        >
          {on && <Check className="w-3.5 h-3.5" strokeWidth={3} />}
        </span>
      </button>
    );
  };

  const islandName = islands.find((i) => i.id === character.islandId)?.nameTh ?? '';
  const sorted = [...targets].sort(
    (a, b) => Number(b.islands.includes(character.islandId)) - Number(a.islands.includes(character.islandId))
  );

  return (
    <div className="space-y-4">
      <div className="p-4 rounded-xl bg-amber-950/30 border border-amber-700/50 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="font-bold text-amber-200 flex items-center gap-2">
            <Sparkles className="w-4 h-4" /> สถานะ Auto-Farm: {cfg.enabled ? 'กำลังทำงาน' : 'ปิดอยู่'}
          </div>
          <div className="text-xs text-stone-300 mt-0.5">
            Fatigue คงเหลือ: <span className="font-bold text-amber-300">{character.fatigue}/{character.maxFatigue}</span>{' '}
            {isVip ? '(โบนัส Monthly Pass +60)' : '(อัปเกรด Monthly Pass เพื่อเพิ่มเป็น 160)'}
          </div>
          {atHome ? (
            <div className="text-xs text-orange-300 mt-1">ใช้ Auto บนเกาะบ้านไม่ได้ ตั้งค่าไว้ก่อน แล้วไปเริ่มบนเกาะป่า</div>
          ) : (
            !hasWork && <div className="text-xs text-orange-300 mt-1">สิ่งที่เลือกไว้ไม่มีบน{islandName} เลือกเพิ่มอย่างน้อย 1 อย่าง</div>
          )}
        </div>
        <button
          disabled={!canStart}
          onClick={() => update({ enabled: !cfg.enabled })}
          className={`px-5 py-2.5 rounded-xl font-bold text-sm transition text-white disabled:opacity-40 disabled:cursor-not-allowed ${
            cfg.enabled ? 'bg-red-700 hover:bg-red-600' : 'bg-emerald-600 hover:bg-emerald-500'
          }`}
        >
          {cfg.enabled ? 'หยุด Auto-Farm' : 'เริ่ม Auto-Farm ทันที'}
        </button>
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-bold text-amber-200 mr-1">ให้ตัวละครทำอะไร</span>
          {presets.map((p) => (
            <button key={p.label} onClick={() => choose(p.wanted)} className={optionClass(matches(p.wanted))}>
              {p.label}
            </button>
          ))}
        </div>
        {(['mob', 'resource'] as const).map((kind) => (
          <div key={kind}>
            <div className="text-[11px] font-semibold text-stone-400 mb-1.5">{kind === 'mob' ? 'มอนสเตอร์ที่จะล่า' : 'ทรัพยากรที่จะเก็บ'}</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
              {sorted.filter((t) => t.kind === kind).map(renderTarget)}
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-xl bg-black/40 border border-stone-700/70">
        <Choice
          title="ทำอะไรก่อน"
          value={cfg.priority ?? 'nearest'}
          options={[
            { value: 'nearest', label: 'ใกล้สุดก่อน' },
            { value: 'mobs', label: 'มอนสเตอร์ก่อน' },
            { value: 'resources', label: 'ทรัพยากรก่อน' },
          ]}
          onChange={(priority) => update({ priority })}
        />
        <Choice
          title="ระยะทำงาน"
          hint="วัดจากจุดที่กดเริ่ม Auto"
          value={cfg.radius ?? 0}
          options={[
            { value: 300, label: 'ใกล้ๆ' },
            { value: 600, label: 'ปานกลาง' },
            { value: 0, label: 'ทั้งเกาะ' },
          ]}
          onChange={(radius) => update({ radius })}
        />
        <Threshold label="กินอาหารเองเมื่อ Hunger" color="#fbbf24" value={cfg.autoEatThreshold} max={90} onChange={(v) => update({ autoEatThreshold: v })} />
        <Threshold label="ใช้ยาเองเมื่อ HP" color="#34d399" value={cfg.autoHealThreshold} max={90} onChange={(v) => update({ autoHealThreshold: v })} />
        <Choice
          title="เมื่อกระเป๋าเต็ม"
          value={cfg.stopWhenBagFull ? 'stop' : 'continue'}
          options={[
            { value: 'continue', label: 'ทำต่อ (ของที่ล้นจะหาย)' },
            { value: 'stop', label: 'หยุด Auto' },
          ]}
          onChange={(v) => update({ stopWhenBagFull: v === 'stop' })}
        />
        <div className="text-[11px] text-stone-400 md:col-span-2">
          ตอนกลางคืน Auto จะจุดคบเพลิงจากกระเป๋าเอง ถ้าไม่มีจะกลับไปรอที่กองไฟจนเช้า และจะหยุดเมื่อหิวจนหมดแล้วไม่มีอะไรกิน ถ้าถูกโจมตีจะสู้กลับเสมอ แม้เป็นมอนสเตอร์ที่ไม่ได้เลือกไว้
        </div>
      </div>
    </div>
  );
};
