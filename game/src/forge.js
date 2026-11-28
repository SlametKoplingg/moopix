// forge.js — what the anvil can make, what it costs, and how crafting mutates
// the run: gear tiers, the three Starforged pieces (the win), consumables.

import { ORE_INFO } from './world.js';

export const STAR_PIECES = ['pick', 'sword', 'armor'];

export const RECIPES = [
  { id: 'copper_pick', name: 'Copper Pickaxe', icon: 'pick', cost: { copper: 6 }, desc: 'Cracks iron. Mining +45%.', gear: 'pick', tier: 1 },
  { id: 'iron_pick', name: 'Iron Pickaxe', icon: 'pick', cost: { iron: 10, copper: 4 }, desc: 'Cracks sunstone and gold.', gear: 'pick', tier: 2 },
  { id: 'gold_pick', name: 'Gold Pickaxe', icon: 'pick', cost: { gold: 12, iron: 6 }, desc: 'Cracks emberite and sky-crystal.', gear: 'pick', tier: 3 },
  { id: 'star_pick', name: 'Starforged Pickaxe', icon: 'star', cost: { sunstone: 4, emberite: 4, crystal: 6 }, desc: 'Starforged piece 1 of 3.', star: 'pick' },
  { id: 'iron_sword', name: 'Iron Sword', icon: 'sword', cost: { iron: 5, copper: 3 }, desc: 'Hits harder. Two-hit mites.', gear: 'sword', tier: 1 },
  { id: 'star_sword', name: 'Starforged Sword', icon: 'star', cost: { sunstone: 2, emberite: 2, crystal: 3 }, desc: 'Starforged piece 2 of 3.', star: 'sword' },
  { id: 'iron_armor', name: 'Iron Armor', icon: 'armor', cost: { iron: 8, gold: 4 }, desc: 'Softens every hit by 1.', gear: 'armor', tier: 1 },
  { id: 'star_armor', name: 'Starforged Armor', icon: 'star', cost: { sunstone: 3, emberite: 3, crystal: 4 }, desc: 'Starforged piece 3 of 3.', star: 'armor' },
  { id: 'anchor', name: 'Anchor Blocks ×2', icon: 'anchor', cost: { copper: 4, iron: 2 }, desc: 'Placed: freezes the crumbling rim.', give: { anchor: 2 } },
  { id: 'planks', name: 'Bridge Planks ×12', icon: 'plank', cost: { copper: 3 }, desc: 'Light blocks. Build up into the sky.', give: { plank: 12 } },
  { id: 'lantern', name: 'Crystal Lanterns ×3', icon: 'lantern', cost: { crystal: 2, copper: 4 }, desc: 'Warm light for the deep caves.', give: { lantern: 3 } },
  { id: 'heart', name: 'Spare Heart', icon: 'heart', cost: { gold: 10, copper: 6 }, desc: 'One more life, up to four.', once: true, hearts: 1 },
];

export function emptyInventory() {
  return {
    dirt: 0, stone: 0, plank: 0, anchor: 0, lantern: 0,
    copper: 0, iron: 0, sunstone: 0, gold: 0, emberite: 0, crystal: 0,
  };
}

export function freshGear() {
  return { pick: 0, sword: 0, armor: 0, star: { pick: false, sword: false, armor: false } };
}

export function canAfford(inv, cost) {
  for (const key in cost) {
    if ((inv[key] || 0) < cost[key]) return false;
  }
  return true;
}

export function costText(cost) {
  return Object.keys(cost).map((key) => `${cost[key]} ${ORE_INFO[key].name}`).join(' · ');
}

export function craft(recipe, game) {
  if (recipe.star && game.gear.star[recipe.star]) return { ok: false, msg: 'Already forged' };
  if (recipe.gear && game.gear[recipe.gear] >= recipe.tier) return { ok: false, msg: 'Better gear already held' };
  if (recipe.once && game.heartsCrafted) return { ok: false, msg: 'Already forged' };
  if (!canAfford(game.inv, recipe.cost)) return { ok: false, msg: 'Not enough ores' };

  for (const key in recipe.cost) game.inv[key] -= recipe.cost[key];

  if (recipe.gear) game.gear[recipe.gear] = Math.max(game.gear[recipe.gear], recipe.tier);
  if (recipe.star) {
    game.gear.star[recipe.star] = true;
    // A Starforged piece is also the best working gear of its kind.
    if (recipe.star === 'pick') game.gear.pick = 4;
    if (recipe.star === 'sword') game.gear.sword = 2;
    if (recipe.star === 'armor') game.gear.armor = 2;
  }
  if (recipe.give) for (const key in recipe.give) game.inv[key] += recipe.give[key];
  if (recipe.hearts) {
    game.lives = Math.min(4, game.lives + 1);
    game.maxLives = 4;
    game.heartsCrafted = true;
  }

  game.score += 60;
  const allStars = STAR_PIECES.every((piece) => game.gear.star[piece]);
  return { ok: true, msg: `${recipe.name} forged`, allStars };
}

export function starCount(gear) {
  return STAR_PIECES.filter((piece) => gear.star[piece]).length;
}
