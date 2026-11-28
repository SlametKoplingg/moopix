// entities.js — the miner (whose gravity flips in the sky) and one enemy per
// zone: surface edge-mites, cave bats and storm wisps above.

import {
  TILE, WORLD_H, GRAVITY, MOVE_SPEED, JUMP_VELOCITY, PLAYER_W, PLAYER_H,
} from './world.js';

export class Player {
  constructor(x, y) {
    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;
    this.w = PLAYER_W;
    this.h = PLAYER_H;
    this.onGround = false;
    this.gravityDir = 1;
    this.facing = 1;
    this.walk = 0;
    this.mineAnim = 0;
    this.swing = 0;
    this.invuln = 0;
    this.coyote = 0;
    this.flipped = false;
    this.dead = false;
  }

  get cx() { return this.x + this.w / 2; }
  get cy() { return this.y + this.h / 2; }
  get tx() { return Math.floor(this.cx / TILE); }
  get ty() { return Math.floor(this.cy / TILE); }

  update(dt, world, input, enabled) {
    this.invuln = Math.max(0, this.invuln - dt);
    this.mineAnim = Math.max(0, this.mineAnim - dt);
    this.swing = Math.max(0, this.swing - dt);
    if (!enabled) return;

    const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    if (dir !== 0) this.facing = dir;
    const wanted = dir * MOVE_SPEED;
    const grip = this.onGround ? 16 : 7;
    this.vx += (wanted - this.vx) * Math.min(1, grip * dt);
    if (Math.abs(this.vx) < 4) this.vx = 0;

    this.coyote = this.onGround ? 0.1 : Math.max(0, this.coyote - dt);
    if (input.jump && this.coyote > 0) {
      this.vy = -JUMP_VELOCITY * this.gravityDir;
      this.coyote = 0;
      this.onGround = false;
      input.jump = false;
    }

    this.vy += GRAVITY * this.gravityDir * dt;
    this.vy = Math.max(-1100, Math.min(1100, this.vy));
    this.onGround = false;
    this.slideX(dt, world);
    this.slideY(dt, world);
    if (Math.abs(this.vx) > 10 && this.onGround) this.walk += dt * 9;
    if (this.y > WORLD_H * TILE + 200) this.dead = true;
  }

  slideX(dt, world) {
    if (this.vx === 0) return;
    this.x += this.vx * dt;
    const top = Math.floor(this.y / TILE);
    const bottom = Math.floor((this.y + this.h - 1) / TILE);
    if (this.vx > 0) {
      const col = Math.floor((this.x + this.w - 1) / TILE);
      for (let row = top; row <= bottom; row++) {
        if (world.isSolid(col, row)) {
          this.x = col * TILE - this.w;
          this.vx = 0;
          break;
        }
      }
    } else {
      const col = Math.floor(this.x / TILE);
      for (let row = top; row <= bottom; row++) {
        if (world.isSolid(col, row)) {
          this.x = (col + 1) * TILE;
          this.vx = 0;
          break;
        }
      }
    }
  }

  slideY(dt, world) {
    this.y += this.vy * dt;
    const left = Math.floor(this.x / TILE);
    const right = Math.floor((this.x + this.w - 1) / TILE);
    if (this.vy > 0) {
      const row = Math.floor((this.y + this.h - 1) / TILE);
      for (let col = left; col <= right; col++) {
        if (world.isSolid(col, row)) {
          this.y = row * TILE - this.h;
          this.vy = 0;
          if (this.gravityDir === 1) this.onGround = true;
          break;
        }
      }
    } else if (this.vy < 0) {
      const row = Math.floor(this.y / TILE);
      for (let col = left; col <= right; col++) {
        if (world.isSolid(col, row)) {
          this.y = (row + 1) * TILE;
          this.vy = 0;
          if (this.gravityDir === -1) this.onGround = true;
          break;
        }
      }
    }
  }
}

class Enemy {
  constructor(x, y, hp, dmg, speed) {
    this.x = x;
    this.y = y;
    this.vx = 0;
    this.vy = 0;
    this.hp = hp;
    this.maxHp = hp;
    this.dmg = dmg;
    this.speed = speed;
    this.w = 18;
    this.h = 14;
    this.dead = false;
    this.flash = 0;
    this.phase = Math.random() * Math.PI * 2;
  }

  get cx() { return this.x + this.w / 2; }
  get cy() { return this.y + this.h / 2; }

  hurt(amount, knock) {
    this.hp -= amount;
    this.flash = 0.18;
    if (knock) {
      this.vx += knock[0];
      this.vy += knock[1];
    }
    if (this.hp <= 0) this.dead = true;
    return this.dead;
  }

  /** Ground walker used by mites: chase horizontally, hop over ledges. */
  crawl(dt, world, targetX) {
    this.flash = Math.max(0, this.flash - dt);
    const dir = targetX < this.cx ? -1 : 1;
    this.vx += (dir * this.speed - this.vx) * Math.min(1, dt * 5);
    this.vy += GRAVITY * dt;
    this.vy = Math.min(900, this.vy);

    this.x += this.vx * dt;
    const top = Math.floor(this.y / TILE);
    const bottom = Math.floor((this.y + this.h - 1) / TILE);
    const ahead = this.vx > 0 ? Math.floor((this.x + this.w) / TILE) : Math.floor(this.x / TILE);
    let bumped = false;
    for (let row = top; row <= bottom; row++) {
      if (world.isSolid(ahead, row)) {
        this.x = this.vx > 0 ? ahead * TILE - this.w : (ahead + 1) * TILE;
        this.vx = 0;
        bumped = true;
        break;
      }
    }

    this.y += this.vy * dt;
    const left = Math.floor(this.x / TILE);
    const right = Math.floor((this.x + this.w - 1) / TILE);
    const feet = Math.floor((this.y + this.h - 1) / TILE);
    for (let col = left; col <= right; col++) {
      if (world.isSolid(col, feet)) {
        this.y = feet * TILE - this.h;
        this.vy = 0;
        if (bumped || Math.random() < dt * 1.2) this.vy = -430;
        break;
      }
    }
    if (this.y > WORLD_H * TILE) this.dead = true;
  }
}

export class Mite extends Enemy {
  constructor(x, y) {
    super(x, y, 2, 1, 36);
    this.kind = 'mite';
    this.w = 18;
    this.h = 12;
  }
  update(dt, world, player) {
    this.phase += dt * 6;
    this.crawl(dt, world, player.cx);
  }
}

export class Bat extends Enemy {
  constructor(x, y) {
    super(x, y, 3, 1, 92);
    this.kind = 'bat';
    this.w = 20;
    this.h = 12;
  }
  update(dt, world, player) {
    this.phase += dt * 8;
    const dx = player.cx - this.cx;
    const dy = player.cy - this.cy;
    const d = Math.hypot(dx, dy) || 1;
    if (d < 420) {
      this.vx += ((dx / d) * this.speed - this.vx) * Math.min(1, dt * 2.2);
      this.vy += ((dy / d) * this.speed * 0.75 - this.vy) * Math.min(1, dt * 2.2);
    } else {
      this.vx += Math.cos(this.phase * 0.5) * dt * 40;
      this.vy += Math.sin(this.phase) * dt * 30;
    }
    this.x += this.vx * dt;
    this.y += this.vy * dt + Math.sin(this.phase) * 0.4;
    this.flash = Math.max(0, this.flash - dt);
  }
}

export class Wisp extends Enemy {
  constructor(x, y) {
    super(x, y, 4, 2, 128);
    this.kind = 'wisp';
    this.w = 20;
    this.h = 20;
  }
  update(dt, world, player) {
    this.phase += dt * 5;
    const dx = player.cx - this.cx;
    const dy = player.cy - this.cy;
    const d = Math.hypot(dx, dy) || 1;
    if (d < 520) {
      this.vx += ((dx / d) * this.speed - this.vx) * Math.min(1, dt * 1.8);
      this.vy += ((dy / d) * this.speed * 0.8 - this.vy) * Math.min(1, dt * 1.8);
    } else {
      this.vx += Math.cos(this.phase) * dt * 60;
      this.vy += Math.sin(this.phase * 0.7) * dt * 40;
    }
    this.x += this.vx * dt + Math.sin(this.phase) * 0.5;
    this.y += this.vy * dt + Math.cos(this.phase * 1.3) * 0.5;
    this.flash = Math.max(0, this.flash - dt);
  }
}

export function makeEnemy(kind, x, y) {
  if (kind === 'bat') return new Bat(x, y);
  if (kind === 'wisp') return new Wisp(x, y);
  return new Mite(x, y);
}
