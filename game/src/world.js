// world.js — one 3D voxel world: a floating surface isle with caves and lava,
// a ring of upside-down sky islets above it, and the slow crumble of their rims.

import {
  B, BLOCKS, WX, WY, WZ, CHUNK, NX, NY, NZ, ANCHOR_RADIUS, FLIP_DOWN, FLIP_UP,
} from './blocks.js';

const CX = 72;
const CZ = 72;

const hash = (x, y, z, s) => {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263)
    ^ Math.imul(z | 0, 1440662683) ^ Math.imul(s | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

const smooth = (t) => t * t * (3 - 2 * t);

function noise3(x, y, z, s) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const u = smooth(x - xi), v = smooth(y - yi), w = smooth(z - zi);
  const lerp = (a, b, t) => a + (b - a) * t;
  const n000 = hash(xi, yi, zi, s), n100 = hash(xi + 1, yi, zi, s);
  const n010 = hash(xi, yi + 1, zi, s), n110 = hash(xi + 1, yi + 1, zi, s);
  const n001 = hash(xi, yi, zi + 1, s), n101 = hash(xi + 1, yi, zi + 1, s);
  const n011 = hash(xi, yi + 1, zi + 1, s), n111 = hash(xi + 1, yi + 1, zi + 1, s);
  return lerp(
    lerp(lerp(n000, n100, u), lerp(n010, n110, u), v),
    lerp(lerp(n001, n101, u), lerp(n011, n111, u), v), w,
  );
}

export const SKY_ISLETS = [
  { x: 72, z: 72, y: 73, rx: 25, rz: 23, thick: 11, big: true },
  { x: 34, z: 44, y: 80, rx: 10, rz: 8, thick: 7 },
  { x: 112, z: 52, y: 84, rx: 12, rz: 9, thick: 8 },
  { x: 44, z: 108, y: 79, rx: 9, rz: 10, thick: 6 },
  { x: 108, z: 116, y: 83, rx: 13, rz: 10, thick: 8 },
  { x: 78, z: 33, y: 89, rx: 7, rz: 6, thick: 5 },
  { x: 122, z: 84, y: 90, rx: 6, rz: 7, thick: 4 },
];

export class World {
  constructor(seed) {
    this.seed = seed >>> 0;
    this.vox = new Uint8Array(WX * WY * WZ);
    this.top = new Int16Array(WX * WZ).fill(-1);
    this.dirty = new Set();
    this.anchors = [];
    this.cracks = new Map();
    this.skyRim = [];
    this.emitters = { crystals: [], falls: [] };
    this.fallClock = 0;
    this.crackClock = 2;
    this.spreadClock = 3;
    this.version = 0;
    this.generate();
  }

  idx(x, y, z) { return (y * WZ + z) * WX + x; }

  get(x, y, z) {
    if (x < 0 || y < 0 || z < 0 || x >= WX || y >= WY || z >= WZ) return 0;
    return this.vox[(y * WZ + z) * WX + x];
  }

  isSolid(x, y, z) {
    if (x < 0 || y < 0 || z < 0 || x >= WX || y >= WY || z >= WZ) return false;
    const t = this.vox[(y * WZ + z) * WX + x];
    return t !== 0 && BLOCKS[t].solid;
  }

  zoneAt(x, y) {
    if (y >= FLIP_DOWN) return y > FLIP_UP - 2 ? 'sky' : 'surface';
    return y < 39 ? 'caves' : 'surface';
  }

  markDirty(x, y, z) {
    const cx = (x / CHUNK) | 0, cy = (y / CHUNK) | 0, cz = (z / CHUNK) | 0;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const ax = cx + dx, ay = cy + dy, az = cz + dz;
          if (ax < 0 || ay < 0 || az < 0 || ax >= NX || ay >= NY || az >= NZ) continue;
          this.dirty.add((ay * NZ + az) * NX + ax);
        }
      }
    }
  }

  set(x, y, z, type) {
    if (x < 0 || y < 0 || z < 0 || x >= WX || y >= WY || z >= WZ) return;
    const i = (y * WZ + z) * WX + x;
    if (this.vox[i] === type) return;
    this.vox[i] = type;
    this.version++;
    this.markDirty(x, y, z);
    if (this.top && (x + z * WX) < this.top.length) {
      const k = z * WX + x;
      if (type !== 0 && y >= this.top[k]) this.top[k] = y;
    }
  }

  setFast(x, y, z, type) {
    if (x < 0 || y < 0 || z < 0 || x >= WX || y >= WY || z >= WZ) return;
    this.vox[(y * WZ + z) * WX + x] = type;
  }

  topAt(x, z) {
    for (let y = WY - 1; y >= 0; y--) if (this.isSolid(x, y, z)) return y;
    return -1;
  }

  surfaceTop(x, z) {
    if (x < 0 || z < 0 || x >= WX || z >= WZ) return -1;
    return this.top[z * WX + x];
  }

  inside(x, y, z, r) {
    return x >= r && z >= r && y >= r && x < WX - r && z < WZ - r && y < WY - r;
  }

  carve(x, y, z, r) {
    for (let dx = -r; dx <= r; dx++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dz = -r; dz <= r; dz++) {
          if (dx * dx + dy * dy + dz * dz > r * r + r * 0.4) continue;
          const t = this.get(x + dx, y + dy, z + dz);
          if (t === B.STONE || t === B.DIRT || t === B.GRASS) {
            this.setFast(x + dx, y + dy, z + dz, B.AIR);
          }
        }
      }
    }
  }

  generate() {
    const s = this.seed;
    this.carveIsle(s);
    this.carveCaves(s);
    this.poolLava();
    this.vein(B.COPPER, 48, 3, 14, 1.7, s + 11);
    this.vein(B.IRON, 34, 8, 24, 1.5, s + 23);
    this.vein(B.SUNSTONE, 8, 6, 30, 1.2, s + 37);
    this.buildSky(s);
    this.veinSky(B.CRYSTAL, 30, s + 51);
    this.plantTrees(s);
    this.buildForge();
    this.measureRim();
    this.findEmitters(s);
    this.version = 0;
  }

  carveIsle(s) {
    for (let x = 2; x < WX - 2; x++) {
      for (let z = 2; z < WZ - 2; z++) {
        const dx = x - CX, dz = z - CZ;
        const r = Math.hypot(dx, dz);
        const a = Math.atan2(dz, dx);
        const edge = 33 + 4.6 * Math.sin(a * 3 + 0.7 + s * 0.0001)
          + 3.0 * Math.sin(a * 5 - 1.2) + 2.2 * Math.cos(a * 2.1 + 0.3);
        if (r > edge) continue;
        const k = r / edge;
        const hill = 2.6 * Math.sin(x * 0.17 + 1.1) + 2.1 * Math.cos(z * 0.15 - 0.4)
          + 1.5 * Math.sin((x + z) * 0.09) + 2.4 * noise3(x * 0.05, 0, z * 0.05, s);
        const topY = Math.round(46 + hill - k * k * 6.5);
        const thick = Math.round(4 + 27 * Math.pow(Math.max(0, 1 - k * k), 0.7));
        const bot = Math.max(6, topY - thick);
        this.top[z * WX + x] = topY;
        for (let y = topY; y >= bot; y--) {
          const d = topY - y;
          let t = d === 0 ? B.GRASS : d < 3 ? B.DIRT : B.STONE;
          if (d >= 3) {
            const n = noise3(x * 0.12, y * 0.12, z * 0.12, s + 3);
            if (n > 0.66) t = B.DIRT;
            else if (n < 0.30 && d > 6) t = B.STONE;
          }
          this.setFast(x, y, z, t);
        }
      }
    }
  }

  carveCaves(s) {
    let x = CX, y = 34, z = CZ;
    for (let w = 0; w < 44; w++) {
      x = 20 + Math.floor(hash(w, 7, 3, s) * (WX - 40));
      z = 20 + Math.floor(hash(w, 11, 5, s) * (WZ - 40));
      const top = this.top[z * WX + x];
      if (top < 0) continue;
      y = Math.max(14, top - 6 - Math.floor(hash(w, 3, 9, s) * 20));
      let ax = x, ay = y, az = z;
      let dx = hash(w, 1, 1, s) * 2 - 1;
      let dy = (hash(w, 2, 2, s) - 0.55) * 0.8;
      let dz = hash(w, 3, 3, s) * 2 - 1;
      const steps = 26 + Math.floor(hash(w, 4, 4, s) * 40);
      for (let i = 0; i < steps; i++) {
        const r = 1 + (hash(w, i, 6, s) > 0.7 ? 1 : 0) + (hash(w, i, 8, s) > 0.9 ? 1 : 0);
        this.carve(ax | 0, ay | 0, az | 0, r);
        dx += (hash(w, i, 12, s) - 0.5) * 0.5;
        dy += (hash(w, i, 13, s) - 0.5) * 0.4;
        dz += (hash(w, i, 14, s) - 0.5) * 0.5;
        dx = Math.max(-1, Math.min(1, dx));
        dz = Math.max(-1, Math.min(1, dz));
        ay = Math.max(12, Math.min(42, ay + dy));
        ax = Math.max(8, Math.min(WX - 8, ax + dx * 1.4));
        az = Math.max(8, Math.min(WZ - 8, az + dz * 1.4));
      }
    }
  }

  poolLava() {
    for (let x = 8; x < WX - 8; x += 2) {
      for (let z = 8; z < WZ - 8; z += 2) {
        for (let y = 16; y < 30; y++) {
          if (this.get(x, y, z) !== B.AIR) continue;
          if (!this.isSolid(x, y - 1, z)) continue;
          if (this.get(x, y + 1, z) !== B.AIR) continue;
          this.setFast(x, y, z, B.LAVA);
          break;
        }
      }
    }
  }

  vein(type, count, minD, maxD, radius, s) {
    for (let i = 0; i < count; i++) {
      const x = 18 + Math.floor(hash(i, 21, 1, s) * (WX - 36));
      const z = 18 + Math.floor(hash(i, 22, 2, s) * (WZ - 36));
      const top = this.top[z * WX + x];
      if (top < 0) continue;
      const depth = minD + Math.floor(hash(i, 23, 3, s) * (maxD - minD));
      const y = top - depth;
      if (this.get(x, y, z) !== B.STONE) continue;
      const r = radius + hash(i, 24, 4, s) * 0.8;
      for (let dx = -3; dx <= 3; dx++) {
        for (let dy = -3; dy <= 3; dy++) {
          for (let dz = -3; dz <= 3; dz++) {
            if (dx * dx + dy * dy + dz * dz > r * r) continue;
            if (this.get(x + dx, y + dy, z + dz) !== B.STONE) continue;
            if (hash(x + dx, y + dy, z + dz, s) > 0.86) continue;
            this.setFast(x + dx, y + dy, z + dz, type);
          }
        }
      }
    }
  }

  buildSky(s) {
    for (let n = 0; n < SKY_ISLETS.length; n++) {
      const isle = SKY_ISLETS[n];
      for (let x = isle.x - isle.rx; x <= isle.x + isle.rx; x++) {
        for (let z = isle.z - isle.rz; z <= isle.z + isle.rz; z++) {
          if (x < 2 || z < 2 || x >= WX - 2 || z >= WZ - 2) continue;
          const nx = (x - isle.x) / isle.rx;
          const nz = (z - isle.z) / isle.rz;
          const rr = nx * nx + nz * nz;
          if (rr > 1) continue;
          const wobble = 1 + 0.18 * Math.sin(Math.atan2(nz, nx) * 4 + n) + 0.12 * noise3(x * 0.2, n, z * 0.2, s);
          const depth = Math.round(isle.thick * Math.pow(1 - rr, 0.55) * wobble);
          if (depth < 1) continue;
          const under = isle.y + Math.round((1 - Math.sqrt(1 - rr)) * 2.5);
          for (let y = under; y < under + depth && y < WY - 1; y++) {
            const above = y - under;
            let t = above === 0 ? B.GRASS : above < 2 ? B.DIRT : B.STONE;
            if (above >= 3) {
              const v = noise3(x * 0.25, y * 0.25, z * 0.25, s + n);
              if (v > 0.72) t = B.DIRT;
            }
            this.setFast(x, y, z, t);
          }
        }
      }
    }
  }

  veinSky(type, count, s) {
    for (let i = 0; i < count; i++) {
      const isle = SKY_ISLETS[Math.floor(hash(i, 31, 5, s) * SKY_ISLETS.length)];
      const a = hash(i, 32, 6, s) * Math.PI * 2;
      const rr = 0.45 + hash(i, 33, 7, s) * 0.55;
      const x = Math.round(isle.x + Math.cos(a) * isle.rx * rr);
      const z = Math.round(isle.z + Math.sin(a) * isle.rz * rr);
      let under = -1;
      for (let y = isle.y + 2; y < isle.y + isle.thick + 4; y++) {
        if (this.isSolid(x, y, z)) { under = y; break; }
      }
      if (under < 0) continue;
      const size = hash(i, 34, 8, s) > 0.6 ? 2 : 1;
      for (let dx = -size; dx <= size; dx++) {
        for (let dz = -size; dz <= size; dz++) {
          for (let dy = 0; dy <= size; dy++) {
            if (dx * dx + dz * dz > size * size) continue;
            if (this.isSolid(x + dx, under + dy, z + dz)) {
              this.setFast(x + dx, under + dy, z + dz, type);
            }
          }
        }
      }
      // Glowing shard hanging under the islet.
      if (hash(i, 35, 9, s) > 0.35) {
        this.setFast(x, under - 1, z, type);
        if (size === 2) this.setFast(x, under - 2, z, type);
      }
    }
  }

  plantTrees(s) {
    for (let i = 0; i < 90; i++) {
      const x = 20 + Math.floor(hash(i, 41, 1, s) * (WX - 40));
      const z = 20 + Math.floor(hash(i, 42, 2, s) * (WZ - 40));
      if (Math.hypot(x - CX, z - CZ) < 16) continue;
      if (this.top[z * WX + x] < 0) continue;
      const y = this.top[z * WX + x] + 1;
      if (this.get(x, y, z) !== B.AIR) continue;
      let clearOk = true;
      for (let dx = -2; dx <= 2 && clearOk; dx++) {
        for (let dz = -2; dz <= 2; dz++) {
          if (this.isSolid(x + dx, y + 2, z + dz)) { clearOk = false; break; }
        }
      }
      if (!clearOk) continue;
      if (this.isSolid(x, y - 1, z) && this.get(x, y - 1, z) !== B.GRASS) continue;
      const h = 4 + Math.floor(hash(i, 43, 3, s) * 3);
      for (let k = 0; k < h; k++) this.setFast(x, y + k, z, B.WOOD);
      const ly = y + h;
      for (let dx = -2; dx <= 2; dx++) {
        for (let dy = -1; dy <= 2; dy++) {
          for (let dz = -2; dz <= 2; dz++) {
            const d = dx * dx + dz * dz + dy * dy * 1.2;
            if (d > 6.2) continue;
            if (this.get(x + dx, ly + dy, z + dz) === B.AIR) {
              this.setFast(x + dx, ly + dy, z + dz, B.LEAVES);
            }
          }
        }
      }
    }
    // Hanging trees under the upward sky islets.
    for (const isle of SKY_ISLETS) {
      const count = isle.big ? 10 : 3;
      for (let i = 0; i < count; i++) {
        const a = hash(i, isle.x, isle.z, s) * 6.283;
        const rr = 0.35 + hash(i, isle.x + 1, isle.z, s) * 0.45;
        const x = Math.round(isle.x + Math.cos(a) * isle.rx * rr);
        const z = Math.round(isle.z + Math.sin(a) * isle.rz * rr);
        let under = -1;
        for (let y = isle.y + 4; y >= isle.y - 4; y--) {
          if (this.isSolid(x, y, z)) { under = y; break; }
        }
        if (under < 0) continue;
        const h = 3 + Math.floor(hash(i, 51, 5, s) * 3);
        for (let k = 1; k <= h; k++) {
          if (this.get(x, under - k, z) === B.AIR) this.setFast(x, under - k, z, B.WOOD);
        }
        const ly = under - h;
        for (let dx = -2; dx <= 2; dx++) {
          for (let dy = -2; dy <= 1; dy++) {
            for (let dz = -2; dz <= 2; dz++) {
              if (dx * dx + dz * dz + dy * dy * 1.2 > 6.0) continue;
              if (this.get(x + dx, ly + dy, z + dz) === B.AIR) {
                this.setFast(x + dx, ly + dy, z + dz, B.LEAVES);
              }
            }
          }
        }
      }
    }
  }

  buildForge() {
    const R = 9;
    // The plaza is a plateau on the island's high point, never a pit.
    let y = 0;
    for (let dx = -R - 1; dx <= R + 1; dx++) {
      for (let dz = -R - 1; dz <= R + 1; dz++) {
        const t = this.surfaceTop(CX + dx, CZ + dz);
        if (t > y) y = t;
      }
    }
    this.plazaY = y;
    for (let dx = -R; dx <= R; dx++) {
      for (let dz = -R; dz <= R; dz++) {
        const rr = dx * dx + dz * dz;
        if (rr > R * R) continue;
        const x = CX + dx, z = CZ + dz;
        for (let yy = y + 1; yy <= y + 9; yy++) {
          if (yy < WY) this.setFast(x, yy, z, B.AIR);
        }
        const edge = rr > (R - 1) * (R - 1);
        this.setFast(x, y, z, edge ? B.GRASS : B.COBBLE);
        for (let yy = y - 1; yy >= y - 4; yy--) {
          if (!this.isSolid(x, yy, z)) this.setFast(x, yy, z, yy === y - 1 ? B.DIRT : B.STONE);
        }
      }
    }
    this.forge = { x: CX, y: y + 1, z: CZ };
    this.setFast(CX, y + 1, CZ, B.FORGE);
    this.setFast(CX, y + 2, CZ, B.ANCHOR);
    // Four pillars and a plank roof make the forge a landmark.
    for (const [px, pz] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) {
      for (let k = 1; k <= 5; k++) this.setFast(CX + px, y + k, CZ + pz, B.COBBLE);
      this.setFast(CX + px, y + 6, CZ + pz, B.LANTERN);
      for (let k = 1; k <= 3; k++) this.setFast(CX + px + (px > 0 ? -1 : 1), y + k, CZ + pz, B.AIR);
    }
    for (let dx = -5; dx <= 5; dx++) {
      for (let dz = -5; dz <= 5; dz++) {
        if (Math.abs(dx) === 5 && Math.abs(dz) === 5) continue;
        this.setFast(CX + dx, y + 7, CZ + dz, B.PLANK);
      }
    }
    this.spawn = { x: CX + 0.5, y: y + 2.4, z: CZ + 7.5 };
  }

  measureRim() {
    const rim = [];
    for (let i = 0; i < SKY_ISLETS.length; i++) {
      const isle = SKY_ISLETS[i];
      for (let y = isle.y - 2; y <= isle.y + isle.thick + 2; y++) {
        for (let x = isle.x - isle.rx - 1; x <= isle.x + isle.rx + 1; x++) {
          for (let z = isle.z - isle.rz - 1; z <= isle.z + isle.rz + 1; z++) {
            if (!this.isSolid(x, y, z)) continue;
            let edge = false;
            for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              if (!this.isSolid(x + dx, y, z + dz)) { edge = true; break; }
            }
            if (!edge) continue;
            if (!this.isSolid(x, y + 1, z)) edge = true;
            if (edge) rim.push({ x, y, z, isle: i });
          }
        }
      }
    }
    this.skyRim = rim;
  }

  findEmitters(s) {
    const cr = [];
    for (const isle of SKY_ISLETS) {
      const n = isle.big ? 9 : 3;
      for (let i = 0; i < n; i++) {
        const a = hash(i, isle.x, isle.z, s + 5) * 6.283;
        const rr = 0.3 + hash(i, isle.x + 3, isle.z, s) * 0.6;
        const x = Math.round(isle.x + Math.cos(a) * isle.rx * rr);
        const z = Math.round(isle.z + Math.sin(a) * isle.rz * rr);
        for (let y = isle.y + 2; y >= isle.y - 5; y--) {
          if (this.isSolid(x, y, z)) { cr.push({ x: x + 0.5, y: y - 0.2, z: z + 0.5 }); break; }
        }
      }
    }
    for (let x = 6; x < WX - 6; x += 7) {
      for (let z = 6; z < WZ - 6; z += 7) {
        if (!this.isSolid(x, this.topAt(x, z), z)) continue;
        const y = this.topAt(x, z);
        if (y > 40 && y < 52) {
          let edge = false;
          for (const [dx, dz] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) {
            if (!this.isSolid(x + dx, y - 5, z + dz)) edge = true;
          }
          if (edge && this.emitters.falls.length < 4) {
            this.emitters.falls.push({ x: x + 0.5, y: y + 0.2, z: z + 0.5 });
          }
        }
      }
    }
    this.emitters.crystals = cr;
  }

  isAnchored(x, y, z) {
    for (const a of this.anchors) {
      const dx = a.x - x, dy = a.y - y, dz = a.z - z;
      if (dx * dx + dy * dy + dz * dz <= ANCHOR_RADIUS * ANCHOR_RADIUS) return true;
    }
    return false;
  }

  addAnchor(x, y, z) {
    if (!this.anchors.some((a) => a.x === x && a.y === y && a.z === z)) this.anchors.push({ x, y, z });
    let healed = 0;
    for (const [k, c] of this.cracks) {
      const dx = c.x - x, dy = c.y - y, dz = c.z - z;
      if (dx * dx + dy * dy + dz * dz <= ANCHOR_RADIUS * ANCHOR_RADIUS) {
        this.cracks.delete(k);
        healed++;
      }
    }
    return healed;
  }

  updateCrumble(dt, px, py, pz) {
    const events = [];
    this.crackClock -= dt;
    this.spreadClock -= dt;
    if (this.crackClock <= 0) {
      this.crackClock = 2.2;
      const cands = [];
      for (const t of this.skyRim) {
        const key = t.x + ',' + t.y + ',' + t.z;
        if (this.cracks.has(key)) continue;
        if (!this.isSolid(t.x, t.y, t.z)) continue;
        if (this.isAnchored(t.x, t.y, t.z)) continue;
        const d = (t.x - px) ** 2 + (t.y - py) ** 2 + (t.z - pz) ** 2;
        if (d > 2600) continue;
        cands.push(t);
      }
      for (let i = 0; i < 2 && cands.length; i++) {
        const pick = cands[(Math.random() * cands.length) | 0];
        this.cracks.set(pick.x + ',' + pick.y + ',' + pick.z, {
          x: pick.x, y: pick.y, z: pick.z, level: 1,
        });
        events.push({ kind: 'crack', x: pick.x, y: pick.y, z: pick.z });
      }
    }
    if (this.spreadClock <= 0) {
      this.spreadClock = 2.8;
      for (const [k, c] of this.cracks) {
        if (!this.isSolid(c.x, c.y, c.z) || this.isAnchored(c.x, c.y, c.z)) {
          this.cracks.delete(k);
          continue;
        }
        c.level++;
        if (c.level >= 3) {
          const type = this.get(c.x, c.y, c.z);
          this.cracks.delete(k);
          this.set(c.x, c.y, c.z, B.AIR);
          events.push({ kind: 'fall', x: c.x, y: c.y, z: c.z, type });
        }
      }
    }
    return events;
  }
}
