import React from 'react';
import type { CharacterState, WorldSnapshot } from '../../../shared/src/types';
import { isInLight } from '../game/nightLight';

/** Says what is about to hurt the player, above the darkness that hides the world's own floating text. */
export const SurvivalAlert: React.FC<{ snapshot: WorldSnapshot; character: CharacterState }> = ({ snapshot, character }) => {
  if (snapshot.island.type === 'home') return null;

  const me = snapshot.players.find((p) => p.id === character.id);
  const inDark = snapshot.dayPhase === 'night' && me !== undefined && !isInLight(snapshot, me.x, me.y);
  const starving = character.hunger <= 0;
  if (!inDark && !starving) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-10" role="alert">
      <div className="survival-danger absolute inset-0" />
      <div className="absolute inset-x-0 top-[30%] flex flex-col items-center gap-2 px-4 text-center">
        {inDark && (
          <div className="dst-panel rounded-xl px-4 py-2 text-sm font-bold text-red-200">
            มีบางอย่างอยู่ในความมืด! ถือคบเพลิงหรือวิ่งไปหากองไฟ
          </div>
        )}
        {starving && (
          <div className="dst-panel rounded-xl px-4 py-2 text-sm font-bold text-orange-200">
            หิวจนเสียเลือด! กินอาหารหรือกลับไปพักที่กองไฟ
          </div>
        )}
      </div>
    </div>
  );
};
