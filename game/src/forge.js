// forge.js - recipes, the forge menu's data, equipment and the legendary set.
//
// One weapon and one armour are worn at a time. Higher tiers simply replace
// what you have; nothing is ever lost. The three mythical ores forge the two
// pieces that end the game.

export const LEGENDARY_WEAPON = 'dawnforge_greatblade';
export const LEGENDARY_ARMOR = 'skyforged_aegis';

export const RECIPES = [
  // ---------------------------------------------------------------- weapons
  {
    id: 'copper_blade',
    name: 'Copper Blade',
    kind: 'weapon',
    cost: { copper: 8 },
    damage: 13,
    mining: 1.35,
    blurb: 'A soft edge, but it bites. Mines faster than bare hands.',
  },
  {
    id: 'iron_warhammer',
    name: 'Iron Warhammer',
    kind: 'weapon',
    cost: { copper: 6, iron: 10 },
    damage: 19,
    mining: 1.6,
    blurb: 'Heavy head, broad swing. Good against cave rock.',
  },
  {
    id: 'gold_edge',
    name: 'Gold Edge',
    kind: 'weapon',
    cost: { iron: 8, gold: 12 },
    damage: 27,
    mining: 1.85,
    blurb: 'Cave gold takes a keen edge. Hits hard, mines harder.',
  },
  {
    id: 'sunstone_cleaver',
    name: 'Sunstone Cleaver',
    kind: 'weapon',
    cost: { gold: 8, sunstone: 4 },
    damage: 36,
    mining: 2.1,
    blurb: 'The first mythical edge. Warm to the touch, even underground.',
  },
  {
    id: 'emberite_maul',
    name: 'Emberite Maul',
    kind: 'weapon',
    cost: { gold: 10, emberite: 4 },
    damage: 46,
    mining: 2.4,
    blurb: 'Forged cool so it does not melt the handle. It smoulders.',
  },
  {
    id: 'skycrystal_lance',
    name: 'Sky-Crystal Lance',
    kind: 'weapon',
    cost: { iron: 10, skycrystal: 4 },
    damage: 52,
    mining: 2.55,
    blurb: 'A shard of the sky on a shaft. Light as a rumour.',
  },
  // ---------------------------------------------------------------- armour
  {
    id: 'copper_vest',
    name: 'Copper Vest',
    kind: 'armor',
    cost: { copper: 10 },
    reduce: 0.12,
    blurb: 'Beaten copper plates. Soaks a little of every hit.',
  },
  {
    id: 'iron_plate',
    name: 'Iron Plate',
    kind: 'armor',
    cost: { copper: 6, iron: 12 },
    reduce: 0.2,
    blurb: 'Cave-iron plate. Heavy, honest protection.',
  },
  {
    id: 'gold_guard',
    name: 'Gold Guard',
    kind: 'armor',
    cost: { iron: 8, gold: 14 },
    reduce: 0.28,
    blurb: 'Gold layered over iron. The heat of the deep holds it together.',
  },
  {
    id: 'sunstone_aegis',
    name: 'Sunstone Aegis',
    kind: 'armor',
    cost: { gold: 10, sunstone: 3 },
    reduce: 0.34,
    blurb: 'Sunstone scales that drink light and give it back.',
  },
  {
    id: 'emberite_shell',
    name: 'Emberite Shell',
    kind: 'armor',
    cost: { gold: 12, emberite: 3 },
    reduce: 0.4,
    blurb: 'Cooled emberite, hard as a kiln wall.',
  },
  {
    id: 'skycrystal_mantle',
    name: 'Sky-Crystal Mantle',
    kind: 'armor',
    cost: { iron: 12, skycrystal: 3 },
    reduce: 0.45,
    blurb: 'Sky-crystal woven into iron. You feel lighter wearing it.',
  },
  // ---------------------------------------------------------------- legendary
  {
    id: LEGENDARY_WEAPON,
    name: 'Dawnforge Greatblade',
    kind: 'legendary',
    weapon: true,
    cost: { sunstone: 8, emberite: 8, skycrystal: 6 },
    damage: 85,
    mining: 3.2,
    blurb: 'Sunstone, emberite and sky-crystal folded into one edge. The set, part one.',
  },
  {
    id: LEGENDARY_ARMOR,
    name: 'Skyforged Aegis',
    kind: 'legendary',
    armor: true,
    cost: { sunstone: 6, emberite: 6, skycrystal: 8 },
    reduce: 0.58,
    blurb: 'The matching shell. The set, part two. Forging both ends the hunt.',
  },
];

export class Forge {
  constructor(player, hud, sfx) {
    this.player = player;
    this.hud = hud;
    this.sfx = sfx;
    this.forged = new Set();
    this.onCrafted = null;
    this.hud.onForgeCraft = (id) => this.craft(id);
  }

  canAfford(recipe) {
    for (const [ore, n] of Object.entries(recipe.cost)) {
      if ((this.player.ores[ore] || 0) < n) return false;
    }
    return true;
  }

  view() {
    return {
      ores: this.player.ores,
      gear: `${this.player.weaponName}  ·  ${this.player.armorName}`,
      recipes: RECIPES.map((r) => ({
        id: r.id,
        name: r.name,
        kind: r.kind,
        blurb: r.blurb,
        cost: r.cost,
        forged: this.forged.has(r.id),
        affordable: this.canAfford(r),
      })),
    };
  }

  refresh() {
    if (!this.hud.forgeOpen()) return;
    this.hud.showForge(this.view());
  }

  craft(id) {
    const recipe = RECIPES.find((r) => r.id === id);
    if (!recipe) return { ok: false, reason: 'unknown' };
    if (this.forged.has(recipe.id)) return { ok: false, reason: 'forged' };
    if (!this.canAfford(recipe)) {
      this.sfx.deny();
      return { ok: false, reason: 'ore' };
    }
    for (const [ore, n] of Object.entries(recipe.cost)) {
      this.player.ores[ore] -= n;
      if (this.player.ores[ore] < 0) this.player.ores[ore] = 0;
    }
    this.forged.add(recipe.id);

    if (recipe.kind === 'weapon' || recipe.weapon) {
      this.player.weaponName = recipe.name;
      this.player.weaponDamage = recipe.damage;
      this.player.weaponMining = recipe.mining;
    }
    if (recipe.kind === 'armor' || recipe.armor) {
      this.player.armorName = recipe.name;
      this.player.armorReduction = recipe.reduce;
    }
    this.player.heal(15);
    this.sfx.forge();
    if (this.onCrafted) this.onCrafted(recipe);
    this.refresh();
    return { ok: true, recipe };
  }

  legendaryComplete() {
    return this.forged.has(LEGENDARY_WEAPON) && this.forged.has(LEGENDARY_ARMOR);
  }

  weaponRecipe() {
    return RECIPES.find((r) => r.id === LEGENDARY_WEAPON);
  }

  armorRecipe() {
    return RECIPES.find((r) => r.id === LEGENDARY_ARMOR);
  }
}
