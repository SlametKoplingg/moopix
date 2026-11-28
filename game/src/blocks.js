// blocks.js — every shared number, the block table, the ores and the hotbar.

export const CHUNK = 16;
export const WX = 144;
export const WY = 96;
export const WZ = 144;
export const NX = WX / CHUNK;
export const NY = WY / CHUNK;
export const NZ = WZ / CHUNK;

export const GRAVITY = 26;
export const MOVE_SPEED = 5.4;
export const JUMP = 8.4;
export const REACH = 5.5;
export const EYE = 0.72;
export const PLAYER_R = 0.32;
export const PLAYER_H = 1.72;
export const START_LIVES = 3;
export const ANCHOR_RADIUS = 6;
export const FLIP_UP = 64;   // above this the sky's gravity takes hold
export const FLIP_DOWN = 57; // and below this it lets go again
export const SPAWN_ISLE_Y = 73;

// Texture atlas tiles (8 x 8 grid of 128 px cells).
export const T = {
  grassTop: 0, grassSide: 1, dirt: 2, stone: 3, copper: 4, iron: 5,
  sunstone: 6, gold: 7, emberite: 8, crystal: 9, plank: 10, anchor: 11,
  lantern: 12, lava: 13, wood: 14, woodTop: 15, leaves: 16, forge: 17,
  cobble: 18, crystalRock: 19,
};

export const B = {
  AIR: 0, GRASS: 1, DIRT: 2, STONE: 3, COPPER: 4, IRON: 5, SUNSTONE: 6,
  GOLD: 7, EMBERITE: 8, CRYSTAL: 9, PLANK: 10, ANCHOR: 11, LANTERN: 12,
  LAVA: 13, WOOD: 14, LEAVES: 15, FORGE: 16, COBBLE: 17,
};

function def(name, tiles, hard, tier, drop, score, emis) {
  return {
    name, tiles, hard, tier, drop, score, emis: emis || 0,
    solid: true, opaque: true,
    color: tiles.color || '#8899aa',
  };
}

// tiles = [side, top, bottom]; hard = seconds with the rusty pick.
export const BLOCKS = {
  [B.AIR]: { name: 'Air', solid: false, opaque: false, hard: 0, tier: 0, drop: null, score: 0, emis: 0, tiles: [0, 0, 0], color: '#000000' },
  // the bottom face is green too: on the upside-down sky islets the grass
  // grows on the downward side, which is the twist's clearest visual
  [B.GRASS]: { ...def('Grass', [T.grassSide, T.grassTop, T.grassTop], 0.3, 0, 'grass', 0, 0), color: '#5c9a4a' },
  [B.DIRT]: { ...def('Dirt', [T.dirt, T.dirt, T.dirt], 0.35, 0, 'dirt', 0, 0), color: '#8b6549' },
  [B.STONE]: { ...def('Stone', [T.stone, T.stone, T.stone], 0.7, 0, 'stone', 2, 0), color: '#68757f' },
  [B.COPPER]: { ...def('Copper', [T.copper, T.copper, T.copper], 0.95, 0, 'copper', 5, 0), color: '#d0804f' },
  [B.IRON]: { ...def('Iron', [T.iron, T.iron, T.iron], 1.3, 1, 'iron', 15, 0), color: '#c6d2de' },
  [B.SUNSTONE]: { ...def('Sunstone', [T.sunstone, T.sunstone, T.sunstone], 1.7, 2, 'sunstone', 70, 0.55), color: '#f0a742' },
  [B.GOLD]: { ...def('Gold', [T.gold, T.gold, T.gold], 1.7, 2, 'gold', 35, 0), color: '#e8bd4f' },
  [B.EMBERITE]: { ...def('Emberite', [T.emberite, T.emberite, T.emberite], 2.3, 3, 'emberite', 110, 0.8), color: '#ff6a3d' },
  [B.CRYSTAL]: { ...def('Sky-Crystal', [T.crystal, T.crystal, T.crystal], 2.1, 3, 'crystal', 120, 0.85), color: '#6fe8ff' },
  [B.PLANK]: { ...def('Bridge Plank', [T.plank, T.plank, T.plank], 0.25, 0, 'plank', 0, 0), color: '#c99a63' },
  [B.ANCHOR]: { ...def('Anchor Block', [T.anchor, T.anchor, T.anchor], 1.8, 0, 'anchor', 0, 0.25), color: '#55656f' },
  [B.LANTERN]: { ...def('Crystal Lantern', [T.lantern, T.lantern, T.lantern], 0.3, 0, 'lantern', 0, 1), color: '#ffca6a' },
  [B.LAVA]: { ...def('Lava', [T.lava, T.lava, T.lava], 99, 9, null, 0, 1), color: '#ff7b2e' },
  [B.WOOD]: { ...def('Wood', [T.wood, T.woodTop, T.woodTop], 0.5, 0, 'wood', 0, 0), color: '#8a623d' },
  [B.LEAVES]: { ...def('Leaves', [T.leaves, T.leaves, T.leaves], 0.2, 0, null, 0, 0), color: '#3f7d38' },
  [B.FORGE]: { ...def('The Forge', [T.forge, T.forge, T.forge], 999, 9, null, 0, 1), color: '#ff9a3d' },
  [B.COBBLE]: { ...def('Cobble', [T.cobble, T.cobble, T.cobble], 0.8, 0, 'cobble', 1, 0), color: '#7b8489' },
};

export const HOTBAR = [
  { block: B.GRASS, inv: 'grass', label: 'Grass' },
  { block: B.DIRT, inv: 'dirt', label: 'Dirt' },
  { block: B.STONE, inv: 'stone', label: 'Stone' },
  { block: B.WOOD, inv: 'wood', label: 'Wood' },
  { block: B.PLANK, inv: 'plank', label: 'Plank' },
  { block: B.ANCHOR, inv: 'anchor', label: 'Anchor' },
  { block: B.LANTERN, inv: 'lantern', label: 'Lantern' },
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
  { name: 'Copper Pick', tier: 1, speed: 1.5 },
  { name: 'Iron Pick', tier: 2, speed: 2.0 },
  { name: 'Gold Pick', tier: 3, speed: 2.7 },
  { name: 'Starforged Pick', tier: 4, speed: 3.6 },
];

export const ZONES = {
  surface: { name: 'SURFACE ISLE', danger: 1, enemy: 'mite' },
  caves: { name: 'UNDERGROUND CAVES', danger: 2, enemy: 'bat' },
  sky: { name: 'SKY ISLETS', danger: 3, enemy: 'wisp' },
};
