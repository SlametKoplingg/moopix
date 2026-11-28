// game.js — run state, input (keyboard, mouse, multi-touch, pinch/wheel zoom),
// mining and building, combat, deaths, the forge screens, the responsive
// viewport and camera, and the hidden wall-clock benchmark. Pixels live in
// render.js.

import {
  TILE, VIEW_W, VIEW_H, WORLD_W, WORLD_H, BLOCKS, B, HOTBAR, REACH,
  START_LIVES, ORE_KEYS, PICKAXES, MOVE_SPEED, World,
} from './world.js';
import { Player, makeEnemy } from './entities.js';
import { RECIPES, craft, emptyInventory, freshGear, starCount } from './forge.js';
import { AudioEngine, initRenderer, renderFrame } from './render.js';

const MIN_ZOOM = 0.85;
const MAX_ZOOM = 2.2;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const overlaps = (ax, ay, aw, ah, bx, by, bw, bh) =>
  ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;

export class Game {
  constructor(canvas, params) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.params = params;
    this.audio = new AudioEngine();
    this.touch = ('ontouchstart' in window)
      || (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);

    this.view = { w: VIEW_W, h: VIEW_H, fit: 1, ox: 0, oy: 0, cssW: VIEW_W, cssH: VIEW_H, px: 1 };
    this.state = 'title';
    this.time = 0;
    this.last = 0;
    this.acc = 0;
    this.mouse = { x: VIEW_W / 2, y: VIEW_H / 2 };
    this.mouseDown = false;
    this.input = { left: false, right: false, jump: false };
    this.touchInput = { left: false, right: false, jump: false };
    this.jumpQueued = false;
    this.keyState = {};
    this.pointers = new Map();
    this.pinch = null;
    this.touchMining = false;
    this.touchPoint = null;
    this.ui = {};
    this.forgeRects = [];

    this.qualityPinned = false;
    this.effectsLow = false;
    this.autoStep = 0;
    this.renderScale = 1;
    this.benchmark = params.get('fps') === '1';
    this.shot = params.get('shot') || null;
    this.quality = this.touch ? 'low' : 'high';
    this.renderScale = this.quality === 'high' ? 1 : 0.85;

    const seedParam = Number(params.get('seed'));
    this.seed = Number.isFinite(seedParam) && seedParam > 0 ? seedParam : 1337;

    this.cam = { x: 0, y: 0, zoom: 1, targetZoom: 1 };
    this.shake = 0;
    this.shakeX = 0;
    this.shakeY = 0;

    this.resize();
    this.bindInput();
    this.resetRun(true);

    if (this.shot) {
      this.applyShot(this.shot);
      requestAnimationFrame(this.frame);
    } else if (this.benchmark) {
      this.startBenchmark();
    } else {
      requestAnimationFrame(this.frame);
    }
    this.last = performance.now();
  }

  // ------------------------------------------------------------ viewport ----
  measureView() {
    const vv = window.visualViewport;
    const cssW = Math.max(240, Math.round(vv ? vv.width : window.innerWidth));
    const cssH = Math.max(240, Math.round(vv ? vv.height : window.innerHeight));
    let safeBottom = 0;
    try {
      const raw = getComputedStyle(document.documentElement).getPropertyValue('--safe-b');
      safeBottom = parseFloat(raw) || 0;
    } catch { safeBottom = 0; }
    const availH = Math.max(200, cssH - safeBottom);
    const aspect = cssW / availH;

    let w = VIEW_W;
    let h = VIEW_H;
    if (aspect >= 1.15) {
      // Fill the landscape screen edge to edge: keep a fixed logical width and
      // let the visible height follow the real aspect (no black bars).
      h = Math.round(clamp(VIEW_W / aspect, 500, 760));
    }
    const fit = Math.min(cssW / w, availH / h);
    const ox = (cssW - w * fit) / 2;
    const oy = (availH - h * fit) / 2;
    return { w, h, fit, ox, oy, cssW, cssH, px: 1 };
  }

  resize() {
    const view = this.measureView();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const px = Math.max(0.5, ratio * this.renderScale);
    view.px = px;
    this.view = view;
    const canvas = this.canvas;
    canvas.style.width = view.cssW + 'px';
    canvas.style.height = view.cssH + 'px';
    canvas.style.left = '0px';
    canvas.style.top = '0px';
    canvas.width = Math.max(1, Math.round(view.cssW * px));
    canvas.height = Math.max(1, Math.round(view.cssH * px));
    this.ctx.setTransform(
      view.fit * px, 0, 0, view.fit * px, view.ox * px, view.oy * px,
    );
    this.clampCameraNow();
  }

  toView(e) {
    const rect = this.canvas.getBoundingClientRect();
    const v = this.view;
    return {
      x: (e.clientX - rect.left - v.ox) / v.fit,
      y: (e.clientY - rect.top - v.oy) / v.fit,
    };
  }

  screenToWorld(vx, vy) {
    const z = this.cam.zoom;
    return {
      x: this.cam.x + (vx - this.view.w / 2) / z,
      y: this.cam.y + (vy - this.view.h / 2) / z,
    };
  }

  // -------------------------------------------------------------- camera ----
  cameraTarget() {
    const p = this.player;
    const z = this.cam.zoom;
    const halfW = this.view.w / (2 * z);
    const halfH = this.view.h / (2 * z);
    const lead = p.facing * 34 * Math.min(1, Math.abs(p.vx) / MOVE_SPEED);
    return {
      x: clamp(p.cx + lead, halfW, WORLD_W * TILE - halfW),
      y: clamp(p.cy - 12, halfH, WORLD_H * TILE - halfH),
    };
  }

  clampCameraNow() {
    if (!this.cam || !this.player || !this.view) return;
    const z = this.cam.zoom;
    const halfW = this.view.w / (2 * z);
    const halfH = this.view.h / (2 * z);
    this.cam.x = clamp(this.cam.x, halfW, Math.max(halfW, WORLD_W * TILE - halfW));
    this.cam.y = clamp(this.cam.y, halfH, Math.max(halfH, WORLD_H * TILE - halfH));
  }

  centerCamera(instant) {
    const target = this.cameraTarget();
    if (instant) {
      this.cam.x = target.x;
      this.cam.y = target.y;
    }
  }

  setZoom(value) {
    this.cam.targetZoom = clamp(value, MIN_ZOOM, MAX_ZOOM);
  }

  zoomBy(factor) {
    this.setZoom(this.cam.targetZoom * factor);
  }

  // ---------------------------------------------------------------- setup ---
  applyScale() {
    this.resize();
  }

  resetRun(initial) {
    this.world = new World(this.seed + (initial ? 0 : 13));
    this.renderer = initRenderer(this.world);
    this.player = new Player(this.world.spawn.x, this.world.spawn.y);
    this.inv = emptyInventory();
    this.gear = freshGear();
    this.lives = START_LIVES;
    this.maxLives = START_LIVES;
    this.heartsCrafted = false;
    this.score = 0;
    this.hotbar = 0;
    this.state = 'title';
    this.enemies = [];
    this.falling = [];
    this.pouch = null;
    this.particles = Array.from({ length: 260 }, () => ({
      x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, color: '#fff', size: 3, grav: 600,
    }));
    this.particleCursor = 0;
    this.popups = Array.from({ length: 24 }, () => ({
      x: 0, y: 0, text: '', life: 0, max: 1, color: '#fff', size: 15,
    }));
    this.popupCursor = 0;
    this.toasts = [];
    this.mining = { x: 0, y: 0, progress: 0, active: false };
    this.zone = 'surface';
    this.nearCrack = false;
    this.shake = 0;
    this.shakeX = 0;
    this.shakeY = 0;
    this.spawnClock = 2;
    this.attackClock = 0;
    this.lavaClock = 0;
    this.emberClock = 0;
    this.fpsSamples = [];
    this.autoStep = 0;
    this.acc = 0;
    this.mouseDown = false;
    this.touchMining = false;
    this.touchPoint = null;
    this.pointers.clear();
    this.pinch = null;
    this.cam.zoom = 1;
    this.cam.targetZoom = 1;
    this.player.gravityDir = 1;
    this.zone = this.world.zoneAt(this.player.cx, this.player.cy);
    this.centerCamera(true);
  }

  startGame() {
    this.audio.unlock();
    this.state = 'play';
    this.audio.startMusic();
    this.toast('Mine ores, then forge at the heart of the isle', '#ffd08a');
    this.centerCamera(true);
  }

  setQuality(q, automatic = false) {
    if (this.touch && q === 'high' && !automatic) {
      this.toast('High graphics is desktop-only — staying Low', '#9beaff');
      return;
    }
    this.quality = q;
    this.renderScale = q === 'high' ? 1 : 0.85;
    this.effectsLow = q === 'low';
    this.resize();
    if (!automatic) this.qualityPinned = true;
  }

  // ---------------------------------------------------------------- input ---
  bindInput() {
    window.addEventListener('keydown', (e) => {
      if (['Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.keyState[e.code] = true;
      this.onKey(e.code);
    });
    window.addEventListener('keyup', (e) => { this.keyState[e.code] = false; });

    this.canvas.addEventListener('mousemove', (e) => {
      const p = this.toView(e);
      this.mouse.x = p.x;
      this.mouse.y = p.y;
    });

    this.canvas.addEventListener('mousedown', (e) => {
      this.audio.unlock();
      const p = this.toView(e);
      this.mouse.x = p.x;
      this.mouse.y = p.y;
      if (this.handlePress(p.x, p.y, e.button)) return;
      if (this.state !== 'play') return;
      const world = this.screenToWorld(p.x, p.y);
      if (e.button === 0) {
        this.mouseDown = true;
        this.tryAttack(world.x, world.y);
      } else if (e.button === 2) {
        this.placeAt(world.x, world.y);
      }
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDown = false;
    });
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.audio.unlock();
      this.zoomBy(Math.exp(-e.deltaY * 0.0016));
    }, { passive: false });

    // Touch and pen: one entry per finger, hit-tested against the drawn pads.
    this.canvas.addEventListener('pointerdown', (e) => this.onPointerDown(e), { passive: false });
    this.canvas.addEventListener('pointermove', (e) => this.onPointerMove(e), { passive: false });
    this.canvas.addEventListener('pointerup', (e) => this.onPointerUp(e));
    this.canvas.addEventListener('pointercancel', (e) => this.onPointerUp(e));
    window.addEventListener('pointerup', (e) => this.onPointerUp(e));

    const relayout = () => this.resize();
    window.addEventListener('resize', relayout);
    window.addEventListener('orientationchange', () => setTimeout(relayout, 120));
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', relayout);
      window.visualViewport.addEventListener('scroll', relayout);
    }
  }

  uiRoleAt(x, y) {
    const ui = this.ui;
    const pad = 10;
    const hit = (rect) => rect
      && x >= rect.x - pad && x <= rect.x + rect.w + pad
      && y >= rect.y - pad && y <= rect.y + rect.h + pad;
    if (hit(ui.left)) return 'left';
    if (hit(ui.right)) return 'right';
    if (hit(ui.jump)) return 'jump';
    if (hit(ui.mode)) return 'mode';
    if (hit(ui.forge) && this.nearForge) return 'forge';
    for (let i = 0; i < HOTBAR.length; i++) {
      if (hit(ui['slot' + i])) return 'slot' + i;
    }
    return null;
  }

  onPointerDown(e) {
    if (e.pointerType === 'mouse') return;
    e.preventDefault();
    this.audio.unlock();
    const p = this.toView(e);
    const pointer = { x: p.x, y: p.y, role: null };
    this.pointers.set(e.pointerId, pointer);

    if (this.pointers.size === 2 && this.state === 'play' && !this.pinch) {
      const held = [...this.pointers.values()];
      // Two fingers on the world (not on a pad) is always a pinch, even if the
      // first finger had already begun mining.
      if (held.every((t) => !t.role || t.role === 'world')) {
        const dx = held[0].x - held[1].x;
        const dy = held[0].y - held[1].y;
        const dist = Math.hypot(dx, dy);
        if (dist > 36) {
          this.pinch = { dist, zoom: this.cam.targetZoom };
          this.touchMining = false;
          this.touchPoint = null;
          for (const t of held) t.role = null;
          this.refreshTouchInput();
          return;
        }
      }
    }
    if (this.pinch) return;

    const role = this.uiRoleAt(p.x, p.y);
    if (role) {
      pointer.role = role;
      if (role === 'jump') this.jumpQueued = true;
      if (role === 'mode') {
        this.touchPlace = !this.touchPlace;
        this.toast(this.touchPlace ? 'Tap the world to place blocks' : 'Tap the world to mine');
      }
      if (role.startsWith('slot')) {
        this.hotbar = Number(role.slice(4)) || 0;
        this.toast(`${HOTBAR[this.hotbar].label} selected`, '#ffe0a3');
      }
      if (role === 'forge') this.openForge();
      this.refreshTouchInput();
      return;
    }

    if (this.handlePress(p.x, p.y, 0)) return;
    if (this.state !== 'play') return;

    pointer.role = 'world';
    if (this.touchPlace) {
      const world = this.screenToWorld(p.x, p.y);
      this.placeAt(world.x, world.y);
    } else {
      this.touchMining = true;
      this.touchPoint = { x: p.x, y: p.y };
    }
    this.refreshTouchInput();
  }

  onPointerMove(e) {
    if (e.pointerType === 'mouse') return;
    const pointer = this.pointers.get(e.pointerId);
    if (!pointer) return;
    e.preventDefault();
    const p = this.toView(e);
    pointer.x = p.x;
    pointer.y = p.y;
    if (this.pinch) {
      const held = [...this.pointers.values()];
      if (held.length >= 2) {
        const dx = held[0].x - held[1].x;
        const dy = held[0].y - held[1].y;
        const dist = Math.max(24, Math.hypot(dx, dy));
        // Spreading two fingers zooms in, pinching them together zooms out.
        this.setZoom((this.pinch.zoom * dist) / this.pinch.dist);
      }
      return;
    }
    // Sliding a thumb from one arrow to the other switches direction.
    if (pointer.role === 'left' || pointer.role === 'right') {
      const role = this.uiRoleAt(p.x, p.y);
      if (role === 'left' || role === 'right') pointer.role = role;
      this.refreshTouchInput();
    }
    if (pointer.role === 'world' && this.touchMining) {
      this.touchPoint = { x: p.x, y: p.y };
    }
  }

  onPointerUp(e) {
    if (e.pointerType === 'mouse') return;
    const pointer = this.pointers.get(e.pointerId);
    if (!pointer) return;
    if (pointer.role === 'world') {
      this.touchMining = false;
      this.touchPoint = null;
    }
    this.pointers.delete(e.pointerId);
    if (this.pinch && this.pointers.size < 2) this.pinch = null;
    this.refreshTouchInput();
  }

  refreshTouchInput() {
    let left = false;
    let right = false;
    let jump = false;
    for (const pointer of this.pointers.values()) {
      if (pointer.role === 'left') left = true;
      else if (pointer.role === 'right') right = true;
      else if (pointer.role === 'jump') jump = true;
    }
    this.touchInput.left = left;
    this.touchInput.right = right;
    this.touchInput.jump = jump;
  }

  onKey(code) {
    if (code === 'KeyM') {
      this.audio.unlock();
      this.audio.toggleMute();
      this.toast(this.audio.muted ? 'Sound off' : 'Sound on');
      return;
    }
    if (code === 'KeyQ') {
      this.setQuality(this.quality === 'high' ? 'low' : 'high');
      return;
    }
    if (code === 'Equal' || code === 'NumpadAdd') { this.zoomBy(1.12); return; }
    if (code === 'Minus' || code === 'NumpadSubtract') { this.zoomBy(1 / 1.12); return; }
    if (this.state === 'title') {
      if (code === 'Enter' || code === 'Space' || code === 'KeyE') this.startGame();
      return;
    }
    if (this.state === 'over' || this.state === 'won') {
      if (code === 'KeyR') this.restart();
      return;
    }
    if (this.state === 'forge') {
      if (code === 'KeyE' || code === 'Escape') this.closeForge();
      return;
    }
    if (code === 'KeyR') { this.restart(); return; }
    if (code === 'KeyE') { this.openForge(); return; }
    if (code === 'Digit1') this.hotbar = 0;
    if (code === 'Digit2') this.hotbar = 1;
    if (code === 'Digit3') this.hotbar = 2;
    if (code === 'Digit4') this.hotbar = 3;
    if (code === 'Digit5') this.hotbar = 4;
    if (code === 'Space' || code === 'KeyW' || code === 'ArrowUp') this.jumpQueued = true;
    if (code === 'ArrowLeft' || code === 'KeyA') this.input.left = true;
    if (code === 'ArrowRight' || code === 'KeyD') this.input.right = true;
  }

  handlePress(x, y, button) {
    const hit = (rect) => rect
      && x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
    if (this.state === 'title') {
      if (hit(this.ui.start)) { this.startGame(); return true; }
      if (hit(this.ui.low)) { this.setQuality('low'); return true; }
      if (hit(this.ui.high)) { this.setQuality('high'); return true; }
      return false;
    }
    if (this.state === 'over' || this.state === 'won') {
      if (hit(this.ui.restart)) { this.restart(); return true; }
      return false;
    }
    if (this.state === 'forge') {
      for (let i = 0; i < RECIPES.length; i++) {
        if (hit(this.forgeRects[i])) { this.forgeCraft(RECIPES[i]); return true; }
      }
      return true;
    }
    if (!this.touch && hit(this.ui.quality)) {
      this.setQuality(this.quality === 'high' ? 'low' : 'high');
      return true;
    }
    return false;
  }

  restart() {
    this.audio.unlock();
    this.seed += 1;
    this.resetRun(false);
    this.state = 'play';
    this.audio.startMusic();
    this.toast('A new island. Mine, forge, and climb into the sky', '#ffd08a');
  }

  toast(textStr, color) {
    this.toasts.push({ text: textStr, color: color || '#ffd08a', life: 3.2 });
    if (this.toasts.length > 3) this.toasts.shift();
  }

  // -------------------------------------------------------------- helpers ---
  get nearForge() {
    const f = this.world.forge;
    return Math.hypot(this.player.cx - (f.x * TILE + TILE / 2), this.player.cy - (f.y * TILE - 20)) < 150;
  }

  inReach(wx, wy) {
    return Math.hypot(wx - this.player.cx, wy - this.player.cy) <= REACH * TILE + 12;
  }

  spawnParticle(x, y, color, opts = {}) {
    const p = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % this.particles.length;
    p.x = x;
    p.y = y;
    p.vx = opts.vx ?? (Math.random() - 0.5) * 140;
    p.vy = opts.vy ?? (Math.random() - 0.5) * 140;
    p.life = p.max = opts.life ?? 0.5;
    p.color = color;
    p.size = opts.size ?? 3;
    p.grav = opts.grav ?? 600;
  }

  burst(tx, ty, type, n) {
    const info = BLOCKS[type];
    const cols = info && info.colors ? info.colors : ['#ffffff', '#ffffff'];
    const count = this.effectsLow ? Math.ceil(n * 0.4) : n;
    for (let i = 0; i < count; i++) {
      this.spawnParticle(tx * TILE + 10, ty * TILE + 10, cols[1 + (i % 2)], {
        size: 2 + (i % 3),
        life: 0.35 + Math.random() * 0.3,
      });
    }
  }

  popup(x, y, textStr, color, size = 15) {
    const p = this.popups[this.popupCursor];
    this.popupCursor = (this.popupCursor + 1) % this.popups.length;
    p.x = x;
    p.y = y;
    p.text = textStr;
    p.color = color;
    p.size = size;
    p.life = p.max = 0.9;
  }

  // ----------------------------------------------------------- mining etc. --
  tryAttack(wx, wy) {
    if (this.gear.sword <= 0 || this.attackClock > 0) return false;
    let best = null;
    let bestDist = 46;
    for (const enemy of this.enemies) {
      const d = Math.hypot(enemy.cx - wx, enemy.cy - wy);
      if (d < bestDist && this.inReach(enemy.cx, enemy.cy)) {
        bestDist = d;
        best = enemy;
      }
    }
    if (!best) return false;
    this.attackClock = 0.32;
    this.player.swing = 0.35;
    this.audio.swing();
    const dmg = [1, 2, 2, 4][this.gear.sword];
    const dead = best.hurt(dmg, [(best.cx < this.player.cx ? -1 : 1) * 220, -140]);
    this.popup(best.cx, best.cy - 20, `-${dmg}`, '#ffe08a', 17);
    if (dead) {
      this.enemies = this.enemies.filter((e) => e !== best);
      this.score += best.kind === 'wisp' ? 80 : best.kind === 'bat' ? 45 : 25;
      this.audio.coin();
      for (let i = 0; i < 8; i++) {
        this.spawnParticle(best.cx, best.cy, i % 2 ? '#ffe08a' : BLOCKS[B.STONE].colors[1], { life: 0.6, grav: 200 });
      }
    }
    return true;
  }

  updateMining(dt) {
    if (this.state !== 'play') { this.mining.progress = 0; return; }
    if (this.shot === 'play') {
      const tx = this.player.tx + 2;
      const ty = this.player.ty + 1;
      this.mining.x = tx;
      this.mining.y = ty;
      this.mining.progress = 0.55 + Math.sin(this.time * 3) * 0.1;
      this.mining.active = true;
      if (this.world.isSolid(tx, ty) && Math.random() < dt * 12) {
        this.burst(tx, ty, this.world.get(tx, ty), 2);
      }
      return;
    }

    let wx = 0;
    let wy = 0;
    let held = false;
    if (this.touchMining && this.touchPoint) {
      const w = this.screenToWorld(this.touchPoint.x, this.touchPoint.y);
      wx = w.x;
      wy = w.y;
      held = true;
    } else {
      const w = this.screenToWorld(this.mouse.x, this.mouse.y);
      wx = w.x;
      wy = w.y;
      held = this.mouseDown;
    }
    const tx = Math.floor(wx / TILE);
    const ty = Math.floor(wy / TILE);
    const same = this.mining.x === tx && this.mining.y === ty;
    if (!held) {
      this.mining.progress = 0;
      this.mining.active = false;
      return;
    }
    if (!same) {
      this.mining.x = tx;
      this.mining.y = ty;
      this.mining.progress = 0;
    }
    this.mining.active = true;
    if (!this.inReach(tx * TILE + 10, ty * TILE + 10)) { this.mining.progress = 0; return; }
    const type = this.world.get(tx, ty);
    if (type === B.AIR || type === B.LAVA) { this.mining.progress = 0; return; }
    const info = BLOCKS[type];
    if (info.tier > PICKAXES[this.gear.pick].tier) {
      if (Math.random() < dt * 1.5) {
        this.toast(`Needs a better pickaxe — ${PICKAXES[Math.min(4, this.gear.pick + 1)].name}`, '#ff9a8a');
      }
      this.mining.progress = 0;
      return;
    }
    this.player.mineAnim = 0.2;
    this.mining.progress += (dt * PICKAXES[this.gear.pick].speed) / info.hard;
    if (Math.random() < dt * 9) this.burst(tx, ty, type, 1);
    if (this.mining.progress >= 1) {
      this.mining.progress = 0;
      this.breakBlock(tx, ty);
      this.burst(tx, ty, type, 12);
      this.audio.mine(info.hard);
    }
  }

  breakBlock(tx, ty) {
    const type = this.world.get(tx, ty);
    if (type === B.AIR) return;
    const info = BLOCKS[type];
    this.world.set(tx, ty, B.AIR);
    if (type === B.ANCHOR) this.world.removeAnchor(tx, ty);
    if (info.drop) {
      if (info.drop === 'dirt' || info.drop === 'stone') {
        this.inv[info.drop]++;
      } else {
        this.inv[info.drop]++;
        this.score += info.score;
        if (info.drop === 'crystal') this.audio.chime();
        else this.audio.coin();
        this.popup(tx * TILE + 10, ty * TILE, `+1 ${info.name.split(' ')[0]}`, '#ffe0a3', 12);
      }
    }
    this.world.rimDirty = true;
  }

  placeAt(wx, wy) {
    if (this.state !== 'play') return;
    const tx = Math.floor(wx / TILE);
    const ty = Math.floor(wy / TILE);
    if (!this.inReach(tx * TILE + 10, ty * TILE + 10)) return;
    if (this.world.get(tx, ty) !== B.AIR) return;
    const slot = HOTBAR[this.hotbar];
    if ((this.inv[slot.inv] || 0) <= 0) {
      this.toast(`No ${slot.label} left — forge some at the forge`, '#ff9a8a');
      return;
    }
    if (overlaps(tx * TILE, ty * TILE, TILE, TILE, this.player.x, this.player.y, this.player.w, this.player.h)) return;
    const f = this.world.forge;
    if (overlaps(tx * TILE, ty * TILE, TILE, TILE, f.x * TILE - 32, f.y * TILE - 110, 64, 110)) return;
    const supported = this.world.isSolid(tx - 1, ty) || this.world.isSolid(tx + 1, ty)
      || this.world.isSolid(tx, ty - 1) || this.world.isSolid(tx, ty + 1);
    if (!supported && slot.block !== B.PLANK) {
      this.toast('Needs a neighbouring block (planks can float)', '#ffb38a');
      return;
    }
    this.world.set(tx, ty, slot.block);
    this.inv[slot.inv]--;
    this.world.rimDirty = true;
    this.audio.place();
    this.burst(tx, ty, slot.block, 4);
    if (slot.block === B.ANCHOR) {
      const healed = this.world.addAnchor(tx, ty);
      this.audio.forge();
      this.popup(tx * TILE + 10, ty * TILE - 6, 'RIM SEALED', '#9beaff', 13);
      if (healed > 0) this.toast(`Anchor placed — ${healed} crack${healed > 1 ? 's' : ''} healed`, '#9beaff');
      else this.toast('Anchor placed — the rim near it is frozen', '#9beaff');
    }
  }

  // ---------------------------------------------------------------- forge ---
  openForge() {
    if (this.state !== 'play') return;
    if (!this.nearForge) {
      this.toast("Walk up to the Forge at the island's heart (press E)", '#ffb38a');
      return;
    }
    this.state = 'forge';
    this.mouseDown = false;
    this.audio.forge();
  }

  closeForge() {
    if (this.state === 'forge') this.state = 'play';
  }

  forgeCraft(recipe) {
    const res = craft(recipe, this);
    if (!res.ok) { this.toast(res.msg, '#ff9a8a'); return; }
    this.audio.forge();
    this.toast(res.msg, '#ffe08a');
    if (res.allStars) {
      this.state = 'won';
      this.audio.win();
    }
  }

  // -------------------------------------------------------------- enemies ---
  spawnEnemy() {
    const p = this.player;
    const kind = this.zone === 'sky' ? 'wisp' : this.zone === 'caves' ? 'bat' : 'mite';
    const x = p.cx + (Math.random() < 0.5 ? -1 : 1) * (260 + Math.random() * 260);
    let y = p.cy + (kind === 'mite' ? 0 : (Math.random() - 0.5) * 260);
    if (kind === 'mite') {
      const tx = clamp(Math.floor(x / TILE), 0, WORLD_W - 1);
      if (this.world.surface[tx] >= 0) y = this.world.surface[tx] * TILE - 20;
    }
    if (this.world.isSolid(Math.floor(x / TILE), Math.floor(y / TILE))) y -= 60;
    this.enemies.push(makeEnemy(kind, x, y));
    if (this.enemies.length > 5) this.enemies.shift();
  }

  damagePlayer(n, source) {
    if (this.player.invuln > 0 || this.state !== 'play') return;
    let dmg = n;
    if (this.gear.armor > 0) dmg = Math.max(1, dmg - 1);
    this.lives -= dmg;
    this.player.invuln = 1.2;
    this.shake = 0.35;
    this.audio.hurt();
    this.popup(this.player.cx, this.player.cy - 30, `-${dmg} ♥`, '#ff8a7a', 18);
    // Damage must never disturb the controls: no pointer/UI state is touched here.
    if (this.lives <= 0) {
      this.lives = 0;
      this.dropPouch();
      this.gameOver();
    }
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
    this.pouch = {
      x: Math.floor(this.player.cx / TILE),
      y: Math.floor(this.player.cy / TILE),
      ores,
    };
    this.toast('Your ores fell here — walk back to collect the pouch', '#ffb38a');
  }

  loseLife(reason) {
    if (this.state !== 'play') return;
    this.lives -= 1;
    this.dropPouch();
    this.audio.hurt();
    this.shake = 0.6;
    if (this.lives <= 0) {
      this.lives = 0;
      this.gameOver();
      return;
    }
    this.respawn(reason);
  }

  respawn(reason) {
    const p = this.player;
    p.x = this.world.spawn.x;
    p.y = this.world.spawn.y;
    p.vx = 0;
    p.vy = 0;
    p.invuln = 2.2;
    p.gravityDir = 1;
    p.dead = false;
    this.zone = 'surface';
    this.centerCamera(true);
    this.mining.progress = 0;
    this.touchMining = false;
    this.touchPoint = null;
    this.toast(reason === 'lava' ? 'The lava spat you back to the Forge' : 'The void took a heart — back at the Forge', '#ffb38a');
  }

  gameOver() {
    this.state = 'over';
    this.audio.lose();
    this.player.dead = true;
    this.mouseDown = false;
  }

  // --------------------------------------------------------------- update ---
  frame = (ts) => {
    requestAnimationFrame(this.frame);
    try {
      if (this.benchmark && this.bench) return;
      const raw = Math.min(0.25, Math.max(0, (ts - this.last) / 1000));
      this.last = ts;
      this.time += raw;
      if (raw > 0) {
        this.fpsSamples.push(raw);
        if (this.fpsSamples.length > 120) this.fpsSamples.shift();
      }
      this.autoQuality();
      this.refreshTouchInput();

      const running = this.state === 'play' || this.state === 'forge'
        || this.state === 'over' || this.state === 'won';
      if (running) {
        this.acc += raw;
        let steps = 0;
        while (this.acc >= 1 / 60 && steps < 5) {
          this.update(1 / 60);
          this.acc -= 1 / 60;
          steps++;
        }
        if (steps === 5) this.acc = 0;
      } else {
        this.updateIdle(raw);
      }
      this.render();
    } catch (err) {
      // A thrown frame must never kill the loop or the touch controls.
      console.error('moopix frame error', err);
      this.frameErrors = (this.frameErrors || 0) + 1;
    }
  };

  autoQuality() {
    if (this.qualityPinned || this.benchmark || this.fpsSamples.length < 120) return;
    let sum = 0;
    for (const s of this.fpsSamples) sum += s;
    const fps = this.fpsSamples.length / sum;
    if (fps >= 50 || this.autoStep >= 3) return;
    this.autoStep++;
    this.fpsSamples.length = 0;
    if (this.autoStep === 1) {
      this.effectsLow = true;
      this.toast('Auto quality: fewer particles', '#9beaff');
    } else if (this.autoStep === 2) {
      this.setQuality('low', true);
      this.toast('Auto quality: Low graphics', '#9beaff');
    } else {
      this.renderScale = Math.max(0.55, this.renderScale * 0.85);
      this.resize();
      this.toast('Auto quality: lower resolution', '#9beaff');
    }
  }

  followCamera(dt) {
    const target = this.cameraTarget();
    const k = Math.min(1, dt * 7);
    this.cam.x += (target.x - this.cam.x) * k;
    this.cam.y += (target.y - this.cam.y) * k;
    this.cam.zoom += (this.cam.targetZoom - this.cam.zoom) * Math.min(1, dt * 12);
    this.clampCameraNow();
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt);
      const amp = this.shake * 26;
      this.shakeX = (Math.random() - 0.5) * amp;
      this.shakeY = (Math.random() - 0.5) * amp;
    } else {
      this.shakeX = 0;
      this.shakeY = 0;
    }
  }

  updateIdle(dt) {
    this.updateParticles(dt);
    this.updatePopups(dt);
    for (let i = this.toasts.length - 1; i >= 0; i--) {
      this.toasts[i].life -= dt;
      if (this.toasts[i].life <= 0) this.toasts.splice(i, 1);
    }
    this.emberClock += dt;
    if (this.emberClock > 0.25) {
      this.emberClock = 0;
      const f = this.world.forge;
      this.spawnParticle(
        f.x * TILE + 10 + (Math.random() - 0.5) * 18,
        f.y * TILE - 30,
        '#ffb066',
        { vy: -40, vx: (Math.random() - 0.5) * 20, life: 1.4, size: 2, grav: -30 },
      );
    }
    if (this.state !== 'title') {
      this.followCamera(dt);
    } else {
      this.cam.zoom += (this.cam.targetZoom - this.cam.zoom) * Math.min(1, dt * 12);
    }
  }

  update(dt) {
    this.input.left = this.keyState['KeyA'] || this.keyState['ArrowLeft'] || this.touchInput.left;
    this.input.right = this.keyState['KeyD'] || this.keyState['ArrowRight'] || this.touchInput.right;
    this.input.jump = this.jumpQueued || this.touchInput.jump;
    this.jumpQueued = false;
    this.attackClock = Math.max(0, this.attackClock - dt);
    this.lavaClock = Math.max(0, this.lavaClock - dt);
    this.updateParticles(dt);
    this.updatePopups(dt);
    for (let i = this.toasts.length - 1; i >= 0; i--) {
      this.toasts[i].life -= dt;
      if (this.toasts[i].life <= 0) this.toasts.splice(i, 1);
    }

    if (this.state === 'forge') { this.updateForgeAmbience(dt); return; }
    if (this.state !== 'play') return;

    const p = this.player;
    if (this.benchmark) this.benchStep(dt);
    this.zone = this.world.zoneAt(p.cx, p.cy);
    const shouldFlip = this.zone === 'sky';
    if (shouldFlip && p.gravityDir !== -1) {
      p.gravityDir = -1;
      p.vy = Math.min(p.vy, -120);
      this.toast('GRAVITY FLIPPED — you fall up, walk the islet undersides', '#9beaff');
      this.audio.chime();
    } else if (!shouldFlip && p.gravityDir === -1) {
      p.gravityDir = 1;
      this.toast('Gravity settles back down', '#cfe3d8');
    }
    p.flipped = p.gravityDir === -1;

    p.update(dt, this.world, this.input, !p.dead);
    this.updateMining(dt);
    this.updateEnemies(dt);
    this.updateCrumble(dt);
    this.updateFalling(dt);
    this.updatePouch();
    this.updateLava();
    if (p.dead) {
      p.dead = false;
      this.loseLife('void');
      return;
    }

    if (p.y > WORLD_H * TILE - 50 || p.y < -900 || p.x < -100 || p.x > WORLD_W * TILE + 100) {
      this.loseLife('void');
      return;
    }
    this.nearCrack = this.world.nearestCrack(p.cx, p.cy) < 260;
    this.followCamera(dt);

    if (this.shot) return;
    this.spawnClock -= dt;
    if (this.spawnClock <= 0) {
      this.spawnClock = 3.5 + Math.random() * 3;
      if (this.enemies.length < 4 && this.time > 3) this.spawnEnemy();
    }
  }

  updateForgeAmbience(dt) {
    this.emberClock += dt;
    const f = this.world.forge;
    if (this.emberClock > 0.2) {
      this.emberClock = 0;
      this.spawnParticle(f.x * TILE + 10, f.y * TILE - 30, '#ffb066', { vy: -50, life: 1.4, size: 2, grav: 0 });
    }
    this.followCamera(dt);
  }

  updateEnemies(dt) {
    const p = this.player;
    for (const enemy of this.enemies) {
      enemy.update(dt, this.world, p);
      if (enemy.dead) continue;
      if (Math.hypot(enemy.cx - p.cx, enemy.cy - p.cy) < 26) {
        this.damagePlayer(enemy.dmg, enemy.kind);
        if (this.state !== 'play') break;
      }
    }
    this.enemies = this.enemies.filter((e) => !e.dead);
  }

  updateCrumble(dt) {
    if (this.shot) return;
    const events = this.world.updateCrumble(dt, this.player.cx, this.player.cy);
    for (const ev of events) {
      if (ev.kind === 'fall') {
        const dir = ev.sky ? -1 : 1;
        this.falling.push({
          x: ev.x, y: ev.y, off: 0,
          vy: dir * (30 + Math.random() * 40),
          rot: 0, spin: (Math.random() - 0.5) * 2, type: ev.type,
        });
        this.burst(ev.x, ev.y, ev.type, 6);
        this.audio.mine(2);
      } else if (Math.hypot(ev.x * TILE - this.player.cx, ev.y * TILE - this.player.cy) < 200) {
        this.burst(ev.x, ev.y, B.STONE, 2);
      }
    }
  }

  updateFalling(dt) {
    for (let i = this.falling.length - 1; i >= 0; i--) {
      const f = this.falling[i];
      f.off += f.vy * dt * 3;
      f.rot += f.spin * dt;
      if (Math.abs(f.off) > 900) this.falling.splice(i, 1);
    }
  }

  updatePouch() {
    if (!this.pouch) return;
    const pouch = this.pouch;
    if (Math.hypot(pouch.x * TILE + 10 - this.player.cx, pouch.y * TILE + 10 - this.player.cy) < 42) {
      let total = 0;
      for (const key of ORE_KEYS) {
        this.inv[key] += pouch.ores[key] || 0;
        total += pouch.ores[key] || 0;
      }
      this.pouch = null;
      this.score += 10;
      this.audio.chime();
      this.toast(`Pouch recovered — ${total} ores`, '#9beaff');
    }
  }

  updateLava() {
    const p = this.player;
    const x0 = Math.floor(p.x / TILE);
    const x1 = Math.floor((p.x + p.w - 1) / TILE);
    const y0 = Math.floor((p.y + p.h * 0.4) / TILE);
    const y1 = Math.floor((p.y + p.h - 1) / TILE);
    let inLava = false;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (this.world.isLava(x, y)) inLava = true;
      }
    }
    if (inLava && this.lavaClock <= 0) {
      this.lavaClock = 1;
      p.vy = -300 * p.gravityDir;
      this.damagePlayer(1, 'lava');
      this.toast('Lava! Climb out of the deep', '#ff8a5a');
    }
  }

  updateParticles(dt) {
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      p.vy += p.grav * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
  }

  updatePopups(dt) {
    for (let i = 0; i < this.popups.length; i++) {
      const p = this.popups[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      p.y -= 26 * dt;
    }
  }

  // ------------------------------------------------------------ benchmark ---
  startBenchmark() {
    this.state = 'play';
    this.quality = 'low';
    this.renderScale = this.touch ? 0.8 : 0.9;
    this.qualityPinned = true;
    this.resize();
    this.benchmark = true;
    const measureMs = Math.min(12000, Math.max(1500, Number(this.params.get('benchms')) || 5000));
    this.bench = {
      t0: performance.now(),
      warmMs: 1000,
      measureMs,
      phase: 'warm',
      frames: 0,
      worst: 0,
      measureStartAt: 0,
      done: false,
    };
    this.benchText = 'warming up…';
    document.title = 'moopix benchmark…';
    window.__benchReady = false;
    // Hard stop: the title is written even if rAF and timers stall entirely.
    this.benchDeadline = setTimeout(() => this.finishBench(), 1000 + measureMs + 2500);
    this.benchDrive();
    return true;
  }

  scheduleBenchFrame() {
    let spent = false;
    const guard = setTimeout(() => {
      if (spent) return;
      spent = true;
      this.benchGuard = 0;
      this.benchDrive();
    }, 16);
    this.benchGuard = guard;
    requestAnimationFrame(() => {
      if (spent) return;
      spent = true;
      clearTimeout(guard);
      this.benchGuard = 0;
      this.benchDrive();
    });
  }

  benchDrive() {
    const bench = this.bench;
    if (!bench || bench.done) return;
    const startedAt = performance.now();
    const now = startedAt - bench.t0;
    try {
      this.time += 1 / 60;
      this.update(1 / 60);
      this.render();
    } catch (err) {
      console.error('moopix benchmark frame error', err);
    }
    const cost = performance.now() - startedAt;
    const since = performance.now() - bench.t0;

    if (since >= bench.warmMs) {
      if (bench.phase === 'warm') {
        bench.phase = 'measure';
        bench.measureStartAt = performance.now();
        bench.frames = 0;
        bench.worst = 0;
      }
      bench.frames++;
      if (cost > bench.worst) bench.worst = cost;
      const elapsed = (since - bench.measureStartAt) / 1000;
      bench.elapsed = Math.max(0, elapsed);
      const fps = bench.frames / Math.max(0.05, bench.elapsed);
      this.benchText = `${bench.elapsed.toFixed(1)}s · ${Math.round(fps)} fps`;
      if (since - bench.measureStartAt >= bench.measureMs) {
        this.finishBench();
        return;
      }
    }
    if (bench.done) return;
    this.scheduleBenchFrame();
  }

  finishBench() {
    const bench = this.bench;
    if (!bench || bench.done) return;
    bench.done = true;
    clearTimeout(this.benchDeadline);
    clearTimeout(this.benchGuard);
    const end = performance.now();
    const elapsed = bench.measureStartAt
      ? (end - bench.measureStartAt) / 1000
      : (end - bench.t0 - bench.warmMs) / 1000;
    const seconds = Math.max(0.05, elapsed);
    const avg = bench.frames / seconds;
    this.avgFps = Math.round(avg * 10) / 10;
    this.worstMs = Math.round(bench.worst * 10) / 10;
    this.benchText = `avg ${this.avgFps} fps · worst ${this.worstMs} ms`;
    document.title = `moopix bench avg ${this.avgFps} fps · worst ${this.worstMs} ms`;
    window.__bench = {
      avgFps: this.avgFps,
      worstMs: this.worstMs,
      frames: bench.frames,
      seconds: Math.round(seconds * 100) / 100,
      quality: this.quality,
      touch: this.touch,
      view: { w: this.view.w, h: this.view.h, cssW: this.view.cssW, cssH: this.view.cssH },
    };
    window.__benchReady = true;
    this.bench = null;
    this.benchmark = false;
    this.last = performance.now();
    requestAnimationFrame(this.frame);
  }

  benchStep(dt) {
    if (!this.benchmark || this.state !== 'play') return;
    this.input.right = this.benchDir > 0;
    this.input.left = this.benchDir < 0;
    this.input.jump = Math.random() < dt * 0.8;
    if (this.player.x > 150 * TILE) this.benchDir = -1;
    if (this.player.x < 90 * TILE) this.benchDir = 1;
    this.benchMineClock -= dt;
    if (this.benchMineClock <= 0) {
      this.benchMineClock = 0.12;
      const tx = this.player.tx + (this.benchDir > 0 ? 2 : -2);
      const ty = this.player.ty + 2;
      this.mining.x = tx;
      this.mining.y = ty;
      this.mining.progress = 0.9;
      this.burst(tx, ty + 1, B.STONE, 4);
      if (Math.random() < 0.2 && this.enemies.length < 3) this.spawnEnemy();
    }
    if (this.player.y > 150 * TILE) {
      this.player.x = 120 * TILE;
      this.player.y = 70 * TILE;
      this.player.vy = 0;
    }
  }

  // ---------------------------------------------------------------- shots ---
  applyShot(name) {
    this.audio.ctx = null;
    this.state = 'play';
    this.quality = 'high';
    this.renderScale = 1;
    this.resize();
    const w = this.world;
    this.score = 1240;
    this.inv = { ...emptyInventory(), copper: 18, iron: 9, gold: 4, sunstone: 1, crystal: 3 };
    this.gear = { pick: 2, sword: 1, armor: 1, star: { pick: false, sword: false, armor: false } };
    this.hotbar = 2;
    this.player.x = w.forge.x * TILE + 40;
    this.player.y = w.forge.y * TILE - 40;
    this.centerCamera(true);

    if (name === 'title') {
      this.state = 'title';
      this.cam.x = clamp(w.forge.x * TILE, this.view.w / 2, WORLD_W * TILE - this.view.w / 2);
      this.cam.y = clamp(w.forge.y * TILE - 300, this.view.h / 2, WORLD_H * TILE - this.view.h / 2);
      this.cam.zoom = this.cam.targetZoom = 1;
      return;
    }

    this.startGame();
    this.audio.music = null;
    if (name === 'play') {
      this.player.x = w.forge.x * TILE + 120;
      this.player.y = w.forge.y * TILE - 38;
      this.player.gravityDir = 1;
      this.hotbar = 2;
      this.inv.plank = 12;
      this.cam.zoom = this.cam.targetZoom = 1.2;
      this.centerCamera(true);
      for (let i = 0; i < 4; i++) w.set(this.player.tx + 3, this.player.ty + 4 - i, B.PLANK);
      w.set(this.player.tx - 4, this.player.ty + 5, B.LANTERN);
      const tx = this.player.tx + 4;
      const ty = this.player.ty + 3;
      w.set(tx, ty, B.COPPER);
      this.mining = { x: tx, y: ty, progress: 0.6, active: true };
      this.enemies.push(makeEnemy('mite', (this.player.tx + 8) * TILE, (this.player.ty + 3) * TILE));
      this.score = 980;
      this.toast('Copper vein cracked — forge better gear at the island heart', '#ffd08a');
    } else if (name === 'forge') {
      this.player.x = w.forge.x * TILE - 80;
      this.player.y = w.forge.y * TILE - 38;
      this.inv = { ...emptyInventory(), copper: 14, iron: 11, gold: 6, sunstone: 2, emberite: 1, crystal: 4 };
      this.gear = { pick: 1, sword: 1, armor: 1, star: { pick: false, sword: false, armor: false } };
      this.score = 1640;
      this.state = 'forge';
      this.centerCamera(true);
    } else if (name === 'crumble') {
      this.setupCrumbleShot();
    }
  }

  setupCrumbleShot() {
    const w = this.world;
    const bx0 = 78;
    const by0 = 77;
    const bx1 = 66;
    const by1 = 46;
    const steps = 30;
    for (let i = 0; i <= steps; i++) {
      const x = Math.round(bx0 + ((bx1 - bx0) * i) / steps);
      const y = Math.round(by0 + ((by1 - by0) * i) / steps);
      if (w.get(x, y) === B.AIR) w.set(x, y, B.PLANK);
    }
    const px = 50;
    const u = 48;
    this.player.x = px * TILE - this.player.w / 2;
    this.player.y = (u + 1) * TILE;
    this.player.vx = 0;
    this.player.vy = 0;
    this.player.gravityDir = -1;
    this.player.flipped = true;
    this.player.onGround = true;
    this.zone = 'sky';
    if (w.get(64, 51) !== B.AIR) {
      w.set(64, 51, B.ANCHOR);
      w.addAnchor(64, 51);
    }
    const rim = w.rim
      .filter((tile) => tile.kind === 'sky' && w.isSolid(tile.x, tile.y) && !w.isAnchored(tile.x, tile.y))
      .sort((a, b) => Math.hypot(a.x - 38, a.y - 48) - Math.hypot(b.x - 38, b.y - 48))
      .slice(0, 7);
    for (const tile of rim) {
      w.cracks.set(tile.x + ',' + tile.y, { x: tile.x, y: tile.y, level: 2, kind: 'sky' });
    }
    this.enemies.push(makeEnemy('wisp', 44 * TILE, 44 * TILE));
    this.enemies.push(makeEnemy('wisp', 62 * TILE, 43 * TILE));
    for (let i = 0; i < 7; i++) {
      this.falling.push({
        type: B.STONE, x: 39 + i * 2, y: 52 + (i % 3),
        off: -i * 30, vy: -60 - i * 6, rot: i * 0.4, spin: 0.6,
      });
    }
    this.inv.plank = 9;
    this.inv.anchor = 1;
    this.hotbar = 3;
    this.score = 2340;
    this.lives = 3;
    this.player.invuln = 999;
    this.cam.zoom = this.cam.targetZoom = 1.45;
    this.centerCamera(true);
    this.cam.x = clamp(53 * TILE, this.view.w / (2 * this.cam.zoom), WORLD_W * TILE - this.view.w / (2 * this.cam.zoom));
    this.toast('Gravity flipped — the underside rim is crumbling', '#9beaff');
  }

  render() {
    renderFrame(this);
  }
}
