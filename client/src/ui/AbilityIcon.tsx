import React from 'react';
import type { AbilityId } from '../../../shared/src/types';

export const AbilityIcon: React.FC<{ id: AbilityId; size: number; className?: string }> = ({ id, size, className = '' }) => (
  <img
    src={`/assets/abilities/${id}.png`}
    alt=""
    draggable={false}
    className={`inline-block shrink-0 object-contain select-none ${className}`}
    style={{ width: size, height: size }}
  />
);
