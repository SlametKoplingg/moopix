// world.js - the one 144 x 96 x 144 world, generated from a seed.
//
// Three layers share the same voxel grid:
//   surface  y 30..62   plains, hills, snow mountains, trees, boulders
//   caves    y  0..34   noise-carved tunnels and caverns, lava at the bottom
//   sky      y 66..96   upside-down islands, reversed gravity, sky-crystal
//
// The grid is a flat Uint8Array of block ids; y is the slow axis so a column
// walk stays cache friendly.

import { B } from './blocks.js';

export const WX = 144;
export const WY = 96;
export const WZ = 144;
export const CHUNK = 16;
export const CHUNKS_X = WX / CHUNK;
export const CHUNKS_Z = WZ / CHUNK;
/** Above this y the world's gravity is reversed. */
export const SKY_LINE = 66;
export const SPAWN_X = 72;
export const SPAWN_Z = 72;
export const SPAWN_Y = 41;

const AIR = B.AIR;
const LAYER = WX * WZ;
const idx = (x, y, z) => y * LAYER + z * WX + x;

// ---------------------------------------------------------------- noise

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2i(x, y, seed) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ seed;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function hash3i(x, y, z, seed) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x9e3779b1) ^ Math.imul(z | 0, 0x165667b1) ^ seed;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const smooth = (t) => t * t * (3 - 2 * t);

function noise2(x, y, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const u = smooth(x - xi);
  const v = smooth(y - yi);
  const a = hash2i(xi, yi, seed);
  const b = hash2i(xi + 1, yi, seed);
  const c = hash2i(xi, yi + 1, seed);
  const d = hash2i(xi + 1, yi + 1, seed);
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
}

function noise3(x, y, z, seed) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const u = smooth(x - xi);
  const v = smooth(y - yi);
  const w = smooth(z - zi);
  const x1 = xi + 1;
  const y1 = yi + 1;
  const z1 = zi + 1;
  const c000 = hash3i(xi, yi, zi, seed);
  const c100 = hash3i(x1, yi, zi, seed);
  const c010 = hash3i(xi, y1, zi, seed);
  const c110 = hash3i(x1, y1, zi, seed);
  const c001 = hash3i(xi, yi, z1, seed);
  const c101 = hash3i(x1, yi, z1, seed);
  const c011 = hash3i(xi, y1, z1, seed);
  const c111 = hash3i(x1, y1, z1, seed);
  const x00 = c000 + (c100 - c000) * u;
  const x10 = c010 + (c110 - c010) * u;
  const x01 = c001 + (c101 - c001) * u;
  const x11 = c011 + (c111 - c011) * u;
  const y0 = x00 + (x10 - x00) * v;
  const y1v = x01 + (x11 - x01) * v;
  return y0 + (y1v - y0) * w;
}

function fbm2(x, y, oct, seed) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (let i = 0; i < oct; i++) {
    sum += noise2(x, y, seed + i * 7919) * amp;
    norm += amp;
    amp *= 0.5;
    x *= 2.03;
    y *= 2.03;
  }
  return sum / norm;
}

function fbm3(x, y, z, oct, seed) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (let i = 0; i < oct; i++) {
    sum += noise3(x, y, z, seed + i * 6151) * amp;
    norm += amp;
    amp *= 0.5;
    x *= 2.02;
    y *= 2.02;
    z *= 2.02;
  }
  return sum / norm;
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// ---------------------------------------------------------------- the world

export class World {
  constructor(seed = 20261129) {
    this.seed = seed | 0;
    this.data = new Uint8Array(WX * WY * WZ);
    this.heights = new Int16Array(WX * WZ);
    this.dirty = new Set();
    this.islands = [];
    this.rng = mulberry32(this.seed);
    this.spawn = { x: SPAWN_X + 0.5, y: SPAWN_Y, z: SPAWN_Z + 4.5 };
    this.forgePos = { x: 72, y: 41, z: 55 };
  }

  get(x, y, z) {
    if (y < 0) return B.BEDROCK;
    if (y >= WY) return AIR;
    if (x < 0 || x >= WX || z < 0 || z >= WZ) return AIR;
    return this.data[y * LAYER + z * WX + x];
  }

  getUnchecked(x, y, z) {
    return this.data[y * LAYER + z * WX + x];
  }

  /** Sets a block and flags the affected chunk columns for remeshing. */
  set(x, y, z, id, markDirty = true) {
    if (x < 0 || x >= WX || y < 0 || y >= WY || z < 0 || z >= WZ) return false;
    const i = y * LAYER + z * WX + x;
    if (this.data[i] === id) return false;
    this.data[i] = id;
    if (markDirty) {
      const cx = x >> 4;
      const cz = z >> 4;
      this.dirty.add(cz * CHUNKS_X + cx);
      const lx = x & 15;
      const lz = z & 15;
      if (lx === 0 && cx > 0) this.dirty.add(cz * CHUNKS_X + cx - 1);
      if (lx === 15 && cx < CHUNKS_X - 1) this.dirty.add(cz * CHUNKS_X + cx + 1);
      if (lz === 0 && cz > 0) this.dirty.add((cz - 1) * CHUNKS_X + cx);
      if (lz === 15 && cz < CHUNKS_Z - 1) this.dirty.add((cz + 1) * CHUNKS_X + cx);
    }
    return true;
  }

  markAllDirty() {
    for (let i = 0; i < CHUNKS_X * CHUNKS_Z; i++) this.dirty.add(i);
  }

  /** The cached terrain height of a column. */
  heightAt(x, z) {
    const xi = clamp(x | 0, 0, WX - 1);
    const zi = clamp(z | 0, 0, WZ - 1);
    return this.heights[zi * WX + xi];
  }

  /** The y of the highest solid block in a column (or 0). */
  surfaceY(x, z) {
    const xi = clamp(x | 0, 0, WX - 1);
    const zi = clamp(z | 0, 0, WZ - 1);
    for (let y = WY - 1; y >= 0; y--) {
      const id = this.data[y * LAYER + zi * WX + xi];
      if (id !== AIR && id !== B.FLOWER && id !== B.TALLGRASS) return y;
    }
    return 0;
  }

  isSky(y) {
    return y >= SKY_LINE;
  }

  isLavaAt(x, y, z) {
    return this.get(x | 0, y | 0, z | 0) === B.LAVA;
  }

  /** The height map only, before any blocks are written. */
  computeHeights() {
    const s = this.seed;
    for (let z = 0; z < WZ; z++) {
      for (let x = 0; x < WX; x++) {
        const cont = fbm2(x * 0.012 + 3.1, z * 0.012 - 7.3, 4, s);
        const detail = fbm2(x * 0.055, z * 0.055, 3, s + 977);
        const ridge = 1 - Math.abs(fbm2(x * 0.009 - 19, z * 0.009 + 31, 3, s + 2309) * 2 - 1);
        const mtnRaw = fbm2(x * 0.006 + 70, z * 0.006 - 40, 3, s + 555);
        const mtn = Math.max(0, mtnRaw - 0.55) * 2;
        let h = 33 + cont * 7.5 + detail * 2.2 + ridge * 3 + Math.pow(mtn, 1.8) * 46;
        h = clamp(Math.round(h), 32, 62);
        this.heights[z * WX + x] = h;
      }
    }

    // Flatten the spawn plaza (and the forge yard) into a plateau at y 40.
    for (let z = 0; z < WZ; z++) {
      for (let x = 0; x < WX; x++) {
        let h = this.heights[z * WX + x];
        const d = Math.max(Math.abs(x - SPAWN_X), Math.abs(z - SPAWN_Z));
        if (d <= 30) h = Math.round(lerp(40, h, smoothstep(13, 30, d)));
        // the forge building sits north of the plaza on its own flat yard
        const yard = Math.max(0, Math.max(64 - x, x - 80, 48 - z, z - 62));
        if (yard < 9) h = Math.round(lerp(40, h, smoothstep(0, 9, yard)));
        this.heights[z * WX + x] = h;
      }
    }
  }

  generate() {
    this.computeHeights();
    this.buildTerrain();
    this.carveCaves();
    this.fillLavaSea();
    this.buildSkyIslands();
    this.placeOres();
    this.decorateSurface();
    this.buildSpawnPlaza();
    this.markAllDirty();
    return this;
  }

  buildTerrain() {
    const s = this.seed;
    for (let z = 0; z < WZ; z++) {
      for (let x = 0; x < WX; x++) {
        const h = this.heights[z * WX + x];
        const snowy = h >= 53;
        const rocky = h >= 47;
        for (let y = 0; y <= h; y++) {
          let id = B.STONE;
          if (y === 0) id = B.BEDROCK;
          else if (y > h - 4) {
            if (snowy) id = h - y < 2 ? B.SNOW : B.STONE;
            else if (rocky) id = B.STONE;
            else if (h <= 35) id = B.SAND;
            else id = B.DIRT;
          }
          if (y === h) {
            if (snowy) id = B.SNOW;
            else if (rocky) id = B.STONE;
            else if (h <= 35) id = B.SAND;
            else id = B.GRASS;
          }
          this.data[idx(x, y, z)] = id;
        }
        // occasional dirt pockets in the mountains
        if (rocky && noise2(x * 0.2, z * 0.2, s + 4111) > 0.72) {
          this.data[idx(x, h, z)] = B.STONE;
        }
      }
    }
  }

  carveCaves() {
    const s = this.seed;
    for (let z = 1; z < WZ - 1; z++) {
      for (let x = 1; x < WX - 1; x++) {
        const h = this.heights[z * WX + x];
        const top = Math.min(h - 2, 58);
        for (let y = 1; y <= top; y++) {
          const i = idx(x, y, z);
          const id = this.data[i];
          if (id === B.BEDROCK || id === AIR) continue;
          // two noise fields: winding tunnels plus wide caverns
          const tunnel = fbm3(x * 0.048, y * 0.078, z * 0.048, 3, s + 131);
          const cavern = noise3(x * 0.024, y * 0.05, z * 0.024, s + 7717);
          const deep = y < 20;
          if (tunnel > 0.6 || (cavern > (deep ? 0.68 : 0.74) && y < h - 5)) {
            this.data[i] = AIR;
          }
        }
        // thin surface mouths so caves breathe into the plains
        if (h > 36 && h < 52 && noise2(x * 0.05, z * 0.05, s + 991) > 0.86) {
          const m = idx(x, h, z);
          this.data[m] = AIR;
          this.data[idx(x, h - 1, z)] = AIR;
          this.data[idx(x, h - 2, z)] = AIR;
        }
      }
    }
  }

  fillLavaSea() {
    for (let y = 1; y <= 4; y++) {
      for (let z = 0; z < WZ; z++) {
        for (let x = 0; x < WX; x++) {
          const i = idx(x, y, z);
          if (this.data[i] === AIR) this.data[i] = B.LAVA;
        }
      }
    }
  }

  // ------------------------------------------------------------ sky

  addIsland(cx, cy, cz, radius, opts = {}) {
    const s = this.seed + cx * 31 + cz * 17 + cy * 7;
    const rich = opts.rich !== undefined ? opts.rich : 0.55;
    const island = { cx, cy, cz, radius, seed: s, rich, bounds: { x0: 0, x1: 0, y0: 99, y1: 0, z0: 0, z1: 0 } };
    let y0 = 99;
    let y1 = 0;
    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const d2 = (dx * dx + dz * dz) / (radius * radius);
        if (d2 > 1) continue;
        const x = cx + dx;
        const z = cz + dz;
        if (x < 1 || x > WX - 2 || z < 1 || z > WZ - 2) continue;
        const t = 1 - d2;
        // wide near the top, tapering down into the hanging point
        const width = Math.sqrt(t);
        const top = cy + Math.round(width * 3.2 + noise2(x * 0.14, z * 0.14, s) * 2 - 1);
        const depth = Math.max(1, Math.round(2 + width * 6 + noise2(x * 0.09 + 5, z * 0.09, s + 3) * 2.5));
        let bot = top - depth;
        // fringe spikes that dangle downward past the body
        const spike = noise2(x * 0.3, z * 0.3, s + 9);
        if (spike > 0.76) bot -= 1 + ((spike - 0.76) * 12) | 0;
        for (let y = Math.max(65, bot); y <= top && y < WY; y++) {
          const isBottom = y === Math.max(65, bot);
          const id = isBottom ? B.MOSS : B.SKYSTONE;
          this.data[idx(x, y, z)] = id;
        }
        if (Math.max(65, bot) < y0) y0 = Math.max(65, bot);
        if (top > y1) y1 = top;
      }
    }
    island.bounds = { x0: cx - radius, x1: cx + radius, y0, y1, z0: cz - radius, z1: cz + radius };
    this.islands.push(island);
    return island;
  }

  buildSkyIslands() {
    // the island above the plaza: the Skywell throws you straight into it
    this.spawnIsland = this.addIsland(SPAWN_X, 84, SPAWN_Z, 11, { rich: 0.9 });
    const rng = this.rng;
    let attempts = 0;
    while (this.islands.length < 15 && attempts < 400) {
      attempts++;
      const cx = 16 + ((rng() * (WX - 32)) | 0);
      const cz = 16 + ((rng() * (WZ - 32)) | 0);
      if (Math.abs(cx - SPAWN_X) < 18 && Math.abs(cz - SPAWN_Z) < 18) continue;
      const r = 5 + ((rng() * 7) | 0);
      let ok = true;
      for (const other of this.islands) {
        if (Math.abs(other.cx - cx) < other.radius + r + 6 && Math.abs(other.cz - cz) < other.radius + r + 6) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      const cy = 74 + ((rng() * 16) | 0);
      this.addIsland(cx, cy, cz, r, { rich: 0.2 + rng() * 0.6 });
    }
    // a handful of small high shards
    for (let i = 0; i < 6; i++) {
      const cx = 12 + ((rng() * (WX - 24)) | 0);
      const cz = 12 + ((rng() * (WZ - 24)) | 0);
      this.addIsland(cx, 86 + ((rng() * 8) | 0), cz, 3 + ((rng() * 2) | 0), { rich: 0.9 });
    }
  }

  // ------------------------------------------------------------ ore

  placeOres() {
    const rng = this.rng;
    const vein = (ore, x, y, z, size) => {
      if (y < 1 || y >= WY - 1) return;
      if (y > this.heights[clamp(z, 0, WZ - 1) * WX + clamp(x, 0, WX - 1)] - 1) return;
      for (let k = 0; k < size; k++) {
        const ox = x + ((rng() * 3) | 0) - 1;
        const oy = y + ((rng() * 3) | 0) - 1;
        const oz = z + ((rng() * 3) | 0) - 1;
        if (ox < 1 || ox >= WX - 1 || oy < 1 || oy >= WY - 1 || oz < 1 || oz >= WZ - 1) continue;
        const i = idx(ox, oy, oz);
        const id = this.data[i];
        if (id === B.STONE || id === B.DIRT || id === B.ROCK) this.data[i] = ore;
      }
    };
    const scatter = (ore, count, yMin, yMax, sizeMin, sizeMax) => {
      for (let i = 0; i < count; i++) {
        const x = 2 + ((rng() * (WX - 4)) | 0);
        const z = 2 + ((rng() * (WZ - 4)) | 0);
        const y = yMin + ((rng() * (yMax - yMin)) | 0);
        vein(ore, x, y, z, sizeMin + ((rng() * (sizeMax - sizeMin + 1)) | 0));
      }
    };

    // plains tiers
    scatter(B.COPPER, 760, 31, 50, 3, 6);
    scatter(B.IRON, 430, 24, 44, 3, 5);
    scatter(B.SUNSTONE, 78, 34, 52, 2, 4);
    // cave tiers
    scatter(B.GOLD, 430, 6, 30, 3, 5);
    scatter(B.EMBERITE, 62, 2, 14, 2, 4);
    // glow rock throughout the caves
    scatter(B.GLOWROCK, 300, 3, 32, 2, 5);

    // sky-crystal lives inside the islands, and the higher the island the rarer
    const crystals = 150;
    for (let i = 0; i < crystals; i++) {
      const isl = this.islands[(rng() * this.islands.length) | 0];
      if (!isl) continue;
      const heightFactor = clamp((isl.cy - 72) / 22, 0, 1);
      if (rng() > isl.rich * (1.15 - heightFactor * 0.55)) continue;
      const b = isl.bounds;
      const x = b.x0 + 2 + ((rng() * Math.max(1, b.x1 - b.x0 - 3)) | 0);
      const z = b.z0 + 2 + ((rng() * Math.max(1, b.z1 - b.z0 - 3)) | 0);
      const y = b.y0 + 1 + ((rng() * Math.max(1, b.y1 - b.y0 - 1)) | 0);
      if (this.get(x, y, z) !== B.SKYSTONE) continue;
      const size = 2 + ((rng() * 4) | 0);
      for (let k = 0; k < size; k++) {
        const ox = x + ((rng() * 3) | 0) - 1;
        const oy = y + ((rng() * 3) | 0) - 1;
        const oz = z + ((rng() * 3) | 0) - 1;
        if (this.get(ox, oy, oz) === B.SKYSTONE) this.set(ox, oy, oz, B.SKYCRYSTAL, false);
      }
    }
  }

  // ------------------------------------------------------------ decoration

  placeTree(x, y, z, rng) {
    const height = 4 + ((rng() * 3) | 0);
    for (let i = 1; i <= height; i++) {
      if (this.get(x, y + i, z) === AIR) this.set(x, y + i, z, B.WOOD, false);
    }
    const top = y + height;
    const radius = 2 + (rng() < 0.4 ? 1 : 0);
    for (let dy = -1; dy <= radius; dy++) {
      for (let dz = -radius; dz <= radius; dz++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const d = dx * dx + dz * dz + dy * dy * 1.6;
          if (d > radius * radius + 1.2) continue;
          if (d > radius * radius - 1 && rng() < 0.35) continue;
          const tx = x + dx;
          const ty = top + dy;
          const tz = z + dz;
          if (this.get(tx, ty, tz) === AIR) this.set(tx, ty, tz, B.LEAVES, false);
        }
      }
    }
    if (this.get(x, top + radius, z) === AIR) this.set(x, top + radius, z, B.LEAVES, false);
  }

  decorateSurface() {
    const rng = this.rng;
    let trees = 0;
    for (let i = 0; i < 1400 && trees < 210; i++) {
      const x = 3 + ((rng() * (WX - 6)) | 0);
      const z = 3 + ((rng() * (WZ - 6)) | 0);
      if (Math.abs(x - SPAWN_X) < 26 && Math.abs(z - SPAWN_Z) < 26) continue;
      const h = this.heights[z * WX + x];
      if (this.get(x, h, z) !== B.GRASS) continue;
      const slope =
        Math.abs(this.heights[z * WX + clamp(x + 1, 0, WX - 1)] - h) +
        Math.abs(this.heights[clamp(z + 1, 0, WZ - 1) * WX + x] - h);
      if (slope > 2) continue;
      if (this.get(x, h + 1, z) !== AIR) continue;
      this.placeTree(x, h, z, rng);
      trees++;
    }

    // boulders
    for (let i = 0; i < 190; i++) {
      const x = 4 + ((rng() * (WX - 8)) | 0);
      const z = 4 + ((rng() * (WZ - 8)) | 0);
      if (Math.abs(x - SPAWN_X) < 22 && Math.abs(z - SPAWN_Z) < 22) continue;
      const h = this.heights[z * WX + x];
      if (this.get(x, h, z) !== B.GRASS) continue;
      const r = 1 + ((rng() * 2) | 0);
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (dx * dx + dz * dz > r * r + 0.4) continue;
          const bx = x + dx;
          const bz = z + dz;
          const bh = this.heights[bz * WX + bx];
          const lift = r - Math.abs(dx) - Math.abs(dz) > 0 ? 1 : 0;
          for (let y = bh; y <= bh + lift; y++) {
            if (this.get(bx, y, bz) === AIR || y === bh) this.set(bx, y, bz, rng() < 0.3 ? B.ROCK : B.STONE, false);
          }
        }
      }
    }

    // flowers and grass tufts
    for (let i = 0; i < 5200; i++) {
      const x = 2 + ((rng() * (WX - 4)) | 0);
      const z = 2 + ((rng() * (WZ - 4)) | 0);
      const h = this.heights[z * WX + x];
      if (this.get(x, h, z) !== B.GRASS) continue;
      if (this.get(x, h + 1, z) !== AIR) continue;
      const r = rng();
      if (r < 0.28) this.set(x, h + 1, z, B.FLOWER, false);
      else if (r < 0.86) this.set(x, h + 1, z, B.TALLGRASS, false);
    }

    // a few hardy tufts on the snow line
    for (let i = 0; i < 260; i++) {
      const x = 2 + ((rng() * (WX - 4)) | 0);
      const z = 2 + ((rng() * (WZ - 4)) | 0);
      const h = this.heights[z * WX + x];
      if (this.get(x, h, z) === B.SNOW && this.get(x, h + 1, z) === AIR && rng() < 0.5) {
        this.set(x, h + 1, z, B.TALLGRASS, false);
      }
    }
  }

  // ------------------------------------------------------------ structures

  buildSpawnPlaza() {
    const base = 40;
    // plaza floor
    for (let dz = -11; dz <= 11; dz++) {
      for (let dx = -11; dx <= 11; dx++) {
        if (dx * dx + dz * dz > 11 * 11) continue;
        const x = SPAWN_X + dx;
        const z = SPAWN_Z + dz;
        if (x < 1 || x >= WX - 1 || z < 1 || z >= WZ - 1) continue;
        this.set(x, base, z, B.PLATFORM, false);
        for (let y = base + 1; y <= base + 12; y++) this.set(x, y, z, AIR, false);
        if (this.get(x, base - 1, z) !== B.LAVA) this.set(x, base - 1, z, B.STONE, false);
      }
    }
    // plaza edge trim + lamps
    for (let a = 0; a < 16; a++) {
      const ang = (a / 16) * Math.PI * 2;
      const x = Math.round(SPAWN_X + Math.cos(ang) * 10);
      const z = Math.round(SPAWN_Z + Math.sin(ang) * 10);
      this.set(x, base, z, B.FORGE_BRICK, false);
    }
    for (const [dx, dz] of [[-8, -8], [8, -8], [-8, 8], [8, 8]]) {
      const x = SPAWN_X + dx;
      const z = SPAWN_Z + dz;
      for (let y = base + 1; y <= base + 3; y++) this.set(x, y, z, B.WOOD, false);
      this.set(x, base + 4, z, B.GLOWROCK, false);
    }

    // ---------------- the forge building, north side of the plaza
    const fx = 72;
    const fz = 55;
    for (let dz = -5; dz <= 5; dz++) {
      for (let dx = -5; dx <= 5; dx++) {
        const x = fx + dx;
        const z = fz + dz;
        const wall = Math.abs(dx) === 5 || Math.abs(dz) === 5;
        for (let y = base + 1; y <= base + 4; y++) {
          if (wall) this.set(x, y, z, B.FORGE_BRICK, false);
          else this.set(x, y, z, AIR, false);
        }
        for (let y = base + 5; y <= base + 5; y++) this.set(x, y, z, B.FORGE_BRICK, false);
        this.set(x, base, z, B.PLATFORM, false);
      }
    }
    // door on the plaza-facing south wall
    for (let dx = -1; dx <= 1; dx++) {
      for (let y = base + 1; y <= base + 2; y++) this.set(fx + dx, y, fz + 5, AIR, false);
    }
    // corner pillars and glow caps
    for (const [dx, dz] of [[-5, -5], [5, -5], [-5, 5], [5, 5]]) {
      for (let y = base + 1; y <= base + 6; y++) this.set(fx + dx, y, fz + dz, B.FORGE_BRICK, false);
      this.set(fx + dx, base + 7, fz + dz, B.GLOWROCK, false);
    }
    // the forge mouth in the back wall: core block plus a glowing surround
    this.set(fx, base + 1, fz - 4, B.FORGE_CORE, false);
    this.set(fx, base + 2, fz - 4, B.FORGE_CORE, false);
    this.forgePos = { x: fx, y: base + 1, z: fz - 4 };
    for (const [dx, dy] of [[-2, 0], [2, 0], [-2, 1], [2, 1], [0, 2], [-1, 2], [1, 2], [0, 3]]) {
      this.set(fx + dx, base + 1 + dy, fz - 3, B.FORGE_BRICK, false);
    }
    // interior anvil platform and glow lamps
    this.set(fx - 3, base + 1, fz + 1, B.PLATFORM, false);
    this.set(fx + 3, base + 1, fz + 1, B.PLATFORM, false);
    this.set(fx - 3, base + 2, fz + 1, B.GLOWROCK, false);
    this.set(fx + 3, base + 2, fz + 1, B.GLOWROCK, false);
    // roof ridge
    for (let dx = -5; dx <= 5; dx++) this.set(fx + dx, base + 6, fz, B.FORGE_BRICK, false);

    // ---------------- the Skywell launcher, east side of the plaza
    const sx = 78;
    const sz = 78;
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const x = sx + dx;
        const z = sz + dz;
        this.set(x, base, z, B.PLATFORM, false);
        this.set(x, base + 1, z, AIR, false);
        this.set(x, base + 2, z, AIR, false);
      }
    }
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        this.set(sx + dx, base, sz + dz, B.SKYWELL, false);
      }
    }
    this.set(sx, base + 1, sz, AIR, false);
    this.skywellPos = { x: sx + 0.5, y: base, z: sz + 0.5 };

    // a couple of crates near the forge door
    for (const [x, z] of [[fx - 6, fz + 7], [fx + 6, fz + 7]]) {
      this.set(x, base + 1, z, B.WOOD, false);
      this.set(x, base + 2, z, B.PLATFORM, false);
    }

    // clear the space above the launcher so the ride is not blocked
    for (let y = base + 3; y < 66; y++) {
      for (let dz = -2; dz <= 2; dz++) {
        for (let dx = -2; dx <= 2; dx++) {
          this.set(sx + dx, y, sz + dz, AIR, false);
        }
      }
    }
  }

  /** Signs of life: is there a solid block in the few voxels under a point. */
  groundBelow(x, y, z, maxDrop = 6) {
    for (let i = 0; i <= maxDrop; i++) {
      const yy = Math.floor(y) - i;
      if (this.get(Math.floor(x), yy, Math.floor(z)) !== AIR) return yy + 1;
    }
    return null;
  }

  groundAbove(x, y, z, maxRise = 6) {
    for (let i = 0; i <= maxRise; i++) {
      const yy = Math.floor(y) + i;
      if (this.get(Math.floor(x), yy, Math.floor(z)) !== AIR) return yy - 1;
    }
    return null;
  }
}
