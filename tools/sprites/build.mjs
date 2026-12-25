// Cuts the turnaround drawings into a body and loose legs for every side: node tools/sprites/build.mjs
// art/<key>.png holds four views on white: side, front, back, three-quarter back, all facing right.
// The three-quarter front view is the original drawing in client/public/assets.
// cuts.json: leg outlines in pixels of the turnaround; the first two points are the cut edge at the top.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { readPng, writePng } from './png.mjs';

const here = import.meta.dirname;
const assets = path.join(here, '../../client/public/assets');
const target = path.join(assets, 'sheets');
const VIEWS = ['side', 'threeQuarter', 'front', 'back', 'backThreeQuarter'];
const FROM_TURNAROUND = { side: 0, front: 1, back: 2, backThreeQuarter: 3 };
const DETAIL = 2.4; // sheet pixels per world pixel
const PAPER = 235; // the background is at least this bright
const GAP = 2;

/** Groups of touching pixels that pass the test. */
function regions(w, h, test) {
  const seen = new Uint8Array(w * h);
  const out = [];
  for (let i = 0; i < w * h; i++) {
    if (seen[i] || !test(i)) continue;
    const list = [i];
    seen[i] = 1;
    for (let k = 0; k < list.length; k++) {
      const x = list[k] % w;
      const y = (list[k] / w) | 0;
      for (const [a, b] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        const j = b * w + a;
        if (a >= 0 && b >= 0 && a < w && b < h && !seen[j] && test(j)) {
          seen[j] = 1;
          list.push(j);
        }
      }
    }
    out.push(list);
  }
  return out;
}

/** White paper -> transparent, taking the white out of the soft edge pixels too. */
function liftOffPaper({ w, h, d }) {
  const src = Buffer.from(d);
  const low = (i) => Math.min(src[i * 4], src[i * 4 + 1], src[i * 4 + 2]);
  const high = (i) => Math.max(src[i * 4], src[i * 4 + 1], src[i * 4 + 2]);
  const depth = new Uint8Array(w * h).fill(9); // steps into the drawing from the paper
  let ring = regions(w, h, (i) => low(i) >= PAPER && high(i) - low(i) <= 12).filter((r) => r.length >= 30).flat();
  ring.forEach((i) => (depth[i] = 0));
  const around = (i) => {
    const x = i % w;
    const y = (i / w) | 0;
    const list = [];
    for (let b = Math.max(0, y - 1); b <= Math.min(h - 1, y + 1); b++) for (let a = Math.max(0, x - 1); a <= Math.min(w - 1, x + 1); a++) list.push(b * w + a);
    return list;
  };
  for (let k = 1; k <= 3; k++) {
    const next = [];
    for (const i of ring) for (const j of around(i)) if (depth[j] === 9) (depth[j] = k), next.push(j);
    ring = next;
  }
  for (let i = 0; i < w * h; i++) {
    if (depth[i] === 9) continue;
    let ink = low(i);
    if (depth[i]) for (const j of around(i)) if (depth[j] >= depth[i]) for (const k of around(j)) if (depth[k] >= depth[j]) ink = Math.min(ink, low(k));
    const a = depth[i] ? Math.min(1, Math.max(0, (254 - low(i)) / (254 - ink))) : 0;
    for (let c = 0; c < 3; c++) d[i * 4 + c] = a > 0.04 ? Math.max(0, Math.min(255, (src[i * 4 + c] - (1 - a) * 254) / a)) : 0;
    d[i * 4 + 3] = a > 0.04 ? Math.round(255 * a) : 0;
  }
  return { w, h, d };
}

const inside = (poly, x, y) => {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[i];
    const [bx, by] = poly[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit;
  }
  return hit;
};

/** Everything `keep` returns a source pixel for, shrunk by averaging. x, y: where its corner is in the source. */
function shrink(im, box, factor, keep) {
  const x0 = Math.floor(box[0]);
  const y0 = Math.floor(box[1]);
  const w = Math.ceil((box[2] - x0) * factor);
  const h = Math.ceil((box[3] - y0) * factor);
  const d = Buffer.alloc(w * h * 4);
  const n = Math.max(2, Math.ceil(2 / factor));
  for (let v = 0; v < h; v++)
    for (let u = 0; u < w; u++) {
      const sum = [0, 0, 0, 0];
      for (let b = 0; b < n; b++)
        for (let a = 0; a < n; a++) {
          const i = keep(Math.floor(x0 + (u + (a + 0.5) / n) / factor), Math.floor(y0 + (v + (b + 0.5) / n) / factor));
          if (i < 0) continue;
          const alpha = im.d[i * 4 + 3];
          for (let c = 0; c < 3; c++) sum[c] += im.d[i * 4 + c] * alpha;
          sum[3] += alpha;
        }
      if (!sum[3]) continue;
      const o = (v * w + u) * 4;
      for (let c = 0; c < 3; c++) d[o + c] = sum[c] / sum[3];
      d[o + 3] = sum[3] / (n * n);
    }
  return { w, h, d, x: x0, y: y0 };
}

function cutView(im, member, legs, hidden, factor, ground) {
  const { w, h } = im;
  const BODY = legs.length;
  const part = new Uint8Array(w * h).fill(255); // 0.. = that leg
  for (let i = 0; i < w * h; i++) {
    if (!member[i] || !im.d[i * 4 + 3]) continue;
    const leg = legs.findIndex((p) => inside(p, (i % w) + 0.5, ((i / w) | 0) + 0.5));
    part[i] = leg < 0 ? BODY : leg;
  }
  // Slivers left between an outline and the drawn edge of a leg go with the leg
  if (legs.length) {
    const top = Math.min(...legs.map((p) => Math.min(p[0][1], p[1][1])));
    const [, ...loose] = regions(w, h, (i) => part[i] === BODY).sort((a, b) => b.length - a.length);
    for (const r of loose) {
      const x = r.reduce((s, i) => s + (i % w), 0) / r.length;
      const y = r.reduce((s, i) => s + ((i / w) | 0), 0) / r.length;
      if (y < top - 4 || r.length > w * 1.5) continue; // a real piece, such as a staff
      const far = legs.map((p) => Math.min(...p.map(([a, b], j) => {
        const [c, d] = p[(j + 1) % p.length];
        const k = Math.max(0, Math.min(1, ((x - a) * (c - a) + (y - b) * (d - b)) / ((c - a) ** 2 + (d - b) ** 2)));
        return Math.hypot(a + (c - a) * k - x, b + (d - b) * k - y);
      })));
      r.forEach((i) => (part[i] = far.indexOf(Math.min(...far))));
    }
  }
  const at = (x, y, leg) => (x >= 0 && y >= 0 && x < w && y < h && part[y * w + x] === leg ? y * w + x : -1);
  const bounds = (leg) => {
    const b = [1e9, 1e9, -1, -1];
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (part[y * w + x] === leg && im.d[(y * w + x) * 4 + 3] > 40) (b[0] = Math.min(b[0], x)), (b[1] = Math.min(b[1], y)), (b[2] = Math.max(b[2], x + 1)), (b[3] = Math.max(b[3], y + 1));
    return b;
  };
  const feet = legs.map((_, i) => bounds(i));
  const [gx, gy] = ground ?? [feet.reduce((s, b) => s + (b[0] + b[2]) / 2, 0) / feet.length, Math.max(...feet.map((b) => b[3]))];
  const round = (v) => Math.round(v * 10) / 10;
  const place = (piece) => ({ image: piece, x: round((piece.x - gx) * factor), y: round((piece.y - gy) * factor) });

  const body = place(shrink(im, bounds(BODY), factor, (x, y) => at(x, y, BODY)));
  const pieces = legs.map((poly, i) => {
    const [[ax, ay], [bx, by]] = poly;
    const edge = (x) => ay + ((by - ay) * (x - ax)) / (bx - ax);
    const b = feet[i];
    // The top edge is drawn on upwards, behind the body, so no gap opens when the leg swings
    const piece = shrink(im, [b[0], Math.min(ay, by) - hidden, b[2], b[3]], factor, (x, y) => {
      const own = at(x, y, i);
      if (own >= 0) return own;
      if (x < Math.min(ax, bx) || x > Math.max(ax, bx) || y > edge(x) + 1 || y < edge(x) - hidden) return -1;
      return at(x, Math.ceil(edge(x)) + 2, i);
    });
    return { ...place(piece), joint: [round(((ax + bx) / 2 - gx) * factor), round(((ay + by) / 2 - hidden * 0.7 - gy) * factor)] };
  });
  return { body, legs: pieces, toSheet: ([x, y, front]) => [round((x - gx) * factor), round((y - gy) * factor), front] };
}

/** Gives one drawing the colours of another, so a figure does not change its tone as it turns. */
function matchColours(im, like) {
  const measure = ({ w, h, d }) =>
    [0, 1, 2].map((c) => {
      let [n, sum, squares] = [0, 0, 0];
      for (let i = 0; i < w * h; i++) {
        if (d[i * 4 + 3] < 200) continue;
        n++;
        sum += d[i * 4 + c];
        squares += d[i * 4 + c] ** 2;
      }
      return { mean: sum / n, spread: Math.sqrt(squares / n - (sum / n) ** 2) };
    });
  const from = measure(im);
  const to = measure(like);
  for (let i = 0; i < im.w * im.h; i++)
    for (let c = 0; c < 3; c++) im.d[i * 4 + c] = Math.max(0, Math.min(255, ((im.d[i * 4 + c] - from[c].mean) * to[c].spread) / from[c].spread + to[c].mean));
}

/** Pieces side by side in rows; adds each one's place in the sheet. */
function pack(pieces, width) {
  let x = 0;
  let y = 0;
  let row = 0;
  for (const p of [...pieces].sort((a, b) => b.image.h - a.image.h)) {
    if (x + p.image.w > width) (x = 0), (y += row + GAP), (row = 0);
    p.frame = [x, y, p.image.w, p.image.h];
    x += p.image.w + GAP;
    row = Math.max(row, p.image.h);
  }
  const sheet = { w: width, h: y + row, d: Buffer.alloc(width * (y + row) * 4) };
  for (const { image, frame } of pieces) for (let v = 0; v < image.h; v++) image.d.copy(sheet.d, ((frame[1] + v) * width + frame[0]) * 4, v * image.w * 4, (v + 1) * image.w * 4);
  return sheet;
}

const cuts = JSON.parse(readFileSync(path.join(here, 'cuts.json'), 'utf8'));

function buildSheet(key) {
  const c = cuts[key];
  const turn = liftOffPaper(readPng(path.join(here, 'art', `${key}.png`)));
  const three = liftOffPaper(readPng(path.join(assets, c.threeQuarter)));
  matchColours(three, turn);
  const owner = new Int8Array(turn.w * turn.h).fill(-1);
  for (const r of regions(turn.w, turn.h, (i) => turn.d[i * 4 + 3] > 0)) {
    if (r.length < 25) continue;
    const cx = r.reduce((s, i) => s + (i % turn.w), 0) / r.length;
    const view = c.splits.filter((x) => cx > x).length;
    r.forEach((i) => (owner[i] = view));
  }
  const frontHeight = (() => {
    const rows = [];
    owner.forEach((v, i) => v === FROM_TURNAROUND.front && rows.push((i / turn.w) | 0));
    return rows.reduce((a, b) => Math.max(a, b), 0) - rows.reduce((a, b) => Math.min(a, b), 1e9);
  })();
  const factor = (c.height * DETAIL) / frontHeight;
  const s = c.threeQuarterScale;
  const views = VIEWS.map((name, i) => {
    if (name === 'threeQuarter') return cutView(three, new Uint8Array(three.w * three.h).fill(1), c.legs[name].map((p) => p.map(([x, y]) => [x * s, y * s])), c.hidden * s, factor / s, c.ground?.[i].map((v) => v * s));
    return cutView(turn, owner.map((v) => (v === FROM_TURNAROUND[name] ? 1 : 0)), c.legs[name], c.hidden, factor, c.ground?.[i]);
  });
  const sheet = pack(views.flatMap((v) => [v.body, ...v.legs]), 1024);
  writePng(path.join(target, `${key}.png`), sheet);
  const strip = ({ image, ...rest }) => rest;
  console.log(key, `${sheet.w}x${sheet.h}`);
  return {
    detail: DETAIL,
    views: views.map((v, i) => ({
      body: strip(v.body),
      legs: v.legs.map(strip),
      ...(c.hands && { hand: v.toSheet(i === 1 ? [c.hands[i][0] * s, c.hands[i][1] * s, c.hands[i][2]] : c.hands[i]) }),
    })),
  };
}

if (isMainThread) {
  mkdirSync(target, { recursive: true });
  const keys = Object.keys(cuts);
  const meta = {};
  const waiting = [...keys];
  const work = async () => {
    for (let key = waiting.shift(); key; key = waiting.shift()) {
      meta[key] = await new Promise((resolve, reject) => {
        new Worker(import.meta.filename, { workerData: key }).once('message', resolve).once('error', reject);
      });
    }
  };
  await Promise.all(Array.from({ length: 4 }, work));
  writeFileSync(path.join(target, 'sheets.json'), JSON.stringify(Object.fromEntries(keys.map((k) => [k, meta[k]]))));
} else {
  parentPort.postMessage(buildSheet(workerData));
}
