import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Minimize2, Minus, Plus } from 'lucide-react';
import type { ExploredMap, WorldSnapshot } from '../../../shared/src/types';
import { GROUND_INSET, insetCoast } from '../game/islandGround';
import { getDarkness, getLights, isVisible, paintDarkness } from '../game/nightLight';

const GROUND: Record<string, string> = { meadow: '#cdbd86', wildwood: '#b3b38a', home: '#d9c394' };

const SEA = '#7d9a94';
const SAND = '#e6d7a8';
// World pixels across the map: the closest look, and where the small map starts
const MIN_SPAN = 1200;
const START_SPAN = 2300;
const ZOOM_STEP = 1.35;

const RING = { self: '#f59e0b', player: '#0284c7', mob: '#dc2626', night: '#9333ea' };

// Square crop of a face, as fractions of the sprite: left, top, side (side is relative to width)
type Crop = [number, number, number];
export const FACE: Record<string, { file: string; crop: Crop }> = {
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
  if (me) addFace(me.skin, 'default', me.x, me.y, Math.max(29, 20 / zoom), RING.self, 'คุณอยู่ตรงนี้');
  return out;
}

const Legend: React.FC<{ color: string; label: string }> = ({ color, label }) => (
  <span className="flex items-center gap-1">
    <i className="inline-block w-2.5 h-2.5 rounded-full border-2" style={{ borderColor: color }} />
    {label}
  </span>
);

const UNEXPLORED = 'rgb(12,10,8)';

/** The unexplored part of the island as a picture with one pixel per grid cell, and a lookup for it. */
function buildFog(map: ExploredMap | null) {
  if (!map) return null;
  const bits = atob(map.bits);
  const seen = (i: number) => (bits.charCodeAt(i >> 3) >> (i & 7)) & 1;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = map.size;
  const g = canvas.getContext('2d')!;
  g.fillStyle = UNEXPLORED;
  for (let i = 0; i < map.size * map.size; i++) {
    if (!seen(i)) g.fillRect(i % map.size, Math.floor(i / map.size), 1, 1);
  }
  const isExplored = (x: number, y: number) =>
    Boolean(seen(Math.floor((y - map.origin) / map.cell) * map.size + Math.floor((x - map.origin) / map.cell)));
  return { canvas, isExplored, origin: map.origin, span: map.cell * map.size };
}

const MAP_BUTTON = 'p-1 rounded bg-black/60 hover:bg-black/80 text-amber-200 disabled:opacity-40';

interface MinimapProps {
  snapshot: WorldSnapshot;
  explored: ExploredMap | null;
  selfCharId: string;
  onMove: (x: number, y: number) => void;
}

export const Minimap: React.FC<MinimapProps> = ({ snapshot, explored, selfCharId, onMove }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const darkRef = useRef<HTMLCanvasElement | null>(null);
  const [large, setLarge] = useState(false);
  const [chosenSpan, setChosenSpan] = useState(START_SPAN);
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);
  const { island } = snapshot;
  const fog = useMemo(() => buildFog(explored?.islandId === island.id ? explored : null), [explored, island.id]);
  const width = large ? 520 : 240;
  const height = large ? 330 : 170;
  // Zoomed all the way out the whole island fits; closer in, the view follows the player but stays on the map
  const fullSpan = Math.max(island.width, (island.height * width) / height);
  const span = Math.min(chosenSpan, fullSpan);
  const scale = width / span;
  const zoom = Math.max(0.42, Math.min(1.3, scale * 10)); // marks shrink with the map
  const self = snapshot.players.find((p) => p.id === selfCharId);
  const viewStart = (centre: number, size: number, start: number, total: number) =>
    size >= total ? start + (total - size) / 2 : Math.max(start, Math.min(start + total - size, centre - size / 2));
  const left = viewStart(self?.x ?? 0, span, island.left, island.width);
  const top = viewStart(self?.y ?? 0, height / scale, island.top, island.height);
  const zoomBy = (factor: number) => setChosenSpan(Math.max(MIN_SPAN, Math.min(fullSpan, span * factor)));
  const mapX = (x: number) => (x - left) * scale;
  const mapY = (y: number) => (y - top) * scale;

  // Unexplored land hides everything but your own marker, and the dark hides the mobs
  const isSelf = (m: Marker) => m.face?.ring === RING.self;
  const isMob = (m: Marker) => m.face?.ring === RING.mob || m.face?.ring === RING.night;
  const markers = buildMarkers(snapshot, selfCharId, zoom).filter((m) => isSelf(m) || (fog?.isExplored(m.x, m.y) && (!isMob(m) || isVisible(snapshot, m.x, m.y))));
  // Topmost marker under the pointer
  const hovered = pointer
    ? [...markers].reverse().find((m) => Math.hypot(mapX(m.x) - pointer.x, mapY(m.y) - pointer.y) < m.size / 2 + 1)
    : undefined;

  useEffect(() => {
    const canvas = canvasRef.current;
    const g = canvas?.getContext('2d');
    if (!canvas || !g) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    g.scale(dpr, dpr);

    g.fillStyle = SEA;
    g.fillRect(0, 0, width, height);
    const trace = (points: number[]) => {
      g.beginPath();
      for (let i = 0; i < points.length; i += 2) g.lineTo(mapX(points[i]), mapY(points[i + 1]));
      g.closePath();
    };
    trace(island.coast);
    g.fillStyle = SAND;
    g.fill();
    g.lineWidth = 2;
    g.strokeStyle = '#2b2018';
    g.stroke();
    trace(insetCoast(island, GROUND_INSET));
    g.fillStyle = GROUND[island.biome] ?? GROUND.meadow;
    g.fill();

    g.lineJoin = 'round';
    for (const { points, width: across } of island.rivers) {
      const course = new Path2D();
      for (let i = 0; i < points.length; i += 2) course.lineTo(mapX(points[i]), mapY(points[i + 1]));
      const wide = Math.max(3, across * scale);
      g.lineWidth = wide + 2;
      g.strokeStyle = '#2b2018';
      g.stroke(course);
      g.lineWidth = wide;
      g.strokeStyle = SEA;
      g.stroke(course);
    }
    for (const b of island.bridges) {
      const reach = Math.max(6, (b.length * scale) / 2);
      const dx = Math.cos(b.angle) * reach;
      const dy = Math.sin(b.angle) * reach;
      for (const [line, color] of [[Math.max(5, b.width * scale) + 2, '#2b2018'], [Math.max(5, b.width * scale), '#a8763e']] as const) {
        g.beginPath();
        g.moveTo(mapX(b.x) - dx, mapY(b.y) - dy);
        g.lineTo(mapX(b.x) + dx, mapY(b.y) + dy);
        g.lineWidth = line;
        g.strokeStyle = color;
        g.stroke();
      }
    }
    for (const h of island.hills) {
      trace(h.base);
      g.fillStyle = '#8f7a52';
      g.fill();
      g.lineWidth = 1.5;
      g.strokeStyle = '#2b2018';
      g.stroke();
      // The lighter top, drawn up the page as in the world
      g.beginPath();
      for (let i = 0; i < h.base.length; i += 2) {
        g.lineTo(mapX(h.x + (h.base[i] - h.x) * 0.6), mapY(h.y + (h.base[i + 1] - h.y) * 0.6 - h.height * 0.4));
      }
      g.closePath();
      g.fillStyle = '#c2ab74';
      g.fill();
    }

    if (self) {
      // Area currently visible on screen (the world is drawn 1:1)
      const vw = window.innerWidth * scale;
      const vh = window.innerHeight * scale;
      g.fillStyle = 'rgba(255,250,230,0.38)';
      g.fillRect(mapX(self.x) - vw / 2, mapY(self.y) - vh / 2, vw, vh);
    }
    const drawMarker = (m: Marker) => {
      const icon = getIcon(m.file, Math.round(m.size * dpr), m.face);
      if (icon) g.drawImage(icon, mapX(m.x) - m.size / 2, mapY(m.y) - m.size / 2, m.size, m.size);
    };
    markers.filter((m) => !isSelf(m)).forEach(drawMarker);

    if (fog) {
      g.drawImage(fog.canvas, mapX(fog.origin), mapY(fog.origin), fog.span * scale, fog.span * scale);
    } else {
      g.fillStyle = UNEXPLORED;
      g.fillRect(0, 0, width, height);
    }

    const darkness = getDarkness(snapshot);
    if (darkness > 0) {
      const dark = (darkRef.current ??= document.createElement('canvas'));
      if (dark.width !== width || dark.height !== height) {
        dark.width = width;
        dark.height = height;
      }
      const lights = getLights(snapshot).map((l) => ({ x: mapX(l.x), y: mapY(l.y), r: l.r * scale }));
      paintDarkness(dark.getContext('2d')!, darkness, lights);
      g.drawImage(dark, 0, 0, width, height);
    }
    markers.filter(isSelf).forEach(drawMarker);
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
          onWheel={(e) => zoomBy(e.deltaY > 0 ? ZOOM_STEP : 1 / ZOOM_STEP)}
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            onMove(left + (e.clientX - box.left) / scale, top + (e.clientY - box.top) / scale);
          }}
        />
        <div className="absolute top-1 right-1 flex flex-col gap-1">
          <button
            onClick={() => {
              setLarge(!large);
              setChosenSpan(large ? START_SPAN : Infinity); // the large map opens on the whole island
            }}
            title={large ? 'ย่อแผนที่' : 'ขยายแผนที่'}
            className={MAP_BUTTON}
          >
            {large ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
          <button onClick={() => zoomBy(1 / ZOOM_STEP)} disabled={span <= MIN_SPAN} title="ซูมเข้า" className={MAP_BUTTON}>
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button onClick={() => zoomBy(ZOOM_STEP)} disabled={span >= fullSpan} title="ซูมออก" className={MAP_BUTTON}>
            <Minus className="w-3.5 h-3.5" />
          </button>
        </div>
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
