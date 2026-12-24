import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

interface GameWindowProps {
  id: string; // remembers where the player left this window
  title: string;
  icon: React.ReactNode;
  width: number;
  /** First-time position as a fraction of the free space, 0 = left, 1 = right */
  defaultX: number;
  zIndex: number;
  onFocus: () => void;
  onClose: () => void;
  children: React.ReactNode;
}

const MARGIN = 8;
const TOP = 72;
const HEADER = 44;

/** Keep the title bar reachable whatever the screen size. */
const clampToScreen = (x: number, y: number, width: number) => ({
  x: Math.round(Math.max(MARGIN, Math.min(window.innerWidth - width - MARGIN, x))),
  y: Math.round(Math.max(MARGIN, Math.min(window.innerHeight - HEADER - MARGIN, y))),
});

/** A floating window: drag it by the title bar, click it to bring it to the front. */
export const GameWindow: React.FC<GameWindowProps> = (props) => {
  const storageKey = `primalia_window_${props.id}`;
  const rootRef = useRef<HTMLDivElement>(null);
  const grab = useRef<{ dx: number; dy: number } | null>(null);
  const currentWidth = () => Math.min(props.width, window.innerWidth - MARGIN * 2);

  const [pos, setPos] = useState(() => {
    const width = currentWidth();
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
      if (Number.isFinite(saved?.x) && Number.isFinite(saved?.y)) return clampToScreen(saved.x, saved.y, width);
    } catch {
      // fall through to the default spot
    }
    return clampToScreen(props.defaultX * (window.innerWidth - width), TOP, width);
  });

  useEffect(() => {
    const onResize = () => setPos((p) => clampToScreen(p.x, p.y, currentWidth()));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // A window restored near the bottom edge would open with its content cut off
  useLayoutEffect(() => {
    const height = rootRef.current?.offsetHeight ?? 0;
    setPos((p) => clampToScreen(p.x, Math.min(p.y, window.innerHeight - height - MARGIN), currentWidth()));
  }, []);

  const endDrag = () => {
    if (!grab.current) return;
    grab.current = null;
    localStorage.setItem(storageKey, JSON.stringify(pos));
  };

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-label={props.title}
      onPointerDownCapture={props.onFocus}
      style={{ left: pos.x, top: pos.y, width: currentWidth(), zIndex: props.zIndex, background: '#1f1915' }}
      className="fixed dst-panel max-h-[70vh] rounded-xl flex flex-col overflow-hidden"
    >
      <div
        onPointerDown={(e) => {
          if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          grab.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y };
        }}
        onPointerMove={(e) => {
          if (grab.current) setPos(clampToScreen(e.clientX - grab.current.dx, e.clientY - grab.current.dy, currentWidth()));
        }}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        className="flex items-center justify-between gap-2 pl-3.5 pr-2 h-11 shrink-0 border-b border-stone-700/80 bg-black/30 cursor-move select-none touch-none"
      >
        <div className="flex items-center gap-2 min-w-0 text-amber-400">
          {props.icon}
          <h2 className="font-display text-base font-bold text-amber-100 truncate">{props.title}</h2>
        </div>
        <button
          onClick={props.onClose}
          title="ปิด (Esc)"
          aria-label="ปิด"
          className="p-1.5 rounded-lg hover:bg-stone-800 text-stone-400 hover:text-white shrink-0"
        >
          <X className="w-5 h-5" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-3.5">{props.children}</div>
    </div>
  );
};
