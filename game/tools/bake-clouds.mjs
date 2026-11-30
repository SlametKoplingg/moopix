// bake-clouds.mjs - one-shot bake of the tileable cloud texture.
//
//   node game/tools/bake-clouds.mjs
//
// Writes game/assets/clouds.png (256x256, white RGB + density in alpha). The
// noise lattice wraps at the texture edges, so REPEAT tiling shows no seams.
// Runtime only ever image-loads this file; it never generates noise per-pixel.

import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SIZE = 256;
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'clouds.png');

const smooth = (t) => t * t * (3 - 2 * t);

function hash2(x, y, seed) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function valueNoise(x, y, period, seed) {
  const fx = (x / SIZE) * period;
  const fy = (y / SIZE) * period;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = smooth(fx - x0);
  const ty = smooth(fy - y0);
  const xa = ((x0 % period) + period) % period;
  const ya = ((y0 % period) + period) % period;
  const xb = (xa + 1) % period;
  const yb = (ya + 1) % period;
  const v00 = hash2(xa, ya, seed);
  const v10 = hash2(xb, ya, seed);
  const v01 = hash2(xa, yb, seed);
  const v11 = hash2(xb, yb, seed);
  const top = v00 + (v10 - v00) * tx;
  const bottom = v01 + (v11 - v01) * tx;
  return top + (bottom - top) * ty;
}

function fbm(x, y) {
  let sum = 0;
  let amp = 0.5;
  let weight = 0;
  for (const period of [6, 12, 24, 48]) {
    sum += valueNoise(x, y, period, 1337 + period) * amp;
    weight += amp;
    amp *= 0.5;
  }
  return sum / weight;
}

// RGBA rows with a filter byte per scanline.
const stride = SIZE * 4 + 1;
const raw = Buffer.alloc(stride * SIZE);
let covered = 0;
let alphaSum = 0;
for (let y = 0; y < SIZE; y++) {
  const row = y * stride;
  raw[row] = 0;
  for (let x = 0; x < SIZE; x++) {
    // two noise fields: a soft base plus sharper puffs on top
    const base = fbm(x, y);
    const puff = fbm((x + 91) % SIZE, (y + 37) % SIZE);
    let density = (base - 0.5) * 2.4 + (puff - 0.5) * 1.2 + 0.42;
    density = Math.max(0, Math.min(1, smooth(density)));
    // fade the very faint edges so the tile reads as soft cloud, not speckle
    const alpha = Math.round(Math.max(0, density - 0.08) / 0.92 * 255);
    if (alpha > 8) covered++;
    alphaSum += alpha;
    const o = row + 1 + x * 4;
    raw[o] = 255;
    raw[o + 1] = 255;
    raw[o + 2] = 255;
    raw[o + 3] = alpha;
  }
}

function crcTable() {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
}
const CRC = crcTable();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, png);
console.log(
  `wrote ${OUT} (${SIZE}x${SIZE}, ${png.length} B, coverage ${((covered / (SIZE * SIZE)) * 100).toFixed(1)}%, mean alpha ${(alphaSum / (SIZE * SIZE)).toFixed(1)})`,
);
