import React from 'react';
import { Crown, Dumbbell, LogOut, Zap } from 'lucide-react';
import type { CharacterState } from '../../../shared/src/types';
import { FACE } from './Minimap';

const Portrait: React.FC<{ skin: string; level: number }> = ({ skin, level }) => {
  const { file, crop } = FACE[skin] ?? FACE.default;
  const [x, y, side] = crop;
  return (
    <div className="ink-portrait relative w-[62px] h-[62px] shrink-0">
      <div className="absolute inset-[6px] rounded-full overflow-hidden bg-[#e9dab8]">
        <img
          src={`/assets/sprites/${file}.png`}
          alt=""
          draggable={false}
          className="block max-w-none"
          style={{ width: `${100 / side}%`, transform: `translate(${-x * 100}%, ${-y * 100}%)` }}
        />
      </div>
      <span className="ink-level absolute -bottom-1.5 left-1/2 -translate-x-1/2" title={`เลเวล ${level}`}>
        {level}
      </span>
    </div>
  );
};

interface InkBarProps {
  label: string;
  value: number;
  max: number;
  color: string;
  big?: boolean;
  /** Pulse when the value drops this low (fraction of max) */
  warnBelow?: number;
}

const InkBar: React.FC<InkBarProps> = ({ label, value, max, color, big, warnBelow = 0 }) => {
  const fraction = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={max}
      className={`ink-bar ${big ? 'h-[22px] text-[11px]' : 'h-[17px] text-[10px]'} ${fraction < warnBelow ? 'ink-bar-warn' : ''}`}
    >
      <div className="ink-bar-fill" style={{ width: `${fraction * 100}%`, backgroundColor: color }} />
      <div className="ink-bar-text">
        <span>{label}</span>
        <span>
          {value}/{max}
        </span>
      </div>
    </div>
  );
};

interface PointsButtonProps {
  Icon: typeof Zap;
  label: string;
  points: number; // waiting to be spent
  onClick: () => void;
}

const PointsButton: React.FC<PointsButtonProps> = ({ Icon, label, points, onClick }) => (
  <button
    onClick={onClick}
    className={`flex items-center justify-center gap-1.5 rounded-lg py-1 text-[11px] font-bold ${
      points > 0 ? 'bg-amber-700 hover:bg-amber-600 text-white' : 'dst-button text-stone-300'
    }`}
  >
    <Icon className="w-3.5 h-3.5" />
    {points > 0 ? `${label} +${points}` : label}
  </button>
);

interface StatPanelProps {
  character: CharacterState;
  isVip: boolean;
  onOpenStats: () => void;
  onOpenAbilities: () => void;
  onLogout: () => void;
}

export const StatPanel: React.FC<StatPanelProps> = ({ character: c, isVip, onOpenStats, onOpenAbilities, onLogout }) => (
  <div className="pointer-events-auto dst-panel rounded-xl px-3.5 py-3 w-[292px]">
    <div className="flex items-center gap-3">
      <Portrait skin={c.skin} level={c.level} />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5">
          <span className="font-display text-sm font-bold text-amber-100 truncate">{c.name}</span>
          {isVip && <Crown className="w-3.5 h-3.5 shrink-0 text-amber-400" />}
          <button
            onClick={onLogout}
            title="ออกจากระบบ"
            aria-label="ออกจากระบบ"
            className="ml-auto p-1 rounded hover:bg-stone-800 text-stone-400 hover:text-red-300"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
        <div className="text-[10px] text-stone-300 mb-1.5">
          ATK {c.atk} • DEF {c.def} • Gather Lv.{c.skills.gather.level}
        </div>
        <InkBar label="HP" value={c.hp} max={c.maxHp} color="#a82a20" big warnBelow={0.3} />
      </div>
    </div>
    <div className="grid grid-cols-2 gap-x-2 gap-y-1.5 mt-3">
      <InkBar label="ความหิว" value={c.hunger} max={c.maxHunger} color="#a8641c" warnBelow={0.2} />
      <InkBar label="Energy" value={c.energy} max={c.maxEnergy} color="#8a6d1f" />
      <InkBar label="แรง Auto" value={c.fatigue} max={c.maxFatigue} color="#55703f" />
      <InkBar label="EXP" value={c.exp} max={c.nextLevelExp} color="#3f6a80" />
      <PointsButton Icon={Dumbbell} label="สเตตัส" points={c.statPoints} onClick={onOpenStats} />
      <PointsButton Icon={Zap} label="สกิล" points={c.abilityPoints} onClick={onOpenAbilities} />
    </div>
  </div>
);
