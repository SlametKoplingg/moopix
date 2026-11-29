// blocks.js - the voxel palette: block ids, properties, ore tiers.
// Everything else in the game talks about blocks through this file.

import { T } from './atlas.js';

export const B = {
  AIR: 0,
  BEDROCK: 1,
  STONE: 2,
  DIRT: 3,
  GRASS: 4,
  SAND: 5,
  SNOW: 6,
  WOOD: 7,
  LEAVES: 8,
  COPPER: 9,
  IRON: 10,
  GOLD: 11,
  SUNSTONE: 12,
  EMBERITE: 13,
  SKYCRYSTAL: 14,
  LAVA: 15,
  GLOWROCK: 16,
  FORGE_BRICK: 17,
  FORGE_CORE: 18,
  PLATFORM: 19,
  FLOWER: 20,
  TALLGRASS: 21,
  MOSS: 22,
  SKYSTONE: 23,
  SKYWELL: 24,
  ROCK: 25,
};

const def = (id, name, opts) => ({
  id,
  name,
  solid: true,
  opaque: true,
  cross: false,
  liquid: false,
  hardness: 0.8,
  emit: 0,
  color: '#888888',
  drop: null,
  tiles: null,
  ...opts,
});

/**
 * BLOCKS[id] - every property the renderer, world and player need.
 *   solid     blocks movement
 *   opaque    hides the neighbouring face
 *   cross     drawn as two crossed billboards (flowers, tufts)
 *   hardness  base seconds to break with a bare hand (multiplied by the tool)
 *   emit      0..1 emissive strength (lava, glow rock, forge, skywell)
 *   drop      [{ block }] or [{ ore }] or null
 */
export const BLOCKS = [
  def(B.AIR, 'air', { solid: false, opaque: false, hardness: 0, color: '#000000' }),
  def(B.BEDROCK, 'bedrock', { hardness: -1, color: '#2a2a31', tiles: [T.BEDROCK, T.BEDROCK, T.BEDROCK] }),
  def(B.STONE, 'stone', { hardness: 0.85, color: '#686c76', drop: [{ block: B.STONE }], tiles: [T.STONE, T.STONE, T.STONE] }),
  def(B.DIRT, 'dirt', { hardness: 0.4, color: '#6d4c33', drop: [{ block: B.DIRT }], tiles: [T.DIRT, T.DIRT, T.DIRT] }),
  def(B.GRASS, 'grass', { hardness: 0.45, color: '#4c7a37', drop: [{ block: B.DIRT }], tiles: [T.GRASS_TOP, T.DIRT, T.GRASS_SIDE] }),
  def(B.SAND, 'sand', { hardness: 0.35, color: '#c9b57c', drop: [{ block: B.SAND }], tiles: [T.SAND, T.SAND, T.SAND] }),
  def(B.SNOW, 'snow', { hardness: 0.3, color: '#e6edf4', drop: [{ block: B.SNOW }], tiles: [T.SNOW, T.SNOW, T.SNOW] }),
  def(B.WOOD, 'wood', { hardness: 0.55, color: '#6b4a2e', drop: [{ block: B.WOOD }], tiles: [T.WOOD_TOP, T.WOOD_TOP, T.WOOD_SIDE] }),
  def(B.LEAVES, 'leaves', { hardness: 0.22, color: '#2f5a2c', drop: [{ block: B.LEAVES }], tiles: [T.LEAVES, T.LEAVES, T.LEAVES] }),
  def(B.COPPER, 'copper ore', { hardness: 1.15, color: '#c07a3e', drop: [{ ore: 'copper' }], tiles: [T.COPPER, T.COPPER, T.COPPER] }),
  def(B.IRON, 'iron ore', { hardness: 1.5, color: '#b9c2cc', drop: [{ ore: 'iron' }], tiles: [T.IRON, T.IRON, T.IRON] }),
  def(B.GOLD, 'gold ore', { hardness: 1.8, color: '#e8c24a', drop: [{ ore: 'gold' }], tiles: [T.GOLD, T.GOLD, T.GOLD] }),
  def(B.SUNSTONE, 'sunstone', { hardness: 2.6, emit: 0.35, color: '#ff9a3c', drop: [{ ore: 'sunstone' }], tiles: [T.SUNSTONE, T.SUNSTONE, T.SUNSTONE] }),
  def(B.EMBERITE, 'emberite', { hardness: 2.9, emit: 0.4, color: '#e0432f', drop: [{ ore: 'emberite' }], tiles: [T.EMBERITE, T.EMBERITE, T.EMBERITE] }),
  def(B.SKYCRYSTAL, 'sky-crystal', { hardness: 2.4, emit: 0.5, color: '#74d6e8', drop: [{ ore: 'skycrystal' }], tiles: [T.SKYCRYSTAL, T.SKYCRYSTAL, T.SKYCRYSTAL] }),
  def(B.LAVA, 'lava', { solid: false, opaque: false, liquid: true, hardness: -1, emit: 1, color: '#ff7a1e', tiles: [T.LAVA, T.LAVA, T.LAVA] }),
  def(B.GLOWROCK, 'glow rock', { hardness: 1.3, emit: 0.85, color: '#4fe3d2', drop: [{ block: B.GLOWROCK }], tiles: [T.GLOWROCK, T.GLOWROCK, T.GLOWROCK] }),
  def(B.FORGE_BRICK, 'forge brick', { hardness: 2.0, color: '#4a4149', drop: [{ block: B.FORGE_BRICK }], tiles: [T.BRICK, T.BRICK, T.BRICK] }),
  def(B.FORGE_CORE, 'the forge', { hardness: -1, emit: 1, color: '#ff7a1e', tiles: [T.BRICK, T.BRICK, T.FORGE_FACE] }),
  def(B.PLATFORM, 'plating', { hardness: 1.6, color: '#4c4a52', drop: [{ block: B.PLATFORM }], tiles: [T.PLATFORM, T.PLATFORM, T.PLATFORM] }),
  def(B.FLOWER, 'flower', { solid: false, opaque: false, cross: true, hardness: 0.05, drop: null, tiles: [T.FLOWER, T.FLOWER, T.FLOWER] }),
  def(B.TALLGRASS, 'grass tuft', { solid: false, opaque: false, cross: true, hardness: 0.05, drop: null, tiles: [T.TALLGRASS, T.TALLGRASS, T.TALLGRASS] }),
  def(B.MOSS, 'moss', { hardness: 0.5, color: '#2c4a3c', drop: [{ block: B.MOSS }], tiles: [T.MOSS, T.MOSS, T.MOSS] }),
  def(B.SKYSTONE, 'sky stone', { hardness: 1.2, color: '#6f6a86', drop: [{ block: B.SKYSTONE }], tiles: [T.SKYSTONE, T.SKYSTONE, T.SKYSTONE] }),
  def(B.SKYWELL, 'skywell', { hardness: -1, emit: 0.9, color: '#4fd8e8', tiles: [T.SKYWELL, T.SKYWELL, T.SKYWELL] }),
  def(B.ROCK, 'mossy rock', { hardness: 0.95, color: '#62666c', drop: [{ block: B.STONE }], tiles: [T.ROCK, T.ROCK, T.ROCK] }),
];

export function blockOf(id) {
  return BLOCKS[id] || BLOCKS[0];
}

export function isSolid(id) {
  return BLOCKS[id] ? BLOCKS[id].solid : false;
}

export function isOpaque(id) {
  return BLOCKS[id] ? BLOCKS[id].opaque : false;
}

export function isCross(id) {
  return BLOCKS[id] ? BLOCKS[id].cross : false;
}

/** The four hotbar-addressable building blocks plus two extras (1..6). */
export const HOTBAR = [B.STONE, B.DIRT, B.GRASS, B.WOOD, B.LEAVES, B.SAND];

/** Every mineable block that has a placeable slot, by id (for inventories). */
export const PLACEABLE = new Set([
  B.STONE,
  B.DIRT,
  B.GRASS,
  B.WOOD,
  B.LEAVES,
  B.SAND,
  B.SNOW,
  B.SKYSTONE,
  B.MOSS,
  B.GLOWROCK,
  B.PLATFORM,
  B.FORGE_BRICK,
  B.ROCK,
]);

/**
 * Ore tiers, in the order they appear in the pack. `mythic` ores are the three
 * the legendary set needs; `world` names where the tier lives.
 */
export const ORES = {
  copper: { key: 'copper', name: 'Copper', color: '#c07a3e', glow: '#f0b070', block: B.COPPER, world: 'plains', mythic: false },
  iron: { key: 'iron', name: 'Iron', color: '#b9c2cc', glow: '#eef4fa', block: B.IRON, world: 'plains', mythic: false },
  sunstone: { key: 'sunstone', name: 'Sunstone', color: '#ff9a3c', glow: '#ffe6a0', block: B.SUNSTONE, world: 'plains', mythic: true },
  gold: { key: 'gold', name: 'Gold', color: '#e8c24a', glow: '#fff0a8', block: B.GOLD, world: 'caves', mythic: false },
  emberite: { key: 'emberite', name: 'Emberite', color: '#e0432f', glow: '#ffb066', block: B.EMBERITE, world: 'caves', mythic: true },
  skycrystal: { key: 'skycrystal', name: 'Sky-Crystal', color: '#74d6e8', glow: '#e6feff', block: B.SKYCRYSTAL, world: 'sky', mythic: true },
};

export const ORE_LIST = ['copper', 'iron', 'sunstone', 'gold', 'emberite', 'skycrystal'];

export const MYTHIC_ORES = ['sunstone', 'emberite', 'skycrystal'];

export const WORLD_LABEL = {
  surface: 'Plains',
  cave: 'Caves',
  sky: 'Sky',
};
