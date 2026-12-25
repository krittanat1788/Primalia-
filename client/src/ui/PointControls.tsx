import React, { useState } from 'react';

interface ConfirmPointsProps {
  chosen: number;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Points are lined up first and placed together, since taking them back costs Shells. */
export const ConfirmPoints: React.FC<ConfirmPointsProps> = ({ chosen, busy, onConfirm, onCancel }) => (
  <div className="flex gap-2">
    <button
      onClick={onConfirm}
      disabled={busy || chosen === 0}
      className="flex-1 py-2 rounded-lg bg-amber-700 hover:bg-amber-600 disabled:opacity-40 disabled:hover:bg-amber-700 text-sm font-bold text-white"
    >
      {chosen ? `ยืนยัน ${chosen} แต้ม` : 'ยืนยัน'}
    </button>
    <button onClick={onCancel} disabled={busy || chosen === 0} className="px-4 py-2 rounded-lg dst-button font-semibold disabled:opacity-40">
      ยกเลิก
    </button>
  </div>
);

interface ResetPointsProps {
  what: string;
  hint: string;
  cost: number;
  shells: number;
  onReset: () => void;
}

export const ResetPoints: React.FC<ResetPointsProps> = ({ what, hint, cost, shells, onReset }) => {
  const [ask, setAsk] = useState(false);
  return (
    <div className="flex items-center justify-between gap-2 border-t border-stone-700/80 pt-2.5">
      <span className="text-stone-400">{ask ? `ล้าง${what}ทั้งหมดด้วย ${cost} Shells?` : hint}</span>
      <span className="flex gap-1.5 shrink-0">
        {ask && (
          <button onClick={() => setAsk(false)} className="px-3 py-1.5 rounded-lg dst-button font-semibold">
            ไม่ล้าง
          </button>
        )}
        <button
          onClick={() => {
            if (ask) onReset();
            setAsk(!ask);
          }}
          disabled={shells < cost}
          className={`px-3 py-1.5 rounded-lg font-semibold disabled:opacity-40 ${ask ? 'bg-red-800 hover:bg-red-700 text-white' : 'dst-button'}`}
        >
          {ask ? `ล้าง${what}` : `ล้าง${what} (${cost} Shells)`}
        </button>
      </span>
    </div>
  );
};
