import React from 'react';
import type { AbilityDef, ItemDef, StarterChoices, StatDef } from '../../../shared/src/types';
import { AbilityIcon } from './AbilityIcon';
import { ItemIcon } from './ItemIcon';
import { FACE } from './Minimap';

/** Everything the sign-up form shows about the game, from the server. */
export interface CreatorConfigs {
  starters: StarterChoices;
  items: ItemDef[];
  stats: StatDef[];
  abilities: AbilityDef[];
}

const picture = (skin: string) => `/assets/sprites/${(FACE[skin] ?? FACE.default).file}.png`;

const choiceClass = (chosen: boolean) =>
  chosen ? 'border-amber-400 bg-amber-950/45 shadow-[0_0_10px_rgba(245,158,11,0.3)]' : 'border-stone-700 bg-black/30 hover:border-stone-500';

interface ChoiceProps {
  value: string;
  onChange: (id: string) => void;
}

export const LookPicker: React.FC<ChoiceProps & { starters: StarterChoices }> = ({ starters, value, onChange }) => (
  <fieldset>
    <legend className="text-sm font-bold text-amber-200">รูปลักษณ์</legend>
    <p className="mb-2 text-[11px] text-stone-400">เลือกฟรี 1 แบบ ที่เหลือซื้อเพิ่มในร้านค้าได้</p>
    <div className="grid grid-cols-3 gap-2">
      {starters.skins.map((s) => (
        <button
          key={s.id}
          type="button"
          aria-pressed={value === s.id}
          onClick={() => onChange(s.id)}
          className={`rounded-xl border-2 p-1.5 transition ${choiceClass(value === s.id)}`}
        >
          <span className="flex h-32 md:h-44 items-end justify-center rounded-lg bg-[#e9dab8] px-1 pt-1.5">
            <img src={picture(s.id)} alt="" draggable={false} className="max-h-full object-contain" />
          </span>
          <span className="mt-1 block text-xs font-bold text-amber-100">{s.nameTh}</span>
        </button>
      ))}
    </div>
  </fieldset>
);

export const PathPicker: React.FC<ChoiceProps & { configs: CreatorConfigs }> = ({ configs, value, onChange }) => (
  <fieldset>
    <legend className="text-sm font-bold text-amber-200">สายเริ่มต้น</legend>
    <p className="mb-2 text-[11px] text-stone-400">ไม่ใช่อาชีพ ทุกสายใช้ของและอัปได้ทุกอย่าง ล้างแต้มเปลี่ยนสายได้ภายหลัง</p>
    <div className="space-y-2">
      {configs.starters.paths.map((p) => {
        const [ability] = configs.abilities.filter((a) => p.abilities[a.id]);
        return (
          <button
            key={p.id}
            type="button"
            aria-pressed={value === p.id}
            onClick={() => onChange(p.id)}
            className={`flex w-full items-center gap-3 rounded-xl border-2 px-2.5 py-2 text-left transition ${choiceClass(value === p.id)}`}
          >
            {ability && <AbilityIcon id={ability.id} size={52} />}
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-sm font-bold text-amber-100">{p.nameTh}</span>
                <span className="text-[11px] text-stone-400">{p.descriptionTh}</span>
              </span>
              <span className="block text-[11px] text-emerald-300">
                {configs.stats
                  .filter((s) => p.stats[s.id])
                  .map((s) => `${s.nameTh} +${p.stats[s.id]}`)
                  .join(' • ')}
                {ability && ` • สกิล ${ability.nameTh}`}
              </span>
              <span className="mt-1 flex flex-wrap gap-x-2.5 text-[11px] text-stone-300">
                {p.items.map((i) => {
                  const def = configs.items.find((d) => d.id === i.itemId);
                  return (
                    def && (
                      <span key={i.itemId} className="inline-flex items-center gap-1">
                        <ItemIcon def={def} size={20} /> {def.nameTh}
                        {i.quantity > 1 && ` x${i.quantity}`}
                      </span>
                    )
                  );
                })}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  </fieldset>
);
