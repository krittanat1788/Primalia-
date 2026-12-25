import { readFileSync, writeFileSync } from 'node:fs';
import { crc32, deflateSync, inflateSync } from 'node:zlib';

/** 8-bit RGB or RGBA file -> { w, h, d } with d in RGBA. */
export function readPng(file) {
  const b = readFileSync(file);
  let p = 8;
  let w = 0;
  let h = 0;
  let bytes = 4;
  const parts = [];
  while (p < b.length) {
    const n = b.readUInt32BE(p);
    const type = b.toString('latin1', p + 4, p + 8);
    const data = b.subarray(p + 8, p + 8 + n);
    if (type === 'IHDR') {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      bytes = { 2: 3, 6: 4 }[data[9]];
      if (data[8] !== 8 || data[12] || !bytes) throw new Error(`Save ${file} as a plain 8-bit RGB PNG`);
    }
    if (type === 'IDAT') parts.push(data);
    p += 12 + n;
  }
  const raw = inflateSync(Buffer.concat(parts));
  const row = w * bytes;
  const o = Buffer.alloc(row * h);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (row + 1)];
    for (let i = 0; i < row; i++) {
      const left = i >= bytes ? o[y * row + i - bytes] : 0;
      const up = y ? o[(y - 1) * row + i] : 0;
      const corner = i >= bytes && y ? o[(y - 1) * row + i - bytes] : 0;
      let add = 0;
      if (filter === 1) add = left;
      else if (filter === 2) add = up;
      else if (filter === 3) add = (left + up) >> 1;
      else if (filter === 4) {
        const e = left + up - corner;
        const [x, k, m] = [Math.abs(e - left), Math.abs(e - up), Math.abs(e - corner)];
        add = x <= k && x <= m ? left : k <= m ? up : corner;
      }
      o[y * row + i] = raw[y * (row + 1) + 1 + i] + add;
    }
  }
  const d = Buffer.alloc(w * h * 4, 255);
  for (let i = 0; i < w * h; i++) o.copy(d, i * 4, i * bytes, i * bytes + bytes);
  return { w, h, d };
}

export function writePng(file, { w, h, d }) {
  const row = w * 4;
  const raw = Buffer.alloc((row + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (row + 1)] = y ? 2 : 0;
    for (let i = 0; i < row; i++) raw[y * (row + 1) + 1 + i] = d[y * row + i] - (y ? d[(y - 1) * row + i] : 0);
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const size = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, crc]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8;
  head[9] = 6;
  writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
}
