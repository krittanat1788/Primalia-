import React, { useLayoutEffect, useRef, useState } from 'react';
import { GripHorizontal } from 'lucide-react';

interface DraggablePanelProps {
  id: string; // remembers where the player left this panel
  title: string;
  /** Size and looks, plus the resting position used until the panel is dragged */
  className: string;
  restingClassName: string;
  children: React.ReactNode;
}

interface Point {
  x: number;
  y: number;
}

const MARGIN = 8;

/** An always-open HUD panel: drag it by the top strip, double-click the strip to put it back. */
export const DraggablePanel: React.FC<DraggablePanelProps> = (props) => {
  const storageKey = `primalia_window_${props.id}`;
  const rootRef = useRef<HTMLDivElement>(null);
  const grab = useRef<{ dx: number; dy: number; moved: boolean } | null>(null);
  const [pos, setPos] = useState<Point | null>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
      if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) return { x: saved.x, y: saved.y };
    } catch {
      // fall through to the resting position
    }
    return null;
  });

  const clamp = ({ x, y }: Point): Point => {
    const el = rootRef.current;
    // Hidden on small screens: nothing to measure, leave the saved spot alone
    if (!el || !el.offsetWidth) return { x, y };
    return {
      x: Math.round(Math.max(MARGIN, Math.min(window.innerWidth - el.offsetWidth - MARGIN, x))),
      y: Math.round(Math.max(MARGIN, Math.min(window.innerHeight - el.offsetHeight - MARGIN, y))),
    };
  };

  useLayoutEffect(() => {
    const keepOnScreen = () => setPos((p) => p && clamp(p));
    keepOnScreen();
    window.addEventListener('resize', keepOnScreen);
    return () => window.removeEventListener('resize', keepOnScreen);
  }, []);

  const endDrag = () => {
    if (grab.current?.moved && pos) localStorage.setItem(storageKey, JSON.stringify(pos));
    grab.current = null;
  };

  return (
    <div
      ref={rootRef}
      style={pos ? { left: pos.x, top: pos.y } : undefined}
      className={`${props.className} ${pos ? '' : props.restingClassName}`}
    >
      <div
        title="ลากเพื่อย้าย ดับเบิลคลิกเพื่อกลับที่เดิม"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          const box = rootRef.current!.getBoundingClientRect();
          e.currentTarget.setPointerCapture(e.pointerId);
          grab.current = { dx: e.clientX - box.left, dy: e.clientY - box.top, moved: false };
        }}
        onPointerMove={(e) => {
          if (!grab.current) return;
          grab.current.moved = true;
          setPos(clamp({ x: e.clientX - grab.current.dx, y: e.clientY - grab.current.dy }));
        }}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDoubleClick={() => {
          localStorage.removeItem(storageKey);
          setPos(null);
        }}
        className="flex items-center justify-between px-3.5 pt-1 h-7 shrink-0 border-b border-stone-700/80 bg-black/30 cursor-move select-none touch-none text-[11px] font-bold text-amber-200"
      >
        {props.title}
        <GripHorizontal className="w-4 h-4 text-stone-400" />
      </div>
      {props.children}
    </div>
  );
};
