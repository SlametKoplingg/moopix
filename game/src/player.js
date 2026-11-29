// player.js - first person body: walking, jumping, mouse look, voxel collision
// in either gravity direction, breaking and placing blocks, health.

import { B, BLOCKS, HOTBAR, ORES } from './blocks.js';
import { SKY_LINE, WX, WZ } from './world.js';

const HALF = 0.3;
const HEIGHT = 1.72;
const GRAVITY = 27;
const WALK = 5.2;
const SPRINT = 7.6;
const JUMP = 8.7;
const MAX_FALL = 38;

export class Player {
  constructor(world) {
    this.world = world;
    this.x = world.spawn.x;
    this.y = world.spawn.y;
    this.z = world.spawn.z;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.yaw = 0;
    this.pitch = -0.08;
    this.onGround = false;
    this.gravityUp = false;
    this.health = 100;
    this.maxHealth = 100;
    this.dead = false;
    this.hurt = 0;
    this.invuln = 0;
    this.regen = 0;
    this.sprinting = false;
    this.bob = 0;

    this.ores = {};
    for (const k of Object.keys(ORES)) this.ores[k] = 0;
    this.blocks = {};
    for (const id of Object.values(B)) this.blocks[id] = 0;
    this.blocks[B.STONE] = 24;
    this.blocks[B.DIRT] = 16;
    this.blocks[B.GRASS] = 8;
    this.blocks[B.WOOD] = 12;
    this.blocks[B.LEAVES] = 6;
    this.blocks[B.SAND] = 8;

    this.hotbar = 0;
    this.target = null;
    this.mineProgress = 0;
    this.mineKey = '';
    this.mineX = 0;
    this.mineY = 0;
    this.mineZ = 0;

    this.weaponName = 'Bare Hands';
    this.weaponDamage = 6;
    this.weaponMining = 1;
    this.armorName = 'None';
    this.armorReduction = 0;

    this.mined = 0;
    this.placed = 0;
    this.onBreak = null;
    this.onPlace = null;
    this.onAttack = null;
  }

  // ------------------------------------------------------------ view

  eyeY() {
    return this.gravityUp ? this.y + 0.26 : this.y + 1.62;
  }

  camera() {
    return {
      x: this.x,
      y: this.eyeY(),
      z: this.z,
      yaw: this.yaw,
      pitch: this.pitch,
      fov: 74,
    };
  }

  look(dx, dy) {
    const sens = 0.0022;
    this.yaw -= dx * sens;
    this.pitch = Math.max(-1.54, Math.min(1.54, this.pitch - dy * sens));
  }

  lookVector() {
    const cp = Math.cos(this.pitch);
    return [-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp];
  }

  selectedBlock() {
    return HOTBAR[this.hotbar] || B.STONE;
  }

  selectSlot(i) {
    if (i >= 0 && i < HOTBAR.length) this.hotbar = i;
  }

  cycleSlot(dir) {
    this.hotbar = (this.hotbar + dir + HOTBAR.length) % HOTBAR.length;
  }

  // ------------------------------------------------------------ collision

  collidesAt(x, y, z) {
    const w = this.world;
    const x0 = Math.floor(x - HALF);
    const x1 = Math.floor(x + HALF);
    const z0 = Math.floor(z - HALF);
    const z1 = Math.floor(z + HALF);
    const y0 = Math.floor(y + 0.001);
    const y1 = Math.floor(y + HEIGHT - 0.001);
    for (let by = y0; by <= y1; by++) {
      for (let bz = z0; bz <= z1; bz++) {
        for (let bx = x0; bx <= x1; bx++) {
          const id = w.get(bx, by, bz);
          if (BLOCKS[id] && BLOCKS[id].solid) return true;
        }
      }
    }
    return false;
  }

  /** Moves along one axis in <=0.3 steps, stopping at the first colliding step. */
  moveAxis(axis, amount) {
    if (amount === 0) return false;
    const steps = Math.max(1, Math.ceil(Math.abs(amount) / 0.3));
    const step = amount / steps;
    for (let i = 0; i < steps; i++) {
      const nx = this.x + (axis === 0 ? step : 0);
      const ny = this.y + (axis === 1 ? step : 0);
      const nz = this.z + (axis === 2 ? step : 0);
      if (this.collidesAt(nx, ny, nz)) {
        return true;
      }
      this.x = nx;
      this.y = ny;
      this.z = nz;
    }
    return false;
  }

  setGravity(up) {
    if (this.gravityUp === up) return false;
    this.gravityUp = up;
    this.onGround = false;
    return true;
  }

  // ------------------------------------------------------------ update

  update(dt, input, world) {
    this.world = world || this.world;
    this.hurt = Math.max(0, this.hurt - dt * 2.2);
    this.invuln = Math.max(0, this.invuln - dt);
    this.regen += dt;

    if (this.health < this.maxHealth && this.regen > 9) {
      this.health = Math.min(this.maxHealth, this.health + dt * 3.5);
    }
    if (this.health < 0) this.health = 0;

    const g = this.gravityUp ? 1 : -1;
    const space = input.jump;
    const dive = this.gravityUp && input.sprint;

    // horizontal wish direction relative to yaw
    let f = (input.forward ? 1 : 0) - (input.backward ? 1 : 0);
    let s = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    if (f === 0 && s === 0) {
      f = 0;
      s = 0;
    }
    const cy = Math.cos(this.yaw);
    const sy = Math.sin(this.yaw);
    let wx = -sy * f + cy * s;
    let wz = -cy * f - sy * s;
    const wl = Math.hypot(wx, wz);
    if (wl > 0) {
      wx /= wl;
      wz /= wl;
    }
    this.sprinting = input.sprint && !this.gravityUp && f > 0;
    const speed = (this.sprinting ? SPRINT : WALK) * (this.gravityUp ? 0.9 : 1);
    const accel = this.onGround ? 46 : 16;
    const k = Math.min(1, accel * dt);
    this.vx += (wx * speed - this.vx) * k;
    this.vz += (wz * speed - this.vz) * k;

    // gravity along the current direction, plus jump and dive
    this.vy += GRAVITY * g * dt;
    if (dive) this.vy -= 34 * dt;
    if (space && this.onGround) {
      this.vy = -JUMP * g;
      this.onGround = false;
    }
    this.vy = Math.max(-MAX_FALL, Math.min(MAX_FALL, this.vy));

    // move, with a one-block step assist on ledges
    this.onGround = false;

    const hitX = this.moveAxis(0, this.vx * dt);
    if (hitX) {
      if (this.tryStep(this.vx * dt, 0)) {
        /* stepped */
      } else {
        this.vx = 0;
      }
    }
    const hitZ = this.moveAxis(2, this.vz * dt);
    if (hitZ) {
      if (this.tryStep(0, this.vz * dt)) {
        /* stepped */
      } else {
        this.vz = 0;
      }
    }
    const hitY = this.moveAxis(1, this.vy * dt);
    if (hitY) {
      if (this.vy * g > 0) this.onGround = true;
      this.vy = 0;
    }
    // head bob for feel
    const hspeed = Math.hypot(this.vx, this.vz);
    this.bob += dt * hspeed * 1.6;

    // world bounds: never leave the slab horizontally
    this.x = Math.max(0.4, Math.min(WX - 0.4, this.x));
    this.z = Math.max(0.4, Math.min(WZ - 0.4, this.z));

    this.target = this.raycast(6);
    this.updateMining(dt, input.mine);
  }

  /** Tries to lift (or drop, when upside down) one block and re-apply the move. */
  tryStep(dx, dz) {
    const g = this.gravityUp ? 1 : -1;
    const ny = this.y - g * 1.02;
    if (this.collidesAt(this.x, ny, this.z)) return false;
    const nx = this.x + dx;
    const nz = this.z + dz;
    if (this.collidesAt(nx, ny, nz)) return false;
    if (this.collidesAt(nx, this.y, nz)) return false;
    this.x = nx;
    this.y = ny;
    this.z = nz;
    return true;
  }

  // ------------------------------------------------------------ raycast

  raycast(maxDist = 6) {
    const w = this.world;
    const [dx, dy, dz] = this.lookVector();
    let x = Math.floor(this.x);
    let y = Math.floor(this.eyeY());
    let z = Math.floor(this.z);
    const stepX = dx > 0 ? 1 : -1;
    const stepY = dy > 0 ? 1 : -1;
    const stepZ = dz > 0 ? 1 : -1;
    const absX = Math.abs(dx) < 1e-8 ? 1e-8 : Math.abs(dx);
    const absY = Math.abs(dy) < 1e-8 ? 1e-8 : Math.abs(dy);
    const absZ = Math.abs(dz) < 1e-8 ? 1e-8 : Math.abs(dz);
    let tMaxX = ((dx > 0 ? x + 1 - this.x : this.x - x) || 1e-8) / absX;
    let tMaxY = ((dy > 0 ? y + 1 - this.eyeY() : this.eyeY() - y) || 1e-8) / absY;
    let tMaxZ = ((dz > 0 ? z + 1 - this.z : this.z - z) || 1e-8) / absZ;
    const tDeltaX = 1 / absX;
    const tDeltaY = 1 / absY;
    const tDeltaZ = 1 / absZ;
    let nx = 0;
    let ny = 0;
    let nz = 0;
    let t = 0;
    for (let i = 0; i < 80; i++) {
      const id = w.get(x, y, z);
      const def = BLOCKS[id];
      if (id !== B.AIR && def && !def.liquid) {
        return { x, y, z, id, nx, ny, nz, dist: t };
      }
      if (tMaxX < tMaxY && tMaxX < tMaxZ) {
        x += stepX;
        t = tMaxX;
        tMaxX += tDeltaX;
        nx = -stepX;
        ny = 0;
        nz = 0;
      } else if (tMaxY < tMaxZ) {
        y += stepY;
        t = tMaxY;
        tMaxY += tDeltaY;
        nx = 0;
        ny = -stepY;
        nz = 0;
      } else {
        z += stepZ;
        t = tMaxZ;
        tMaxZ += tDeltaZ;
        nx = 0;
        ny = 0;
        nz = -stepZ;
      }
      if (t > maxDist) break;
    }
    return null;
  }

  // ------------------------------------------------------------ mining / placing

  updateMining(dt, mine) {
    const t = this.target;
    if (!mine || !t) {
      this.mineProgress = 0;
      this.mineKey = '';
      return;
    }
    const def = BLOCKS[t.id];
    if (!def || def.hardness <= 0) {
      this.mineProgress = 0;
      this.mineKey = '';
      return;
    }
    const key = `${t.x},${t.y},${t.z}`;
    if (key !== this.mineKey) {
      this.mineKey = key;
      this.mineProgress = 0;
    }
    const speed = this.weaponMining;
    this.mineProgress += (dt * speed) / def.hardness;
    this.mineX = t.x;
    this.mineY = t.y;
    this.mineZ = t.z;
    if (this.mineProgress >= 1) {
      this.mineProgress = 0;
      this.mineKey = '';
      this.breakBlock(t.x, t.y, t.z, t.id);
    }
  }

  breakBlock(x, y, z, id) {
    const def = BLOCKS[id];
    if (!def) return null;
    this.world.set(x, y, z, B.AIR);
    // cross blocks sitting on top of the broken block fall away
    const above = this.world.get(x, y + 1, z);
    if (above === B.FLOWER || above === B.TALLGRASS) this.world.set(x, y + 1, z, B.AIR);
    this.mined++;
    const drops = [];
    if (def.drop) {
      for (const d of def.drop) {
        if (d.ore) {
          this.ores[d.ore] = (this.ores[d.ore] || 0) + 1;
          drops.push({ ore: d.ore, block: ORES[d.ore].block });
        } else if (d.block !== undefined) {
          this.blocks[d.block] = (this.blocks[d.block] || 0) + 1;
          drops.push({ block: d.block });
        }
      }
    }
    if (this.onBreak) this.onBreak(x, y, z, id, drops);
    return drops;
  }

  placeBlock() {
    const t = this.target;
    if (!t) return { ok: false, reason: 'nothing' };
    const x = t.x + t.nx;
    const y = t.y + t.ny;
    const z = t.z + t.nz;
    const id = this.selectedBlock();
    const def = BLOCKS[id];
    if (!def || !def.solid) return { ok: false, reason: 'nothing' };
    if ((this.blocks[id] || 0) <= 0) return { ok: false, reason: 'empty' };
    if (this.world.get(x, y, z) !== B.AIR && this.world.get(x, y, z) !== B.TALLGRASS && this.world.get(x, y, z) !== B.FLOWER) {
      return { ok: false, reason: 'blocked' };
    }
    // never place a block inside yourself
    if (
      x + 1 > this.x - HALF &&
      x < this.x + HALF &&
      z + 1 > this.z - HALF &&
      z < this.z + HALF &&
      y + 1 > this.y &&
      y < this.y + HEIGHT
    ) {
      return { ok: false, reason: 'self' };
    }
    if (!this.world.set(x, y, z, id)) return { ok: false, reason: 'blocked' };
    this.blocks[id]--;
    this.placed++;
    if (this.onPlace) this.onPlace(x, y, z, id);
    return { ok: true, x, y, z, id };
  }

  // ------------------------------------------------------------ health

  takeDamage(amount, cause = 'hit') {
    if (this.dead || this.invuln > 0) return false;
    const dealt = amount * (1 - this.armorReduction);
    this.health -= dealt;
    this.hurt = 0.6;
    this.invuln = 0.5;
    this.regen = 0;
    if (this.health <= 0) {
      this.health = 0;
      this.dead = true;
      return true;
    }
    return false;
  }

  heal(n) {
    this.health = Math.min(this.maxHealth, this.health + n);
  }

  respawn(x, y, z) {
    this.x = x;
    this.y = y;
    this.z = z;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.yaw = 0;
    this.pitch = -0.08;
    this.health = this.maxHealth;
    this.dead = false;
    this.hurt = 0;
    this.invuln = 1.2;
    this.gravityUp = false;
    this.target = null;
    this.mineProgress = 0;
    this.mineKey = '';
  }

  inSky() {
    return this.y + HEIGHT * 0.5 >= SKY_LINE;
  }
}
