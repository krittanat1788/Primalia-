import React, { useState } from 'react';
import type { ItemDef } from '../../../shared/src/types';

/** Hand-drawn item art, falling back to the emoji for items without a picture. */
export const ItemIcon: React.FC<{ def: ItemDef; size: number; className?: string }> = ({ def, size, className = '' }) => {
  const [failedId, setFailedId] = useState<string | null>(null);

  if (failedId === def.id) {
    return (
      <span className={`inline-flex items-center justify-center leading-none ${className}`} style={{ width: size, height: size, fontSize: size * 0.75 }}>
        {def.icon}
      </span>
    );
  }
  return (
    <img
      src={`/assets/items/${def.id}.png`}
      alt=""
      draggable={false}
      onError={() => setFailedId(def.id)}
      className={`inline-block shrink-0 object-contain select-none ${className}`}
      style={{ width: size, height: size }}
    />
  );
};
