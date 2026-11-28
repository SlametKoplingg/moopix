// game.js — the run: first-person state, input, mining/placing/combat, the
// forge, deaths and respawns, the debug hooks, and the hidden benchmark.

import {
  B, BLOCKS, HOTBAR, REACH, FLIP_UP, FLIP_DOWN, START_LIVES, ORE_KEYS,
  MYTHIC_KEYS, PICKAXES, PLAYER_R, PLAYER_H, WX, WY, WZ,
} from './blocks.js';
import { World, SKY_ISLETS } from './world.js';
import { Player, raycast } from './player.js';
import { makeEnemy, ENEMY_KINDS } from './enemies.js';
import { Renderer } from './renderer.js';
import { buildAtlas } from './atlas.js';
import { AudioEngine } from './audio.js';
import { Hud } from './hud.js';
import { RECIPES, craft, emptyInventory, freshGear, starCount } from './forge.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

export class Game {
  constructor(glCanvas, hudCanvas, params) {
    this.params = params;
    this.glCanvas = glCanvas;
    this.hudCanvas = hudCanvas;
    this.audio = new AudioEngine();
    const ta = performance.now();
    this.atlasCanvas = buildAtlas();
    this.atlasMs = Math.round(performance.now() - ta);
    this.renderer = new Renderer(glCanvas, this.atlasCanvas);
    this.hud = new Hud(hudCanvas, this.atlasCanvas);
    this.seed = Number(params.get('seed')) || 20261128;
    const t0 = performance.now();
    this.world = new World(this.seed);
    this.worldMs = Math.round(performance.now() - t0);
    const tm = performance.now();
    this.renderer.buildAll(this.world);
    this.meshMs = Math.round(performance.now() - tm);
    this.loadMs = this.atlasMs + this.worldMs + this.meshMs;

    this.state = 'title';
    this.time = 0;
    this.runTime = 0;
    this.mined = 0;
    this.placed = 0;
    this.deaths = 0;
    this.score = 0;
    this.lives = START_LIVES;
    this.maxLives = START_LIVES;
    this.heartsCrafted = false;
    this.inv = emptyInventory();
    this.gear = freshGear();
    this.hotbar = 0;
    this.player = new Player(this.world.spawn.x, this.world.spawn.y, this.world.spawn.z);
    this.yaw = 0;
    this.pitch = -0.08;
    this.fov = 74;
    this.fovTarget = 74;
    this.mouse = { left: false, right: false };
    this.keys = {};
    this.locked = false;
    this.target = null;
    this.mining = { progress: 0, x: 0, y: 0, z: 0, active: false };
    this.enemies = [];
    this.popups = [];
    this.toasts = [];
    this.debris = [];
    this.pouch = null;
    this.spawnClock = 4;
    this.attackClock = 0;
    this.invuln = 0;
    this.shake = 0;
    this.shakeT = 0;
    this.nearForge = false;
    this.zone = 'surface';
    this.zoneWasSky = false;
    this.auto = { mine: params.get('mine') === '1' ? 3.2 : 0, place: params.get('place') === '1' ? 3 : 0 };
    this.placeClock = 0;
    this.holdMine = false;
    this.benchText = '';
    this.bench = null;
    this.emberClock = 0;
    this.dustClock = 0;
    this.shot = params.get('shot') || null;
    this.shotAt = 0;
    this.benchmark = params.get('fps') === '1';
    this.crumbleClock = 0;
    this.frameMs = [];
    this.dpr = 1;

    this.resize();
    this.bindInput();
    this.applyDebug();
    if (this.shot) this.applyShot(this.shot);
    if (this.benchmark) this.startBench();
    this.last = performance.now();
    requestAnimationFrame(this.frame);
  }

  // ------------------------------------------------------------- viewport --
  resize() {
    const w = Math.max(320, window.innerWidth);
    const h = Math.max(240, window.innerHeight);
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.glCanvas.style.width = w + 'px';
    this.glCanvas.style.height = h + 'px';
    this.glCanvas.width = Math.round(w * this.dpr);
    this.glCanvas.height = Math.round(h * this.dpr);
    this.hud.resize(w, h, this.dpr);
    this.renderer.resize(this.glCanvas.width, this.glCanvas.height);
    this.viewW = w;
    this.viewH = h;
  }

  bindInput() {
    window.addEventListener('resize', () => this.resize());
    window.addEventListener('keydown', (e) => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.keys[e.code] = true;
      this.onKey(e.code);
    });
    window.addEventListener('keyup', (e) => { this.keys[e.code] = false; });

    const down = (e) => {
      this.audio.unlock();
      if (this.state === 'title') {
        if (this.hitRect(this.hud.rects.start, e.clientX, e.clientY)) this.start();
        return;
      }
      if (this.state === 'over' || this.state === 'won') {
        if (this.hitRect(this.hud.rects.restart, e.clientX, e.clientY)) this.restart();
        return;
      }
      if (this.state === 'forge') {
        for (let i = 0; i < RECIPES.length; i++) {
          if (this.hitRect(this.hud.rects['recipe' + i], e.clientX, e.clientY)) {
            this.forgeCraft(RECIPES[i]);
            return;
          }
        }
        return;
      }
      if (this.state !== 'play') return;
      if (!this.locked && this.glCanvas.requestPointerLock) {
        this.glCanvas.requestPointerLock();
      }
      if (e.button === 0) { this.mouse.left = true; this.swing(); }
      if (e.button === 2) { this.mouse.right = true; this.placeBlock(); }
    };
    const up = (e) => {
      if (e.button === 0) this.mouse.left = false;
      if (e.button === 2) this.mouse.right = false;
    };
    window.addEventListener('mousedown', down);
    window.addEventListener('mouseup', up);
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.glCanvas;
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.yaw += e.movementX * 0.0023;
      this.pitch = clamp(this.pitch - e.movementY * 0.0023, -1.52, 1.52);
    });
    window.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.fovTarget = clamp(this.fovTarget + e.deltaY * 0.045, 30, 88);
    }, { passive: false });
  }

  hitRect(r, x, y) { return r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h; }

  onKey(code) {
    this.audio.unlock();
    if (code === 'KeyM') { this.audio.toggleMute(); return; }
    if (this.state === 'title') {
      if (code === 'Enter' || code === 'Space') this.start();
      return;
    }
    if (this.state === 'over' || this.state === 'won') {
      if (code === 'KeyR' || code === 'Enter') this.restart();
      return;
    }
    if (this.state === 'forge') {
      if (code === 'KeyE' || code === 'Escape') this.state = 'play';
      return;
    }
    if (code === 'KeyR') { this.restart(); return; }
    if (code === 'KeyE') { this.openForge(); return; }
    if (code === 'KeyQ') { this.audio.toggleMute(); return; }
    const digit = Number(code.replace('Digit', ''));
    if (digit >= 1 && digit <= HOTBAR.length) this.hotbar = digit - 1;
  }

  start() {
    this.audio.unlock();
    this.state = 'play';
    this.audio.startMusic();
    if (!this.locked && this.glCanvas.requestPointerLock) this.glCanvas.requestPointerLock();
    this.toast('Mine the isle, forge at its heart, then climb past the flip line', '#ffd08a');
  }

  restart() {
    const seed = this.seed + 7;
    this.seed = seed;
    this.world = new World(seed);
    this.renderer.buildAll(this.world);
    this.player = new Player(this.world.spawn.x, this.world.spawn.y, this.world.spawn.z);
    this.yaw = 0; this.pitch = -0.08;
    this.inv = emptyInventory();
    this.gear = freshGear();
    this.lives = START_LIVES;
    this.maxLives = START_LIVES;
    this.heartsCrafted = false;
    this.score = 0; this.mined = 0; this.placed = 0; this.deaths = 0;
    this.runTime = 0;
    this.enemies = []; this.popups = []; this.debris = []; this.toasts = [];
    this.pouch = null;
    this.state = 'play';
    this.player.g = 1;
    this.audio.startMusic();
    this.toast('A new island. Mine, forge, and build into the sky', '#ffd08a');
  }

  toast(text, color) {
    this.toasts.push({ text, color: color || '#ffd08a', life: 3.4 });
    if (this.toasts.length > 3) this.toasts.shift();
  }

  popup(x, y, z, text, color, size) {
    this.popups.push({ x, y, z, text, color, size: size || 16, life: 1.0 });
    if (this.popups.length > 22) this.popups.shift();
  }

  // ---------------------------------------------------------- debug hooks --
  applyDebug() {
    const p = this.params;
    const pos = p.get('pos');
    const hasDebug = pos || p.get('yaw') || p.get('pitch') || p.get('mine') || p.get('place');
    if (hasDebug && this.state === 'title') this.state = 'play';
    if (pos) {
      const [x, y, z] = pos.split(',').map(Number);
      if ([x, y, z].every(Number.isFinite)) {
        this.player.pos.x = x; this.player.pos.y = y; this.player.pos.z = z;
        this.player.vel.x = 0; this.player.vel.y = 0; this.player.vel.z = 0;
      }
    }
    if (p.get('yaw')) this.yaw = Number(p.get('yaw')) * Math.PI / 180;
    if (p.get('pitch')) this.pitch = clamp(Number(p.get('pitch')) * Math.PI / 180, -1.52, 1.52);
    if (p.get('fov')) { this.fov = this.fovTarget = clamp(Number(p.get('fov')), 30, 88); }
  }

  applyShot(name) {
    this.state = 'play';
    this.lives = 3;
    this.maxLives = 3;
    const w = this.world;
    const p = w.plazaY;
    this.player.pos.x = 76.5;
    this.player.pos.y = p + 2.4;
    this.player.pos.z = 80.5;
    this.player.g = 1;
    this.inv = { ...emptyInventory(), grass: 32, stone: 18, plank: 22, anchor: 2, lantern: 3, copper: 18, iron: 9, gold: 4, crystal: 2 };
    this.gear = { pick: 2, sword: 1, armor: 1, star: { pick: false, sword: false, armor: false } };
    this.mined = 12;
    this.placed = 26;
    this.runTime = 134;
    this.deaths = 1;
    this.score = 1240;
    this.lives = 2;
    this.hotbar = 0;
    this.shotAt = performance.now();
    if (name === 'title') {
      this.state = 'title';
      this.titleClock = 0;
      return;
    }
    if (name === 'play') {
      // stand on the plaza facing out over the isle, so the shot opens on the
      // island rim and the sky instead of the forge pavilion behind us
      this.player.pos.x = 72.5;
      this.player.pos.z = 76.0;
      this.yaw = 3.05;
      this.pitch = -0.015;
      this.fovTarget = 78;
      // a copper boulder on the plaza edge, at eye height so the crosshair and
      // the mining arc land on it without tilting the view away from the vista
      const bx = 72, bz = 81;
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const x = bx + dx, z = bz + dz;
          for (let y = p + 1; y <= p + 3; y++) {
            if (w.get(x, y, z) !== B.AIR) continue;
            const corner = Math.abs(dx) === 1 && Math.abs(dz) === 1;
            w.set(x, y, z, corner ? B.STONE : (y === p + 1 ? B.STONE : B.COPPER));
          }
        }
      }
      this.mining = { progress: 0.55, x: bx, y: p + 3, z: bz - 1, active: true };
      this.holdMine = true;
      this.enemies.push(makeEnemy('mite', 78.5, p + 1.6, 86.5));
      this.toast('Copper vein cracking — the Forge is right behind you', '#ffd08a');
      return;
    }
    if (name === 'forge') {
      this.yaw = 0.1; this.pitch = -0.05;
      this.player.pos.x = 72.5; this.player.pos.z = 79.5;
      this.inv = { ...emptyInventory(), copper: 14, iron: 11, gold: 6, sunstone: 2, emberite: 1, crystal: 4, plank: 12, anchor: 2 };
      this.gear = { pick: 2, sword: 1, armor: 1, star: { pick: false, sword: true, armor: false } };
      this.score = 1640;
      this.state = 'forge';
      return;
    }
    if (name === 'sky') this.setupSkyShot();
  }

  setupSkyShot() {
    const isle = SKY_ISLETS[0];
    // close to the rim and looking outward: the underside slab reads as a
    // ceiling, the islet's edge and the void open up ahead
    const px = isle.x + 19.5;
    const pz = isle.z + 2.5;
    let under = isle.y;
    for (let y = isle.y + 8; y >= isle.y - 6; y--) {
      if (this.world.isSolid(Math.floor(px), y, Math.floor(pz))) { under = y; break; }
    }
    this.player.pos.x = px;
    this.player.pos.y = under - 1.6;
    this.player.pos.z = pz;
    this.player.vel.y = 0;
    this.player.g = -1;
    this.yaw = 1.62;
    this.pitch = 0.17;
    this.fovTarget = 82;
    this.zone = 'sky';
    this.zoneWasSky = true;
    this.hotbar = 0;
    this.inv.crystal = 3;
    this.inv.plank = 8;
    this.mined = 31;
    this.placed = 18;
    this.runTime = 170;
    this.score = 2340;
    this.lives = 3;
    // a rim already cracking + blocks drifting upward
    let added = 0;
    for (const t of this.world.skyRim) {
      if (t.isle !== 0 || added >= 7) continue;
      if (Math.abs(t.x - px) > 6 || Math.abs(t.z - pz) > 6) continue;
      if (!this.world.isSolid(t.x, t.y, t.z)) continue;
      this.world.cracks.set(t.x + ',' + t.y + ',' + t.z, { x: t.x, y: t.y, z: t.z, level: 2 });
      added++;
    }
    for (let i = 0; i < 14; i++) {
      this.debris.push({
        x: px + Math.cos(i * 2.3) * (2 + (i % 4) * 1.4),
        y: this.player.pos.y - 1 - (i % 5),
        z: pz + Math.sin(i * 2.3) * (2 + (i % 3) * 1.5),
        vy: 0.7 + (i % 4) * 0.12, spin: 0.6 + (i % 3) * 0.3, rot: i,
        type: i % 3 === 0 ? B.CRYSTAL : i % 3 === 1 ? B.STONE : B.DIRT,
      });
    }
    this.enemies.push(makeEnemy('wisp', px + 5.5, this.player.pos.y - 2.5, pz + 3.5));
    this.toast('Gravity flipped — you walk the underside of the isle', '#9beaff');
  }

  forward() {
    const cp = Math.cos(this.pitch);
    return [Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp];
  }

  eye() {
    const e = this.player.eyePos();
    const bob = Math.sin(this.player.bob) * 0.035 * this.player.g;
    const sx = this.shakeT > 0 ? (Math.random() - 0.5) * this.shake * 0.14 : 0;
    const sy = this.shakeT > 0 ? (Math.random() - 0.5) * this.shake * 0.14 : 0;
    return { x: e.x + sx, y: e.y + bob + sy, z: e.z };
  }

  // -------------------------------------------------------------- target --
  computeTarget() {
    const eye = this.eye();
    const d = this.forward();
    const hit = raycast(this.world, eye, { x: d[0], y: d[1], z: d[2] }, REACH);
    let bestEnemy = null;
    let bestT = hit.hit ? hit.dist : REACH;
    for (const e of this.enemies) {
      const ex = e.x - eye.x, ey = e.y - eye.y, ez = e.z - eye.z;
      const t = ex * d[0] + ey * d[1] + ez * d[2];
      if (t < 0 || t > bestT) continue;
      const px = ex - d[0] * t, py = ey - d[1] * t, pz = ez - d[2] * t;
      const off = Math.sqrt(px * px + py * py + pz * pz);
      if (off < e.def.r + 0.35) { bestT = t; bestEnemy = e; }
    }
    if (bestEnemy) return { enemy: bestEnemy, block: null };
    if (hit.hit) return { block: hit, enemy: null };
    return { block: null, enemy: null };
  }

  // ------------------------------------------------------------ actions ----
  swing() {
    if (this.state !== 'play') return;
    const t = this.computeTarget();
    if (t.enemy) return this.hitEnemy(t.enemy);
    return false;
  }

  hitEnemy(enemy) {
    if (this.attackClock > 0) return false;
    this.attackClock = 0.34;
    this.audio.swing();
    const dmg = 1 + this.gear.sword;
    enemy.hp -= dmg;
    enemy.flash = 0.2;
    this.popup(enemy.x, enemy.y + 0.6, enemy.z, `-${dmg}`, '#ffe08a', 18);
    const kx = enemy.x - this.player.pos.x, kz = enemy.z - this.player.pos.z;
    const kl = Math.hypot(kx, kz) || 1;
    enemy.x += kx / kl * 0.4; enemy.z += kz / kl * 0.4;
    if (enemy.hp <= 0) {
      enemy.dead = true;
      const gain = enemy.kind === 'wisp' ? 90 : enemy.kind === 'bat' ? 50 : 25;
      this.score += gain;
      this.audio.coin();
      this.popup(enemy.x, enemy.y + 1.2, enemy.z, `+${gain}`, '#9beaff', 16);
      for (let i = 0; i < 10; i++) {
        this.renderer.glow.spawn(enemy.x, enemy.y, enemy.z, {
          vx: (Math.random() - 0.5) * 3, vy: (Math.random() - 0.5) * 3, vz: (Math.random() - 0.5) * 3,
          life: 0.5, size: 0.16, r: 0.7, g: 0.95, b: 1, a: 1, grav: 1.5,
        });
      }
      this.enemies = this.enemies.filter((e) => e !== enemy);
    }
    return true;
  }

  updateMining(dt) {
    if (this.state !== 'play') { this.mining.progress = 0; this.target = null; return; }
    this.target = this.computeTarget();
    const held = this.mouse.left || this.holdMine || this.auto.mine > 0;
    if (!held) { this.mining.progress = 0; this.mining.active = false; return; }
    const en = this.target.enemy;
    if (en) {
      this.mining.progress = 0;
      this.mining.active = false;
      if (this.attackClock <= 0) this.hitEnemy(en);
      return;
    }
    const b = this.target.block;
    if (!b) { this.mining.progress = 0; this.mining.active = false; return; }
    const info = BLOCKS[b.type];
    if (info.hard > 90) { this.mining.progress = 0; return; }
    if (info.tier > PICKAXES[this.gear.pick].tier) {
      this.mining.progress = 0;
      if (Math.random() < dt * 2) this.toast(`Too hard — forge a ${PICKAXES[Math.min(4, info.tier)].name}`, '#ff9a8a');
      return;
    }
    if (this.mining.x !== b.x || this.mining.y !== b.y || this.mining.z !== b.z) {
      this.mining.x = b.x; this.mining.y = b.y; this.mining.z = b.z;
      this.mining.progress = 0;
    }
    this.mining.active = true;
    this.mining.progress += (dt * PICKAXES[this.gear.pick].speed) / info.hard;
    if (Math.random() < dt * 12) this.burst(b.x, b.y, b.z, b.type, 1);
    if (this.mining.progress >= 1) {
      this.mining.progress = 0;
      this.breakBlock(b);
    }
  }

  burst(x, y, z, type, n) {
    const info = BLOCKS[type];
    const col = info.color || '#ffffff';
    const r = parseInt(col.slice(1, 3), 16) / 255;
    const g = parseInt(col.slice(3, 5), 16) / 255;
    const b = parseInt(col.slice(5, 7), 16) / 255;
    for (let i = 0; i < n; i++) {
      this.renderer.parts.spawn(x + 0.5 + (Math.random() - 0.5) * 0.8, y + 0.5 + (Math.random() - 0.5) * 0.8,
        z + 0.5 + (Math.random() - 0.5) * 0.8, {
          vx: (Math.random() - 0.5) * 2.4, vy: 1 + Math.random() * 2, vz: (Math.random() - 0.5) * 2.4,
          life: 0.5 + Math.random() * 0.4, size: 0.10 + Math.random() * 0.09,
          r: r * 1.1, g: g * 1.1, b: b * 1.1, a: 1, grav: 8, drag: 1.2,
        });
    }
  }

  breakBlock(b) {
    const info = BLOCKS[b.type];
    this.world.set(b.x, b.y, b.z, B.AIR);
    this.burst(b.x, b.y, b.z, b.type, 12);
    this.audio.mine(info.hard);
    this.mined++;
    if (info.drop === 'grass') this.inv.grass++;
    else if (info.drop === 'dirt') this.inv.dirt++;
    else if (info.drop === 'stone') this.inv.stone++;
    else if (info.drop === 'cobble') this.inv.cobble++;
    else if (info.drop === 'wood') this.inv.wood++;
    else if (info.drop === 'plank') this.inv.plank++;
    else if (info.drop === 'anchor') this.inv.anchor++;
    else if (info.drop === 'lantern') this.inv.lantern++;
    if (ORE_KEYS.includes(info.drop)) {
      this.inv[info.drop]++;
      this.score += info.score;
      this.popup(b.x + 0.5, b.y + 1, b.z + 0.5, `+1 ${info.name}`, '#ffe0a3', 15);
      if (info.drop === 'crystal') this.audio.chime(); else this.audio.coin();
      if (MYTHIC_KEYS.includes(info.drop)) this.toast(`${info.name} — mythical ore for the Starforged Set`, '#9beaff');
    }
    if (b.type === B.ANCHOR) this.world.anchors = this.world.anchors.filter(
      (a) => a.x !== b.x || a.y !== b.y || a.z !== b.z,
    );
    this.renderer.glow.spawn(b.x + 0.5, b.y + 0.6, b.z + 0.5, {
      life: 0.5, size: 0.9, r: 1, g: 0.9, b: 0.6, a: 0.6, grav: -1,
    });
  }

  placeBlock() {
    if (this.state !== 'play') return;
    const eye = this.eye();
    const d = this.forward();
    const hit = raycast(this.world, eye, { x: d[0], y: d[1], z: d[2] }, REACH);
    if (!hit.hit) return;
    const x = hit.x + hit.nx, y = hit.y + hit.ny, z = hit.z + hit.nz;
    if (y < 0 || y >= WY || x < 0 || z < 0 || x >= WX || z >= WZ) return;
    if (this.world.isSolid(x, y, z)) return;
    const entry = HOTBAR[this.hotbar];
    if ((this.inv[entry.inv] || 0) <= 0) {
      this.toast(`No ${entry.label} — mine some or forge it`, '#ff9a8a');
      return;
    }
    // never place inside the player
    const pr = PLAYER_R + 0.02, ph = PLAYER_H / 2 + 0.02;
    const p = this.player.pos;
    if (x + 1 > p.x - pr && x < p.x + pr && z + 1 > p.z - pr && z < p.z + pr
      && y + 1 > p.y - ph && y < p.y + ph) return;
    const supported = this.world.isSolid(x - 1, y, z) || this.world.isSolid(x + 1, y, z)
      || this.world.isSolid(x, y - 1, z) || this.world.isSolid(x, y + 1, z)
      || this.world.isSolid(x, y, z - 1) || this.world.isSolid(x, y, z + 1);
    if (!supported && entry.block !== B.PLANK) {
      this.toast('Needs a neighbouring block (planks float)', '#ffb38a');
      return;
    }
    this.world.set(x, y, z, entry.block);
    this.inv[entry.inv]--;
    this.placed++;
    this.audio.place();
    this.burst(x, y, z, entry.block, 4);
    if (entry.block === B.ANCHOR) {
      const healed = this.world.addAnchor(x, y, z);
      this.audio.forge();
      this.popup(x + 0.5, y + 1.1, z + 0.5, 'RIM SEALED', '#9beaff', 15);
      if (healed) this.toast(`Anchor placed — ${healed} crack${healed > 1 ? 's' : ''} healed`, '#9beaff');
    }
  }

  // -------------------------------------------------------------- forge ----
  openForge() {
    if (this.state !== 'play') return;
    if (!this.nearForge) {
      this.toast('Stand at the Forge in the middle of the isle (press E)', '#ffb38a');
      return;
    }
    this.state = 'forge';
    this.mouse.left = false;
    this.audio.forge();
  }

  forgeCraft(recipe) {
    const res = craft(recipe, this);
    if (!res.ok) { this.toast(res.msg, '#ff9a8a'); return; }
    this.audio.forge();
    this.toast(res.msg, '#ffe08a');
    if (res.allStars) {
      this.state = 'won';
      this.audio.win();
      if (document.pointerLockElement) document.exitPointerLock();
    }
  }

  // ------------------------------------------------------------ enemies ----
  spawnEnemy() {
    const p = this.player.pos;
    const kind = this.zone === 'sky' ? 'wisp' : this.zone === 'caves' ? 'bat' : 'mite';
    for (let tries = 0; tries < 12; tries++) {
      const a = Math.random() * 6.283;
      const dist = 11 + Math.random() * 12;
      const x = p.x + Math.cos(a) * dist;
      const z = p.z + Math.sin(a) * dist;
      const y = p.y + (kind === 'mite' ? -1 : (Math.random() - 0.3) * 6);
      if (x < 2 || z < 2 || x > WX - 2 || z > WZ - 2 || y < 3 || y > WY - 3) continue;
      if (this.world.isSolid(Math.floor(x), Math.floor(y), Math.floor(z))) continue;
      this.enemies.push(makeEnemy(kind, x, y, z));
      return;
    }
  }

  damagePlayer(n, source) {
    if (this.state !== 'play' || this.invuln > 0) return;
    let dmg = n;
    if (this.gear.armor > 0) dmg = Math.max(1, dmg - 1);
    this.lives -= dmg;
    this.invuln = 1.25;
    this.shake = 1; this.shakeT = 0.35;
    this.audio.hurt();
    this.popup(this.player.pos.x, this.player.pos.y + 1.1, this.player.pos.z, `-${dmg}`, '#ff8a7a', 20);
    if (source === 'lava') this.toast('Lava! Climb out of the deep', '#ff8a5a');
    if (this.lives <= 0) {
      this.lives = 0;
      this.die('enemy');
    }
  }

  die(reason) {
    if (this.state !== 'play') return;
    this.deaths++;
    this.dropPouch();
    this.audio.lose();
    this.shake = 1.5; this.shakeT = 0.7;
    const p = this.player.pos;
    for (let i = 0; i < 22; i++) {
      this.renderer.glow.spawn(p.x, p.y, p.z, {
        vx: (Math.random() - 0.5) * 6, vy: (Math.random() - 0.5) * 6, vz: (Math.random() - 0.5) * 6,
        life: 0.8, size: 0.24, r: 1, g: 0.4, b: 0.3, a: 1, grav: 3,
      });
    }
    if (this.lives <= 0) {
      this.lives = 0;
      this.state = 'over';
      if (document.pointerLockElement) document.exitPointerLock();
      return;
    }
    this.respawn(reason);
  }

  respawn(reason) {
    const sp = this.world.spawn;
    this.player.pos.x = sp.x;
    this.player.pos.y = sp.y;
    this.player.pos.z = sp.z;
    this.player.vel.x = this.player.vel.y = this.player.vel.z = 0;
    this.player.g = 1;
    this.invuln = 2.4;
    this.yaw = 0;
    this.pitch = -0.08;
    this.mining.progress = 0;
    this.enemies = [];
    this.zone = 'surface';
    this.toast(reason === 'void' ? 'The void cost you a heart — back at the Forge' : 'The forge fire pulls you back', '#ffb38a');
  }

  dropPouch() {
    let any = false;
    const ores = {};
    for (const key of ORE_KEYS) {
      ores[key] = this.inv[key];
      if (ores[key] > 0) any = true;
      this.inv[key] = 0;
    }
    if (!any) { this.pouch = null; return; }
    this.pouch = { x: this.player.pos.x, y: this.player.pos.y, z: this.player.pos.z, ores };
    this.toast('Your ores fell here — walk back to the pouch', '#ffb38a');
  }

  updatePouch() {
    const p = this.pouch;
    if (!p) return;
    const d = Math.hypot(p.x - this.player.pos.x, p.y - this.player.pos.y, p.z - this.player.pos.z);
    if (d > 2.2) return;
    let total = 0;
    for (const key of ORE_KEYS) {
      this.inv[key] += p.ores[key] || 0;
      total += p.ores[key] || 0;
    }
    this.pouch = null;
    this.score += 10;
    this.audio.chime();
    this.toast(`Pouch recovered — ${total} ores`, '#9beaff');
  }

  // --------------------------------------------------------------- update --
  update(dt) {
    this.time += dt;
    this.runTime += this.state === 'play' ? dt : 0;
    this.attackClock = Math.max(0, this.attackClock - dt);
    this.invuln = Math.max(0, this.invuln - dt);
    this.shakeT = Math.max(0, this.shakeT - dt);
    for (let i = this.toasts.length - 1; i >= 0; i--) {
      this.toasts[i].life -= dt;
      if (this.toasts[i].life <= 0) this.toasts.splice(i, 1);
    }
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const p = this.popups[i];
      p.life -= dt;
      p.y += dt * 1.1;
      if (p.life <= 0) this.popups.splice(i, 1);
    }
    this.renderer.parts.update(dt, this.player.g);
    this.renderer.glow.update(dt, this.player.g);
    this.updateAmbience(dt);
    this.fov += (this.fovTarget - this.fov) * Math.min(1, dt * 7);

    if (this.state === 'title') {
      this.titleClock = (this.titleClock || 0) + dt;
      return;
    }
    if (this.state === 'forge') {
      this.nearForge = true;
      this.emberClock += dt;
      return;
    }
    if (this.state !== 'play') {
      return;
    }

    // gravity flip at the sky line
    const y = this.player.pos.y;
    const inSky = this.player.g < 0 ? y > FLIP_DOWN : y > FLIP_UP;
    const g = inSky ? -1 : 1;
    if (g !== this.player.g) {
      this.player.g = g;
      this.audio.chime();
      if (g < 0) {
        this.toast('GRAVITY FLIPPED — you fall up and walk the islet undersides', '#9beaff');
        this.renderer.glow.spawn(this.player.pos.x, this.player.pos.y, this.player.pos.z,
          { life: 0.9, size: 3.2, r: 0.6, g: 0.9, b: 1, a: 0.75, grav: 0 });
      } else {
        this.toast('Gravity settles back down', '#cfe3d8');
      }
    }
    this.zone = y > FLIP_UP - 2 ? 'sky' : y < 39 ? 'caves' : 'surface';
    this.zoneWasSky = g < 0;

    const move = this.readMove();
    this.player.update(dt, this.world, move);

    if (this.bench) this.benchDrive(dt);

    this.updateMining(dt);
    this.updateCrumble(dt);
    this.updateEnemies(dt);
    this.updatePouch();
    this.updateDebris(dt);

    const fp = this.world.forge;
    this.nearForge = Math.hypot(this.player.pos.x - fp.x - 0.5,
      this.player.pos.y - fp.y - 1, this.player.pos.z - fp.z - 0.5) < 4.2;

    // lava
    const p = this.player.pos;
    if (this.world.get(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)) === B.LAVA) {
      this.player.vel.y = this.player.g * 12;
      this.damagePlayer(1, 'lava');
    }
    // the void
    if (p.y < -4 || p.y > WY + 4 || p.x < 1 || p.z < 1 || p.x > WX - 1 || p.z > WZ - 1) {
      if (this.lives <= 1) {
        this.lives = 0;
        this.die('void');
      } else {
        this.lives -= 1;
        this.deaths++;
        this.dropPouch();
        this.audio.hurt();
        this.lives = Math.max(0, this.lives);
        if (this.lives <= 0) { this.state = 'over'; return; }
        this.respawn('void');
      }
      return;
    }

    // auto debug hooks
    if (this.auto.mine > 0) this.auto.mine -= dt;
    if (this.auto.place > 0) {
      this.placeClock -= dt;
      if (this.placeClock <= 0) {
        this.placeClock = 0.55;
        this.auto.place--;
        this.placeBlock();
      }
    }

    this.spawnClock -= dt;
    if (this.spawnClock <= 0 && !this.shot) {
      this.spawnClock = 4.5 + Math.random() * 3;
      if (this.enemies.length < 4) this.spawnEnemy();
    }
  }

  readMove() {
    const k = this.keys;
    return {
      forward: !!(k.KeyW || k.ArrowUp),
      back: !!(k.KeyS || k.ArrowDown),
      left: !!(k.KeyA || k.ArrowLeft),
      right: !!(k.KeyD || k.ArrowRight),
      jump: !!(k.Space),
      yaw: this.yaw,
    };
  }

  updateAmbience(dt) {
    const r = this.renderer;
    this.emberClock += dt;
    if (this.emberClock > 0.055) {
      this.emberClock = 0;
      const f = this.world.forge;
      r.glow.spawn(f.x + 0.5 + (Math.random() - 0.5) * 1.2, f.y + 1.2, f.z + 0.5 + (Math.random() - 0.5) * 1.2, {
        vx: (Math.random() - 0.5) * 0.4, vy: 0.9 + Math.random() * 1.4, vz: (Math.random() - 0.5) * 0.4,
        life: 1.5 + Math.random(), size: 0.10 + Math.random() * 0.1,
        r: 1, g: 0.55 + Math.random() * 0.3, b: 0.18, a: 1, grav: -0.5, drag: 0.4,
      });
      if (Math.random() < 0.5) {
        const isle = SKY_ISLETS[(Math.random() * SKY_ISLETS.length) | 0];
        const a = Math.random() * 6.283;
        const rr = 0.4 + Math.random() * 0.55;
        r.glow.spawn(isle.x + Math.cos(a) * isle.rx * rr, isle.y + Math.random() * 2 - 0.5,
          isle.z + Math.sin(a) * isle.rz * rr, {
            vx: 0, vy: 0.1, vz: 0, life: 2.2, size: 0.13, r: 0.5, g: 0.95, b: 1, a: 0.9, grav: -0.15,
          });
      }
    }
    if (this.state === 'play' && Math.random() < dt * 8) {
      const p = this.player.pos;
      r.parts.spawn(p.x + (Math.random() - 0.5) * 14, p.y + (Math.random() - 0.5) * 8, p.z + (Math.random() - 0.5) * 14, {
        vx: (Math.random() - 0.5) * 0.4, vy: 0.08, vz: (Math.random() - 0.5) * 0.4,
        life: 3.4, size: 0.05, r: 1, g: 0.92, b: 0.75, a: 0.5, grav: -0.02, drag: 0.2,
      });
    }
    if (Math.random() < dt * 3) {
      const falls = this.world.emitters.falls;
      if (falls.length) {
        const f = falls[(Math.random() * falls.length) | 0];
        r.parts.spawn(f.x + (Math.random() - 0.5) * 1.6, f.y - Math.random() * 2, f.z + (Math.random() - 0.5) * 1.6, {
          vx: (Math.random() - 0.5) * 0.3, vy: -1.2 - Math.random(), vz: (Math.random() - 0.5) * 0.3,
          life: 3.5, size: 0.16 + Math.random() * 0.12, r: 0.72, g: 0.86, b: 0.95, a: 0.55, grav: 3, drag: 0.1,
        });
      }
    }
  }

  updateCrumble(dt) {
    if (this.shot === 'sky') {
      for (const d of this.debris) d.y += d.vy * dt;
    } else if (this.state === 'play' || this.state === 'forge') {
      this.crumbleClock -= dt;
      if (this.crumbleClock <= 0) {
        this.crumbleClock = 0.2;
        const ev = this.world.updateCrumble(dt * 5, this.player.pos.x, this.player.pos.y, this.player.pos.z);
        for (const e of ev) {
          if (e.kind === 'crack') {
            this.burst(e.x, e.y, e.z, this.world.get(e.x, e.y, e.z) || B.STONE, 2);
          } else if (e.kind === 'fall') {
            this.burst(e.x, e.y, e.z, e.type, 8);
            this.debris.push({ x: e.x + 0.5, y: e.y + 0.5, z: e.z + 0.5, vy: 1.2, spin: 0.8, rot: 0, type: e.type });
            if (this.debris.length > 40) this.debris.shift();
          }
        }
      }
    }
  }

  updateDebris(dt) {
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.y += d.vy * dt;
      d.rot += d.spin * dt;
      if (d.y > WY + 8 || d.y < -8) this.debris.splice(i, 1);
    }
  }

  updateEnemies(dt) {
    const p = this.player.pos;
    for (const e of this.enemies) {
      e.update(dt, this.world, this.player, this.player.g);
      const d = Math.hypot(e.x - p.x, e.y - p.y, e.z - p.z);
      if (d < e.def.r + 0.72) {
        this.damagePlayer(e.dmg, e.kind);
        e.x += (e.x - p.x) * 0.5;
        e.z += (e.z - p.z) * 0.5;
      }
    }
    this.enemies = this.enemies.filter((e) => !e.dead);
  }

  // ------------------------------------------------------------ benchmark --
  startBench() {
    this.state = 'play';
    this.bench = {
      t0: performance.now(), warm: 900, dur: Math.min(15000, Math.max(2000, Number(this.params.get('benchms')) || 10000)),
      frames: 0, worst: 0, start: 0, done: false, dir: 1, mineClock: 0,
    };
    this.benchText = 'benchmark warming up…';
    document.title = 'moopix benchmark…';
    window.__benchReady = false;
  }

  benchDrive(dt) {
    const b = this.bench;
    if (!b || b.done) return;
    const now = performance.now();
    if (!b.start && now - b.t0 > b.warm) b.start = now;
    if (b.start) {
      b.frames++;
      const ms = this.lastFrameMs || 16;
      if (ms > b.worst) b.worst = ms;
      const el = (now - b.start) / 1000;
      this.benchText = `${el.toFixed(1)}s · ${Math.round(b.frames / Math.max(0.05, el))} fps`;
      if (now - b.start >= b.dur) this.finishBench();
    }
    // simulated play: walk, mine, kick up particles
    this.keys.KeyW = true;
    this.yaw += dt * 0.35;
    b.mineClock -= dt;
    if (b.mineClock <= 0) {
      b.mineClock = 0.1;
      const p = this.player.pos;
      for (let i = 0; i < 4; i++) {
        this.renderer.parts.spawn(p.x + (Math.random() - 0.5) * 4, p.y + (Math.random() - 0.5) * 3, p.z + (Math.random() - 0.5) * 4, {
          vx: (Math.random() - 0.5) * 3, vy: Math.random() * 3, vz: (Math.random() - 0.5) * 3,
          life: 1, size: 0.12, r: 0.7, g: 0.6, b: 0.4, a: 1, grav: 3,
        });
      }
      this.burst(Math.floor(p.x), Math.floor(p.y - 1.6), Math.floor(p.z), B.STONE, 3);
    }
    this.holdMine = true;
  }

  finishBench() {
    const b = this.bench;
    if (!b || b.done) return;
    b.done = true;
    const secs = Math.max(0.05, (performance.now() - b.start) / 1000);
    const avg = b.frames / secs;
    this.avgFps = Math.round(avg * 10) / 10;
    this.worstMs = Math.round(b.worst * 10) / 10;
    this.benchText = `avg ${this.avgFps} fps · worst ${this.worstMs} ms`;
    document.title = `moopix bench avg ${this.avgFps} fps · worst ${this.worstMs} ms`;
    window.__bench = {
      avgFps: this.avgFps, worstMs: this.worstMs, frames: b.frames,
      seconds: Math.round(secs * 100) / 100, w: this.viewW, h: this.viewH,
    };
    window.__benchReady = true;
    this.bench = null;
    this.keys.KeyW = false;
    this.holdMine = false;
  }

  // ----------------------------------------------------------------- frame --
  frame = (ts) => {
    requestAnimationFrame(this.frame);
    const raw = Math.min(0.25, Math.max(0, (ts - this.last) / 1000));
    this.lastFrameMs = (ts - this.last);
    this.last = ts;
    this.render();

    let steps = 0;
    this.acc = (this.acc || 0) + raw;
    while (this.acc >= 1 / 60 && steps < 4) {
      this.update(1 / 60);
      this.acc -= 1 / 60;
      steps++;
    }
    if (steps === 4) this.acc = 0;

    if (this.bench && !this.bench.done) {
      const now = performance.now();
      if (!this.bench.start && now - this.bench.t0 > this.bench.warm + 4000) this.finishBench();
    }
    if (this.shot && !this.shotReady) {
      if (performance.now() - this.shotAt > 1400) {
        this.shotReady = true;
        window.__shotReady = true;
      }
    }
  };

  render() {
    const r = this.renderer;
    let cam;
    if (this.state === 'title') {
      const t = this.titleClock || 0;
      // sun-side of the isle, far outside the rim: the title looks across the
      // lit island with the hanging sky islets above and open sky behind
      const a = -0.90 + Math.sin(t * 0.05) * 0.14;
      const f = this.world.forge;
      const eye = [f.x + Math.cos(a) * 50, this.world.plazaY + 9 + Math.sin(t * 0.25) * 1.2, f.z + Math.sin(a) * 50];
      const look = [f.x, this.world.plazaY + 17, f.z];
      const d = norm([look[0] - eye[0], look[1] - eye[1], look[2] - eye[2]]);
      cam = {
        x: eye[0], y: eye[1], z: eye[2],
        yaw: Math.atan2(d[0], -d[2]), pitch: Math.asin(d[1]), fov: 68,
      };
    } else {
      cam = { ...this.eye(), yaw: this.yaw, pitch: this.pitch, fov: this.fov };
    }
    r.setCamera(cam);
    r.rebuildDirty(this.world, 3);
    r.begin();
    r.drawSky(this.time);
    r.drawWorld(this.time);
    this.drawFx(r);
    r.drawParticles();
    this.hud.draw(this);
  }

  drawFx(r) {
    // creatures
    for (const e of this.enemies) {
      const fl = e.flash > 0 ? 1.6 : 1;
      const c = e.def;
      const rr = parseInt(c.color.slice(1, 3), 16) / 255 * fl;
      const gg = parseInt(c.color.slice(3, 5), 16) / 255 * fl;
      const bb = parseInt(c.color.slice(5, 7), 16) / 255 * fl;
      const bob = Math.sin(e.phase) * 0.08;
      r.box(e.x, e.y + bob, e.z, c.r * 2, c.r * 2, c.r * 2, rr, gg, bb, 1);
      if (e.kind === 'bat') {
        const flap = Math.sin(e.phase * 2) * 0.24;
        r.box(e.x - c.r - 0.18, e.y + bob + flap, e.z, 0.34, 0.06, 0.5, rr * 0.8, gg * 0.8, bb * 0.8, 1);
        r.box(e.x + c.r + 0.18, e.y + bob + flap, e.z, 0.34, 0.06, 0.5, rr * 0.8, gg * 0.8, bb * 0.8, 1);
      }
      if (e.kind === 'wisp') {
        r.box(e.x, e.y + bob, e.z, c.r * 2.6, c.r * 2.6, c.r * 2.6, 0.4, 0.9, 1, 0.22);
      }
    }
    // drifting crumble blocks
    for (const d of this.debris) {
      const col = BLOCKS[d.type].color;
      const rr = parseInt(col.slice(1, 3), 16) / 255;
      const gg = parseInt(col.slice(3, 5), 16) / 255;
      const bb = parseInt(col.slice(5, 7), 16) / 255;
      r.box(d.x, d.y, d.z, 0.92, 0.92, 0.92, rr, gg, bb, 1);
    }
    const t = this.target;
    if (t && t.block) {
      const b = t.block;
      const col = BLOCKS[b.type].color;
      const rr = parseInt(col.slice(1, 3), 16) / 255;
      const gg = parseInt(col.slice(3, 5), 16) / 255;
      const bb = parseInt(col.slice(5, 7), 16) / 255;
      if (this.mining.progress > 0.02) {
        r.box(b.x + 0.5, b.y + 0.5, b.z + 0.5, 1.02, 1.02, 1.02, 0.04, 0.03, 0.02, this.mining.progress * 0.65);
        r.box(b.x + 0.5, b.y + 0.5, b.z + 0.5, 1.03, 1.03, 1.03, rr * 0.6, gg * 0.6, bb * 0.6, 0.12);
      }
      r.drawFx();
      r.wireBox(b.x + 0.5, b.y + 0.5, b.z + 0.5, 1.012, 1, 0.94, 0.76, 0.92);
      r.drawLines();
    } else {
      r.drawFx();
    }
  }
}
