// hud.js - the DOM layer: crosshair, hotbar, counters, gravity indicator,
// health, objective, toasts, the forge menu, the loading and win screens.

import { BLOCKS, HOTBAR, ORE_LIST, ORES } from './blocks.js';
import { buildAtlas, ATLAS_COLS, TILE_SIZE } from './atlas.js';

const $ = (id) => document.getElementById(id);

export class Hud {
  constructor() {
    this.el = {
      hud: $('hud'),
      crosshair: $('crosshair'),
      minebar: $('minebar'),
      mineFill: $('minebar-fill'),
      hotbar: $('hotbar'),
      hotbarName: $('hotbar-name'),
      pack: $('pack'),
      packCount: $('pack-count'),
      time: $('stat-time'),
      deaths: $('stat-deaths'),
      mined: $('stat-mined'),
      placed: $('stat-placed'),
      gravity: $('gravity'),
      gravityLabel: $('gravity-label'),
      healthFill: $('health-fill'),
      healthText: $('health-text'),
      objWeapon: $('obj-weapon'),
      objArmor: $('obj-armor'),
      objMythic: $('obj-mythic'),
      toast: $('toast'),
      forge: $('forge'),
      forgeList: $('forge-list'),
      forgeOres: $('forge-ores'),
      forgeClose: $('forge-close'),
      forgeTitle: $('forge-title'),
      loading: $('loading'),
      loadingFill: $('loading-fill'),
      loadingText: $('loading-text'),
      win: $('win'),
      winStats: $('win-stats'),
      winClose: $('win-close'),
      vignette: $('vignette'),
      lockHint: $('lock-hint'),
      hint: $('hint'),
      placeError: $('place-error'),
    };
    this.slots = [];
    this.packRows = new Map();
    this.lastHotbarKey = '';
    this.lastPackKey = '';
    this.lastStats = '';
    this.lastGravity = null;
    this.lastHealth = -1;
    this.toastTimer = 0;
    this.onForgeCraft = null;
    this.onForgeClose = null;
    this.el.forgeClose.addEventListener('click', () => {
      if (this.onForgeClose) this.onForgeClose();
    });
    this.buildHotbar();
    this.buildPack();
  }

  // ------------------------------------------------------------ hotbar

  buildHotbar() {
    let atlas = null;
    try {
      atlas = buildAtlas();
    } catch (err) {
      atlas = null;
    }
    this.el.hotbar.innerHTML = '';
    this.slots = HOTBAR.map((id, i) => {
      const slot = document.createElement('button');
      slot.className = 'slot';
      slot.type = 'button';
      slot.setAttribute('aria-label', BLOCKS[id].name);
      const icon = document.createElement('canvas');
      icon.width = 40;
      icon.height = 40;
      icon.className = 'slot-icon';
      const ctx = icon.getContext('2d');
      ctx.imageSmoothingEnabled = false;
      if (atlas) {
        const tile = BLOCKS[id].tiles[0];
        const sx = (tile % ATLAS_COLS) * TILE_SIZE;
        const sy = ((tile / ATLAS_COLS) | 0) * TILE_SIZE;
        ctx.drawImage(atlas, sx, sy, TILE_SIZE, TILE_SIZE, 0, 0, 40, 40);
      } else {
        ctx.fillStyle = BLOCKS[id].color;
        ctx.fillRect(0, 0, 40, 40);
      }
      const key = document.createElement('span');
      key.className = 'slot-key';
      key.textContent = String(i + 1);
      const count = document.createElement('span');
      count.className = 'slot-count';
      count.textContent = '0';
      slot.appendChild(icon);
      slot.appendChild(key);
      slot.appendChild(count);
      slot.addEventListener('click', () => {
        if (this.onSlotPick) this.onSlotPick(i);
      });
      this.el.hotbar.appendChild(slot);
      return { slot, count };
    });
  }

  setHotbar(blocks, selected) {
    const key = HOTBAR.map((id) => blocks[id] || 0).join(',') + '|' + selected;
    if (key === this.lastHotbarKey) return;
    this.lastHotbarKey = key;
    HOTBAR.forEach((id, i) => {
      const s = this.slots[i];
      if (!s) return;
      s.count.textContent = String(blocks[id] || 0);
      s.slot.classList.toggle('active', i === selected);
      s.slot.classList.toggle('empty', (blocks[id] || 0) <= 0);
    });
    this.el.hotbarName.textContent = BLOCKS[HOTBAR[selected]].name;
  }

  // ------------------------------------------------------------ pack

  buildPack() {
    this.el.pack.innerHTML = '';
    for (const key of ORE_LIST) {
      const ore = ORES[key];
      const row = document.createElement('div');
      row.className = 'ore-row' + (ore.mythic ? ' mythic' : '');
      const sw = document.createElement('span');
      sw.className = 'ore-swatch';
      sw.style.background = ore.color;
      sw.style.boxShadow = `0 0 6px ${ore.glow}`;
      const name = document.createElement('span');
      name.className = 'ore-name';
      name.textContent = ore.name;
      const num = document.createElement('span');
      num.className = 'ore-num';
      num.textContent = '0';
      row.appendChild(sw);
      row.appendChild(name);
      row.appendChild(num);
      this.el.pack.appendChild(row);
      this.packRows.set(key, { row, num });
    }
    this.el.packCount = $('pack-total');
  }

  setOres(ores) {
    const key = ORE_LIST.map((k) => ores[k] || 0).join(',');
    if (key === this.lastPackKey) return;
    this.lastPackKey = key;
    let total = 0;
    for (const k of ORE_LIST) {
      const n = ores[k] || 0;
      total += n;
      const r = this.packRows.get(k);
      if (r) {
        r.num.textContent = String(n);
        r.row.classList.toggle('has', n > 0);
      }
    }
    if (this.el.packCount) this.el.packCount.textContent = String(total);
  }

  // ------------------------------------------------------------ stats

  setStats(stats) {
    const key = `${stats.time}|${stats.deaths}|${stats.mined}|${stats.placed}`;
    if (key === this.lastStats) return;
    this.lastStats = key;
    this.el.time.textContent = stats.time;
    this.el.deaths.textContent = String(stats.deaths);
    this.el.mined.textContent = String(stats.mined);
    this.el.placed.textContent = String(stats.placed);
  }

  setGravity(up) {
    if (this.lastGravity === up) return;
    this.lastGravity = up;
    this.el.gravity.classList.toggle('up', up);
    this.el.gravityLabel.textContent = up ? 'GRAVITY UP' : 'GRAVITY DOWN';
    this.el.gravity.setAttribute('title', up ? 'You fall upward. Shift dives.' : 'Normal gravity.');
  }

  setHealth(hp, max) {
    const pct = Math.max(0, Math.min(1, hp / max));
    const key = Math.round(pct * 100);
    if (key === this.lastHealth) return;
    this.lastHealth = key;
    this.el.healthFill.style.width = `${pct * 100}%`;
    this.el.healthFill.classList.toggle('low', pct < 0.3);
    this.el.healthText.textContent = `${Math.ceil(hp)} / ${max}`;
  }

  setMining(progress, active) {
    if (!active || progress <= 0) {
      this.el.minebar.classList.remove('on');
      return;
    }
    this.el.minebar.classList.add('on');
    this.el.mineFill.style.width = `${Math.min(1, progress) * 100}%`;
  }

  setObjective(weapon, armor) {
    this.el.objWeapon.classList.toggle('done', weapon.done);
    this.el.objWeapon.querySelector('.obj-state').textContent = weapon.done ? 'FORGED' : 'not forged';
    this.el.objArmor.classList.toggle('done', armor.done);
    this.el.objArmor.querySelector('.obj-state').textContent = armor.done ? 'FORGED' : 'not forged';
  }

  setMythicCounts(ores) {
    const key = 'sunstone,emberite,skycrystal'.split(',').map((k) => ores[k] || 0).join(',');
    if (key === this.lastMythic) return;
    this.lastMythic = key;
    this.el.objMythic.innerHTML = '';
    for (const k of ['sunstone', 'emberite', 'skycrystal']) {
      const chip = document.createElement('span');
      chip.className = 'mythic-chip';
      chip.style.color = ORES[k].glow;
      chip.textContent = `${ORES[k].name} ${ores[k] || 0}`;
      this.el.objMythic.appendChild(chip);
    }
  }

  setHint(text) {
    if (this.el.hint.textContent !== text) this.el.hint.textContent = text;
  }

  toast(text, kind = '') {
    const el = this.el.toast;
    el.textContent = text;
    el.className = 'show ' + kind;
    this.toastTimer = 2.6;
  }

  showDeath(cause) {
    const el = $('death');
    if (!el) return;
    const why = el.querySelector('.death-cause');
    if (why) why.textContent = cause;
    el.classList.remove('hidden');
  }

  hideDeath() {
    const el = $('death');
    if (el) el.classList.add('hidden');
  }

  flashDamage() {
    const v = this.el.vignette;
    v.classList.remove('flash');
    void v.offsetWidth;
    v.classList.add('flash');
  }

  placeError() {
    const e = this.el.placeError;
    e.classList.remove('show');
    void e.offsetWidth;
    e.classList.add('show');
  }

  tick(dt) {
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.el.toast.classList.remove('show');
    }
  }

  // ------------------------------------------------------------ screens

  setLoading(pct, text) {
    this.el.loading.classList.remove('hidden');
    this.el.loadingFill.style.width = `${Math.round(pct * 100)}%`;
    if (text) this.el.loadingText.textContent = text;
  }

  hideLoading() {
    this.el.loading.classList.add('hidden');
  }

  showLockHint(show) {
    this.el.lockHint.classList.toggle('hidden', !show);
  }

  showForge(view) {
    this.el.forge.classList.remove('hidden');
    this.el.forgeList.innerHTML = '';
    this.el.forgeOres.innerHTML = '';
    const gear = $('forge-gear');
    if (gear) {
      gear.innerHTML = `Wielding <b>${view.gear.split('  ·  ')[0] || 'Bare Hands'}</b> · wearing <b>${view.gear.split('  ·  ')[1] || 'None'}</b>`;
    }
    for (const k of ORE_LIST) {
      const chip = document.createElement('span');
      chip.className = 'forge-ore' + (ORES[k].mythic ? ' mythic' : '');
      chip.innerHTML = `<i style="background:${ORES[k].color}"></i>${ORES[k].name} <b>${view.ores[k] || 0}</b>`;
      this.el.forgeOres.appendChild(chip);
    }
    const groups = [
      ['weapon', 'Weapons'],
      ['armor', 'Armour'],
      ['legendary', 'Legendary'],
    ];
    for (const [kind, title] of groups) {
      const list = view.recipes.filter((r) => r.kind === kind);
      if (list.length === 0) continue;
      const head = document.createElement('div');
      head.className = 'forge-group';
      head.textContent = title;
      this.el.forgeList.appendChild(head);
      for (const r of list) {
        const row = document.createElement('div');
        row.className = 'recipe' + (r.forged ? ' forged' : '') + (r.kind === 'legendary' ? ' legendary' : '');
        const info = document.createElement('div');
        info.className = 'recipe-info';
        const name = document.createElement('div');
        name.className = 'recipe-name';
        name.textContent = r.name;
        const blurb = document.createElement('div');
        blurb.className = 'recipe-blurb';
        blurb.textContent = r.blurb;
        info.appendChild(name);
        info.appendChild(blurb);
        const cost = document.createElement('div');
        cost.className = 'recipe-cost';
        for (const [k, n] of Object.entries(r.cost)) {
          const chip = document.createElement('span');
          chip.className = 'cost' + ((view.ores[k] || 0) >= n ? ' ok' : '');
          chip.innerHTML = `<i style="background:${ORES[k].color}"></i>${n}`;
          cost.appendChild(chip);
        }
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'craft-btn';
        btn.textContent = r.forged ? 'FORGED' : r.affordable ? 'FORGE' : 'NEED ORE';
        btn.disabled = r.forged || !r.affordable;
        btn.addEventListener('click', () => {
          if (this.onForgeCraft) this.onForgeCraft(r.id);
        });
        row.appendChild(info);
        row.appendChild(cost);
        row.appendChild(btn);
        this.el.forgeList.appendChild(row);
      }
    }
  }

  hideForge() {
    this.el.forge.classList.add('hidden');
  }

  forgeOpen() {
    return !this.el.forge.classList.contains('hidden');
  }

  showWin(stats) {
    this.el.win.classList.remove('hidden');
    this.el.winStats.innerHTML = `
      <div><span>Time</span><b>${stats.time}</b></div>
      <div><span>Deaths</span><b>${stats.deaths}</b></div>
      <div><span>Blocks mined</span><b>${stats.mined}</b></div>
      <div><span>Blocks placed</span><b>${stats.placed}</b></div>
      <div><span>Creatures slain</span><b>${stats.kills}</b></div>`;
  }

  hideWin() {
    this.el.win.classList.add('hidden');
  }

  winOpen() {
    return !this.el.win.classList.contains('hidden');
  }
}
