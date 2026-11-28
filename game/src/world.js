// world.js — the numbers everything else shares, the block table, and the one
// world of moopix: a surface isle, caves underneath and three upside-down sky
// islets. It also owns the slow crumble of the islet rims; anchors hold them.

export const TILE = 20;
export const VIEW_W = 1280;
export const VIEW_H = 720;
export const WORLD_W = 268;
export const WORLD_H = 170;
export const CHUNK = 16;
export const GRAVITY = 1500;
export const MOVE_SPEED = 210;
export const JUMP_VELOCITY = 540;
export const REACH = 5.4;
export const PLAYER_W = 18;
export const PLAYER_H = 36;
export const START_LIVES = 3;
export const ANCHOR_RADIUS = 6;
export const FLIP_Y = 70; // above this row the sky's gravity takes over

export const B = {
  AIR: 0,
  GRASS: 1,
  DIRT: 2,
  STONE: 3,
  COPPER: 4,
  IRON: 5,
  SUNSTONE: 6,
  GOLD: 7,
  EMBERITE: 8,
  CRYSTAL: 9,
  PLANK: 10,
  ANCHOR: 11,
  LANTERN: 12,
  LAVA: 13,
};

// hard = seconds for a rusty pick; tier = the pickaxe tier the block demands.
function block(name, solid, hard, tier, drop, score, colors) {
  return { name, solid, hard, tier, drop, score, colors };
}

export const BLOCKS = {
  [B.AIR]: block('Air', false, 0, 0, null, 0, null),
  [B.GRASS]: block('Grass', true, 0.35, 0, 'dirt', 0, ['#4f8a43', '#5b9a4c', '#3d6d35', '#79b85f']),
  [B.DIRT]: block('Packed Dirt', true, 0.4, 0, 'dirt', 0, ['#7d5a42', '#8b6549', '#654634', '#9a7456']),
  [B.STONE]: block('Stone', true, 0.7, 0, 'stone', 0, ['#5c6975', '#687583', '#4a5661', '#788595']),
  [B.COPPER]: block('Copper Vein', true, 0.95, 0, 'copper', 5, ['#8a5a3e', '#d0804f', '#6f4630', '#f0a06a']),
  [B.IRON]: block('Iron Vein', true, 1.3, 1, 'iron', 15, ['#6b7681', '#c6d2de', '#525c66', '#eef4fa']),
  [B.SUNSTONE]: block('Sunstone Vein', true, 1.7, 2, 'sunstone', 70, ['#7a5a3a', '#f0a742', '#5c4327', '#ffd97a']),
  [B.GOLD]: block('Gold Vein', true, 1.7, 2, 'gold', 35, ['#77653c', '#e8bd4f', '#58492a', '#ffe28a']),
  [B.EMBERITE]: block('Emberite Vein', true, 2.3, 3, 'emberite', 110, ['#5d2c2c', '#ff6a3d', '#3d1b1b', '#ffb066']),
  [B.CRYSTAL]: block('Sky-Crystal', true, 2.1, 3, 'crystal', 120, ['#31576b', '#6fe8ff', '#22404f', '#c6fbff']),
  [B.PLANK]: block('Bridge Plank', true, 0.25, 0, null, 0, ['#a97c4d', '#c99a63', '#8a623d', '#e0b57c']),
  [B.ANCHOR]: block('Anchor Block', true, 1.8, 0, null, 0, ['#34404b', '#55656f', '#263038', '#79e6ff']),
  [B.LANTERN]: block('Crystal Lantern', true, 0.3, 0, null, 0, ['#4b3a28', '#ffca6a', '#33281b', '#fff0b8']),
  [B.LAVA]: block('Lava', false, 0, 0, null, 0, ['#7a1f10', '#ff7b2e', '#5c150b', '#ffd066']),
};

export const HOTBAR = [
  { block: B.DIRT, inv: 'dirt', label: 'Packed Dirt' },
  { block: B.STONE, inv: 'stone', label: 'Stone' },
  { block: B.PLANK, inv: 'plank', label: 'Bridge Plank' },
  { block: B.ANCHOR, inv: 'anchor', label: 'Anchor Block' },
  { block: B.LANTERN, inv: 'lantern', label: 'Crystal Lantern' },
];

export const ORE_KEYS = ['copper', 'iron', 'sunstone', 'gold', 'emberite', 'crystal'];
export const MYTHIC_KEYS = ['sunstone', 'emberite', 'crystal'];
export const ORE_INFO = {
  copper: { name: 'Copper', color: '#d0804f' },
  iron: { name: 'Iron', color: '#c6d2de' },
  sunstone: { name: 'Sunstone', color: '#f0a742' },
  gold: { name: 'Gold', color: '#e8bd4f' },
  emberite: { name: 'Emberite', color: '#ff6a3d' },
  crystal: { name: 'Sky-Crystal', color: '#6fe8ff' },
};

export const PICKAXES = [
  { name: 'Rusty Pick', tier: 0, speed: 1 },
  { name: 'Copper Pick', tier: 1, speed: 1.45 },
  { name: 'Iron Pick', tier: 2, speed: 1.9 },
  { name: 'Gold Pick', tier: 3, speed: 2.5 },
  { name: 'Starforged Pick', tier: 4, speed: 3.4 },
];

export function mulberry32(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6D2B79F5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeRng(seed) {
  const next = mulberry32(seed);
  return {
    next,
    range: (a, b) => a + next() * (b - a),
    int: (a, b) => Math.floor(a + next() * (b - a + 1)),
    pick: (arr) => arr[Math.floor(next() * arr.length)],
  };
}

export function hash2(x, y, s) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

const tileKey = (x, y) => x + ',' + y;

export class World {
  constructor(seed) {
    this.seed = seed;
    this.rng = makeRng(seed);
    this.tiles = new Uint8Array(WORLD_W * WORLD_H);
    this.surface = new Int16Array(WORLD_W).fill(-1);
    this.depth = new Int16Array(WORLD_W);
    this.regions = [];
    this.rim = [];
    this.rimDirty = true;
    this.cracks = new Map();
    this.anchors = [];
    this.lavaTiles = [];
    this.dirty = new Set();
    this.version = 0;
    this.addClock = 0;
    this.spreadClock = 0;
    this.generate();
    // The Forge sits at the heart of the home isle, never on a sky islet.
    const homeX = 134;
    this.forge = { x: homeX, y: this.surface[homeX] >= 0 ? this.surface[homeX] : 78 };
    this.spawn = { x: this.forge.x * TILE - 70, y: (this.forge.y - 2) * TILE };
    this.props = this.buildProps();
    this.computeRim();
  }

  /** Purely decorative scenery: trees, huts, cobbles, falls and vines. */
  buildProps() {
    const rng = makeRng((this.seed ^ 0x51ed270b) >>> 0);
    const trees = [];
    const huts = [];
    const paths = [];
    const falls = [];
    const vines = [];
    const homeX = this.forge.x;
    let nextTree = 36 + rng.int(0, 5);

    for (let x = 30; x <= 238; x++) {
      const top = this.surface[x];
      if (top < 0) continue;
      // The village clearing is cobbled, with huts either side of the Forge.
      if (x >= homeX - 24 && x <= homeX + 24) {
        paths.push({ x, y: top });
        continue;
      }
      if (x < nextTree) continue;
      let clear = true;
      for (let dy = 1; dy <= 7; dy++) {
        if (this.isSolid(x, top - dy)) { clear = false; break; }
      }
      if (clear) {
        const palm = x < homeX - 52 || x > homeX + 52;
        trees.push({
          x,
          y: top,
          kind: palm ? 'palm' : 'tree',
          h: palm ? rng.int(52, 78) : rng.int(40, 62),
          lean: palm ? rng.int(-14, 14) : 0,
        });
        nextTree = x + rng.int(5, 10);
      }
    }

    for (const side of [-16, 15]) {
      const x = homeX + side;
      if (this.surface[x] >= 0) huts.push({ x, y: this.surface[x], w: 56, h: 42 });
    }

    const first = this.surface[30] >= 0 ? 30 : 31;
    const last = this.surface[238] >= 0 ? 238 : 237;
    falls.push({ x: first, y: this.surface[first] + 4, len: 190 });
    falls.push({ x: last, y: this.surface[last] + 4, len: 190 });

    for (const region of this.regions) {
      if (region.kind !== 'sky') continue;
      for (let i = 0; i < 3; i++) {
        const x = rng.int(region.x0 + 1, region.x1 - 1);
        let bottom = -1;
        for (let y = 4; y < 70; y++) if (this.isSolid(x, y)) bottom = y;
        if (bottom > 0) vines.push({ x, y: bottom + 1, len: rng.int(18, 40) });
      }
    }

    return { trees, huts, paths, falls, vines };
  }

  get(x, y) {
    if (x < 0 || y < 0 || x >= WORLD_W || y >= WORLD_H) return B.AIR;
    return this.tiles[y * WORLD_W + x];
  }

  set(x, y, type) {
    if (x < 0 || y < 0 || x >= WORLD_W || y >= WORLD_H) return;
    this.tiles[y * WORLD_W + x] = type;
    this.version++;
    const cx = Math.floor(x / CHUNK);
    const cy = Math.floor(y / CHUNK);
    const lx = x % CHUNK;
    const ly = y % CHUNK;
    this.dirty.add(cx + ',' + cy);
    // Neighbouring chunks repaint too when the edit sits on a seam.
    if (lx === 0) this.dirty.add((cx - 1) + ',' + cy);
    if (lx === CHUNK - 1) this.dirty.add((cx + 1) + ',' + cy);
    if (ly === 0) this.dirty.add(cx + ',' + (cy - 1));
    if (ly === CHUNK - 1) this.dirty.add(cx + ',' + (cy + 1));
  }

  setRaw(x, y, type) {
    if (x < 0 || y < 0 || x >= WORLD_W || y >= WORLD_H) return;
    this.tiles[y * WORLD_W + x] = type;
  }

  isSolid(x, y) {
    return BLOCKS[this.get(x, y)].solid;
  }

  isLava(x, y) {
    return this.get(x, y) === B.LAVA;
  }

  generate() {
    const rng = this.rng;
    const home = 134;
    const main = { kind: 'main', x0: 30, x1: 238 };
    this.regions = [main];

    // 1. The home island's shell: grass lip, a few rows of dirt, stone below.
    for (let x = main.x0; x <= main.x1; x++) {
      const rim = Math.min(1, Math.abs((x - home) / ((main.x1 - main.x0) / 2)));
      const top = Math.round(
        78 + Math.sin(x * 0.055) * 2 + Math.sin(x * 0.021 + 1.7) * 3 + rim * rim * 5 + rng.range(-0.7, 0.7),
      );
      const deep = Math.max(5, Math.round(Math.pow(1 - rim * rim, 0.6) * 44));
      this.surface[x] = top;
      this.depth[x] = deep;
      for (let y = top; y < top + deep && y < WORLD_H; y++) {
        const d = y - top;
        let type = d === 0 ? B.GRASS : d < 4 ? B.DIRT : B.STONE;
        if (d >= 4 && rng.next() < 0.045) type = B.DIRT;
        this.tiles[y * WORLD_W + x] = type;
      }
    }

    // 2. Caves: small worms wandering through the stone.
    for (let i = 0; i < 30; i++) {
      const startX = rng.int(main.x0 + 8, main.x1 - 8);
      const startTop = this.surface[startX];
      let x = startX;
      let y = startTop + rng.int(8, Math.max(9, Math.min(this.depth[startX] - 5, 40)));
      let dir = rng.pick([-1, 1]);
      const steps = rng.int(18, 46);
      for (let s = 0; s < steps; s++) {
        this.carve(x, y, rng.next() < 0.25 ? 2 : 1);
        x += rng.int(-1, 1) + (rng.next() < 0.4 ? dir : 0);
        y += rng.int(-1, 1);
        if (rng.next() < 0.09) dir *= -1;
        const col = Math.max(0, Math.min(WORLD_W - 1, x));
        const topHere = this.surface[col] >= 0 ? this.surface[col] : startTop;
        if (y < topHere + 5) y = topHere + 5;
        if (y > Math.min(WORLD_H - 4, topHere + 45)) y = topHere + 45;
        if (x < main.x0 + 3 || x > main.x1 - 3) break;
      }
    }

    // 3. Lava pools on the cave floors.
    for (let x = main.x0 + 4; x < main.x1 - 4; x += 3) {
      const top = this.surface[x];
      if (top < 0) continue;
      const floorLimit = Math.min(WORLD_H - 2, top + this.depth[x]);
      for (let y = top + 30; y < floorLimit; y++) {
        if (this.get(x, y) !== B.AIR) continue;
        let floor = y;
        while (floor < WORLD_H - 1 && this.get(x, floor) === B.AIR) floor++;
        if (floor > y + 1 && floor < top + 44) {
          this.tiles[floor * WORLD_W + x] = B.LAVA;
          this.lavaTiles.push([x, floor]);
          break;
        }
      }
    }

    // 4. Ore veins, each with its own depth band.
    this.vein(B.COPPER, 46, 2, 15, 1.6);
    this.vein(B.IRON, 32, 9, 27, 1.4);
    this.vein(B.SUNSTONE, 7, 5, 34, 1.1);
    this.vein(B.GOLD, 30, 22, 42, 1.4);
    this.vein(B.EMBERITE, 13, 34, 47, 1.15);

    // 5. Three upside-down sky islets. Grass on the underside, stone above,
    //    and Sky-Crystal only up here.
    const islets = [
      { cx: 52, u: 48, rx: 14, thick: 9, crystal: 7 },
      { cx: 210, u: 42, rx: 15, thick: 10, crystal: 9 },
      { cx: 134, u: 28, rx: 10, thick: 7, crystal: 5 },
    ];
    for (const islet of islets) {
      const region = { kind: 'sky', x0: islet.cx - islet.rx, x1: islet.cx + islet.rx };
      this.regions.push(region);
      for (let x = islet.cx - islet.rx; x <= islet.cx + islet.rx; x++) {
        const n = (x - islet.cx) / islet.rx;
        if (Math.abs(n) > 1) continue;
        const half = Math.floor(Math.sqrt(1 - n * n) * islet.thick);
        if (half < 1) continue;
        const under = islet.u + Math.round(Math.abs(n) * 3);
        for (let y = under - half; y <= under; y++) {
          const above = under - y;
          let type = above === 0 ? B.GRASS : above < 3 ? B.DIRT : B.STONE;
          if (above >= 3 && rng.next() < 0.06) type = B.DIRT;
          this.tiles[y * WORLD_W + x] = type;
        }
      }
      const spots = [];
      for (let x = region.x0 + 2; x <= region.x1 - 2; x++) {
        for (let y = islet.u - islet.thick; y < islet.u; y++) {
          if (this.get(x, y) === B.STONE) spots.push([x, y]);
        }
      }
      for (let c = 0; c < islet.crystal && spots.length; c++) {
        const [ox, oy] = spots[rng.int(0, spots.length - 1)];
        for (let dx = -1; dx <= 1; dx++) {
          for (let dy = -1; dy <= 1; dy++) {
            if (rng.next() < 0.6 && this.get(ox + dx, oy + dy) === B.STONE) {
              this.setRaw(ox + dx, oy + dy, B.CRYSTAL);
            }
          }
        }
      }
    }
    this.version = 0;
  }

  carve(cx, cy, r) {
    for (let dx = -r; dx <= r; dx++) {
      for (let dy = -r; dy <= r; dy++) {
        if (dx * dx + dy * dy > r * r + r) continue;
        const type = this.get(cx + dx, cy + dy);
        if (type === B.STONE || type === B.DIRT) this.setRaw(cx + dx, cy + dy, B.AIR);
      }
    }
  }

  vein(type, count, minDepth, maxDepth, radius) {
    const rng = this.rng;
    for (let i = 0; i < count; i++) {
      const x = rng.int(34, 234);
      const top = this.surface[x];
      if (top < 0) continue;
      const y = top + rng.int(minDepth, Math.min(maxDepth, this.depth[x] - 2));
      if (this.get(x, y) !== B.STONE) continue;
      const r = Math.max(1, Math.round(radius + rng.range(-0.4, 0.6)));
      for (let dx = -r; dx <= r; dx++) {
        for (let dy = -r; dy <= r; dy++) {
          if (dx * dx + dy * dy > r * r + 0.5) continue;
          if (this.get(x + dx, y + dy) === B.STONE && rng.next() < 0.8) {
            this.setRaw(x + dx, y + dy, type);
          }
        }
      }
    }
  }

  zoneAt(px, py) {
    const ty = Math.floor(py / TILE);
    if (ty < FLIP_Y - 6) return 'sky';
    const tx = Math.max(0, Math.min(WORLD_W - 1, Math.floor(px / TILE)));
    const top = this.surface[tx];
    if (ty > 82) return 'caves';
    if (top >= 0 && ty > top + 6) return 'caves';
    return 'surface';
  }

  /** Rebuild the list of edge tiles of every island: these are what crumbles. */
  computeRim() {
    const rim = [];
    const seen = new Set();
    for (const region of this.regions) {
      for (let y = 2; y < WORLD_H - 2; y++) {
        let left = -1;
        let right = -1;
        for (let x = region.x0; x <= region.x1; x++) {
          if (!this.isSolid(x, y)) continue;
          if (left < 0) left = x;
          right = x;
        }
        if (left < 0) continue;
        const edges = [[left, 0], [left, 1], [right, 0], [right, -1]];
        for (const [x, offset] of edges) {
          if (x < region.x0 || x > region.x1 || !this.isSolid(x, y)) continue;
          const k = tileKey(x, y);
          if (seen.has(k)) continue;
          seen.add(k);
          rim.push({ x, y, kind: region.kind });
        }
      }
    }
    this.rim = rim;
    this.rimDirty = false;
  }

  isAnchored(x, y) {
    for (const a of this.anchors) {
      const dx = a.x - x;
      const dy = a.y - y;
      if (dx * dx + dy * dy <= ANCHOR_RADIUS * ANCHOR_RADIUS) return true;
    }
    return false;
  }

  addAnchor(x, y) {
    if (!this.anchors.some((a) => a.x === x && a.y === y)) this.anchors.push({ x, y });
    let healed = 0;
    for (const [k, crack] of this.cracks) {
      const dx = crack.x - x;
      const dy = crack.y - y;
      if (dx * dx + dy * dy <= ANCHOR_RADIUS * ANCHOR_RADIUS) {
        this.cracks.delete(k);
        healed++;
      }
    }
    return healed;
  }

  removeAnchor(x, y) {
    this.anchors = this.anchors.filter((a) => a.x !== x || a.y !== y);
  }

  nearestCrack(px, py) {
    let best = Infinity;
    for (const crack of this.cracks.values()) {
      const dx = crack.x * TILE + TILE / 2 - px;
      const dy = crack.y * TILE + TILE / 2 - py;
      best = Math.min(best, Math.hypot(dx, dy));
    }
    return best;
  }

  /** Advance the crumble; returns crack/fall events so the game can animate them. */
  updateCrumble(dt, px, py) {
    const events = [];
    this.addClock += dt;
    this.spreadClock += dt;
    if (this.rimDirty) this.computeRim();

    // Every couple of seconds a fresh edge block starts to crack.
    if (this.addClock >= 2.0) {
      this.addClock -= 2.0;
      if (this.rimDirty) this.computeRim();
      const candidates = [];
      for (const tile of this.rim) {
        if (this.cracks.has(tileKey(tile.x, tile.y))) continue;
        const type = this.get(tile.x, tile.y);
        if (!this.isSolid(tile.x, tile.y)) continue;
        if (this.isAnchored(tile.x, tile.y)) continue;
        if (type === B.PLANK || type === B.ANCHOR || type === B.LANTERN) continue;
        const d = Math.hypot(tile.x * TILE - px, tile.y * TILE - py);
        if (d > 800) continue;
        candidates.push({ tile, d: d * (tile.kind === 'sky' ? 0.55 : 1) });
      }
      candidates.sort((a, b) => a.d - b.d);
      for (let i = 0, added = 0; i < 2 && candidates.length > 0 && added < 2; i++) {
        const pick = candidates.splice(Math.floor(this.rng.next() * Math.min(6, candidates.length)), 1)[0];
        if (!pick) break;
        const t = pick.tile;
        this.cracks.set(tileKey(t.x, t.y), { x: t.x, y: t.y, level: 1, kind: t.kind });
        events.push({ kind: 'crack', x: t.x, y: t.y });
        added++;
      }
    }

    // Cracks deepen, then the block lets go.
    if (this.spreadClock >= 2.6) {
      this.spreadClock -= 2.6;
      for (const [k, crack] of this.cracks) {
        if (!this.isSolid(crack.x, crack.y) || this.isAnchored(crack.x, crack.y)) {
          this.cracks.delete(k);
          continue;
        }
        crack.level++;
        if (crack.level >= 3) {
          const type = this.get(crack.x, crack.y);
          this.cracks.delete(k);
          this.set(crack.x, crack.y, B.AIR);
          events.push({ kind: 'fall', x: crack.x, y: crack.y, type, sky: crack.kind === 'sky' });
        }
      }
    }
    return events;
  }
}
