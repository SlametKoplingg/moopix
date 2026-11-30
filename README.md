# moopix

[![make.fun · make-minecraft-01](https://make.fun/badge/make-minecraft-01.svg)](https://make.fun/bounty/make-minecraft-01?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)
[![rank](https://make.fun/badge/make-minecraft-01/SlametKoplingg/moopix/rank.svg)](https://make.fun/bounty/make-minecraft-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)
[![reward](https://make.fun/badge/make-minecraft-01/SlametKoplingg/moopix/reward.svg)](https://make.fun/bounty/make-minecraft-01?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)

A first-person voxel sandbox about ore, heat and the wrong direction of
gravity. Mine, forge, fight, and finish the only quest there is: the legendary
set.

Raw WebGL, no engine, no build step, no dependencies. One 144 x 96 x 144 world
holds three layers: the plains on top, the caves underneath, and a sky of
upside-down islands overhead.

## Run it

```bash
node main.ts
```

Then open <http://localhost:5173>. Node 22 or newer runs the TypeScript entry
point as-is (type stripping). Set `PORT` to use another port, and `HOST` to bind
something other than `127.0.0.1`.

```bash
node main.ts --dossier   # also write dossier.json from game/ and screenshots/
```

`main.ts` starts `serve.ts`, a static server for `game/` (and
`vendor/makefun-game.ts`, the packaging helper used by `--dossier`).

## Controls

| Input | Action |
| --- | --- |
| WASD | move |
| Mouse | look |
| Left click / hold | mine the targeted block, or strike an enemy |
| Right click | place the selected block |
| 1-6 / mouse wheel | pick a hotbar slot |
| Space | jump (away from gravity) |
| Shift | sprint, and **dive** while in the sky |
| E | open the forge when standing at it |
| F | use the Skywell launcher |
| Esc | release the mouse, close the forge |

Click the page once to capture the mouse. The forge building and the glowing
Skywell pad stand on the plaza at the spawn point.

## The three worlds

**Plains (y 30-62).** Rolling grass, hills, snow-capped mountains, trees,
flowers, boulders and wandering animals. Copper is common near the surface,
iron runs deeper, and sunstone - the first mythical ore - hides in the roots of
the mountains.

**Caves (y 0-34).** Carved by 3D noise into tunnels and caverns, lit by glow
rock and flooded with lava at the bottom. Gold gives way to emberite, the second
mythical ore, the closer you get to the fire.

**Sky (y 66-96).** A dozen islands hang upside down above the plains, with
sky-crystal grown through their pale stone. Ore gets rarer the higher you climb.

Ore rarity rises with danger: copper is everywhere, sunstone, emberite and
sky-crystal are not.

## The twist

Above y 66 gravity reverses. You fall upward, you land pressed against the
underside of the islands, and blocks you place fall up until they hit something.
The indicator reads GRAVITY UP. Step back below y 66 and gravity snaps down
again, hard. Hold Shift up there to dive back through the line.

Falling off an island means falling up into the void, which kills. Lava kills.
Enemies in every world kill, and they hit hardest in the sky.

## The loop

1. Mine ore. Ore goes into your pack (top left), not your hotbar.
2. Take it to the forge on the spawn plaza and press E. Weapons raise damage and
   mining speed; armor soaks damage.
3. Fight. Surface enemies are weak, cave enemies hurt, sky enemies hurt a lot.
4. Forge **Dawnforge Greatblade** and **Skyforged Aegis** from sunstone,
   emberite and sky-crystal to win.

Dying respawns you at the plaza with everything you forged. The raw ore you were
carrying falls where you died as a glowing cache - walk back and pick it up.

## Files

```
main.ts                 node entry point, starts the server
serve.ts                static file server for game/ and vendor/
game/index.html         the page, HUD markup, styles
game/src/atlas.js       procedural block texture atlas
game/src/audio.js       procedural WebAudio effects
game/src/blocks.js      block table, ore tiers and properties
game/src/world.js       terrain, caves, sky islands, ore, decoration
game/src/renderer.js    raw WebGL: chunk meshing, culling, sky, particles
game/src/player.js      movement, collision, mouse look, raycast, mining
game/src/enemies.js     creatures, AI, attacks, loot
game/src/forge.js       recipes, forge menu logic, legendary set
game/src/hud.js         crosshair, hotbar, counters, indicators, menus
game/src/game.js        loop, worlds, death, respawn, win
```

## License

MIT - see `LICENSE`.
