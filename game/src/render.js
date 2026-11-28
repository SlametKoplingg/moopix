// render.js — audio synthesis plus every pixel of moopix: the texture atlas,
// the chunk painter, the lush island scenery (palms, huts, paths, falls), the
// zoomed world layer, HUD, forge menu, title/end screens and touch controls.

import {
  TILE, VIEW_W, VIEW_H, WORLD_W, WORLD_H, CHUNK, B, BLOCKS,
  ORE_KEYS, ORE_INFO, HOTBAR, PICKAXES,
} from './world.js';
import { RECIPES, costText, starCount, canAfford } from './forge.js';

const FONT = '"Trebuchet MS", "Segoe UI", sans-serif';
const MONO = 'ui-monospace, "Consolas", monospace';

// ------------------------------------------------------------------ audio --
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.music = null;
    this.step = 0;
  }

  unlock() {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.32;
        this.master.connect(this.ctx.destination);
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
    } catch {
      /* audio is optional */
    }
  }

  tone(freq, dur, type = 'square', vol = 0.16, delay = 0, slide = 0) {
    if (!this.ctx || this.muted) return;
    const at = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(40, slide), at + dur);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(vol, at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(at);
    osc.stop(at + dur + 0.05);
  }

  noise(dur = 0.12, vol = 0.2, freq = 900) {
    if (!this.ctx || this.muted) return;
    const at = this.ctx.currentTime;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const band = this.ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = freq;
    band.Q.value = 0.8;
    const gain = this.ctx.createGain();
    gain.gain.value = vol;
    src.connect(band);
    band.connect(gain);
    gain.connect(this.master);
    src.start(at);
  }

  mine(hard = 1) {
    this.noise(0.1, 0.16, 700 / hard);
    this.tone(120 / hard, 0.08, 'triangle', 0.08);
  }
  place() { this.noise(0.05, 0.1, 1600); this.tone(260, 0.06, 'square', 0.05); }
  forge() {
    this.tone(180, 0.4, 'sawtooth', 0.14, 0, 90);
    this.tone(540, 0.3, 'triangle', 0.12, 0.02, 720);
    this.noise(0.25, 0.15, 400);
  }
  chime() { this.tone(880, 0.5, 'sine', 0.12, 0, 1320); this.tone(1320, 0.6, 'sine', 0.08, 0.08, 1760); }
  hurt() { this.tone(220, 0.22, 'sawtooth', 0.18, 0, 80); this.noise(0.2, 0.1, 300); }
  swing() { this.noise(0.08, 0.12, 2400); }
  coin() { this.tone(660, 0.1, 'square', 0.08); this.tone(990, 0.16, 'square', 0.08, 0.07); }
  win() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.5, 'triangle', 0.15, i * 0.14)); }
  lose() { [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.55, 'sawtooth', 0.12, i * 0.18)); }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.32;
  }

  startMusic() {
    if (this.music || !this.ctx) return;
    const notes = [220, 277, 330, 277, 392, 330, 277, 247];
    this.music = setInterval(() => {
      if (this.muted) return;
      const note = notes[this.step % notes.length];
      this.tone(note, 0.9, 'triangle', 0.035);
      if (this.step % 4 === 0) this.tone(note / 2, 1.4, 'sine', 0.045);
      this.step++;
    }, 480);
  }
}

// ------------------------------------------------------------ block atlas --
const ATLAS_COLS = 7;

export function buildAtlas() {
  const variants = 3;
  const rows = Math.ceil((Object.keys(BLOCKS).length * variants) / ATLAS_COLS);
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_COLS * TILE;
  canvas.height = rows * TILE;
  const g = canvas.getContext('2d');
  let cell = 0;
  for (let id = 0; id < 14; id++) {
    const info = BLOCKS[id];
    for (let v = 0; v < variants; v++) {
      const sx = (cell % ATLAS_COLS) * TILE;
      const sy = Math.floor(cell / ATLAS_COLS) * TILE;
      cell++;
      if (!info.colors) continue;
      const [base, light, dark, accent] = info.colors;
      g.fillStyle = base;
      g.fillRect(sx, sy, TILE, TILE);
      let h = (id * 977 + v * 131 + 17) >>> 0;
      const rnd = () => {
        h = (Math.imul(h ^ (h >>> 15), 2246822519) + 0x9E3779B9) >>> 0;
        return (h & 1023) / 1023;
      };
      for (let i = 0; i < 11; i++) {
        g.fillStyle = rnd() < 0.55 ? dark : light;
        const w = 2 + Math.floor(rnd() * 3);
        const hh = 2 + Math.floor(rnd() * 3);
        g.globalAlpha = 0.55 + rnd() * 0.35;
        g.fillRect(sx + Math.floor(rnd() * (TILE - w)), sy + Math.floor(rnd() * (TILE - hh)), w, hh);
      }
      g.globalAlpha = 1;
      if (id === B.GRASS) {
        g.fillStyle = light;
        g.fillRect(sx, sy, TILE, 4);
        g.fillStyle = accent;
        for (let i = 0; i < 5; i++) g.fillRect(sx + 2 + i * 4, sy - 1 - (i % 2), 2, 4);
        g.fillStyle = dark;
        g.fillRect(sx, sy + 5, TILE, 2);
      } else if (id === B.PLANK) {
        g.fillStyle = dark;
        for (let i = 1; i < 4; i++) g.fillRect(sx, sy + i * 5, TILE, 1);
        g.fillStyle = '#5f4329';
        g.fillRect(sx + 2, sy + 2, 1, 2);
        g.fillRect(sx + 15, sy + 7, 1, 2);
        g.fillRect(sx + 8, sy + 12, 1, 2);
        g.fillStyle = accent;
        g.fillRect(sx + 3, sy + 1, 9, 1);
      } else if (id === B.ANCHOR) {
        g.strokeStyle = dark;
        g.lineWidth = 2;
        g.strokeRect(sx + 1, sy + 1, TILE - 2, TILE - 2);
        g.fillStyle = '#79e6ff';
        g.fillRect(sx + 7, sy + 7, 6, 6);
        g.fillStyle = '#c9fbff';
        g.fillRect(sx + 8, sy + 8, 2, 2);
        g.fillStyle = '#263038';
        g.fillRect(sx + 2, sy + 2, 3, 3);
        g.fillRect(sx + 15, sy + 2, 3, 3);
        g.fillRect(sx + 2, sy + 15, 3, 3);
        g.fillRect(sx + 15, sy + 15, 3, 3);
      } else if (id === B.LANTERN) {
        g.fillStyle = dark;
        g.fillRect(sx + 3, sy + 2, 14, 16);
        g.fillStyle = accent;
        g.fillRect(sx + 5, sy + 4, 10, 10);
        g.fillStyle = '#fff8dc';
        g.fillRect(sx + 8, sy + 5, 3, 8);
        g.fillStyle = light;
        g.fillRect(sx + 4, sy, 12, 3);
      } else if (id === B.LAVA) {
        g.fillStyle = '#ff8a33';
        for (let i = 0; i < 5; i++) g.fillRect(sx + 2 + i * 3, sy + 4 + (i % 2) * 5, 4, 2);
        g.fillStyle = accent;
        g.fillRect(sx + 4, sy + 11, 8, 2);
      } else if (id === B.CRYSTAL) {
        g.fillStyle = light;
        g.fillRect(sx + 6, sy + 4, 3, 9);
        g.fillRect(sx + 10, sy + 7, 3, 8);
        g.fillRect(sx + 3, sy + 9, 4, 6);
        g.fillStyle = '#eaffff';
        g.fillRect(sx + 7, sy + 4, 1, 2);
        g.fillRect(sx + 11, sy + 7, 1, 2);
      } else if (info.drop && id !== B.DIRT && id !== B.STONE && id !== B.GRASS) {
        for (let i = 0; i < 4; i++) {
          const x = sx + 3 + Math.floor(rnd() * 12);
          const y = sy + 3 + Math.floor(rnd() * 12);
          g.fillStyle = light;
          g.fillRect(x, y, 3, 3);
          g.fillStyle = accent;
          g.fillRect(x, y, 2, 2);
        }
      }
    }
  }
  return { canvas, cols: ATLAS_COLS, variants };
}

class ChunkPainter {
  constructor(world, atlas) {
    this.world = world;
    this.atlas = atlas;
    this.cache = new Map();
    this.order = [];
    this.max = 56;
  }

  chunk(cx, cy) {
    const key = cx + ',' + cy;
    let chunk = this.cache.get(key);
    const stale = !chunk || this.world.dirty.has(key);
    if (stale) {
      if (!chunk) {
        const canvas = document.createElement('canvas');
        canvas.width = CHUNK * TILE;
        canvas.height = CHUNK * TILE;
        chunk = { canvas, ctx: canvas.getContext('2d') };
        this.cache.set(key, chunk);
        this.order.push(key);
        if (this.order.length > this.max) {
          const old = this.order.shift();
          if (old !== key) this.cache.delete(old);
        }
      }
      this.paint(chunk, cx, cy);
      this.world.dirty.delete(key);
    }
    return chunk.canvas;
  }

  paint(chunk, cx, cy) {
    const g = chunk.ctx;
    const atlas = this.atlas;
    g.clearRect(0, 0, chunk.canvas.width, chunk.canvas.height);
    const baseX = cx * CHUNK;
    const baseY = cy * CHUNK;
    for (let ty = 0; ty < CHUNK; ty++) {
      for (let tx = 0; tx < CHUNK; tx++) {
        const x = baseX + tx;
        const y = baseY + ty;
        if (x < 0 || y < 0 || x >= WORLD_W || y >= WORLD_H) continue;
        const type = this.world.get(x, y);
        if (type === B.AIR) continue;
        const variant = (x * 7 + y * 3) % atlas.variants;
        const cell = type * atlas.variants + variant;
        const sx = (cell % atlas.cols) * TILE;
        const sy = Math.floor(cell / atlas.cols) * TILE;
        const dx = tx * TILE;
        const dy = ty * TILE;
        // Sky-islet grass hangs upside down, so its sprite does too.
        if (type === B.GRASS && y < 70) {
          g.save();
          g.translate(dx + TILE / 2, dy + TILE / 2);
          g.rotate(Math.PI);
          g.drawImage(atlas.canvas, sx, sy, TILE, TILE, -TILE / 2, -TILE / 2, TILE, TILE);
          g.restore();
        } else {
          g.drawImage(atlas.canvas, sx, sy, TILE, TILE, dx, dy, TILE, TILE);
        }
      }
    }
  }

  draw(ctx, left, top, right, bottom) {
    const chunkPx = CHUNK * TILE;
    const cx0 = Math.max(0, Math.floor(left / chunkPx));
    const cy0 = Math.max(0, Math.floor(top / chunkPx));
    const cx1 = Math.min(Math.ceil(WORLD_W / CHUNK) - 1, Math.floor(right / chunkPx));
    const cy1 = Math.min(Math.ceil(WORLD_H / CHUNK) - 1, Math.floor(bottom / chunkPx));
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        ctx.drawImage(this.chunk(cx, cy), cx * chunkPx, cy * chunkPx);
      }
    }
  }
}

export function initRenderer(world) {
  const atlas = buildAtlas();
  return { atlas, painter: new ChunkPainter(world, atlas), quality: 'high' };
}

// --------------------------------------------------------------- helpers --
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function panel(ctx, x, y, w, h, alpha = 0.78) {
  ctx.fillStyle = `rgba(9,16,24,${alpha})`;
  roundRect(ctx, x, y, w, h, 10);
  ctx.fill();
  ctx.strokeStyle = 'rgba(242,192,122,0.35)';
  ctx.lineWidth = 1.5;
  roundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 10);
  ctx.stroke();
}

function heartIcon(ctx, x, y, size, filled) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 16, size / 16);
  ctx.beginPath();
  ctx.moveTo(8, 14.5);
  ctx.bezierCurveTo(-2, 7, 2, 0.5, 8, 4.2);
  ctx.bezierCurveTo(14, 0.5, 18, 7, 8, 14.5);
  ctx.closePath();
  ctx.fillStyle = filled ? '#e85d5d' : 'rgba(255,255,255,0.13)';
  ctx.fill();
  if (filled) {
    ctx.fillStyle = '#ff9a8a';
    ctx.beginPath();
    ctx.ellipse(6, 5.6, 2.4, 1.7, -0.5, 0, 6.3);
    ctx.fill();
  }
  ctx.strokeStyle = filled ? '#ffb3a8' : 'rgba(255,255,255,0.3)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();
}

function gem(ctx, x, y, size, color) {
  ctx.beginPath();
  ctx.moveTo(x, y - size);
  ctx.lineTo(x + size * 0.85, y);
  ctx.lineTo(x, y + size);
  ctx.lineTo(x - size * 0.85, y);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.beginPath();
  ctx.moveTo(x, y - size * 0.8);
  ctx.lineTo(x + size * 0.3, y - size * 0.1);
  ctx.lineTo(x, y + size * 0.1);
  ctx.closePath();
  ctx.fill();
}

function text(ctx, str, x, y, size, color = '#f4e8d2', align = 'left', weight = '600', font = FONT) {
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

function pill(ctx, x, y, w, h, color, label, size = 11) {
  ctx.fillStyle = color;
  roundRect(ctx, x, y, w, h, h / 2);
  ctx.fill();
  text(ctx, label, x + w / 2, y + h / 2 + size * 0.36, size, '#08121b', 'center', '700');
}

// Overlays (title, forge, end) are authored in a 1280x720 frame and fitted.
function overlayFit(game) {
  const vw = game.view.w;
  const vh = game.view.h;
  const s = Math.min(vw / VIEW_W, vh / VIEW_H, 1.15);
  return { s, ox: (vw - VIEW_W * s) / 2, oy: (vh - VIEW_H * s) / 2 };
}

function markOverlay(game, key, rect) {
  const fit = overlayFit(game);
  game.ui[key] = {
    x: fit.ox + rect.x * fit.s,
    y: fit.oy + rect.y * fit.s,
    w: rect.w * fit.s,
    h: rect.h * fit.s,
  };
}

// ---------------------------------------------------------------- scenery --
function drawSky(ctx, game, vw, vh) {
  const cave = game.zone === 'caves';
  let sky;
  if (cave) {
    sky = ctx.createLinearGradient(0, 0, 0, vh);
    sky.addColorStop(0, '#0a1a2c');
    sky.addColorStop(0.55, '#102a3c');
    sky.addColorStop(1, '#060d16');
  } else {
    sky = ctx.createLinearGradient(0, 0, 0, vh);
    sky.addColorStop(0, '#1f6fd0');
    sky.addColorStop(0.38, '#4aa9dd');
    sky.addColorStop(0.68, '#9ce0e4');
    sky.addColorStop(1, '#ffe2a8');
  }
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, vw, vh);

  if (cave) {
    // A few ember glints in the dark.
    ctx.fillStyle = 'rgba(255,150,80,0.12)';
    for (let i = 0; i < 18; i++) {
      const x = (i * 211 + game.time * 3) % vw;
      const y = (i * 97) % vh;
      ctx.fillRect(x, y, 2, 2);
    }
    return;
  }

  // Sun and its halo.
  const sunX = vw * 0.76 - game.cam.x * 0.02;
  const sunY = vh * 0.34 - game.cam.y * 0.03;
  const halo = ctx.createRadialGradient(sunX, sunY, 12, sunX, sunY, 280);
  halo.addColorStop(0, 'rgba(255,250,210,0.9)');
  halo.addColorStop(0.32, 'rgba(255,236,150,0.35)');
  halo.addColorStop(1, 'rgba(255,220,140,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(sunX - 300, sunY - 300, 600, 600);
  ctx.fillStyle = '#fffbe0';
  ctx.beginPath();
  ctx.arc(sunX, sunY, 36, 0, 6.3);
  ctx.fill();

  // Sea band on the horizon with a shimmer line.
  const seaY = vh * 0.78;
  const sea = ctx.createLinearGradient(0, seaY - 30, 0, vh);
  sea.addColorStop(0, 'rgba(96,208,226,0.55)');
  sea.addColorStop(1, 'rgba(20,120,170,0.75)');
  ctx.fillStyle = sea;
  ctx.fillRect(0, seaY, vw, vh - seaY);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  for (let i = 0; i < 20; i++) {
    const x = ((i * 173 + game.time * 12) % (vw + 80)) - 40;
    const y = seaY + 6 + (i % 5) * 9;
    ctx.fillRect(x, y, 26 + (i % 4) * 8, 2);
  }

  // Distant cliffs peeking over the water line.
  ctx.fillStyle = 'rgba(36,84,96,0.35)';
  for (let i = 0; i < 5; i++) {
    const x = ((i * 311) % vw) - game.cam.x * 0.1;
    const w = 120 + i * 30;
    const hh = 50 + (i % 3) * 26;
    ctx.beginPath();
    ctx.moveTo(x, seaY);
    ctx.lineTo(x + w * 0.2, seaY - hh);
    ctx.lineTo(x + w * 0.62, seaY - hh * 0.6);
    ctx.lineTo(x + w, seaY);
    ctx.closePath();
    ctx.fill();
  }

  // Clouds.
  for (let i = 0; i < 6; i++) {
    const drift = (game.time * (5 + i * 2) + i * 337) % (vw + 520);
    const cx = drift - 260 - game.cam.x * 0.06;
    const cy = 54 + i * 46 - game.cam.y * 0.03;
    ctx.fillStyle = `rgba(255,255,255,${0.28 + i * 0.035})`;
    for (let p = 0; p < 4; p++) {
      ctx.beginPath();
      ctx.ellipse(cx + p * 42, cy + Math.sin(p + i) * 7, 52 - p * 5, 15, 0, 0, 6.3);
      ctx.fill();
    }
  }
}

function drawPalm(ctx, x, baseY, height, lean, t) {
  const topX = x + lean;
  const topY = baseY - height;
  ctx.strokeStyle = '#8a6136';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(x, baseY);
  ctx.quadraticCurveTo(x + lean * 0.35, baseY - height * 0.6, topX, topY);
  ctx.stroke();
  ctx.strokeStyle = '#a87a45';
  ctx.lineWidth = 2;
  for (let i = 1; i < 5; i++) {
    const p = i / 5;
    const px = x + (topX - x) * p * 0.9;
    const py = baseY - height * p;
    ctx.beginPath();
    ctx.moveTo(px - 3, py);
    ctx.lineTo(px + 3, py - 2);
    ctx.stroke();
  }
  // Fronds sway gently.
  const sway = Math.sin(t * 1.1 + x) * 0.09;
  for (let i = 0; i < 6; i++) {
    const a = -Math.PI + (i / 5) * Math.PI + sway;
    const fx = topX + Math.cos(a) * 30;
    const fy = topY + Math.sin(a) * 14 - 6;
    ctx.strokeStyle = i % 2 ? '#3f9b47' : '#58bd55';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(topX, topY);
    ctx.quadraticCurveTo((topX + fx) / 2, (topY + fy) / 2 - 8, fx, fy);
    ctx.stroke();
  }
  ctx.fillStyle = '#8b5a2b';
  ctx.beginPath();
  ctx.arc(topX - 3, topY + 3, 3, 0, 6.3);
  ctx.fill();
}

function drawLeafTree(ctx, x, baseY, height) {
  ctx.fillStyle = '#7a5230';
  ctx.fillRect(x - 3, baseY - height * 0.55, 6, height * 0.55);
  const blobs = [
    [0, -height * 0.62, 22, '#2f8f45'],
    [-14, -height * 0.5, 15, '#3fa851'],
    [14, -height * 0.5, 15, '#3fa851'],
    [0, -height * 0.78, 16, '#5cc465'],
  ];
  for (const [dx, dy, r, color] of blobs) {
    ctx.fillStyle = color;
    roundRect(ctx, x + dx - r / 2, baseY + dy - r / 2, r, r, 6);
    ctx.fill();
  }
}

function drawHut(ctx, x, baseY, w, h, roofColor, wallColor) {
  // Bamboo walls with a thatch roof, a door and a window.
  ctx.fillStyle = wallColor;
  ctx.fillRect(x - w / 2, baseY - h, w, h);
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  for (let i = 1; i < 4; i++) ctx.fillRect(x - w / 2 + i * (w / 4), baseY - h, 1, h);
  ctx.fillStyle = '#4a3320';
  ctx.fillRect(x - w * 0.16, baseY - h * 0.55, w * 0.32, h * 0.55);
  ctx.fillStyle = '#ffe9a8';
  ctx.fillRect(x + w * 0.2, baseY - h * 0.68, w * 0.18, h * 0.2);
  ctx.fillStyle = '#3b2a17';
  ctx.fillRect(x + w * 0.24, baseY - h * 0.66, w * 0.1, h * 0.16);
  // Thatch: layered triangles with straw lines.
  ctx.fillStyle = roofColor;
  ctx.beginPath();
  ctx.moveTo(x - w * 0.66, baseY - h);
  ctx.lineTo(x, baseY - h - w * 0.55);
  ctx.lineTo(x + w * 0.66, baseY - h);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(90,58,24,0.5)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 5; i++) {
    const p = i / 5;
    ctx.beginPath();
    ctx.moveTo(x - w * 0.6 + w * 1.2 * p, baseY - h);
    ctx.lineTo(x - w * 0.1 + w * 0.2 * p, baseY - h - w * 0.5);
    ctx.stroke();
  }
  ctx.fillStyle = roofColor;
  ctx.fillRect(x - w * 0.6, baseY - h, w * 1.2, 3);
}

function drawDecor(ctx, game, left, right, top, bottom) {
  if (game.quality !== 'high') return;
  const world = game.world;
  const props = world.props;
  if (!props) return;
  const t = game.time;

  for (const tree of props.trees) {
    const bx = tree.x * TILE + TILE / 2;
    const by = tree.y * TILE + 4;
    if (bx < left - 120 || bx > right + 120 || by < top - 220 || by > bottom + 120) continue;
    if (tree.kind === 'palm') drawPalm(ctx, bx, by, tree.h, tree.lean, t);
    else drawLeafTree(ctx, bx, by, tree.h);
  }

  for (const hut of props.huts) {
    const bx = hut.x * TILE + TILE / 2;
    const by = hut.y * TILE + 4;
    if (bx < left - 200 || bx > right + 200) continue;
    drawHut(ctx, bx, by, hut.w, hut.h, '#c98d4e', '#e2c088');
  }

  // Cobbled path around the village.
  for (const path of props.paths) {
    const px = path.x * TILE;
    const py = path.y * TILE;
    if (px < left - 40 || px > right + 40 || py < top - 40 || py > bottom + 40) continue;
    ctx.fillStyle = 'rgba(197,186,160,0.85)';
    roundRect(ctx, px + 1, py + 1, TILE - 2, 6, 3);
    ctx.fill();
    ctx.fillStyle = 'rgba(150,140,118,0.75)';
    ctx.fillRect(px + 4, py + 3, 5, 2);
  }

  // Waterfalls pouring off the island's rim.
  for (const fall of props.falls) {
    const fx = fall.x * TILE + TILE / 2;
    const fy = fall.y * TILE;
    if (fx < left - 60 || fx > right + 60) continue;
    const grad = ctx.createLinearGradient(0, fy, 0, fy + fall.len);
    grad.addColorStop(0, 'rgba(140,230,255,0.85)');
    grad.addColorStop(1, 'rgba(70,170,220,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(fx - 6, fy, 12, fall.len);
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    for (let i = 0; i < 5; i++) {
      const yy = fy + ((t * 90 + i * 34) % fall.len);
      ctx.fillRect(fx - 5 + (i % 3) * 4, yy, 2, 8);
    }
  }

  // Crystal vines hanging from the upside-down islets.
  for (const vine of props.vines) {
    const vx = vine.x * TILE + TILE / 2;
    const vy = vine.y * TILE;
    if (vx < left - 60 || vx > right + 60) continue;
    ctx.strokeStyle = 'rgba(120,228,255,0.6)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(vx, vy);
    ctx.quadraticCurveTo(vx + Math.sin(t + vx) * 6, vy + vine.len * 0.6, vx, vy + vine.len);
    ctx.stroke();
    ctx.fillStyle = '#a9f4ff';
    ctx.beginPath();
    ctx.arc(vx, vy + vine.len, 3, 0, 6.3);
    ctx.fill();
  }
}

function drawForge(ctx, game) {
  const forge = game.world.forge;
  const x = forge.x * TILE + TILE / 2;
  const y = forge.y * TILE + 4;
  const t = game.time;
  const flicker = 0.75 + Math.sin(t * 7) * 0.12 + Math.sin(t * 13.7) * 0.08;

  // The forge is the village's big hut, open at the front.
  ctx.fillStyle = '#d9b272';
  ctx.fillRect(x - 46, y - 74, 92, 74);
  ctx.fillStyle = 'rgba(90,58,24,0.35)';
  for (let i = 1; i < 5; i++) ctx.fillRect(x - 46 + i * 18, y - 74, 2, 74);
  // Thatch roof, two layers.
  ctx.fillStyle = '#c98d4e';
  ctx.beginPath();
  ctx.moveTo(x - 62, y - 74);
  ctx.lineTo(x, y - 126);
  ctx.lineTo(x + 62, y - 74);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#e0a860';
  ctx.beginPath();
  ctx.moveTo(x - 54, y - 86);
  ctx.lineTo(x, y - 126);
  ctx.lineTo(x + 54, y - 86);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(120,74,30,0.45)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 6; i++) {
    ctx.beginPath();
    ctx.moveTo(x - 58 + i * 20, y - 74);
    ctx.lineTo(x - 8 + i * 3, y - 122);
    ctx.stroke();
  }

  // Furnace mouth and its glow.
  ctx.fillStyle = '#241a12';
  ctx.fillRect(x - 26, y - 46, 52, 40);
  const mouth = ctx.createRadialGradient(x, y - 26, 2, x, y - 26, 34);
  mouth.addColorStop(0, `rgba(255,226,150,${0.95 * flicker})`);
  mouth.addColorStop(0.5, `rgba(255,126,48,${0.7 * flicker})`);
  mouth.addColorStop(1, 'rgba(160,40,20,0)');
  ctx.fillStyle = mouth;
  ctx.fillRect(x - 48, y - 62, 96, 60);
  ctx.fillStyle = '#ffcf7a';
  ctx.fillRect(x - 14, y - 28, 28, 18);
  ctx.fillStyle = '#ff8a3a';
  ctx.fillRect(x - 9, y - 24, 18, 10);

  // Anvil in front.
  ctx.fillStyle = '#3a4450';
  ctx.fillRect(x + 34, y - 18, 26, 10);
  ctx.fillRect(x + 42, y - 8, 10, 8);
  ctx.fillStyle = '#55636f';
  ctx.fillRect(x + 34, y - 20, 26, 4);

  // Sign over the door.
  ctx.fillStyle = '#201a14';
  roundRect(ctx, x - 38, y - 72, 76, 22, 4);
  ctx.fill();
  ctx.strokeStyle = '#ffcf7a';
  ctx.lineWidth = 1.5;
  roundRect(ctx, x - 38, y - 72, 76, 22, 4);
  ctx.stroke();
  text(ctx, 'FORGE', x, y - 56, 14, '#ffd08a', 'center', '800', MONO);

  // Embers rising.
  for (let i = 0; i < 6; i++) {
    const p = (t * 0.35 + i * 0.16) % 1;
    ctx.fillStyle = `rgba(255,${150 + i * 15},70,${(1 - p) * 0.85})`;
    ctx.fillRect(x - 6 + Math.sin(t * 2 + i) * 12, y - 118 - p * 40, 3, 3);
  }
}

function drawPlayer(ctx, game) {
  const p = game.player;
  if (p.invuln > 0 && Math.floor(game.time * 18) % 2 === 0) return;
  const mining = game.mining.progress > 0;
  ctx.save();
  ctx.translate(p.cx, p.cy);
  ctx.scale(p.facing, p.gravityDir);
  const sway = Math.sin(p.walk) * 4;
  ctx.fillStyle = '#1f3f4e';
  ctx.fillRect(-6, 6, 5, 14 + sway * 0.4);
  ctx.fillRect(2, 6, 5, 14 - sway * 0.4);
  ctx.fillStyle = '#0f1a20';
  ctx.fillRect(-7, 18 + sway * 0.4, 7, 4);
  ctx.fillRect(1, 18 - sway * 0.4, 7, 4);
  ctx.fillStyle = '#2e8f83';
  ctx.fillRect(-8, -8, 17, 18);
  ctx.fillStyle = '#3fb3a4';
  ctx.fillRect(-8, -8, 17, 5);
  ctx.fillStyle = '#1f6058';
  ctx.fillRect(-3, -2, 7, 10);
  ctx.save();
  ctx.translate(7, -2);
  if (p.swing > 0) ctx.rotate(-0.9 + Math.sin(game.time * 30) * 0.5);
  else if (mining) ctx.rotate(Math.sin(game.time * 18) * 0.6);
  ctx.fillStyle = '#e8b48a';
  ctx.fillRect(0, 0, 4, 11);
  ctx.strokeStyle = '#b98a5c';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(2, 9);
  ctx.lineTo(12, -8);
  ctx.stroke();
  ctx.strokeStyle = '#cfd8e2';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(8, -12);
  ctx.quadraticCurveTo(16, -10, 17, -3);
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = '#e8b48a';
  ctx.fillRect(-6, -20, 12, 12);
  ctx.fillStyle = '#dba17a';
  ctx.fillRect(-6, -10, 12, 2);
  ctx.fillStyle = '#e8a33d';
  ctx.fillRect(-8, -25, 16, 7);
  ctx.fillStyle = '#c7812a';
  ctx.fillRect(-8, -19, 16, 2);
  ctx.fillStyle = '#ffe9a8';
  ctx.fillRect(5, -22, 4, 3);
  ctx.fillStyle = '#17232b';
  ctx.fillRect(1, -16, 5, 3);
  if (p.swing > 0 && game.gear.sword > 0) {
    ctx.strokeStyle = '#f4f8ff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, -2, 24, -1.2, 0.6);
    ctx.stroke();
  }
  ctx.restore();
}

function drawMite(ctx, e) {
  const wig = Math.sin(e.phase) * 2;
  ctx.save();
  ctx.translate(e.cx, e.cy);
  ctx.fillStyle = e.flash > 0 ? '#ffffff' : '#6d4c8f';
  ctx.beginPath();
  ctx.ellipse(0, 0, 11, 7, 0, 0, 6.3);
  ctx.fill();
  ctx.fillStyle = '#4b3266';
  ctx.beginPath();
  ctx.ellipse(-3, 1, 7, 5, 0, 0, 6.3);
  ctx.fill();
  ctx.strokeStyle = '#3a2750';
  ctx.lineWidth = 2;
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 5, 5);
    ctx.lineTo(i * 6 + wig, 10);
    ctx.stroke();
  }
  ctx.fillStyle = '#ffcf5a';
  ctx.fillRect(4, -4, 3, 3);
  ctx.fillRect(8, -3, 2, 2);
  ctx.strokeStyle = '#3a2750';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-8, -4);
  ctx.lineTo(-13, -8);
  ctx.stroke();
  ctx.restore();
}

function drawBat(ctx, e) {
  const flap = Math.sin(e.phase * 1.6) * 8;
  ctx.save();
  ctx.translate(e.cx, e.cy);
  ctx.fillStyle = e.flash > 0 ? '#ffffff' : '#5b4a7a';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(-16, -6 - flap, -22, 2);
  ctx.quadraticCurveTo(-14, 2, -8, 6);
  ctx.quadraticCurveTo(-4, 9, 0, 7);
  ctx.quadraticCurveTo(4, 9, 8, 6);
  ctx.quadraticCurveTo(14, 2, 22, 2);
  ctx.quadraticCurveTo(16, -6 - flap, 0, 0);
  ctx.fill();
  ctx.fillStyle = '#3c3156';
  ctx.beginPath();
  ctx.ellipse(0, 1, 7, 7, 0, 0, 6.3);
  ctx.fill();
  ctx.fillStyle = '#ff7c6a';
  ctx.fillRect(-4, -2, 3, 3);
  ctx.fillRect(2, -2, 3, 3);
  ctx.restore();
}

function drawWisp(ctx, e) {
  const t = e.phase;
  ctx.save();
  ctx.translate(e.cx, e.cy);
  if (e.flash <= 0) {
    const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 24);
    glow.addColorStop(0, 'rgba(160,240,255,0.55)');
    glow.addColorStop(1, 'rgba(90,190,255,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, 24, 0, 6.3);
    ctx.fill();
  }
  ctx.fillStyle = e.flash > 0 ? '#ffffff' : '#9beaff';
  ctx.beginPath();
  ctx.arc(0, 0, 8, 0, 6.3);
  ctx.fill();
  ctx.fillStyle = '#e9feff';
  ctx.beginPath();
  ctx.arc(-2, -2, 3.5, 0, 6.3);
  ctx.fill();
  ctx.strokeStyle = 'rgba(160,240,255,0.8)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 12 + Math.sin(t) * 2, t, t + 2.2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 14, t + 3, t + 4.6);
  ctx.stroke();
  ctx.restore();
}

function drawEnemy(ctx, game, e) {
  if (e.kind === 'mite') drawMite(ctx, e);
  else if (e.kind === 'bat') drawBat(ctx, e);
  else drawWisp(ctx, e);
  const x = e.cx - 15;
  const y = e.cy - e.h - 10;
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  roundRect(ctx, x, y, 30, 5, 2);
  ctx.fill();
  ctx.fillStyle = e.kind === 'wisp' ? '#7ce8ff' : e.kind === 'bat' ? '#c79bff' : '#b487d8';
  ctx.fillRect(x + 1, y + 1, 28 * Math.max(0, e.hp / e.maxHp), 3);
}

function drawParticles(ctx, game) {
  const pool = game.particles;
  for (let i = 0; i < pool.length; i++) {
    const p = pool[i];
    if (p.life <= 0) continue;
    ctx.globalAlpha = Math.max(0, p.life / p.max);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
  }
  ctx.globalAlpha = 1;
}

function drawCracks(ctx, game) {
  const t = game.time;
  for (const crack of game.world.cracks.values()) {
    const x = crack.x * TILE;
    const y = crack.y * TILE;
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = 'rgba(20,14,10,0.85)';
    ctx.lineWidth = 2;
    const level = crack.level;
    ctx.beginPath();
    ctx.moveTo(3, 0);
    ctx.lineTo(7, 6 + level);
    ctx.lineTo(4, 12);
    ctx.lineTo(9 + level, 20);
    ctx.moveTo(14, 1);
    ctx.lineTo(11, 7);
    ctx.lineTo(16, 13);
    ctx.lineTo(12, 19);
    if (level > 1) {
      ctx.moveTo(0, 9);
      ctx.lineTo(6, 10);
      ctx.moveTo(17, 7);
      ctx.lineTo(20, 12);
    }
    ctx.stroke();
    if (level > 1 && Math.floor(t * 6) % 2 === 0) {
      ctx.fillStyle = 'rgba(255,214,120,0.25)';
      ctx.fillRect(2, 2, 16, 16);
    }
    ctx.restore();
  }
}

function drawFalling(ctx, game) {
  for (const f of game.falling) {
    const info = BLOCKS[f.type];
    if (!info || !info.colors) continue;
    ctx.save();
    ctx.translate(f.x * TILE + TILE / 2, f.y * TILE + TILE / 2 + f.off);
    ctx.rotate(f.rot);
    ctx.fillStyle = info.colors[0];
    ctx.fillRect(-TILE / 2, -TILE / 2, TILE, TILE);
    ctx.strokeStyle = info.colors[1];
    ctx.lineWidth = 2;
    ctx.strokeRect(-TILE / 2 + 1, -TILE / 2 + 1, TILE - 2, TILE - 2);
    ctx.restore();
  }
}

function drawPouch(ctx, game) {
  if (!game.pouch) return;
  const p = game.pouch;
  const bob = Math.sin(game.time * 4) * 3;
  const x = p.x * TILE;
  const y = p.y * TILE + bob;
  ctx.fillStyle = 'rgba(255,205,110,0.2)';
  ctx.beginPath();
  ctx.arc(x + TILE / 2, y + 8, 20, 0, 6.3);
  ctx.fill();
  ctx.fillStyle = '#8a5f34';
  roundRect(ctx, x + 2, y + 2, 20, 16, 5);
  ctx.fill();
  ctx.fillStyle = '#b98a54';
  roundRect(ctx, x + 5, y, 14, 7, 3);
  ctx.fill();
  gem(ctx, x + 12, y + 10, 4, '#ffd66a');
  text(ctx, 'ores', x + 22, y - 2, 10, '#ffe3a8', 'center', '700');
}

function drawPopups(ctx, game) {
  for (const p of game.popups) {
    if (p.life <= 0) continue;
    ctx.globalAlpha = Math.max(0, p.life / p.max);
    text(ctx, p.text, p.x, p.y, p.size || 15, p.color, 'center', '800');
  }
  ctx.globalAlpha = 1;
}

function drawGlows(ctx, game) {
  if (game.quality !== 'high') return;
  const cam = game.cam;
  const z = cam.zoom;
  const vw = game.view.w;
  const vh = game.view.h;
  const toX = (wx) => (wx - cam.x) * z + vw / 2;
  const toY = (wy) => (wy - cam.y) * z + vh / 2;
  const lights = [];
  const forge = game.world.forge;
  lights.push([toX(forge.x * TILE + 10), toY(forge.y * TILE - 40), 160 * z, 'rgba(255,160,70,0.22)']);
  const tx0 = Math.max(0, Math.floor((cam.x - vw / (2 * z)) / TILE) - 1);
  const tx1 = Math.min(WORLD_W, tx0 + Math.ceil(vw / (TILE * z)) + 3);
  const ty0 = Math.max(0, Math.floor((cam.y - vh / (2 * z)) / TILE) - 1);
  const ty1 = Math.min(WORLD_H, ty0 + Math.ceil(vh / (TILE * z)) + 3);
  for (let y = ty0; y < ty1; y++) {
    for (let x = tx0; x < tx1; x++) {
      const type = game.world.get(x, y);
      if (type === B.CRYSTAL) lights.push([toX(x * TILE + 10), toY(y * TILE + 10), 54 * z, 'rgba(110,235,255,0.2)']);
      else if (type === B.LANTERN) lights.push([toX(x * TILE + 10), toY(y * TILE + 10), 120 * z, 'rgba(255,200,110,0.2)']);
      else if (type === B.LAVA) lights.push([toX(x * TILE + 10), toY(y * TILE + 10), 46 * z, 'rgba(255,110,40,0.18)']);
    }
  }
  ctx.globalCompositeOperation = 'lighter';
  for (const [x, y, r, color] of lights) {
    const glow = ctx.createRadialGradient(x, y, 2, x, y, r);
    glow.addColorStop(0, color);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  ctx.globalCompositeOperation = 'source-over';
}

function drawDarkness(ctx, game, vw, vh) {
  if (game.quality !== 'high' || game.zone !== 'caves') return;
  const p = game.player;
  const z = game.cam.zoom;
  const px = (p.cx - game.cam.x) * z + vw / 2;
  const py = (p.cy - game.cam.y) * z + vh / 2;
  const dark = ctx.createRadialGradient(px, py, 60 * z, px, py, 420 * z);
  dark.addColorStop(0, 'rgba(0,0,0,0)');
  dark.addColorStop(0.5, 'rgba(4,7,12,0.22)');
  dark.addColorStop(1, 'rgba(4,7,12,0.66)');
  ctx.fillStyle = dark;
  ctx.fillRect(0, 0, vw, vh);
}

function drawVignette(ctx, game, vw, vh) {
  if (game.quality !== 'high') return;
  const grad = ctx.createRadialGradient(vw / 2, vh / 2, vh * 0.35, vw / 2, vh / 2, vh * 0.92);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, 'rgba(4,6,12,0.35)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, vw, vh);
}

// ------------------------------------------------------------------ the HUD --
function drawHUD(ctx, game, vw, vh) {
  const inv = game.inv;
  panel(ctx, 16, 14, 372, 132);
  for (let i = 0; i < game.maxLives; i++) heartIcon(ctx, 33 + i * 30, 26, 24, i < game.lives);
  text(ctx, `${game.lives}`, 33 + game.maxLives * 30 + 2, 45, 15, 'rgba(255,215,205,0.8)', 'left', '700');
  text(ctx, 'SCORE', 300, 43, 11, 'rgba(244,232,210,0.55)', 'right', '700');
  text(ctx, `${game.score}`, 372, 43, 17, '#ffe0a3', 'right', '800', MONO);
  for (let i = 0; i < ORE_KEYS.length; i++) {
    const key = ORE_KEYS[i];
    const col = i % 3;
    const row = Math.floor(i / 3);
    const x = 40 + col * 116;
    const y = 86 + row * 30;
    gem(ctx, x, y, 6, ORE_INFO[key].color);
    text(ctx, `${inv[key] || 0}`, x + 12, y + 5, 14, '#f4e8d2', 'left', '700', MONO);
    text(ctx, ORE_INFO[key].name, x + 38, y + 5, 11, 'rgba(244,232,210,0.62)', 'left', '600');
  }

  panel(ctx, vw - 360, 14, 344, 112);
  const zoneName = game.zone === 'sky' ? 'UPSIDE SKY' : game.zone === 'caves' ? 'CAVE HOLLOWS' : 'SURFACE ISLE';
  const danger = game.zone === 'sky' ? 'DANGER: HIGH' : game.zone === 'caves' ? 'DANGER: MEDIUM' : 'DANGER: LOW';
  const zoneColor = game.zone === 'sky' ? '#9beaff' : game.zone === 'caves' ? '#ff9a6a' : '#a9d98a';
  text(ctx, 'ZONE', vw - 344, 38, 10, 'rgba(244,232,210,0.5)', 'left', '700');
  text(ctx, zoneName, vw - 344, 57, 17, zoneColor, 'left', '800');
  text(ctx, danger, vw - 28, 57, 11, game.zone === 'surface' ? '#a9d98a' : '#ff9a8a', 'right', '700');
  text(ctx, 'PICKAXE', vw - 344, 81, 10, 'rgba(244,232,210,0.5)', 'left', '700');
  text(ctx, PICKAXES[game.gear.pick].name, vw - 280, 81, 13, '#ffe0a3', 'left', '700');
  text(ctx, 'STARFORGED', vw - 344, 108, 10, 'rgba(244,232,210,0.5)', 'left', '700');
  const order = ['sunstone', 'emberite', 'crystal'];
  for (let i = 0; i < 3; i++) {
    const key = order[i];
    const filled = game.gear.star[key === 'sunstone' ? 'pick' : key === 'emberite' ? 'sword' : 'armor'];
    gem(ctx, vw - 246 + i * 52, 103, 8, filled ? '#ffe08a' : 'rgba(255,255,255,0.14)');
    text(ctx, `${inv[key] || 0}`, vw - 232 + i * 52, 108, 11, 'rgba(244,232,210,0.7)', 'left', '700', MONO);
  }
  text(ctx, `${starCount(game.gear)}/3`, vw - 44, 108, 13, '#ffe08a', 'right', '800', MONO);

  if (game.zone === 'sky') {
    const w = 250;
    ctx.fillStyle = 'rgba(30,90,120,0.8)';
    roundRect(ctx, vw / 2 - w / 2, 18, w, 34, 17);
    ctx.fill();
    ctx.strokeStyle = 'rgba(155,234,255,0.8)';
    ctx.lineWidth = 1.6;
    roundRect(ctx, vw / 2 - w / 2, 18, w, 34, 17);
    ctx.stroke();
    text(ctx, '▲ GRAVITY FLIPPED ▲', vw / 2, 40, 14, '#c9fbff', 'center', '800');
  }

  if (game.nearCrack) {
    const pulse = 0.6 + Math.sin(game.time * 6) * 0.25;
    ctx.fillStyle = `rgba(150,40,30,${pulse * 0.5})`;
    roundRect(ctx, vw / 2 - 250, 62, 500, 32, 8);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,150,110,0.7)';
    ctx.lineWidth = 1.5;
    roundRect(ctx, vw / 2 - 250, 62, 500, 32, 8);
    ctx.stroke();
    text(ctx, 'THE RIM IS CRACKING — place an ANCHOR to hold it', vw / 2, 83, 12, '#ffd0b8', 'center', '700');
  }

  const nearForge = game.nearForge;
  if (nearForge && game.state === 'play') {
    const glow = 0.75 + Math.sin(game.time * 4) * 0.2;
    ctx.fillStyle = `rgba(24,18,12,${glow})`;
    roundRect(ctx, vw / 2 - 170, vh - 174, 340, 38, 10);
    ctx.fill();
    ctx.strokeStyle = '#e8a33d';
    ctx.lineWidth = 1.5;
    roundRect(ctx, vw / 2 - 170, vh - 174, 340, 38, 10);
    ctx.stroke();
    text(ctx, 'Press  E  at the Forge', vw / 2, vh - 149, 16, '#ffe0a3', 'center', '800');
  } else {
    text(ctx, "Forge hint: press E at the island's Forge", 20, vh - 132, 11, 'rgba(244,232,210,0.42)', 'left', '600');
  }

  const slots = HOTBAR.length;
  const slotW = 54;
  const gap = 6;
  const barW = slots * slotW + (slots - 1) * gap;
  const bx = vw / 2 - barW / 2;
  const by = vh - 76;
  panel(ctx, bx - 10, by - 26, barW + 20, 86, 0.6);
  for (let i = 0; i < slots; i++) {
    const slot = HOTBAR[i];
    const x = bx + i * (slotW + gap);
    const selected = game.hotbar === i;
    ctx.fillStyle = selected ? 'rgba(242,192,122,0.22)' : 'rgba(255,255,255,0.06)';
    roundRect(ctx, x, by, slotW, 54, 8);
    ctx.fill();
    ctx.strokeStyle = selected ? '#f2c07a' : 'rgba(255,255,255,0.16)';
    ctx.lineWidth = selected ? 2 : 1;
    roundRect(ctx, x, by, slotW, 54, 8);
    ctx.stroke();
    const colors = BLOCKS[slot.block].colors;
    ctx.fillStyle = colors[0];
    roundRect(ctx, x + 15, by + 8, 24, 24, 4);
    ctx.fill();
    ctx.fillStyle = colors[1];
    ctx.fillRect(x + 18, by + 11, 18, 5);
    if (slot.block === B.ANCHOR) {
      ctx.fillStyle = '#79e6ff';
      ctx.fillRect(x + 24, by + 17, 7, 7);
    }
    if (slot.block === B.LANTERN) {
      ctx.fillStyle = '#ffe9a8';
      ctx.fillRect(x + 23, by + 15, 8, 10);
    }
    text(ctx, `${i + 1}`, x + 6, by + 16, 10, 'rgba(255,255,255,0.55)', 'left', '700', MONO);
    text(ctx, `${game.inv[slot.inv] || 0}`, x + slotW - 5, by + 48, 12, '#f4e8d2', 'right', '700', MONO);
    // On touch the slots themselves are the block picker.
    if (game.touch) game.ui['slot' + i] = { x, y: by, w: slotW, h: 54 };
  }
  text(ctx, HOTBAR[game.hotbar].label, vw / 2, by - 8, 11, 'rgba(244,232,210,0.7)', 'center', '700');
  const armorName = ['no armor', 'Iron Armor', 'Starforged Armor'][game.gear.armor];
  const swordName = ['Wood Sword', 'Iron Sword', 'Starforged Sword'][game.gear.sword];
  text(ctx, `${swordName} · ${armorName} · zoom ${game.cam.zoom.toFixed(2)}×`, vw / 2, vh - 110, 11, 'rgba(244,232,210,0.6)', 'center', '600');

  // On touch the pads own the lower corners, so the graphics chip stays desktop-only.
  if (!game.touch) {
    const qx = vw - 118;
    const qy = vh - 132;
    ctx.fillStyle = 'rgba(9,16,24,0.68)';
    roundRect(ctx, qx, qy, 102, 26, 13);
    ctx.fill();
    ctx.strokeStyle = 'rgba(242,192,122,0.4)';
    ctx.lineWidth = 1;
    roundRect(ctx, qx, qy, 102, 26, 13);
    ctx.stroke();
    text(ctx, game.quality === 'high' ? 'GRAPHICS: HIGH' : 'GRAPHICS: LOW', qx + 51, qy + 17, 9, game.quality === 'high' ? '#ffe0a3' : '#9fb3c8', 'center', '700');
    game.ui.quality = { x: qx, y: qy, w: 102, h: 26 };
  } else {
    delete game.ui.quality;
  }

  if (!game.touch) {
    text(ctx, 'A/D move · SPACE jump · LMB mine · RMB place · E forge · R restart · wheel/pinch zoom',
      vw / 2, vh - 10, 10, 'rgba(244,232,210,0.45)', 'center', '600');
  } else {
    text(ctx, 'tap a hotbar slot to pick a block · pinch to zoom', vw / 2, vh - 12, 9, 'rgba(244,232,210,0.4)', 'center', '600');
  }
}

// Touch controls live in view space, drawn on top of everything.
function drawTouch(ctx, game, vw, vh) {
  const ui = game.ui;
  const pressed = (role) => {
    for (const held of game.pointers.values()) if (held === role) return true;
    return false;
  };
  const circle = (role, x, y, r, label, active) => {
    ctx.fillStyle = active ? 'rgba(242,192,122,0.42)' : 'rgba(9,16,24,0.6)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 6.3);
    ctx.fill();
    ctx.strokeStyle = active ? '#ffd08a' : 'rgba(255,255,255,0.34)';
    ctx.lineWidth = 2;
    ctx.stroke();
    text(ctx, label, x, y + 8, 24, '#f4e8d2', 'center', '800');
    ui[role] = { x: x - r - 8, y: y - r - 8, w: r * 2 + 16, h: r * 2 + 16 };
  };
  circle('left', 86, vh - 112, 38, '◀', pressed('left'));
  circle('right', 180, vh - 112, 38, '▶', pressed('right'));
  circle('jump', vw - 94, vh - 152, 44, '▲', pressed('jump'));

  const modeW = 132;
  const modeX = vw - 214;
  const modeY = vh - 100;
  ctx.fillStyle = 'rgba(9,16,24,0.62)';
  roundRect(ctx, modeX, modeY, modeW, 40, 20);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.32)';
  ctx.lineWidth = 1.5;
  roundRect(ctx, modeX, modeY, modeW, 40, 20);
  ctx.stroke();
  text(ctx, game.touchPlace ? 'PLACE' : 'MINE', modeX + modeW / 2, modeY + 26, 15, game.touchPlace ? '#ffe0a3' : '#9beaff', 'center', '800');
  ui.mode = { x: modeX, y: modeY, w: modeW, h: 40 };

  if (game.nearForge && game.state === 'play') {
    circle('forge', vw - 94, vh - 260, 42, 'E', pressed('forge'));
    text(ctx, 'FORGE', vw - 94, vh - 316, 12, '#ffe0a3', 'center', '800');
  }
}

// ---------------------------------------------------------------- overlays --
function drawTitle(ctx, game, vw, vh) {
  const fit = overlayFit(game);
  ctx.save();
  ctx.translate(fit.ox, fit.oy);
  ctx.scale(fit.s, fit.s);
  ctx.fillStyle = 'rgba(8,13,22,0.42)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const t = game.time;

  const logo = ctx.createLinearGradient(0, 130, 0, 250);
  logo.addColorStop(0, '#fffbe0');
  logo.addColorStop(0.5, '#ffd86a');
  logo.addColorStop(1, '#f0803a');
  ctx.font = `900 132px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.fillText('moopix', VIEW_W / 2 + 5, 233);
  ctx.fillStyle = logo;
  ctx.fillText('moopix', VIEW_W / 2, 228);
  text(ctx, 'mine · forge · hold the edge', VIEW_W / 2, 264, 17, '#d8ecdf', 'center', '700');
  text(ctx, 'A voxel sandbox where the sky falls UP', VIEW_W / 2, 294, 13, 'rgba(244,232,210,0.7)', 'center', '600');

  const bw = 300;
  const bh = 66;
  const bx = VIEW_W / 2 - bw / 2;
  const by = 330;
  const pulse = 1 + Math.sin(t * 3) * 0.015;
  ctx.save();
  ctx.translate(VIEW_W / 2, by + bh / 2);
  ctx.scale(pulse, pulse);
  ctx.fillStyle = '#e8a33d';
  roundRect(ctx, -bw / 2, -bh / 2, bw, bh, 14);
  ctx.fill();
  ctx.fillStyle = '#ffd08a';
  roundRect(ctx, -bw / 2, -bh / 2, bw, 8, 6);
  ctx.fill();
  text(ctx, 'START', 0, 8, 27, '#1a1208', 'center', '900');
  ctx.restore();
  markOverlay(game, 'start', { x: bx, y: by, w: bw, h: bh });

  text(ctx, game.touch ? 'GRAPHICS · Low is recommended on phones' : 'GRAPHICS · High adds glow, lighting & scenery',
    VIEW_W / 2, 440, 11, 'rgba(244,232,210,0.55)', 'center', '700');
  const modes = [['low', 'LOW'], ['high', 'HIGH']];
  for (let i = 0; i < 2; i++) {
    const [mode, label] = modes[i];
    const x = VIEW_W / 2 - 84 + i * 104;
    const y = 452;
    const w = 92;
    const h = 30;
    const on = game.quality === mode;
    ctx.fillStyle = on ? 'rgba(242,192,122,0.9)' : 'rgba(9,16,24,0.6)';
    roundRect(ctx, x, y, w, h, 15);
    ctx.fill();
    ctx.strokeStyle = on ? '#ffe0a3' : 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1.4;
    roundRect(ctx, x, y, w, h, 15);
    ctx.stroke();
    text(ctx, label, x + w / 2, y + 20, 13, on ? '#1a1208' : '#cfd8e2', 'center', '800');
    markOverlay(game, mode, { x, y, w, h });
  }

  panel(ctx, VIEW_W / 2 - 330, 494, 660, 178);
  text(ctx, 'HOW TO PLAY', VIEW_W / 2, 522, 12, '#ffd08a', 'center', '800');
  const controls = game.touch
    ? 'Left / right pads walk · ▲ jump · MINE/PLACE toggle · tap the world to act\nPinch to zoom. Tap FORGE when near it. Gear is kept through deaths; ores drop in a pouch.'
    : 'A/D or ←/→ walk · SPACE/W jump · LEFT CLICK mine · RIGHT CLICK place · 1–5 hotbar · E forge\nR restart · M mute · Q graphics · mouse wheel zooms. Falling to the void or lava, or enemy hits, cost hearts.';
  ctx.font = `500 13px ${FONT}`;
  ctx.fillStyle = 'rgba(244,232,210,0.82)';
  ctx.textAlign = 'center';
  const lines = controls.split('\n');
  for (let i = 0; i < lines.length; i++) ctx.fillText(lines[i], VIEW_W / 2, 550 + i * 22);
  text(ctx, 'GOAL · forge the Starforged Set from Sunstone, Emberite & Sky-Crystal', VIEW_W / 2, 618, 13, '#9beaff', 'center', '700');
  text(ctx, 'Surface ores → better pick → caves (Gold, Emberite) → build up, gravity flips → sky islets (Sky-Crystal)',
    VIEW_W / 2, 642, 10.5, 'rgba(244,232,210,0.58)', 'center', '500');
  text(ctx, 'Anchors freeze the crumbling islet rims. Three islets hold the crystal that lifts your gear to legend.',
    VIEW_W / 2, 661, 10.5, 'rgba(244,232,210,0.58)', 'center', '500');
  ctx.restore();
}

function drawForgeMenu(ctx, game) {
  const fit = overlayFit(game);
  ctx.save();
  ctx.translate(fit.ox, fit.oy);
  ctx.scale(fit.s, fit.s);
  ctx.fillStyle = 'rgba(5,9,14,0.88)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const x = 168;
  const y = 24;
  const w = 944;
  const h = 672;
  panel(ctx, x, y, w, h, 0.98);
  ctx.fillStyle = 'rgba(232,163,61,0.16)';
  roundRect(ctx, x, y, w, 54, 10);
  ctx.fill();
  text(ctx, 'THE FORGE', x + 28, y + 38, 25, '#ffd08a', 'left', '900');
  text(ctx, 'anvil-song and ember-light', x + 216, y + 37, 12, 'rgba(244,232,210,0.6)', 'left', '600');
  text(ctx, 'E to close', x + w - 28, y + 36, 11, 'rgba(244,232,210,0.7)', 'right', '700');
  for (let i = 0; i < ORE_KEYS.length; i++) {
    const key = ORE_KEYS[i];
    const ox = x + 34 + i * 148;
    const oy = y + 82;
    gem(ctx, ox, oy, 5, ORE_INFO[key].color);
    text(ctx, `${game.inv[key] || 0} ${ORE_INFO[key].name}`, ox + 11, oy + 4, 11.5, '#e7dcc8', 'left', '600');
  }

  const cols = 2;
  const gap = 16;
  const cw = (w - 64 - gap) / 2;
  const rh = 82;
  const startY = y + 102;
  for (let i = 0; i < RECIPES.length; i++) {
    const recipe = RECIPES[i];
    const cx = x + 32 + (i % cols) * (cw + gap);
    const cy = startY + Math.floor(i / cols) * (rh + 8);
    const done = (recipe.star && game.gear.star[recipe.star])
      || (recipe.gear && game.gear[recipe.gear] >= recipe.tier)
      || (recipe.once && game.heartsCrafted);
    const afford = !done && canAfford(game.inv, recipe.cost);
    ctx.fillStyle = done ? 'rgba(90,140,110,0.18)' : afford ? 'rgba(242,192,122,0.13)' : 'rgba(255,255,255,0.045)';
    roundRect(ctx, cx, cy, cw, rh, 9);
    ctx.fill();
    ctx.strokeStyle = done ? 'rgba(150,230,180,0.45)' : afford ? 'rgba(242,192,122,0.65)' : 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 1.4;
    roundRect(ctx, cx, cy, cw, rh, 9);
    ctx.stroke();
    ctx.fillStyle = 'rgba(9,16,24,0.75)';
    roundRect(ctx, cx + 12, cy + 14, 50, 50, 8);
    ctx.fill();
    drawRecipeIcon(ctx, recipe.icon, cx + 37, cy + 39);
    text(ctx, recipe.name, cx + 74, cy + 28, 15, done ? '#bfe8c8' : '#ffe0a3', 'left', '800');
    text(ctx, recipe.desc, cx + 74, cy + 47, 10.5, 'rgba(244,232,210,0.6)', 'left', '500');
    const costCol = afford || done ? 'rgba(200,230,210,0.85)' : '#ff9a8a';
    text(ctx, costText(recipe.cost), cx + 74, cy + 65, 10.5, costCol, 'left', '600');
    if (done) pill(ctx, cx + cw - 78, cy + 14, 66, 22, '#79c79a', 'FORGED', 10);
    else if (afford) pill(ctx, cx + cw - 78, cy + 14, 66, 22, '#f2c07a', 'CRAFT', 10);
    else pill(ctx, cx + cw - 78, cy + 14, 66, 22, 'rgba(255,255,255,0.16)', 'NEED ORES', 8.5);
    markOverlay(game, `recipe${i}`, { x: cx, y: cy, w: cw, h: rh });
    game.forgeRects[i] = game.ui[`recipe${i}`];
  }
  text(ctx, 'Click a recipe to forge · gear is kept when you fall · the Starforged Set is the win',
    x + w / 2, y + h - 12, 11, 'rgba(244,232,210,0.55)', 'center', '600');
  ctx.restore();
}

function drawRecipeIcon(ctx, icon, x, y) {
  if (icon === 'pick' || icon === 'star') {
    ctx.strokeStyle = icon === 'star' ? '#ffe08a' : '#d7e2ec';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(x - 11, y + 12);
    ctx.lineTo(x + 9, y - 12);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - 2, y - 14);
    ctx.quadraticCurveTo(x + 15, y - 12, x + 16, y + 2);
    ctx.stroke();
    if (icon === 'star') {
      ctx.fillStyle = '#fff3b0';
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const r = i % 2 ? 5 : 11;
        ctx.lineTo(x + 6 + Math.cos(a) * r, y - 12 + Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
    }
  } else if (icon === 'sword') {
    ctx.strokeStyle = '#e6eef7';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(x - 10, y + 14);
    ctx.lineTo(x + 10, y - 12);
    ctx.stroke();
    ctx.strokeStyle = '#c98d4e';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x - 14, y + 6);
    ctx.lineTo(x - 2, y + 17);
    ctx.stroke();
  } else if (icon === 'armor') {
    ctx.fillStyle = '#9fb3c8';
    ctx.beginPath();
    ctx.moveTo(x - 12, y - 10);
    ctx.lineTo(x + 12, y - 10);
    ctx.lineTo(x + 9, y + 12);
    ctx.lineTo(x - 9, y + 12);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#5b6b7c';
    ctx.fillRect(x - 3, y - 8, 6, 18);
  } else if (icon === 'anchor') {
    ctx.fillStyle = '#4b5b67';
    roundRect(ctx, x - 12, y - 12, 24, 24, 5);
    ctx.fill();
    ctx.fillStyle = '#79e6ff';
    ctx.fillRect(x - 4, y - 4, 8, 8);
  } else if (icon === 'plank') {
    ctx.fillStyle = '#c99a63';
    ctx.fillRect(x - 14, y - 10, 28, 8);
    ctx.fillRect(x - 14, y + 2, 28, 8);
    ctx.fillStyle = '#8a623d';
    ctx.fillRect(x - 14, y - 3, 28, 2);
  } else if (icon === 'lantern') {
    ctx.fillStyle = '#ffca6a';
    roundRect(ctx, x - 9, y - 11, 18, 22, 5);
    ctx.fill();
    ctx.fillStyle = '#fff8dc';
    ctx.fillRect(x - 3, y - 7, 6, 14);
  } else if (icon === 'heart') {
    heartIcon(ctx, x - 10, y - 11, 21, true);
  }
}

function drawEnd(ctx, game) {
  const fit = overlayFit(game);
  ctx.save();
  ctx.translate(fit.ox, fit.oy);
  ctx.scale(fit.s, fit.s);
  ctx.fillStyle = 'rgba(6,10,17,0.78)';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const won = game.state === 'won';
  panel(ctx, VIEW_W / 2 - 340, 150, 680, 400, 0.92);
  if (won) {
    text(ctx, 'STARFORGED', VIEW_W / 2, 232, 56, '#ffe08a', 'center', '900');
    text(ctx, 'All three legendary pieces are yours. The Forge sings.', VIEW_W / 2, 272, 15, '#cfe3d8', 'center', '600');
    for (let i = 0; i < 3; i++) drawRecipeIcon(ctx, 'star', VIEW_W / 2 - 70 + i * 70, 330);
  } else {
    text(ctx, 'THE ISLAND KEEPS ITS ORE', VIEW_W / 2, 220, 38, '#ff9a7a', 'center', '900');
    text(ctx, 'You fell to the void and the dark. The Forge waits for another run.', VIEW_W / 2, 262, 14, '#e7dcc8', 'center', '600');
  }
  text(ctx, `SCORE  ${game.score}`, VIEW_W / 2, 384, 22, '#ffe0a3', 'center', '800', MONO);
  text(ctx, `Starforged Set  ${starCount(game.gear)}/3`, VIEW_W / 2, 412, 13, 'rgba(244,232,210,0.7)', 'center', '700');
  const bw = 260;
  const bh = 58;
  const bx = VIEW_W / 2 - bw / 2;
  const by = 452;
  ctx.fillStyle = '#e8a33d';
  roundRect(ctx, bx, by, bw, bh, 12);
  ctx.fill();
  text(ctx, won ? 'PLAY AGAIN' : 'RESTART', VIEW_W / 2, by + 37, 20, '#1a1208', 'center', '900');
  markOverlay(game, 'restart', { x: bx, y: by, w: bw, h: bh });
  text(ctx, 'or press  R', VIEW_W / 2, 534, 12, 'rgba(244,232,210,0.6)', 'center', '600');
  ctx.restore();
}

function drawToasts(ctx, game, vw) {
  for (let i = 0; i < game.toasts.length; i++) {
    const toast = game.toasts[i];
    const alpha = Math.min(1, toast.life * 2);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(9,16,24,0.85)';
    const w = Math.max(180, toast.text.length * 7.5);
    roundRect(ctx, vw / 2 - w / 2, 120 + i * 34, w, 28, 8);
    ctx.fill();
    ctx.strokeStyle = toast.color || 'rgba(242,192,122,0.6)';
    ctx.lineWidth = 1;
    roundRect(ctx, vw / 2 - w / 2, 120 + i * 34, w, 28, 8);
    ctx.stroke();
    text(ctx, toast.text, vw / 2, 139 + i * 34, 12, '#f4e8d2', 'center', '700');
  }
  ctx.globalAlpha = 1;
}

// -------------------------------------------------------------- main draw --
export function renderFrame(game) {
  const ctx = game.ctx;
  const vw = game.view.w;
  const vh = game.view.h;
  const cam = game.cam;
  const z = cam.zoom;
  drawSky(ctx, game, vw, vh);

  const halfW = vw / (2 * z);
  const halfH = vh / (2 * z);
  const left = cam.x - halfW;
  const top = cam.y - halfH;
  const right = cam.x + halfW;
  const bottom = cam.y + halfH;

  ctx.save();
  ctx.translate(vw / 2, vh / 2);
  ctx.scale(z, z);
  ctx.translate(-cam.x, -cam.y);
  game.renderer.painter.draw(ctx, left, top, right, bottom);
  drawDecor(ctx, game, left, right, top, bottom);
  drawCracks(ctx, game);
  drawFalling(ctx, game);
  drawPouch(ctx, game);
  drawForge(ctx, game);
  for (const enemy of game.enemies) drawEnemy(ctx, game, enemy);
  drawPlayer(ctx, game);
  drawParticles(ctx, game);
  drawPopups(ctx, game);
  ctx.restore();

  drawGlows(ctx, game);
  drawDarkness(ctx, game, vw, vh);
  drawVignette(ctx, game, vw, vh);

  if (game.state === 'title') {
    drawTitle(ctx, game, vw, vh);
  } else {
    drawHUD(ctx, game, vw, vh);
    if (game.state === 'over' || game.state === 'won') drawEnd(ctx, game);
  }
  if (game.state === 'forge') drawForgeMenu(ctx, game);
  if (game.state !== 'forge') drawToasts(ctx, game, vw);

  if (game.benchmark) {
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, 0, 420, 46);
    text(ctx, `BENCHMARK  ${game.benchText}`, 16, 30, 14, '#9beaff', 'left', '700', MONO);
  }

  // Touch controls are painted last: nothing can ever cover them.
  if (game.touch && game.state === 'play') drawTouch(ctx, game, vw, vh);
}
