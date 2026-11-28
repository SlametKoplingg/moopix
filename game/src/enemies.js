// enemies.js — one creature per zone: surface edge-mites, cave bats and the
// storm wisps that ride the flipped gravity above the isles.

export const ENEMY_KINDS = {
  mite: { name: 'Edge-Mite', hp: 3, dmg: 1, speed: 2.1, r: 0.34, color: '#b6502f', glow: '#ff8a4a', flying: false },
  bat: { name: 'Cave Bat', hp: 5, dmg: 2, speed: 3.4, r: 0.36, color: '#6b3f8f', glow: '#c78aff', flying: true },
  wisp: { name: 'Storm Wisp', hp: 7, dmg: 3, speed: 4.3, r: 0.42, color: '#2f8fb0', glow: '#7ff0ff', flying: true },
};

export class Enemy {
  constructor(kind, x, y, z) {
    const def = ENEMY_KINDS[kind];
    this.kind = kind;
    this.def = def;
    this.x = x; this.y = y; this.z = z;
    this.vx = 0; this.vy = 0; this.vz = 0;
    this.hp = def.hp;
    this.maxHp = def.hp;
    this.dmg = def.dmg;
    this.dead = false;
    this.flash = 0;
    this.phase = Math.random() * 6.283;
    this.hurtTo = 0;
  }

  hits(player, reach) {
    const dx = player.pos.x - this.x;
    const dy = player.pos.y - this.y;
    const dz = player.pos.z - this.z;
    return dx * dx + dy * dy + dz * dz < reach * reach;
  }

  update(dt, world, player, gravityDir) {
    this.flash = Math.max(0, this.flash - dt);
    this.hurtTo = Math.max(0, this.hurtTo - dt);
    this.phase += dt * (this.kind === 'mite' ? 7 : 4);
    const dx = player.pos.x - this.x;
    const dy = player.pos.y - this.y;
    const dz = player.pos.z - this.z;
    const dist = Math.hypot(dx, dy, dz) || 1;
    if (this.def.flying) {
      const spd = this.def.speed;
      const chase = dist < 26 ? 1 : 0.25;
      this.vx += ((dx / dist) * spd * chase - this.vx) * Math.min(1, dt * 2.2);
      this.vy += ((dy / dist) * spd * chase * 0.9 - this.vy) * Math.min(1, dt * 2.2);
      this.vz += ((dz / dist) * spd * chase - this.vz) * Math.min(1, dt * 2.2);
      this.vx += Math.cos(this.phase) * dt * 0.9;
      this.vy += Math.sin(this.phase * 1.3) * dt * 0.7;
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      this.z += this.vz * dt;
      // do not fly through rock
      if (world.isSolid(Math.floor(this.x), Math.floor(this.y), Math.floor(this.z))) {
        this.y += gravityDir * 0.35;
        this.vy = gravityDir * 1.5;
      }
      return;
    }

    // ground walker: chase, hop, fall with the local gravity
    const dir = Math.sign(dx);
    this.vx += (dir * this.def.speed - this.vx) * Math.min(1, dt * 6);
    this.vz += (Math.sign(dz) * this.def.speed * 0.7 - this.vz) * Math.min(1, dt * 6);
    this.vy += -26 * gravityDir * dt;
    this.vy = Math.max(-30, Math.min(30, this.vy));
    const nx = this.x + this.vx * dt;
    if (!world.isSolid(Math.floor(nx), Math.floor(this.y - gravityDir * 0.4), Math.floor(this.z))) {
      this.x = nx;
    } else {
      this.vy = -6 * gravityDir;
      this.vx *= 0.4;
    }
    const nz = this.z + this.vz * dt;
    if (!world.isSolid(Math.floor(this.x), Math.floor(this.y - gravityDir * 0.4), Math.floor(nz))) {
      this.z = nz;
    } else {
      this.vz *= 0.4;
    }
    this.y += this.vy * dt;
    const probeY = this.y - gravityDir * 0.25;
    if (world.isSolid(Math.floor(this.x), Math.floor(probeY), Math.floor(this.z))) {
      const by = Math.floor(probeY);
      this.y = gravityDir > 0 ? by + 1 + 0.28 : by - 0.28;
      this.vy = 0;
    }
    const gx = Math.floor(this.x), gy = Math.floor(this.y), gz = Math.floor(this.z);
    if (world.isSolid(gx, gy, gz)) this.y += gravityDir * 0.5;
  }
}

export function makeEnemy(kind, x, y, z) {
  return new Enemy(kind, x, y, z);
}
