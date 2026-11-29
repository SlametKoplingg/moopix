// atlas.js - every block texture in moopix is painted here at load time into one
// 256x256 canvas. No image files, no network, no build step.
//
// Tiles are 32x32 pixels in an 8x8 grid. Tile ids are stable: blocks.js and
// renderer.js refer to them through the T table below.

export const TILE_SIZE = 32;
export const ATLAS_COLS = 8;
export const ATLAS_SIZE = TILE_SIZE * ATLAS_COLS;
const MAX_TILES = ATLAS_COLS * ATLAS_COLS;

export const T = {
  GRASS_TOP: 0,
  GRASS_SIDE: 1,
  DIRT: 2,
  STONE: 3,
  SAND: 4,
  SNOW: 5,
  WOOD_SIDE: 6,
  WOOD_TOP: 7,
  LEAVES: 8,
  COPPER: 9,
  IRON: 10,
  GOLD: 11,
  SUNSTONE: 12,
  EMBERITE: 13,
  SKYCRYSTAL: 14,
  LAVA: 15,
  GLOWROCK: 16,
  BRICK: 17,
  FORGE_FACE: 18,
  PLATFORM: 19,
  FLOWER: 20,
  TALLGRASS: 21,
  MOSS: 22,
  SKYSTONE: 23,
  SKYWELL: 24,
  BEDROCK: 25,
  ROCK: 26,
  ASH: 27,
};

export const TILE_NAME = {
  [T.GRASS_TOP]: 'grass',
  [T.GRASS_SIDE]: 'grass side',
  [T.DIRT]: 'dirt',
  [T.STONE]: 'stone',
  [T.SAND]: 'sand',
  [T.SNOW]: 'snow',
  [T.WOOD_SIDE]: 'bark',
  [T.WOOD_TOP]: 'wood',
  [T.LEAVES]: 'leaves',
  [T.COPPER]: 'copper',
  [T.IRON]: 'iron',
  [T.GOLD]: 'gold',
  [T.SUNSTONE]: 'sunstone',
  [T.EMBERITE]: 'emberite',
  [T.SKYCRYSTAL]: 'sky-crystal',
  [T.LAVA]: 'lava',
  [T.GLOWROCK]: 'glow rock',
  [T.BRICK]: 'forge brick',
  [T.FORGE_FACE]: 'forge',
  [T.PLATFORM]: 'plating',
  [T.FLOWER]: 'flower',
  [T.TALLGRASS]: 'grass tuft',
  [T.MOSS]: 'moss',
  [T.SKYSTONE]: 'sky stone',
  [T.SKYWELL]: 'skywell',
  [T.BEDROCK]: 'bedrock',
  [T.ROCK]: 'rock',
  [T.ASH]: 'ash',
};

/** UV rects per tile, inset by half a texel so nearest sampling never bleeds. */
const UV = new Float32Array(MAX_TILES * 4);
for (let t = 0; t < MAX_TILES; t++) {
  const tx = t % ATLAS_COLS;
  const ty = (t / ATLAS_COLS) | 0;
  const inset = 0.0015;
  const u0 = tx / ATLAS_COLS + inset;
  const u1 = (tx + 1) / ATLAS_COLS - inset;
  const v0 = 1 - (ty + 1) / ATLAS_COLS + inset;
  const v1 = 1 - ty / ATLAS_COLS - inset;
  UV[t * 4] = u0;
  UV[t * 4 + 1] = v0;
  UV[t * 4 + 2] = u1;
  UV[t * 4 + 3] = v1;
}

export function tileUV(tile) {
  const t = tile * 4;
  return [UV[t], UV[t + 1], UV[t + 2], UV[t + 3]];
}

// ---------------------------------------------------------------- painting

/** Small deterministic PRNG so a given tile always looks the same. */
function rng(seed) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5;
    s >>>= 0;
    return s / 4294967296;
  };
}

const clampByte = (n) => (n < 0 ? 0 : n > 255 ? 255 : n | 0);

function shade(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const r = clampByte(((n >> 16) & 255) + amount);
  const g = clampByte(((n >> 8) & 255) + amount);
  const b = clampByte((n & 255) + amount);
  return `rgb(${r},${g},${b})`;
}

/**
 * Paints one tile. `paint(px, rand)` gets a pixel plotter and a seeded random
 * source; everything is clipped to the 32x32 tile.
 */
function paintTile(ctx, tile, seed, paint) {
  const ox = (tile % ATLAS_COLS) * TILE_SIZE;
  const oy = ((tile / ATLAS_COLS) | 0) * TILE_SIZE;
  const rand = rng(seed + tile * 131);
  const px = (x, y, w, h, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(ox + (x | 0), oy + (y | 0), Math.max(1, w | 0), Math.max(1, h | 0));
  };
  ctx.save();
  ctx.beginPath();
  ctx.rect(ox, oy, TILE_SIZE, TILE_SIZE);
  ctx.clip();
  paint(px, rand);
  ctx.restore();
}

/** Base coat plus per-pixel grain. */
function grain(px, rand, base, spread, count) {
  px(0, 0, TILE_SIZE, TILE_SIZE, base);
  for (let i = 0; i < count; i++) {
    const x = (rand() * TILE_SIZE) | 0;
    const y = (rand() * TILE_SIZE) | 0;
    const c = shade(base, (rand() * 2 - 1) * spread);
    px(x, y, 1 + ((rand() * 2) | 0), 1, c);
  }
}

/** A soft cluster of pebbles, used for stone and ore bases. */
function speckle(px, rand, colors, count, size = 2) {
  for (let i = 0; i < count; i++) {
    const x = (rand() * TILE_SIZE) | 0;
    const y = (rand() * TILE_SIZE) | 0;
    const s = 1 + ((rand() * size) | 0);
    px(x, y, s, s, colors[(rand() * colors.length) | 0]);
  }
}

/** A faceted crystal cluster drawn over a base tile. */
function crystal(px, rand, color, count, glow) {
  for (let i = 0; i < count; i++) {
    const x = 4 + ((rand() * 22) | 0);
    const y = 4 + ((rand() * 22) | 0);
    const s = 3 + ((rand() * 4) | 0);
    // shard body
    px(x, y, s, s, color);
    px(x + 1, y, s - 2, 1, shade(color, 46));
    px(x, y + s - 1, s - 1, 1, shade(color, -34));
    // a little tail, makes it read as a vein rather than a dot
    px(x + ((s / 2) | 0), y + s, 1, 1 + ((rand() * 3) | 0), shade(color, -18));
    if (glow) px(x + 1, y + 1, 1, 1, glow);
  }
}

function stoneBase(px, rand, base = '#686c76') {
  grain(px, rand, base, 22, 420);
  speckle(px, rand, [shade(base, 16), shade(base, -16), shade(base, 8)], 16, 2);
  // a couple of thin cracks
  for (let c = 0; c < 2; c++) {
    let x = (rand() * TILE_SIZE) | 0;
    let y = (rand() * TILE_SIZE) | 0;
    for (let i = 0; i < 9; i++) {
      px(x, y, 1, 1, shade(base, -30));
      x += rand() < 0.6 ? 1 : 0;
      y += rand() < 0.75 ? 1 : -1;
    }
  }
}

function buildTextures(ctx) {
  // ---- grass top: deep meadow green with clumps of lighter growth
  paintTile(ctx, T.GRASS_TOP, 11, (px, rand) => {
    grain(px, rand, '#436b31', 20, 500);
    speckle(px, rand, ['#4f7a37', '#39602c', '#5a8740', '#315526'], 26, 3);
    for (let i = 0; i < 26; i++) {
      const x = (rand() * TILE_SIZE) | 0;
      const y = (rand() * TILE_SIZE) | 0;
      px(x, y, 1, 3, rand() < 0.5 ? '#5f8a42' : '#2f5226');
    }
  });

  // ---- grass side: dirt with a ragged green cap
  paintTile(ctx, T.GRASS_SIDE, 12, (px, rand) => {
    grain(px, rand, '#6b4a31', 20, 420);
    speckle(px, rand, ['#7b573a', '#583a26', '#7f5c3e'], 18, 2);
    for (let x = 0; x < TILE_SIZE; x++) {
      const h = 7 + ((rand() * 5) | 0);
      px(x, 0, 1, h, x % 3 === 0 ? '#3c6330' : '#487134');
      if (rand() < 0.35) px(x, h, 1, 1 + ((rand() * 2) | 0), '#3d6330');
    }
    for (let i = 0; i < 22; i++) {
      const x = (rand() * TILE_SIZE) | 0;
      px(x, 1 + ((rand() * 3) | 0), 1, 2, '#5b8a3e');
    }
  });

  // ---- dirt
  paintTile(ctx, T.DIRT, 13, (px, rand) => {
    grain(px, rand, '#6d4c33', 22, 440);
    speckle(px, rand, ['#805a3d', '#563a26', '#8a6446', '#4c3322'], 22, 2);
    for (let i = 0; i < 8; i++) {
      px((rand() * 30) | 0, (rand() * 30) | 0, 2, 1, '#9a7752');
    }
  });

  // ---- stone
  paintTile(ctx, T.STONE, 14, (px, rand) => stoneBase(px, rand));

  // ---- sand
  paintTile(ctx, T.SAND, 15, (px, rand) => {
    grain(px, rand, '#c9b57c', 16, 460);
    speckle(px, rand, ['#d8c691', '#b6a069', '#e0d0a0'], 24, 2);
  });

  // ---- snow
  paintTile(ctx, T.SNOW, 16, (px, rand) => {
    grain(px, rand, '#e6edf4', 9, 420);
    speckle(px, rand, ['#ffffff', '#d2dde9', '#c3d1e0'], 20, 2);
    for (let i = 0; i < 5; i++) px((rand() * 30) | 0, (rand() * 30) | 0, 3, 1, '#f7fbff');
  });

  // ---- bark
  paintTile(ctx, T.WOOD_SIDE, 17, (px, rand) => {
    grain(px, rand, '#5a3c26', 14, 380);
    for (let x = 0; x < TILE_SIZE; x += 3 + ((rand() * 3) | 0)) {
      px(x, 0, 2, TILE_SIZE, rand() < 0.5 ? '#4a2f1c' : '#6b4a2e');
    }
    for (let i = 0; i < 30; i++) {
      const x = (rand() * 31) | 0;
      px(x, (rand() * 31) | 0, 1, 4 + ((rand() * 8) | 0), '#422a19');
    }
    // knot
    px(20, 12, 5, 6, '#3d2616');
    px(21, 13, 3, 4, '#6b4a2e');
    px(22, 14, 1, 2, '#2e1c10');
  });

  // ---- cut wood rings (repainted with real atlas coords in buildAtlas)
  paintTile(ctx, T.WOOD_TOP, 18, (px, rand) => {
    grain(px, rand, '#a67c4d', 12, 300);
    px(15, 15, 2, 2, '#6d4a28');
  });

  // ---- leaves
  paintTile(ctx, T.LEAVES, 19, (px, rand) => {
    grain(px, rand, '#2f5a2c', 18, 420);
    for (let i = 0; i < 90; i++) {
      const x = (rand() * 30) | 0;
      const y = (rand() * 30) | 0;
      const c = ['#3d6f37', '#274a25', '#4b8242', '#1f3d1f', '#356330'][(rand() * 5) | 0];
      px(x, y, 2, 2, c);
    }
    // dark gaps so the canopy reads as volume
    for (let i = 0; i < 10; i++) px((rand() * 28) | 0, (rand() * 28) | 0, 2, 3, '#162c16');
  });

  // ---- ores: stone base, faceted crystals
  paintTile(ctx, T.COPPER, 20, (px, rand) => {
    stoneBase(px, rand, '#5f6470');
    crystal(px, rand, '#c07a3e', 4, '#f0b070');
  });
  paintTile(ctx, T.IRON, 21, (px, rand) => {
    stoneBase(px, rand, '#606570');
    crystal(px, rand, '#b9c2cc', 4, '#eef4fa');
  });
  paintTile(ctx, T.GOLD, 22, (px, rand) => {
    stoneBase(px, rand, '#5b5f6a');
    crystal(px, rand, '#e8c24a', '#fff0a8');
    crystal(px, rand, '#e8c24a', 1, '#fff0a8');
  });
  paintTile(ctx, T.SUNSTONE, 23, (px, rand) => {
    stoneBase(px, rand, '#6a5a45');
    grain(px, rand, '#6a5a45', 14, 120);
    crystal(px, rand, '#ff9a3c', 5, '#ffe6a0');
    // radiant seams
    for (let i = 0; i < 5; i++) {
      const x = (rand() * 28) | 0;
      px(x, 0, 1, 32, 'rgba(255,170,70,0.28)');
    }
  });
  paintTile(ctx, T.EMBERITE, 24, (px, rand) => {
    stoneBase(px, rand, '#4f3f44');
    crystal(px, rand, '#e0432f', 5, '#ffb066');
    crystal(px, rand, '#ff7a3a', 2, '#ffe0a0');
    for (let i = 0; i < 4; i++) {
      const x = (rand() * 28) | 0;
      px(x, 0, 1, 32, 'rgba(255,90,40,0.25)');
    }
  });
  paintTile(ctx, T.SKYCRYSTAL, 25, (px, rand) => {
    stoneBase(px, rand, '#6a6480');
    crystal(px, rand, '#74d6e8', 5, '#e6feff');
    crystal(px, rand, '#a98cf0', 3, '#ffffff');
    for (let i = 0; i < 3; i++) {
      const x = (rand() * 28) | 0;
      px(x, 0, 1, 32, 'rgba(140,240,255,0.22)');
    }
  });

  // ---- lava
  paintTile(ctx, T.LAVA, 26, (px, rand) => {
    grain(px, rand, '#d0451c', 26, 300);
    for (let i = 0; i < 22; i++) {
      const x = (rand() * 30) | 0;
      const y = (rand() * 30) | 0;
      px(x, y, 2 + ((rand() * 4) | 0), 2, ['#f07a22', '#ffb03a', '#e85a1a', '#a82e12'][(rand() * 4) | 0]);
    }
    for (let i = 0; i < 55; i++) px((rand() * 31) | 0, (rand() * 31) | 0, 1, 1, '#ffd873');
    // dark crust patches
    for (let i = 0; i < 6; i++) px((rand() * 28) | 0, (rand() * 28) | 0, 3, 2, 'rgba(90,20,10,0.55)');
  });

  // ---- glow rock
  paintTile(ctx, T.GLOWROCK, 27, (px, rand) => {
    stoneBase(px, rand, '#22414a');
    crystal(px, rand, '#4fe3d2', 4, '#d8fffa');
    for (let i = 0; i < 70; i++) {
      const x = (rand() * 31) | 0;
      const y = (rand() * 31) | 0;
      px(x, y, 1, 1, rand() < 0.5 ? '#5ff0dd' : '#2c8a86');
    }
  });

  // ---- forge brick
  paintTile(ctx, T.BRICK, 28, (px, rand) => {
    grain(px, rand, '#3b333a', 12, 300);
    for (let row = 0; row < 4; row++) {
      const y = row * 8;
      px(0, y, TILE_SIZE, 1, '#241e24');
      const off = row % 2 === 0 ? 0 : 8;
      for (let c = 0; c < 2; c++) px(off + c * 16, y, 1, 8, '#241e24');
      for (let c = 0; c < 2; c++) {
        const x = off + c * 16 + 2;
        px(x, y + 2, 12, 2, '#4a4149');
        px(x, y + 6, 12, 1, '#2e272e');
      }
    }
    // copper rivets
    for (let i = 0; i < 8; i++) {
      const x = 4 + ((rand() * 24) | 0);
      const y = 4 + ((rand() * 24) | 0);
      px(x, y, 2, 2, '#a86a3c');
      px(x, y, 1, 1, '#d69a62');
    }
  });

  // ---- the forge mouth itself: a glowing grate
  paintTile(ctx, T.FORGE_FACE, 29, (px) => {
    const g = ctx.createLinearGradient(0, 0, 0, TILE_SIZE);
    g.addColorStop(0, '#2a1a18');
    g.addColorStop(0.45, '#8a2c10');
    g.addColorStop(0.8, '#ff7a1e');
    g.addColorStop(1, '#ffd66a');
    px(0, 0, TILE_SIZE, TILE_SIZE, '#1d1416');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, TILE_SIZE, TILE_SIZE);
    for (let x = 0; x < TILE_SIZE; x += 5) px(x, 0, 2, TILE_SIZE, 'rgba(20,12,12,0.85)');
    for (let y = 0; y < TILE_SIZE; y += 7) px(0, y, TILE_SIZE, 2, 'rgba(20,12,12,0.75)');
    px(12, 20, 3, 3, '#fff2b0');
    px(20, 21, 2, 2, '#fff2b0');
  });

  // ---- metal plating
  paintTile(ctx, T.PLATFORM, 30, (px, rand) => {
    grain(px, rand, '#4c4a52', 10, 220);
    for (let y = 0; y < 2; y++) {
      for (let x = 0; x < 2; x++) {
        const px0 = x * 16 + 1;
        const py0 = y * 16 + 1;
        px(px0, py0, 14, 14, y === x ? '#524f58' : '#47454d');
        px(px0, py0, 14, 1, '#615d68');
        px(px0, py0 + 13, 14, 1, '#38363d');
        px(px0, py0, 1, 14, '#5b5762');
        px(px0 + 13, py0, 1, 14, '#38363d');
        for (const [rx, ry] of [[3, 3], [11, 3], [3, 11], [11, 11]]) {
          px(px0 + rx, py0 + ry, 2, 2, '#8d8a94');
          px(px0 + rx, py0 + ry, 1, 1, '#b3b0ba');
        }
      }
    }
  });

  // ---- flower (transparent background; alpha-tested cross quad)
  paintTile(ctx, T.FLOWER, 31, (px, rand) => {
    ctx.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
    px(15, 18, 2, 13, '#3e6a30');
    px(11, 24, 4, 2, '#3e6a30');
    px(17, 21, 4, 2, '#4b7a39');
    const petal = ['#e86a8a', '#f091a8', '#d94f74'];
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      px(14 + Math.cos(a) * 5, 12 + Math.sin(a) * 5, 3, 3, petal[i % 3]);
    }
    px(14, 11, 4, 4, '#ffd76a');
    px(15, 12, 2, 2, '#fff0b0');
    for (let i = 0; i < 4; i++) px(6 + ((rand() * 20) | 0), 4 + ((rand() * 8) | 0), 1, 1, '#ffdca8');
  });

  // ---- tall grass tuft
  paintTile(ctx, T.TALLGRASS, 32, (px, rand) => {
    ctx.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
    for (let i = 0; i < 12; i++) {
      const x = 4 + ((rand() * 24) | 0);
      const h = 8 + ((rand() * 18) | 0);
      const c = ['#4d7d36', '#5f9444', '#39622b', '#6aa04a'][(rand() * 4) | 0];
      px(x, 31 - h, 1, h, c);
      px(x + 1, 31 - h + 2, 1, h - 4, c);
      if (rand() < 0.5) px(x + 2, 26, 1, 5, c);
    }
  });

  // ---- moss (sky island underside)
  paintTile(ctx, T.MOSS, 33, (px, rand) => {
    grain(px, rand, '#2c4a3c', 16, 420);
    speckle(px, rand, ['#38594a', '#223c31', '#4a7060', '#5b8a76'], 28, 3);
    for (let i = 0; i < 16; i++) px((rand() * 31) | 0, (rand() * 31) | 0, 1, 2, '#6aa08a');
  });

  // ---- sky stone: pale violet
  paintTile(ctx, T.SKYSTONE, 34, (px, rand) => {
    stoneBase(px, rand, '#6f6a86');
    speckle(px, rand, ['#807ba0', '#5e5975', '#8f8ab0'], 22, 2);
    for (let i = 0; i < 12; i++) {
      const x = (rand() * 30) | 0;
      const y = (rand() * 30) | 0;
      px(x, y, 1, 2, 'rgba(180,200,255,0.55)');
    }
    for (let i = 0; i < 4; i++) px((rand() * 29) | 0, (rand() * 29) | 0, 3, 1, '#544f68');
  });

  // ---- skywell pad
  paintTile(ctx, T.SKYWELL, 35, (px, rand) => {
    grain(px, rand, '#1b2532', 8, 220);
    for (let r = 3; r < 16; r += 4) {
      ctx.strokeStyle = r % 8 === 3 ? '#4fd8e8' : '#2b8c9c';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(16, 16, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      px(16 + Math.cos(a) * 13 - 1, 16 + Math.sin(a) * 13 - 1, 2, 2, '#9ef4ff');
    }
    px(14, 14, 4, 4, '#bffcff');
    px(15, 15, 2, 2, '#ffffff');
    for (let i = 0; i < 30; i++) px((rand() * 31) | 0, (rand() * 31) | 0, 1, 1, 'rgba(120,240,255,0.5)');
  });

  // ---- bedrock
  paintTile(ctx, T.BEDROCK, 36, (px, rand) => {
    grain(px, rand, '#2a2a31', 14, 420);
    for (let i = 0; i < 26; i++) {
      const x = (rand() * 28) | 0;
      const y = (rand() * 28) | 0;
      px(x, y, 3 + ((rand() * 4) | 0), 2 + ((rand() * 3) | 0), ['#3c3c45', '#1c1c22', '#484852'][(rand() * 3) | 0]);
    }
  });

  // ---- boulder rock (mossy gray)
  paintTile(ctx, T.ROCK, 37, (px, rand) => {
    stoneBase(px, rand, '#62666c');
    for (let i = 0; i < 40; i++) {
      const x = (rand() * 31) | 0;
      const y = (rand() * 31) | 0;
      px(x, y, 2, 2, rand() < 0.55 ? '#4c7a3e' : '#3d6333');
    }
  });

  // ---- ash
  paintTile(ctx, T.ASH, 38, (px, rand) => {
    grain(px, rand, '#4a4644', 14, 460);
    speckle(px, rand, ['#5c5856', '#393634', '#66625f'], 26, 2);
    for (let i = 0; i < 10; i++) px((rand() * 30) | 0, (rand() * 30) | 0, 2, 1, '#7a3a24');
  });
}

/**
 * Paints the whole atlas and returns its canvas. The wood-top rings need real
 * atlas coordinates, so that one tile is repainted directly here.
 */
export function buildAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_SIZE;
  canvas.height = ATLAS_SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: false });
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);
  buildTextures(ctx);

  // wood top: repaint with a proper origin because its rings need real coords
  const ox = (T.WOOD_TOP % ATLAS_COLS) * TILE_SIZE;
  const oy = ((T.WOOD_TOP / ATLAS_COLS) | 0) * TILE_SIZE;
  const rand = rng(999);
  ctx.fillStyle = '#a67c4d';
  ctx.fillRect(ox, oy, TILE_SIZE, TILE_SIZE);
  for (let i = 0; i < 260; i++) {
    ctx.fillStyle = shade('#a67c4d', (rand() * 2 - 1) * 12);
    ctx.fillRect(ox + ((rand() * TILE_SIZE) | 0), oy + ((rand() * TILE_SIZE) | 0), 1, 1);
  }
  for (let r = 2.5; r < 15; r += 2.5) {
    ctx.strokeStyle = r % 5 < 2 ? '#8a6238' : '#b98f5c';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(ox + 15.5, oy + 15.5, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = '#6d4a28';
  ctx.fillRect(ox + 15, oy + 15, 2, 2);

  return canvas;
}
