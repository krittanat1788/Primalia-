import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import type { WorldSnapshot } from '../../../shared/src/types';

const GROUND: Record<string, string> = { meadow: '#cdbd86', wildwood: '#b3b38a', home: '#d9c394' };

const RING = { self: '#f59e0b', player: '#0284c7', mob: '#dc2626', night: '#9333ea' };

// Square crop of a face, as fractions of the sprite: left, top, side (side is relative to width)
type Crop = [number, number, number];
const FACE: Record<string, { file: string; crop: Crop }> = {
  default: { file: 'player_default', crop: [0.08, 0, 0.76] },
  hunter: { file: 'player_hunter', crop: [0.08, 0, 0.72] },
  plague: { file: 'player_plague', crop: [0.12, 0.02, 0.62] },
  dodo_boar: { file: 'mob_dodo_boar', crop: [0.46, 0.16, 0.54] },
  compysaur: { file: 'mob_compysaur', crop: [0.55, 0, 0.42] },
  wildwood_raptor: { file: 'mob_wildwood_raptor', crop: [0.6, 0, 0.4] },
  shadow_stalker: { file: 'mob_shadow_stalker', crop: [0.45, 0.08, 0.45] },
};

const images = new Map<string, HTMLImageElement>();
const icons = new Map<string, HTMLCanvasElement>();

/** Sprite scaled once to its icon size and cached; null until the picture has loaded. */
function getIcon(file: string, px: number, face?: { crop: Crop; ring: string }): HTMLCanvasElement | null {
  const key = `${file}_${px}_${face?.ring ?? ''}`;
  const done = icons.get(key);
  if (done) return done;

  let img = images.get(file);
  if (!img) {
    img = new Image();
    img.src = `/assets/sprites/${file}.png`;
    images.set(file, img);
  }
  if (!img.complete || !img.naturalWidth) return null;

  const c = document.createElement('canvas');
  c.width = c.height = px;
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  if (face) {
    const line = Math.max(1.5, px * 0.09);
    const [x, y, side] = face.crop;
    const s = side * img.naturalWidth;
    g.beginPath();
    g.arc(px / 2, px / 2, px / 2 - line, 0, Math.PI * 2);
    g.fillStyle = '#f7ebcd';
    g.fill();
    g.save();
    g.clip();
    g.drawImage(img, x * img.naturalWidth, y * img.naturalHeight, s, s, line, line, px - line * 2, px - line * 2);
    g.restore();
    g.lineWidth = line;
    g.strokeStyle = face.ring;
    g.stroke();
  } else {
    const k = px / Math.max(img.naturalWidth, img.naturalHeight);
    const w = img.naturalWidth * k;
    const h = img.naturalHeight * k;
    g.drawImage(img, (px - w) / 2, (px - h) / 2, w, h);
  }
  icons.set(key, c);
  return c;
}

interface Marker {
  x: number;
  y: number;
  size: number;
  name: string;
  file: string;
  face?: { crop: Crop; ring: string };
}

function buildMarkers(snap: WorldSnapshot, selfCharId: string, zoom: number): Marker[] {
  const out: Marker[] = [];
  const byDepth = <T extends { y: number }>(list: T[]) => [...list].sort((a, b) => a.y - b.y);
  const addFace = (id: string, fallback: string, x: number, y: number, size: number, ring: string, name: string) => {
    const f = FACE[id] ?? FACE[fallback];
    out.push({ x, y, size: size * zoom, name, file: f.file, face: { crop: f.crop, ring } });
  };

  for (const r of byDepth(snap.resources)) {
    if (!r.depleted) out.push({ x: r.x, y: r.y, size: (r.type === 'tree' || r.type === 'hardwood' ? 20 : 15) * zoom, name: r.nameTh, file: `res_${r.type}` });
  }
  for (const s of byDepth(snap.structures)) {
    out.push({ x: s.x, y: s.y, size: 20 * zoom, name: s.nameTh, file: `struct_${s.type === 'chest' ? 'workbench' : s.type}` });
  }
  for (const m of byDepth(snap.mobs)) {
    if (!m.dead) addFace(m.defId, 'dodo_boar', m.x, m.y, 21, m.isNightMob ? RING.night : RING.mob, `Lv.${m.level} ${m.nameTh}`);
  }
  for (const p of snap.players) {
    if (p.id !== selfCharId) addFace(p.skin, 'default', p.x, p.y, 23, RING.player, `Lv.${p.level} ${p.name}`);
  }
  const me = snap.players.find((p) => p.id === selfCharId);
  if (me) addFace(me.skin, 'default', me.x, me.y, 29, RING.self, 'คุณอยู่ตรงนี้');
  return out;
}

const Legend: React.FC<{ color: string; label: string }> = ({ color, label }) => (
  <span className="flex items-center gap-1">
    <i className="inline-block w-2.5 h-2.5 rounded-full border-2" style={{ borderColor: color }} />
    {label}
  </span>
);

interface MinimapProps {
  snapshot: WorldSnapshot;
  selfCharId: string;
  onMove: (x: number, y: number) => void;
}

export const Minimap: React.FC<MinimapProps> = ({ snapshot, selfCharId, onMove }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [large, setLarge] = useState(false);
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);
  const { island } = snapshot;
  const width = large ? 440 : 240;
  const zoom = large ? 1.5 : 1;
  const scale = width / island.width;
  const height = Math.round(island.height * scale);

  const markers = buildMarkers(snapshot, selfCharId, zoom);
  // Topmost marker under the pointer
  const hovered = pointer
    ? [...markers].reverse().find((m) => Math.hypot(m.x * scale - pointer.x, m.y * scale - pointer.y) < m.size / 2 + 1)
    : undefined;

  useEffect(() => {
    const canvas = canvasRef.current;
    const g = canvas?.getContext('2d');
    if (!canvas || !g) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    g.scale(dpr, dpr);

    g.fillStyle = GROUND[island.biome] ?? GROUND.meadow;
    g.fillRect(0, 0, width, height);

    const me = snapshot.players.find((p) => p.id === selfCharId);
    if (me) {
      // Area currently visible on screen (the world is drawn 1:1)
      const vw = window.innerWidth * scale;
      const vh = window.innerHeight * scale;
      g.fillStyle = 'rgba(255,250,230,0.38)';
      g.fillRect(me.x * scale - vw / 2, me.y * scale - vh / 2, vw, vh);
    }
    for (const m of markers) {
      const icon = getIcon(m.file, Math.round(m.size * dpr), m.face);
      if (icon) g.drawImage(icon, m.x * scale - m.size / 2, m.y * scale - m.size / 2, m.size, m.size);
    }
  });

  return (
    <div className="dst-panel rounded-xl p-1.5 hidden sm:block" style={{ width: width + 16 }}>
      <div className="relative">
        <canvas
          ref={canvasRef}
          className="block rounded-lg cursor-pointer"
          style={{ width, height }}
          onPointerMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            setPointer({ x: e.clientX - box.left, y: e.clientY - box.top });
          }}
          onPointerLeave={() => setPointer(null)}
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            onMove((e.clientX - box.left) / scale, (e.clientY - box.top) / scale);
          }}
        />
        <button
          onClick={() => setLarge((v) => !v)}
          title={large ? 'ย่อแผนที่' : 'ขยายแผนที่'}
          className="absolute top-1 right-1 p-1 rounded bg-black/60 hover:bg-black/80 text-amber-200"
        >
          {large ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
        </button>
      </div>
      <div className="h-5 pt-1 px-1 text-[10px] text-stone-300 leading-none flex items-center justify-between whitespace-nowrap overflow-hidden">
        {hovered ? (
          <span className="font-bold text-amber-200">{hovered.name}</span>
        ) : (
          <>
            <Legend color={RING.self} label="คุณ" />
            <Legend color={RING.player} label="ผู้เล่นอื่น" />
            <Legend color={RING.mob} label="มอนสเตอร์" />
          </>
        )}
      </div>
    </div>
  );
};
