// atlas.js — paints every block texture procedurally into one small atlas.
// Rock gets noise, veins and grit; grass gets blades; crystal gets facets.

export const ATLAS_SIZE = 1024;
export const GRID = 8;
export const CELL = ATLAS_SIZE / GRID;

const rgb = (r, g, b) => (Math.max(0, Math.min(255, r)) << 16)
  | (Math.max(0, Math.min(255, g)) << 8) | Math.max(0, Math.min(255, b));

function hash2(x, y, s) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smooth(t) { return t * t * (3 - 2 * t); }

function vn(x, y, s) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const u = smooth(x - xi), v = smooth(y - yi);
  const a = hash2(xi, yi, s), b = hash2(xi + 1, yi, s);
  const c = hash2(xi, yi + 1, s), d = hash2(xi + 1, yi + 1, s);
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
}

function fbm(x, y, s) {
  return vn(x, y, s) * 0.55 + vn(x * 2.1 + 13, y * 2.1, s + 1) * 0.3
    + vn(x * 4.3, y * 4.3 + 7, s + 2) * 0.15;
}

// ridged noise: thin dark cracks / veins
function ridge(x, y, s) {
  return 1 - Math.abs(vn(x, y, s) - 0.5) * 2;
}

function mix(c1, c2, t) {
  const r = ((c1 >> 16) & 255) + ((((c2 >> 16) & 255) - ((c1 >> 16) & 255)) * t);
  const g = ((c1 >> 8) & 255) + ((((c2 >> 8) & 255) - ((c1 >> 8) & 255)) * t);
  const b = (c1 & 255) + (((c2 & 255) - (c1 & 255)) * t);
  return rgb(r, g, b);
}

function rock(x, y, s, dark, mid, light) {
  const n = fbm(x * 0.09, y * 0.09, s);
  const grain = hash2(x, y, s + 9);
  let c = mix(dark, mid, Math.min(1, n * 1.5));
  c = mix(c, light, Math.max(0, n - 0.42) * 0.9 + grain * 0.08);
  const cr = ridge(x * 0.055, y * 0.055, s + 4);
  if (cr > 0.93) c = mix(c, dark, 0.8);
  return c;
}

function orePaint(x, y, s, base, glow, glow2, density) {
  let c = rock(x, y, s, base[0], base[1], base[2]);
  const n = fbm(x * 0.10 + 31, y * 0.10 + 7, s + 17);
  if (n > density) {
    const facet = hash2(x >> 1, y >> 1, s + 3);
    c = mix(glow, glow2, facet * 0.9);
    if (n > density + 0.12) c = mix(c, 0xffffff, 0.28);
  }
  return c;
}

const PAINTERS = {
  0: (x, y) => { // grass top
    const n = fbm(x * 0.11, y * 0.11, 5);
    let c = mix(0x2f5c2a, 0x6fae4c, n);
    const h = hash2(x, y, 11);
    if (h > 0.90) c = mix(c, 0x9fd86d, 0.7);
    else if (h < 0.10) c = mix(c, 0x1e3d1c, 0.6);
    const b = vn(x * 0.5, y * 0.12, 23);
    if (b > 0.78) c = mix(c, 0x86c25c, 0.45);
    return c;
  },
  1: (x, y) => { // grass side
    const edge = 26 + Math.round(vn(x * 0.14, 0, 31) * 12);
    if (y < edge) {
      const n = fbm(x * 0.12, y * 0.1, 7);
      let c = mix(0x356327, 0x74b352, n);
      if (hash2(x, y, 12) > 0.86) c = mix(c, 0x9bd873, 0.55);
      if (y > edge - 5 && hash2(x, y, 15) > 0.45) c = mix(c, 0x3b6b2d, 0.7);
      return c;
    }
    let c = rock(x, y, 3, 0x33251a, 0x6a4c34, 0x8d6748);
    if (y < edge + 3) c = mix(c, 0x2b4a22, 0.4);
    const blade = vn(x * 0.7, y * 0.1, 41);
    if (blade > 0.82 && y < edge + 10) c = mix(c, 0x4f8a3a, 0.6);
    return c;
  },
  2: (x, y) => { // dirt
    let c = rock(x, y, 13, 0x3d2b1e, 0x76563c, 0x9a7350);
    const p = hash2(x, y, 33);
    if (p > 0.965) c = mix(c, 0x9d9a8c, 0.8);
    if (p < 0.03) c = mix(c, 0x261a12, 0.7);
    return c;
  },
  3: (x, y) => rock(x, y, 21, 0x3a434c, 0x6b7783, 0x9aa6b2),
  4: (x, y) => orePaint(x, y, 41, [0x3a434c, 0x6b7783, 0x9aa6b2], 0x9a4f24, 0xffb070, 0.60),
  5: (x, y) => orePaint(x, y, 43, [0x3a434c, 0x6b7783, 0x9aa6b2], 0x8d99a4, 0xf2f8ff, 0.62),
  6: (x, y) => orePaint(x, y, 47, [0x4a3a26, 0x6d573a, 0x8a7350], 0xd07a18, 0xffe08a, 0.55),
  7: (x, y) => orePaint(x, y, 53, [0x3a434c, 0x6b7783, 0x9aa6b2], 0xb88619, 0xffe98a, 0.62),
  8: (x, y) => { // emberite: dark rock with molten cracks
    let c = rock(x, y, 61, 0x2a1614, 0x4b2a24, 0x6d3d31);
    const cr = ridge(x * 0.07, y * 0.07, 67);
    if (cr > 0.80) c = mix(0xff5a1e, 0xffd27a, (cr - 0.80) * 5);
    return c;
  },
  9: (x, y) => { // sky-crystal facets
    const a = Math.sin(x * 0.34 + y * 0.21);
    const b = Math.sin(x * 0.13 - y * 0.42 + 1.7);
    let c = mix(0x1e5f7a, 0x6fe6ff, 0.5 + a * 0.25 + b * 0.2);
    const cr = ridge(x * 0.08, y * 0.08, 71);
    if (cr > 0.9) c = mix(c, 0xeaffff, 0.9);
    const glint = hash2(x, y, 73);
    if (glint > 0.985) c = 0xffffff;
    return c;
  },
  10: (x, y) => { // planks
    const row = Math.floor(y / 32);
    const seam = y % 32;
    let c = mix(0x6d4b2c, 0xa87a4a, 0.5 + vn(x * 0.06, y * 0.4, 81) * 0.5);
    c = mix(c, 0x4a3120, Math.abs(vn(x * 0.05, y * 0.3, 83) - 0.5) * 0.9);
    if (seam < 2 || seam > 29) c = mix(c, 0x33200f, 0.75);
    if ((x + row * 37) % 128 < 2) c = mix(c, 0x3a2617, 0.6);
    if (hash2(x, y, 87) > 0.975) c = 0x2b1c10;
    return c;
  },
  11: (x, y) => { // anchor
    let c = rock(x, y, 91, 0x20272d, 0x3f4b55, 0x66757f);
    const dx = x - 64, dy = y - 64;
    const r = Math.sqrt(dx * dx + dy * dy);
    if (Math.abs(r - 34) < 4) c = mix(0x2ef0ff, 0xbfffff, 0.7);
    if (Math.abs(r - 20) < 3) c = mix(c, 0x2ef0ff, 0.8);
    if (Math.abs(dx) < 3 || Math.abs(dy) < 3) c = mix(c, 0x1a2126, 0.5);
    if (r < 5) c = 0x9bfaff;
    return c;
  },
  12: (x, y) => { // lantern
    const frame = x < 10 || x > 117 || y < 10 || y > 117;
    const cross = Math.abs(x - 64) < 5 || Math.abs(y - 64) < 5;
    if (frame || cross) {
      let c = rock(x, y, 97, 0x1f1710, 0x4a3721, 0x6d5232);
      return c;
    }
    const glow = 1 - Math.hypot(x - 64, y - 64) / 96;
    return mix(0xffb347, 0xfff6cf, Math.max(0, glow));
  },
  13: (x, y) => { // lava
    const n = fbm(x * 0.08, y * 0.08, 101);
    const cr = ridge(x * 0.09, y * 0.09, 103);
    let c = mix(0x8c1c06, 0xff6a12, n);
    if (cr > 0.86) c = mix(0xffe680, 0xffffff, (cr - 0.86) * 4);
    if (n < 0.22) c = mix(c, 0x3b0d05, 0.8);
    return c;
  },
  14: (x, y) => { // bark
    let c = rock(x, y, 107, 0x2e1f14, 0x5f4128, 0x84603b);
    const ridgeV = vn(x * 0.5, y * 0.05, 109);
    c = mix(c, 0x24180f, Math.abs(ridgeV - 0.5) * 1.6);
    return c;
  },
  15: (x, y) => { // log rings
    const d = Math.hypot(x - 64, y - 64);
    let c = mix(0x7a5636, 0xb08a5c, vn(x * 0.2, y * 0.2, 113));
    if (Math.sin(d * 0.42) > 0.6) c = mix(c, 0x5d3f26, 0.65);
    if (d > 58) c = mix(c, 0x3a2717, 0.8);
    return c;
  },
  16: (x, y) => { // leaves
    const n = fbm(x * 0.16, y * 0.16, 121);
    let c = mix(0x173a12, 0x4c8c37, n);
    if (hash2(x, y, 123) > 0.9) c = mix(c, 0x86c95a, 0.5);
    if (n < 0.28) c = mix(c, 0x0e220c, 0.9);
    return c;
  },
  17: (x, y) => { // forge face
    let c = rock(x, y, 131, 0x1b1410, 0x3a2c22, 0x5a4536);
    const d = Math.hypot((x - 64) * 0.9, y - 70);
    if (d < 40) {
      const heat = 1 - d / 40;
      c = mix(0xff5a0a, 0xfff1b0, heat * heat);
      if (hash2(x, y, 137) > 0.9) c = mix(c, 0x9b2600, 0.5);
    } else if (d < 48) c = mix(c, 0xff8a3a, 0.4);
    return c;
  },
  18: (x, y) => { // cobble
    const gx = Math.floor(x / 32), gy = Math.floor(y / 32);
    const lx = x % 32, ly = y % 32;
    const wob = hash2(gx, gy, 141) * 4;
    if (lx < 2 + wob || ly < 2 + wob) return mix(0x3b3f42, 0x5a5f63, 0.3);
    return rock(x * 1.3 + gx * 7, y * 1.3 + gy * 3, 143, 0x3d4348, 0x6f777d, 0x99a3a9);
  },
  19: (x, y) => { // crystal-flecked rock
    let c = rock(x, y, 151, 0x38424a, 0x5f6d77, 0x8b9aa4);
    const n = fbm(x * 0.12, y * 0.12, 157);
    if (n > 0.72) c = mix(0x6fe6ff, 0xd8ffff, hash2(x, y, 159));
    return c;
  },
};

export function buildAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_SIZE;
  canvas.height = ATLAS_SIZE;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#20262c';
  ctx.fillRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
  const map = new Map(Object.entries(PAINTERS));
  for (const [key, paint] of map) {
    const id = Number(key);
    const tx = id % GRID, ty = (id / GRID) | 0;
    const img = ctx.createImageData(CELL, CELL);
    const d = img.data;
    for (let y = 0; y < CELL; y++) {
      for (let x = 0; x < CELL; x++) {
        const c = paint(x, y);
        const i = (y * CELL + x) * 4;
        d[i] = (c >> 16) & 255;
        d[i + 1] = (c >> 8) & 255;
        d[i + 2] = c & 255;
        d[i + 3] = 255;
      }
    }
    ctx.putImageData(img, tx * CELL, ty * CELL);
  }
  return canvas;
}

export function tileUV(tile) {
  const tx = tile % GRID, ty = (tile / GRID) | 0;
  const pad = 2 / ATLAS_SIZE;
  const s = 1 / GRID;
  return {
    u0: tx * s + pad,
    v0: ty * s + pad,
    u1: (tx + 1) * s - pad,
    v1: (ty + 1) * s - pad,
    // HUD crop rect
    sx: tx * CELL,
    sy: ty * CELL,
    size: CELL,
  };
}
