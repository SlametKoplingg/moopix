// hud.js — the 2D overlay: the reference HUD (gravity, mined/placed, time,
// deaths, hotbar), hearts, ores, the forge menu, and the title/win/lose screens.

import {
  BLOCKS, HOTBAR, ORE_KEYS, ORE_INFO, MYTHIC_KEYS, PICKAXES, ZONES,
} from './blocks.js';
import { RECIPES, canAfford, costText, STAR_PIECES } from './forge.js';
import { tileUV } from './atlas.js';

const GOLD = '#ffd08a';
const PARCH = '#f6ecd8';
const CYAN = '#9beaff';

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export class Hud {
  constructor(canvas, atlas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.atlas = atlas;
    this.rects = {};
    this.w = 1280;
    this.h = 720;
    this.dpr = 1;
  }

  resize(w, h, dpr) {
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  panel(x, y, w, h, a, border) {
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = `rgba(12,16,22,${a === undefined ? 0.62 : a})`;
    roundRect(ctx, x, y, w, h, 10);
    ctx.fill();
    if (border !== false) {
      ctx.strokeStyle = 'rgba(255,208,138,0.24)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.restore();
  }

  text(str, x, y, size, color, align, weight, glow) {
    const ctx = this.ctx;
    ctx.save();
    ctx.font = `${weight || 700} ${size}px "Trebuchet MS", "Segoe UI", sans-serif`;
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'alphabetic';
    if (glow) {
      ctx.shadowColor = glow;
      ctx.shadowBlur = size * 0.55;
    }
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillText(str, x + 2, y + 2);
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
    ctx.restore();
  }

  icon(block, x, y, size) {
    const ctx = this.ctx;
    const t = tileUV(BLOCKS[block].tiles[1]);
    if (this.atlas) {
      ctx.drawImage(this.atlas, t.sx, t.sy, t.size, t.size, x, y, size, size);
    } else {
      ctx.fillStyle = BLOCKS[block].color;
      ctx.fillRect(x, y, size, size);
    }
  }

  heart(x, y, s, filled) {
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x, y + s * 0.3);
    ctx.bezierCurveTo(x, y, x - s * 0.5, y, x - s * 0.5, y + s * 0.3);
    ctx.bezierCurveTo(x - s * 0.5, y + s * 0.62, x, y + s * 0.78, x, y + s);
    ctx.bezierCurveTo(x, y + s * 0.78, x + s * 0.5, y + s * 0.62, x + s * 0.5, y + s * 0.3);
    ctx.bezierCurveTo(x + s * 0.5, y, x, y, x, y + s * 0.3);
    ctx.closePath();
    ctx.fillStyle = filled ? '#ff4f5e' : 'rgba(40,20,24,0.7)';
    if (filled) {
      ctx.shadowColor = 'rgba(255,60,90,0.7)';
      ctx.shadowBlur = 8;
    }
    ctx.fill();
    ctx.strokeStyle = filled ? 'rgba(255,190,190,0.8)' : 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  draw(g) {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.w, this.h);
    this.rects = {};
    if (g.state === 'title') { this.title(g); return; }
    this.playHud(g);
    if (g.state === 'forge') this.forge(g);
    if (g.state === 'over' || g.state === 'won') this.endScreen(g);
  }

  // ------------------------------------------------------------- play HUD --
  playHud(g) {
    const ctx = this.ctx;
    const W = this.w;
    const up = g.player.g < 0;
    const gravLabel = up ? 'GRAVITY UP' : 'GRAVITY DOWN';
    const gravColor = up ? CYAN : GOLD;

    // top-left: the big gravity state
    ctx.save();
    const grad = ctx.createLinearGradient(0, 16, 0, 62);
    grad.addColorStop(0, up ? '#e9ffff' : '#fff2d2');
    grad.addColorStop(1, gravColor);
    ctx.font = '900 42px "Trebuchet MS", sans-serif';
    ctx.textAlign = 'left';
    ctx.shadowColor = up ? 'rgba(90,220,255,0.8)' : 'rgba(255,180,80,0.7)';
    ctx.shadowBlur = 22;
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillText(gravLabel, 27, 61);
    ctx.fillStyle = grad;
    ctx.fillText(gravLabel, 24, 58);
    ctx.restore();

    for (let i = 0; i < Math.max(g.maxLives, g.lives); i++) {
      this.heart(44 + i * 34, 76, 24, i < g.lives);
    }
    const zone = ZONES[g.zone];
    this.text(`${zone.name}  ·  DANGER ${'I'.repeat(zone.danger)}`, 24, 128, 15, 'rgba(246,236,216,0.82)');
    this.text(`PICK  ${PICKAXES[g.gear.pick].name}`, 24, 150, 15, 'rgba(246,236,216,0.66)');
    this.text(`SCORE  ${g.score}`, 24, 172, 17, GOLD);

    // ore counts
    let ox = 24;
    const oy = 196;
    for (const key of ORE_KEYS) {
      const info = ORE_INFO[key];
      ctx.fillStyle = info.color;
      ctx.shadowColor = info.color;
      ctx.shadowBlur = 8;
      roundRect(ctx, ox, oy, 12, 12, 3);
      ctx.fill();
      ctx.shadowBlur = 0;
      this.text(String(g.inv[key] || 0), ox + 18, oy + 12, 16, 'rgba(246,236,216,0.9)');
      ox += 62;
    }

    // top-center: mined / placed
    this.text(`MINED ${g.mined}`, W / 2 - 130, 40, 26, PARCH, 'right', 700, 'rgba(0,0,0,0.6)');
    this.text(`PLACED ${g.placed}`, W / 2 + 130, 40, 26, PARCH, 'left', 700, 'rgba(0,0,0,0.6)');

    // top-right: time and deaths
    const mm = Math.floor(g.runTime / 60);
    const ss = String(Math.floor(g.runTime % 60)).padStart(2, '0');
    this.text(`TIME ${mm}:${ss}`, W - 24, 40, 26, PARCH, 'right');
    this.text(`DEATHS ${g.deaths}`, W - 24, 70, 26, PARCH, 'right');

    // mythical slots (the Starforged Set)
    const stars = STAR_PIECES.filter((p) => g.gear.star[p]).length;
    this.text('STARFORGED SET', W - 24, 104, 13, 'rgba(246,236,216,0.6)', 'right');
    for (let i = 0; i < MYTHIC_KEYS.length; i++) {
      const key = MYTHIC_KEYS[i];
      const x = W - 24 - 34 * (3 - i);
      const have = (g.inv[key] || 0) > 0;
      ctx.strokeStyle = have ? ORE_INFO[key].color : 'rgba(255,255,255,0.22)';
      ctx.fillStyle = have ? ORE_INFO[key].color : 'rgba(255,255,255,0.06)';
      roundRect(ctx, x, 112, 24, 24, 5);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    this.text(`${stars}/3`, W - 24, 156, 15, stars === 3 ? CYAN : 'rgba(246,236,216,0.6)', 'right');

    // hotbar name + slots
    const slot = 56, gap = 7;
    const total = HOTBAR.length * slot + (HOTBAR.length - 1) * gap;
    const bx = (W - total) / 2;
    const by = this.h - slot - 26;
    const entry = HOTBAR[g.hotbar];
    this.text(entry.label.toUpperCase(), W / 2, by - 18, 34, '#ffffff', 'center', 800, 'rgba(0,0,0,0.85)');
    for (let i = 0; i < HOTBAR.length; i++) {
      const x = bx + i * (slot + gap);
      const sel = i === g.hotbar;
      ctx.save();
      ctx.fillStyle = sel ? 'rgba(30,34,40,0.82)' : 'rgba(16,18,22,0.66)';
      roundRect(ctx, x, by, slot, slot, 8);
      ctx.fill();
      ctx.strokeStyle = sel ? '#ffffff' : 'rgba(255,255,255,0.22)';
      ctx.lineWidth = sel ? 3 : 1.5;
      if (sel) { ctx.shadowColor = 'rgba(255,230,180,0.8)'; ctx.shadowBlur = 14; }
      ctx.stroke();
      ctx.restore();
      this.icon(HOTBAR[i].block, x + 8, by + 8, slot - 16);
      const count = g.inv[HOTBAR[i].inv] || 0;
      this.text(String(count), x + slot - 6, by + slot - 5, 13, count > 0 ? '#ffffff' : '#ff8a7a', 'right');
      this.text(String(i + 1), x + 5, by + 14, 12, 'rgba(255,255,255,0.45)');
      this.rects['slot' + i] = { x, y: by, w: slot, h: slot };
    }

    if (g.nearForge) {
      this.text('E  —  OPEN THE FORGE', W / 2, by - 58, 20, GOLD, 'center', 700, 'rgba(255,170,60,0.8)');
    }
    if (g.pouch) {
      this.text('A pouch of ores is waiting where you fell', W / 2, 92, 16, '#ffb38a', 'center');
    }

    this.crosshair(g);
    this.enemyBars(g);
    this.popups(g);

    // toasts
    let ty = this.h - 190;
    for (let i = g.toasts.length - 1; i >= 0; i--) {
      const t = g.toasts[i];
      ctx.globalAlpha = Math.min(1, t.life);
      this.text(t.text, W / 2, ty, 18, t.color, 'center');
      ty -= 26;
    }
    ctx.globalAlpha = 1;

    if (g.benchText) {
      this.text(g.benchText, W / 2, 130, 20, '#ffffff', 'center');
    }
  }

  crosshair(g) {
    const ctx = this.ctx;
    const x = this.w / 2, y = this.h / 2;
    const active = g.target && (g.target.block || g.target.enemy);
    const col = active ? '#fff6d8' : 'rgba(255,255,255,0.85)';
    ctx.save();
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(x - 12, y); ctx.lineTo(x - 4, y);
    ctx.moveTo(x + 4, y); ctx.lineTo(x + 12, y);
    ctx.moveTo(x, y - 12); ctx.lineTo(x, y - 4);
    ctx.moveTo(x, y + 4); ctx.lineTo(x, y + 12);
    ctx.stroke();
    ctx.strokeStyle = col;
    ctx.lineWidth = 2;
    ctx.shadowColor = active ? '#ffd08a' : 'transparent';
    ctx.shadowBlur = active ? 10 : 0;
    ctx.stroke();
    ctx.restore();

    if (g.mining.progress > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255,225,150,0.95)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(x, y, 24, -Math.PI / 2, -Math.PI / 2 + g.mining.progress * 6.283);
      ctx.stroke();
      ctx.restore();
    }
  }

  enemyBars(g) {
    const ctx = this.ctx;
    for (const e of g.enemies) {
      const p = g.renderer.project(e.x, e.y + 0.9, e.z);
      if (!p || p.w > 90) continue;
      const w = 46, h = 5;
      const hp = Math.max(0, e.hp / e.maxHp);
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      roundRect(ctx, p.x - w / 2, p.y, w, h, 2);
      ctx.fill();
      ctx.fillStyle = hp > 0.5 ? '#7dff9a' : hp > 0.25 ? '#ffd05a' : '#ff5a5a';
      roundRect(ctx, p.x - w / 2, p.y, w * hp, h, 2);
      ctx.fill();
      if (p.w < 24) this.text(e.def.name, p.x, p.y - 6, 11, 'rgba(255,255,255,0.8)', 'center');
    }
  }

  popups(g) {
    for (let i = 0; i < g.popups.length; i++) {
      const p = g.popups[i];
      if (p.life <= 0) continue;
      const s = g.renderer.project(p.x, p.y, p.z);
      if (!s) continue;
      this.ctx.globalAlpha = Math.min(1, p.life * 1.6);
      this.text(p.text, s.x, s.y, p.size, p.color, 'center', 800, 'rgba(0,0,0,0.9)');
      this.ctx.globalAlpha = 1;
    }
  }

  // ---------------------------------------------------------------- title --
  title(g) {
    const ctx = this.ctx;
    const W = this.w, H = this.h;
    ctx.save();
    const vg = ctx.createLinearGradient(0, 0, 0, H);
    vg.addColorStop(0, 'rgba(6,10,16,0.42)');
    vg.addColorStop(0.55, 'rgba(6,10,16,0.10)');
    vg.addColorStop(1, 'rgba(6,10,16,0.70)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = '900 128px "Trebuchet MS", sans-serif';
    ctx.shadowColor = 'rgba(255,170,60,0.85)';
    ctx.shadowBlur = 46;
    const lg = ctx.createLinearGradient(0, H * 0.12, 0, H * 0.30);
    lg.addColorStop(0, '#fff6dd');
    lg.addColorStop(0.55, '#ffcf7a');
    lg.addColorStop(1, '#e08a35');
    ctx.fillStyle = lg;
    ctx.fillText('moopix', W / 2, H * 0.245);
    ctx.restore();
    this.text('MINE THE ISLES  ·  FORGE THE STAR  ·  FALL UPWARD', W / 2, H * 0.30, 17, 'rgba(246,236,216,0.86)', 'center', 700, 'rgba(0,0,0,0.8)');

    const bw = 260, bh = 62, bx = (W - bw) / 2, by = H * 0.36;
    ctx.save();
    ctx.fillStyle = 'rgba(255,196,110,0.96)';
    roundRect(ctx, bx, by, bw, bh, 31);
    ctx.shadowColor = 'rgba(255,170,60,0.9)';
    ctx.shadowBlur = 30;
    ctx.fill();
    ctx.restore();
    this.text('START', W / 2, by + 42, 30, '#2a1a08', 'center', 900);
    this.rects.start = { x: bx, y: by, w: bw, h: bh };

    const cy = H * 0.50;
    this.panel(W / 2 - 360, cy, 720, 196, 0.5);
    const rows = [
      ['MOVE', 'W A S D  /  ARROWS'],
      ['JUMP', 'SPACE'],
      ['LOOK', 'MOUSE  (CLICK TO LOCK, ESC FREES)'],
      ['MINE / ATTACK', 'HOLD LEFT MOUSE'],
      ['PLACE', 'RIGHT MOUSE'],
      ['HOTBAR', '1 — 7   ·   WHEEL = ZOOM'],
      ['FORGE', 'E  (STAND AT THE FORGE)'],
      ['RESTART', 'R'],
    ];
    for (let i = 0; i < rows.length; i++) {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = W / 2 - 336 + col * 356;
      const y = cy + 46 + row * 38;
      this.text(rows[i][0], x, y, 14, 'rgba(255,208,138,0.9)');
      this.text(rows[i][1], x, y + 19, 13, 'rgba(246,236,216,0.72)', 'left', 500);
    }
    this.text('Dig down for gold and emberite. Build up past the flip line and the sky',
      W / 2, H - 76, 15, 'rgba(246,236,216,0.62)', 'center', 500);
    this.text('takes you: gravity turns, the isles hang upside down, their rims crumble.',
      W / 2, H - 56, 15, 'rgba(246,236,216,0.62)', 'center', 500);
    this.text('Forge all three Starforged pieces to win.', W / 2, H - 32, 15, GOLD, 'center');
  }

  // ---------------------------------------------------------------- forge --
  forge(g) {
    const ctx = this.ctx;
    const W = this.w, H = this.h;
    ctx.save();
    ctx.fillStyle = 'rgba(6,9,13,0.72)';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    const pw = 880, ph = Math.min(H - 40, 592);
    const px = (W - pw) / 2, py = (H - ph) / 2;
    this.panel(px, py, pw, ph, 0.9);
    this.text('THE FORGE', px + 28, py + 50, 32, GOLD, 'left', 800, 'rgba(255,150,40,0.8)');
    this.text('E / ESC to leave', px + pw - 28, py + 44, 14, 'rgba(246,236,216,0.6)', 'right');

    let ox = px + 28;
    for (const key of ORE_KEYS) {
      const info = ORE_INFO[key];
      ctx.fillStyle = info.color;
      roundRect(ctx, ox, py + 66, 12, 12, 3);
      ctx.fill();
      this.text(`${info.name} ${g.inv[key] || 0}`, ox + 18, py + 78, 13, 'rgba(246,236,216,0.86)');
      ox += 138;
    }

    const cols = 3, cw = (pw - 56 - (cols - 1) * 14) / cols, ch = 96;
    for (let i = 0; i < RECIPES.length; i++) {
      const r = RECIPES[i];
      const col = i % cols, row = Math.floor(i / cols);
      const x = px + 28 + col * (cw + 14);
      const y = py + 104 + row * (ch + 12);
      const owned = (r.star && g.gear.star[r.star])
        || (r.gear && g.gear[r.gear] >= r.tier) || (r.once && g.heartsCrafted);
      const afford = !owned && canAfford(g.inv, r.cost);
      ctx.save();
      ctx.fillStyle = owned ? 'rgba(60,110,80,0.30)' : afford ? 'rgba(255,190,110,0.13)' : 'rgba(255,255,255,0.045)';
      roundRect(ctx, x, y, cw, ch, 8);
      ctx.fill();
      ctx.strokeStyle = owned ? 'rgba(140,255,190,0.5)' : afford ? 'rgba(255,208,138,0.65)' : 'rgba(255,255,255,0.13)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
      this.text(r.name, x + 12, y + 26, 15, owned ? '#a9ffd0' : afford ? '#fff2d2' : 'rgba(246,236,216,0.6)');
      this.text(r.desc, x + 12, y + 46, 11, 'rgba(246,236,216,0.5)', 'left', 500);
      this.text(costText(r.cost), x + 12, y + 68, 11, afford ? GOLD : '#ff9a8a', 'left', 600);
      this.text(owned ? 'FORGED' : afford ? 'CLICK TO FORGE' : 'NEED MORE ORES',
        x + 12, y + 87, 11, owned ? '#a9ffd0' : afford ? '#ffffff' : 'rgba(255,255,255,0.35)', 'left', 700);
      this.rects['recipe' + i] = { x, y, w: cw, h: ch };
    }

    // footer sits clear of the last card row
    ctx.save();
    ctx.strokeStyle = 'rgba(255,208,138,0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px + 24, py + ph - 44);
    ctx.lineTo(px + pw - 24, py + ph - 44);
    ctx.stroke();
    ctx.restore();
    const stars = STAR_PIECES.filter((p) => g.gear.star[p]).length;
    this.text(`STARFORGED SET  ${stars}/3`, px + pw - 28, py + ph - 18, 18, stars === 3 ? CYAN : GOLD, 'right', 800);
    this.text('Sunstone · Emberite · Sky-Crystal — one piece from each world', px + 28, py + ph - 19, 13, 'rgba(246,236,216,0.55)', 'left', 500);
  }

  // ----------------------------------------------------------- end screens --
  endScreen(g) {
    const ctx = this.ctx;
    const W = this.w, H = this.h;
    const won = g.state === 'won';
    ctx.save();
    const vg = ctx.createRadialGradient(W / 2, H / 2, 60, W / 2, H / 2, W * 0.7);
    vg.addColorStop(0, won ? 'rgba(20,40,50,0.72)' : 'rgba(40,10,10,0.72)');
    vg.addColorStop(1, 'rgba(4,6,10,0.94)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    this.text(won ? 'THE STARFORGED SET' : 'THE ISLES TOOK YOU', W / 2, H * 0.30, 54,
      won ? CYAN : '#ff8a7a', 'center', 900, won ? 'rgba(90,220,255,0.8)' : 'rgba(255,80,80,0.7)');
    this.text(won ? 'Pickaxe, sword and armor — all three mythical ores, one legend.'
      : `You fell with ${g.deaths} death${g.deaths === 1 ? '' : 's'} on the clock.`,
      W / 2, H * 0.30 + 40, 18, 'rgba(246,236,216,0.82)', 'center', 500);
    this.text(`SCORE ${g.score}   ·   MINED ${g.mined}   ·   TIME ${Math.floor(g.runTime / 60)}:${String(Math.floor(g.runTime % 60)).padStart(2, '0')}`,
      W / 2, H * 0.46, 20, GOLD, 'center');

    const bw = 240, bh = 58, bx = (W - bw) / 2, by = H * 0.54;
    ctx.save();
    ctx.fillStyle = won ? 'rgba(140,240,255,0.95)' : 'rgba(255,196,110,0.95)';
    roundRect(ctx, bx, by, bw, bh, 29);
    ctx.shadowColor = won ? 'rgba(90,220,255,0.9)' : 'rgba(255,170,60,0.9)';
    ctx.shadowBlur = 26;
    ctx.fill();
    ctx.restore();
    this.text('RESTART  (R)', W / 2, by + 38, 24, '#20160a', 'center', 900);
    this.rects.restart = { x: bx, y: by, w: bw, h: bh };
  }
}
