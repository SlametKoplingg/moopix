// game.js - the loop that ties it together: load, input, world layers, gravity
// flips, the Skywell, death and respawn, ore caches, the forge, the win.

import { World, SKY_LINE, WY } from './world.js';
import { Renderer } from './renderer.js';
import { Player } from './player.js';
import { Hud } from './hud.js';
import { EnemyManager } from './enemies.js';
import { Forge } from './forge.js';
import { sfx } from './audio.js';
import './fx.js'; // sets window.__fx from ?fx=... and window.__glErrors
import { B, BLOCKS, ORE_LIST, ORES } from './blocks.js';

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

export class Game {
  constructor() {
    this.canvas = document.getElementById('game');
    this.last = performance.now();
    this.time = 0;
    this.clock = 7 * 60 + 30; // in-game minutes
    this.deaths = 0;
    this.respawnTimer = 0;
    this.deadCause = '';
    this.caches = [];
    this.won = false;
    this.loaded = false;
    this.paused = false;
    this.keys = Object.create(null);
    this.mouse = { left: false, right: false };
    this.placeTimer = 0;
    this.attackTimer = 0;
    this.mineTick = 0;
    this.skywellCooldown = 0;
    this.region = '';
    this.totalChunks = 81;
    this.dayT = 0.42;
    this.introShown = false;
  }

  async start() {
    this.hud = new Hud();
    this.hud.setLoading(0.03, 'Lighting the forge...');
    await nextFrame();

    this.renderer = new Renderer(this.canvas).init();
    this.hud.setLoading(0.12, 'Carving three worlds...');
    await nextFrame();

    this.world = new World().generate();
    this.player = new Player(this.world);
    this.enemies = new EnemyManager(this.world);
    this.forge = new Forge(this.player, this.hud, sfx);
    this.totalChunks = this.world.dirty.size;

    this.wire();
    this.bindInput();

    this.hud.setLoading(0.5, 'Meshing terrain...');
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  wire() {
    const p = this.player;
    const hud = this.hud;

    p.onBreak = (x, y, z, id, drops) => {
      const def = BLOCKS[id];
      sfx.mine(id, def && def.liquid);
      this.renderer.burst(x + 0.5, y + 0.5, z + 0.5, hexToRgb(def.color), 9, 3);
      if (def.emit > 0.3) this.renderer.burst(x + 0.5, y + 0.5, z + 0.5, [1, 0.8, 0.4], 6, 2);
      for (const d of drops) {
        if (d.ore) hud.toast(`+1 ${ORES[d.ore].name} ore`, 'ore');
      }
      if (drops.some((d) => d.ore)) hud.setMythicCounts(p.ores);
    };
    p.onPlace = (x, y, z, id) => {
      sfx.place();
      this.renderer.burst(x + 0.5, y + 0.5, z + 0.5, hexToRgb(BLOCKS[id].color), 4, 1.6);
    };

    this.enemies.onHit = (damage, name) => {
      if (this.player.dead) return;
      const died = this.player.takeDamage(damage, 'enemy');
      sfx.hurt();
      this.hud.flashDamage();
      if (died) this.die(`slain by a ${name}`);
    };

    this.forge.onCrafted = (recipe) => {
      hud.toast(`${recipe.name} forged`, 'forge');
      hud.setMythicCounts(p.ores);
      this.updateObjective();
      this.renderer.burst(p.x, p.eyeY() - 0.4, p.z, recipe.kind === 'legendary' ? [1, 0.72, 0.25] : [0.9, 0.62, 0.3], 18, 4);
      if (this.forge.legendaryComplete()) this.win();
    };
  }

  bindInput() {
    const canvas = this.canvas;
    window.addEventListener('keydown', (e) => this.onKey(e, true));
    window.addEventListener('keyup', (e) => this.onKey(e, false));
    window.addEventListener('blur', () => {
      this.keys = Object.create(null);
      this.mouse.left = false;
      this.mouse.right = false;
    });
    canvas.addEventListener('mousedown', (e) => {
      if (!this.loaded) return;
      if (this.hud.forgeOpen() || this.hud.winOpen()) return;
      if (!this.isLocked()) {
        this.lock();
        return;
      }
      if (e.button === 0) {
        this.mouse.left = true;
        this.attackOrMine();
      } else if (e.button === 2) {
        this.mouse.right = true;
        this.place();
        this.placeTimer = 0.2;
      }
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouse.left = false;
      if (e.button === 2) this.mouse.right = false;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('mousemove', (e) => {
      if (!this.isLocked() || this.paused) return;
      this.player.look(e.movementX || 0, e.movementY || 0);
    });
    canvas.addEventListener('wheel', (e) => {
      if (!this.loaded) return;
      e.preventDefault();
      this.player.cycleSlot(e.deltaY > 0 ? 1 : -1);
    }, { passive: false });
    document.addEventListener('pointerlockchange', () => {
      sfx.unlock();
      this.hud.showLockHint(this.loaded && !this.isLocked() && !this.hud.forgeOpen() && !this.hud.winOpen());
    });
    document.addEventListener('mousedown', () => sfx.init(), { once: true });
    window.addEventListener('resize', () => this.renderer.resize());

    this.hud.onSlotPick = (i) => this.player.selectSlot(i);
    this.hud.onForgeClose = () => this.closeForge();
    document.getElementById('win-close').addEventListener('click', () => {
      this.hud.hideWin();
      this.hud.showLockHint(true);
    });
  }

  onKey(e, down) {
    if (e.code === 'Escape') {
      if (this.hud.forgeOpen()) this.closeForge();
      else if (this.hud.winOpen()) this.hud.hideWin();
      return;
    }
    if (!this.loaded) return;
    if (down && e.code.startsWith('Digit')) {
      const n = parseInt(e.code.slice(5), 10) - 1;
      if (n >= 0 && n < 6) this.player.selectSlot(n);
      return;
    }
    if (!down) {
      this.keys[e.code] = false;
      return;
    }
    if (this.keys[e.code]) return;
    this.keys[e.code] = true;
    if (e.code === 'KeyE') {
      if (this.hud.forgeOpen()) this.closeForge();
      else this.tryOpenForge();
    } else if (e.code === 'KeyF') {
      this.useSkywell();
    } else if (e.code === 'Space' && !this.hud.forgeOpen()) {
      e.preventDefault();
    }
  }

  isLocked() {
    return document.pointerLockElement === this.canvas;
  }

  lock() {
    if (this.isLocked()) return;
    const p = this.canvas.requestPointerLock ? this.canvas.requestPointerLock() : null;
    if (p && p.catch) p.catch(() => {});
  }

  // ------------------------------------------------------------ loop

  loop(now) {
    requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.time += dt;

    if (!this.loaded) {
      // Loading only ever waits on core work. Once core init is done, one
      // frame is rendered and `loaded` flips immediately; no polish effect
      // runs before that or can hold it back.
      if (this.coreReady) this.completeLoad();
      else this.loadPhase(dt);
      return;
    }
    this.update(dt);
    this.render();
    this.hud.tick(dt);
  }

  loadPhase(dt) {
    // the loader covers the canvas, so skip drawing until the world is meshed
    const remaining = this.renderer.stepMeshing(this.world, 18);
    const done = 1 - remaining / Math.max(1, this.totalChunks);
    this.hud.setLoading(0.5 + done * 0.48, 'Meshing terrain...');
    this.clock += dt;
    this.dayT = (this.clock / 1440) % 1;
    if (remaining === 0) {
      // Core init (renderer + world + meshes) is finished. completeLoad() runs
      // on the following frame.
      this.coreReady = true;
    }
  }

  /**
   * Core init is done: draw one frame, then set `loaded` before touching any
   * optional polish or UI. The flag is set unconditionally so even a broken
   * first frame or polish effect cannot leave the game stuck on the loader.
   */
  completeLoad() {
    this.coreReady = false;
    let firstFrameOk = false;
    try {
      this.render();
      firstFrameOk = true;
    } catch (err) {
      console.error('[load] first core frame failed', err);
    }
    this.firstFrameOk = firstFrameOk;
    this.loaded = true;
    try {
      this.hud.hideLoading();
      this.hud.setGravity(false);
      this.enemies.populate(this.player);
      this.updateObjective();
      this.hud.setMythicCounts(this.player.ores);
      this.hud.showLockHint(true);
      this.hud.setHint('Click to capture the mouse  ·  WASD move  ·  click mine  ·  E forge');
      this.stats();
    } catch (err) {
      console.error('[load] post-load UI failed', err);
    }
  }

  input() {
    const k = this.keys;
    return {
      forward: !!(k.KeyW || k.ArrowUp),
      backward: !!(k.KeyS || k.ArrowDown),
      left: !!(k.KeyA || k.ArrowLeft),
      right: !!(k.KeyD || k.ArrowRight),
      jump: !!(k.Space),
      sprint: !!(k.ShiftLeft || k.ShiftRight),
      mine: this.mouse.left,
    };
  }

  update(dt) {
    const p = this.player;
    const hud = this.hud;
    this.dayT = (this.clock / 1440) % 1;
    this.clock += dt * 1.1;
    this.skywellCooldown = Math.max(0, this.skywellCooldown - dt);
    this.attackTimer = Math.max(0, this.attackTimer - dt);

    if (p.dead) {
      if (this.respawnTimer > 0) {
        this.respawnTimer -= dt;
        if (this.respawnTimer <= 0) this.respawn();
      }
      this.renderer.stepBursts(dt, p.gravityUp ? 1 : -1);
      return;
    }

    const paused = this.hud.forgeOpen() || this.hud.winOpen();
    this.paused = paused;

    if (!paused) {
      p.update(dt, this.input(), this.world);
      this.updateGravity();
      this.checkHazards(dt);
      this.enemies.update(dt, p, this.time);
      this.updateCaches(dt);
      this.updateHints();
      if (this.mouse.right) {
        this.placeTimer -= dt;
        if (this.placeTimer <= 0) {
          this.place();
          this.placeTimer = 0.19;
        }
      }
      if (this.mouse.left && p.mineProgress > 0.02) {
        this.mineTick -= dt;
        if (this.mineTick <= 0) {
          sfx.tick();
          this.mineTick = 0.19;
        }
      }
      if (p.mineProgress >= 0.995) this.hud.setMining(0, false);
    }

    this.renderer.stepMeshing(this.world, 6);
    this.renderer.stepBursts(dt, p.gravityUp ? 1 : -1);

    hud.setHotbar(p.blocks, p.hotbar);
    hud.setOres(p.ores);
    hud.setGravity(p.gravityUp);
    hud.setHealth(p.health, p.maxHealth);
    hud.setMining(p.mineProgress, !paused && !!p.target && !p.dead);
    hud.setStats(this.stats());
    hud.setMythicCounts(p.ores);
  }

  stats() {
    return {
      time: this.timeString(),
      deaths: this.deaths,
      mined: this.player.mined,
      placed: this.player.placed,
      kills: this.enemies.kills,
    };
  }

  timeString() {
    const minutes = ((this.clock % 1440) + 1440) % 1440;
    const h = Math.floor(minutes / 60);
    const m = Math.floor(minutes % 60);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }

  updateObjective() {
    const w = this.forge.weaponRecipe();
    const a = this.forge.armorRecipe();
    this.hud.setObjective(
      { name: w.name, done: this.forge.forged.has(w.id) },
      { name: a.name, done: this.forge.forged.has(a.id) },
    );
  }

  // ------------------------------------------------------------ world state

  updateGravity() {
    const p = this.player;
    const should = p.y + 0.85 >= SKY_LINE;
    if (should !== p.gravityUp) {
      p.setGravity(should);
      sfx.flip(should);
      this.hud.toast(should ? 'Gravity reverses — you fall upward' : 'Gravity returns — you fall down', 'gravity');
      this.hud.setGravity(should);
    }
    const region = p.y >= SKY_LINE ? 'sky' : p.y < 30 ? 'cave' : 'surface';
    if (region !== this.region && this.loaded) {
      this.region = region;
      if (region === 'sky') this.hud.setHint('Sky world  ·  Shift dives  ·  mine the pale islands for sky-crystal');
      else if (region === 'cave') this.hud.setHint('Caves  ·  gold below, emberite near the lava  ·  do not touch the lava');
      else this.hud.setHint('Plains  ·  copper, iron and sunstone  ·  E at the forge');
    }
  }

  checkHazards(dt) {
    const p = this.player;
    // lava anywhere in the body
    const feet = this.world.get(Math.floor(p.x), Math.floor(p.y + 0.2), Math.floor(p.z));
    const head = this.world.get(Math.floor(p.x), Math.floor(p.eyeY()), Math.floor(p.z));
    if (feet === B.LAVA || head === B.LAVA) {
      this.lavaTimer = (this.lavaTimer || 0) + dt;
      p.takeDamage(34 * dt + 2, 'lava');
      if (this.lavaTimer > 0.4) {
        sfx.burn();
        this.hud.flashDamage();
        this.lavaTimer = 0;
      }
      if (p.health <= 0) this.die('lost in the lava');
    } else {
      this.lavaTimer = 0;
    }
    // the sky's void: fall up past the islands and you are gone
    if (p.gravityUp && p.y > 92.5) {
      this.die('lost in the void');
    }
    // a very long fall is not fatal here, but the bedrock floor is
    if (p.y < -2) this.die('lost in the void');
  }

  updateCaches(dt) {
    const p = this.player;
    for (let i = this.caches.length - 1; i >= 0; i--) {
      const c = this.caches[i];
      c.age += dt;
      c.y += Math.sin(c.age * 2) * 0.0015;
      const d = Math.hypot(p.x - c.x, p.eyeY() - c.y, p.z - c.z);
      if (d < 1.9) {
        let any = false;
        for (const k of ORE_LIST) {
          if (c.ores[k]) {
            p.ores[k] = (p.ores[k] || 0) + c.ores[k];
            any = true;
          }
        }
        this.caches.splice(i, 1);
        if (any) {
          sfx.pickup();
          this.hud.toast('Ore cache recovered', 'ore');
          this.hud.setMythicCounts(p.ores);
        }
      }
    }
  }

  updateHints() {
    const p = this.player;
    const fx = this.world.forgePos;
    const nearForge = Math.hypot(p.x - (fx.x + 0.5), p.eyeY() - (fx.y + 0.5), p.z - (fx.z + 0.5)) < 5;
    const sw = this.world.skywellPos;
    const nearWell = Math.hypot(p.x - sw.x, p.y - sw.y, p.z - sw.z) < 6;
    if (nearForge) this.hud.setHint('Press E — open the forge');
    else if (nearWell && !p.gravityUp) this.hud.setHint('Press F — ride the Skywell into the sky');
    else if (this.hud.el.hint.textContent.startsWith('Press')) this.hud.setHint(this.region === 'sky' ? 'Hold Shift to dive back through the sky line' : 'WASD move  ·  click mine  ·  right click place');
  }

  // ------------------------------------------------------------ actions

  attackOrMine() {
    if (this.attackTimer > 0) return;
    const p = this.player;
    const dir = p.lookVector();
    const eye = { x: p.x, y: p.eyeY(), z: p.z };
    const hit = this.enemies.pick(eye, dir, 4.6);
    if (hit) {
      this.attackTimer = 0.42;
      const killed = this.enemies.damage(hit, p.weaponDamage);
      sfx.hit();
      this.renderer.burst(hit.x, hit.y + 0.6, hit.z, [0.9, 0.35, 0.25], 8, 3);
      if (killed) {
        sfx.kill();
        this.hud.toast(`${hit.def.name} slain`, 'kill');
        const drop = hit.def.drop;
        if (drop) {
          p.ores[drop] = (p.ores[drop] || 0) + 1;
          this.hud.setMythicCounts(p.ores);
          this.renderer.burst(hit.x, hit.y + 0.5, hit.z, hexToRgb(ORES[drop].color), 12, 3);
        }
      }
    }
  }

  place() {
    const p = this.player;
    const res = p.placeBlock();
    if (!res.ok && res.reason === 'empty') {
      this.hud.placeError();
      sfx.deny();
    }
  }

  tryOpenForge() {
    const p = this.player;
    const f = this.world.forgePos;
    const near = Math.hypot(p.x - (f.x + 0.5), p.eyeY() - (f.y + 0.5), p.z - (f.z + 0.5)) < 5.5;
    if (!near) {
      this.hud.toast('Find the forge on the spawn plaza', 'warn');
      return;
    }
    if (this.isLocked() && document.exitPointerLock) document.exitPointerLock();
    this.hud.showForge(this.forge.view());
    this.paused = true;
    sfx.forgeOpen();
  }

  closeForge() {
    this.hud.hideForge();
    this.paused = false;
    sfx.ui();
    this.lock();
    this.hud.showLockHint(false);
  }

  useSkywell() {
    const p = this.player;
    const sw = this.world.skywellPos;
    const near = Math.hypot(p.x - sw.x, p.y - sw.y, p.z - sw.z) < 6;
    if (!near || p.gravityUp || this.skywellCooldown > 0) {
      if (near) this.hud.toast('The Skywell waits a moment', 'warn');
      return;
    }
    if (p.y > SKY_LINE - 4) return;
    p.vy = 47;
    p.onGround = false;
    this.skywellCooldown = 4;
    sfx.launch();
    this.hud.toast('Skywell engaged', 'gravity');
    this.renderer.burst(sw.x, sw.y + 1, sw.z, [0.45, 0.95, 1], 22, 5);
  }

  die(cause) {
    const p = this.player;
    if (p.dead) return;
    p.dead = true;
    p.health = 0;
    this.deaths++;
    this.deadCause = cause;
    this.respawnTimer = 2.4;
    this.mouse.left = false;
    this.mouse.right = false;
    this.attackTimer = 0;

    let total = 0;
    const carried = {};
    for (const k of ORE_LIST) {
      const n = p.ores[k] || 0;
      if (n > 0) {
        carried[k] = n;
        total += n;
        p.ores[k] = 0;
      }
    }
    if (total > 0) {
      this.caches.push({
        x: p.x,
        y: Math.max(4, Math.min(WY - 4, p.eyeY() - 0.5)),
        z: p.z,
        ores: carried,
        age: 0,
      });
      this.hud.toast('Your ore fell where you died', 'warn');
    }
    sfx.death();
    this.hud.flashDamage();
    this.hud.showDeath(cause);
    this.hud.setMythicCounts(p.ores);
  }

  respawn() {
    const p = this.player;
    const s = this.world.spawn;
    p.respawn(s.x, s.y, s.z);
    this.hud.hideDeath();
    this.hud.toast('You wake on the plaza', '');
    sfx.respawn();
    this.respawnTimer = 0;
    this.hud.setGravity(false);
    if (!this.isLocked()) this.lock();
  }

  win() {
    if (this.won) return;
    this.won = true;
    this.paused = true;
    if (document.exitPointerLock) document.exitPointerLock();
    this.hud.showWin(this.stats());
    sfx.win();
  }

  // ------------------------------------------------------------ render

  render() {
    const p = this.player;
    const cache = this.caches.length > 0 ? this.caches : null;
    this.renderer.render(this.world, p.camera(), this.time, {
      dayT: this.dayT,
      gravityUp: p.gravityUp,
      enemies: this.enemies.enemies,
      cache,
      bursts: this.renderer.bursts,
      target: this.hud.forgeOpen() || this.hud.winOpen() ? null : p.target,
    });
  }
}

function hexToRgb(hex) {
  if (!hex) return [0.7, 0.7, 0.7];
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// boot
const game = new Game();
window.moopix = game;
game.start().catch((err) => {
  console.error(err);
  const l = document.getElementById('loading-text');
  if (l) l.textContent = 'Failed to start: ' + err.message;
});
