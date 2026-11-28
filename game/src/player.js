// player.js — first-person body: voxel AABB physics, and the eye ray that
// mining, placing and fighting all use.

import {
  GRAVITY, MOVE_SPEED, JUMP, PLAYER_R, PLAYER_H, EYE, REACH,
} from './blocks.js';

const EPS = 0.001;

export class Player {
  constructor(x, y, z) {
    this.pos = { x, y, z };
    this.vel = { x: 0, y: 0, z: 0 };
    this.g = 1;
    this.onGround = false;
    this.bob = 0;
    this.eye = { x, y, z };
    this.half = PLAYER_H / 2;
  }

  eyePos() {
    this.eye.x = this.pos.x;
    this.eye.y = this.pos.y + this.g * EYE;
    this.eye.z = this.pos.z;
    return this.eye;
  }

  solidIn(world, x0, y0, z0, x1, y1, z1) {
    for (let y = Math.floor(y0); y <= Math.floor(y1); y++) {
      for (let z = Math.floor(z0); z <= Math.floor(z1); z++) {
        for (let x = Math.floor(x0); x <= Math.floor(x1); x++) {
          if (world.isSolid(x, y, z)) return true;
        }
      }
    }
    return false;
  }

  moveAxis(world, axis, dt) {
    const p = this.pos;
    const v = this.vel[axis];
    if (v === 0) return;
    p[axis] += v * dt;
    const h = this.half, r = PLAYER_R;
    const minX = p.x - r, maxX = p.x + r;
    const minY = p.y - h, maxY = p.y + h;
    const minZ = p.z - r, maxZ = p.z + r;
    const bx0 = Math.floor(minX), bx1 = Math.floor(maxX);
    const by0 = Math.floor(minY), by1 = Math.floor(maxY);
    const bz0 = Math.floor(minZ), bz1 = Math.floor(maxZ);
    for (let y = by0; y <= by1; y++) {
      for (let z = bz0; z <= bz1; z++) {
        for (let x = bx0; x <= bx1; x++) {
          if (!world.isSolid(x, y, z)) continue;
          if (axis === 'y') {
            if (v > 0) {
              p.y = y - h - EPS;
              this.onGround = v * this.g < 0;
            } else {
              p.y = y + 1 + h + EPS;
              this.onGround = v * this.g < 0;
            }
            this.vel.y = 0;
            return;
          }
          if (axis === 'x') {
            p.x = v > 0 ? x - r - EPS : x + 1 + r + EPS;
            this.vel.x = 0;
            return;
          }
          p.z = v > 0 ? z - r - EPS : z + 1 + r + EPS;
          this.vel.z = 0;
          return;
        }
      }
    }
  }

  update(dt, world, input) {
    const g = this.g;
    const sin = Math.sin(input.yaw), cos = Math.cos(input.yaw);
    let wantX = 0, wantZ = 0;
    const fwd = (input.forward ? 1 : 0) - (input.back ? 1 : 0);
    const strafe = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    // horizontal forward is where the camera looks; strafe is screen right
    wantX = sin * fwd + cos * strafe;
    wantZ = -cos * fwd + sin * strafe;
    const len = Math.hypot(wantX, wantZ);
    if (len > 0.001) {
      wantX = (wantX / len) * MOVE_SPEED;
      wantZ = (wantZ / len) * MOVE_SPEED;
    }
    const grip = this.onGround ? 14 : 4.5;
    const k = Math.min(1, grip * dt);
    this.vel.x += (wantX - this.vel.x) * k;
    this.vel.z += (wantZ - this.vel.z) * k;

    if (input.jump && this.onGround) {
      this.vel.y = -JUMP * g;
      this.onGround = false;
    }

    this.vel.y += -GRAVITY * g * dt;
    if (this.vel.y > 42) this.vel.y = 42;
    if (this.vel.y < -42) this.vel.y = -42;

    this.onGround = false;
    this.moveAxis(world, 'x', dt);
    this.moveAxis(world, 'z', dt);
    this.moveAxis(world, 'y', dt);

    const speed = Math.hypot(this.vel.x, this.vel.z);
    if (this.onGround && speed > 0.4) this.bob += dt * speed * 1.9;
  }
}

export function raycast(world, o, d, maxDist) {
  let x = Math.floor(o.x), y = Math.floor(o.y), z = Math.floor(o.z);
  const sx = d.x > 0 ? 1 : -1, sy = d.y > 0 ? 1 : -1, sz = d.z > 0 ? 1 : -1;
  const dx = Math.abs(d.x) < 1e-6 ? 1e-6 : Math.abs(d.x);
  const dy = Math.abs(d.y) < 1e-6 ? 1e-6 : Math.abs(d.y);
  const dz = Math.abs(d.z) < 1e-6 ? 1e-6 : Math.abs(d.z);
  let tx = ((sx > 0 ? x + 1 - o.x : o.x - x) / dx);
  let ty = ((sy > 0 ? y + 1 - o.y : o.y - y) / dy);
  let tz = ((sz > 0 ? z + 1 - o.z : o.z - z) / dz);
  const ddx = 1 / dx, ddy = 1 / dy, ddz = 1 / dz;
  let nx = 0, ny = 0, nz = 0;
  let t = 0;
  for (let i = 0; i < 128 && t <= maxDist; i++) {
    if (world.isSolid(x, y, z)) {
      return { hit: true, x, y, z, nx, ny, nz, dist: t, type: world.get(x, y, z) };
    }
    if (tx < ty && tx < tz) {
      x += sx; t = tx; tx += ddx; nx = -sx; ny = 0; nz = 0;
    } else if (ty < tz) {
      y += sy; t = ty; ty += ddy; nx = 0; ny = -sy; nz = 0;
    } else {
      z += sz; t = tz; tz += ddz; nx = 0; ny = 0; nz = -sz;
    }
  }
  return { hit: false };
}

export { REACH, PLAYER_R, PLAYER_H, EYE };
