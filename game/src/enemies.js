// enemies.js - the things that want your ore.
//
// Surface creatures are weak, cave creatures hurt, sky creatures hurt a lot.
// Ground walkers sample the floor under them and turn away from walls; the sky
// creatures fly and drift. Everything is a handful of boxes for the renderer.

import { isSolid } from './blocks.js';
import { SKY_LINE, WX, WY, WZ } from './world.js';

export const ENEMY_TYPES = {
  mossling: {
    name: 'Mossling',
    world: 'surface',
    hp: 30,
    damage: 7,
    speed: 1.8,
    scale: 0.85,
    body: [0.3, 0.5, 0.25],
    head: [0.44, 0.68, 0.31],
    eye: [0.95, 0.9, 0.4],
    drop: 'copper',
  },
  bristleback: {
    name: 'Bristleback',
    world: 'surface',
    hp: 46,
    damage: 11,
    speed: 1.5,
    scale: 1.05,
    body: [0.48, 0.34, 0.2],
    head: [0.62, 0.46, 0.28],
    eye: [1.0, 0.75, 0.3],
    drop: 'iron',
  },
  cinderling: {
    name: 'Cinderling',
    world: 'cave',
    hp: 62,
    damage: 15,
    speed: 2.1,
    scale: 0.95,
    body: [0.33, 0.13, 0.11],
    head: [0.52, 0.2, 0.13],
    eye: [1.0, 0.5, 0.14],
    drop: 'gold',
  },
  rockmaw: {
    name: 'Rockmaw',
    world: 'cave',
    hp: 100,
    damage: 21,
    speed: 1.3,
    scale: 1.3,
    body: [0.34, 0.32, 0.35],
    head: [0.46, 0.43, 0.47],
    eye: [1.0, 0.38, 0.18],
    drop: 'gold',
  },
  wisp: {
    name: 'Void Wisp',
    world: 'sky',
    hp: 72,
    damage: 20,
    speed: 2.4,
    scale: 0.85,
    body: [0.24, 0.2, 0.4],
    head: [0.42, 0.37, 0.64],
    accent: [0.5, 0.72, 1.0],
    eye: [0.6, 1.0, 1.0],
    wings: true,
    fly: true,
    drop: null,
  },
  reaver: {
    name: 'Sky Reaver',
    world: 'sky',
    hp: 118,
    damage: 27,
    speed: 2.0,
    scale: 1.15,
    body: [0.3, 0.17, 0.33],
    head: [0.5, 0.3, 0.5],
    accent: [0.45, 0.25, 0.6],
    eye: [1.0, 0.4, 0.6],
    wings: true,
    fly: true,
    drop: 'skycrystal',
  },
};

const BY_WORLD = {
  surface: ['mossling', 'mossling', 'mossling', 'bristleback'],
  cave: ['cinderling', 'cinderling', 'rockmaw'],
  sky: ['wisp', 'wisp', 'reaver'],
};

const COUNTS = { surface: 8, cave: 8, sky: 7 };

let nextId = 1;

function solidAt(world, x, y, z) {
  return isSolid(world.get(Math.floor(x), Math.floor(y), Math.floor(z)));
}

/** The feet y of the first walkable floor near a point, or null. */
function floorAt(world, x, y, z, up = 2, down = 5) {
  const bx = Math.floor(x);
  const bz = Math.floor(z);
  const start = Math.floor(y);
  for (let i = up; i >= -down; i--) {
    const by = start + i;
    if (by < 1 || by >= WY - 1) continue;
    if (isSolid(world.get(bx, by, bz)) && !isSolid(world.get(bx, by + 1, bz)) && !isSolid(world.get(bx, by + 2, bz))) {
      return by + 1;
    }
  }
  return null;
}

export class EnemyManager {
  constructor(world) {
    this.world = world;
    this.enemies = [];
    this.kills = 0;
    this.spawnTimer = 0;
    this.onHit = null;
    this.region = 'surface';
    this.seed = Math.random() * 1000;
  }

  add(typeKey, x, y, z) {
    const def = ENEMY_TYPES[typeKey];
    if (!def) return null;
    const e = {
      id: nextId++,
      type: typeKey,
      def,
      x,
      y,
      z,
      vy: 0,
      hp: def.hp,
      maxHp: def.hp,
      phase: Math.random() * Math.PI * 2,
      facing: Math.random() * Math.PI * 2,
      cooldown: 1 + Math.random(),
      hurt: 0,
      alive: true,
      wander: 1 + Math.random() * 2,
      dirX: 0,
      dirZ: 0,
      flyPhase: Math.random() * 10,
      homeRegion: def.world,
    };
    this.enemies.push(e);
    return e;
  }

  populate(player) {
    for (let i = 0; i < COUNTS.surface + COUNTS.cave + COUNTS.sky; i++) {
      this.trySpawn(player, i < 8 ? 'surface' : i < 13 ? 'cave' : 'sky');
    }
  }

  // ------------------------------------------------------------ spawning

  trySpawn(player, region) {
    const world = this.world;
    const typeKey = BY_WORLD[region][(Math.random() * BY_WORLD[region].length) | 0];
    const def = ENEMY_TYPES[typeKey];
    for (let attempt = 0; attempt < 24; attempt++) {
      let x;
      let z;
      let y;
      if (region === 'sky') {
        const islands = world.islands;
        if (!islands || islands.length === 0) return null;
        const isl = islands[(Math.random() * islands.length) | 0];
        const b = isl.bounds;
        x = b.x0 + 2 + Math.random() * Math.max(1, b.x1 - b.x0 - 3);
        z = b.z0 + 2 + Math.random() * Math.max(1, b.z1 - b.z0 - 3);
        y = b.y0 - 1.4 + Math.random() * 2;
        if (solidAt(world, x, y, z) || solidAt(world, x, y + 0.6, z)) continue;
      } else {
        x = player.x + (Math.random() * 2 - 1) * 46;
        z = player.z + (Math.random() * 2 - 1) * 46;
        if (x < 6 || x > WX - 6 || z < 6 || z > WZ - 6) continue;
        if (region === 'cave') {
          y = 8 + Math.random() * 20;
          if (solidAt(world, x, y, z) || solidAt(world, x, y + 1, z)) continue;
        } else {
          const sy = world.surfaceY(Math.floor(x), Math.floor(z));
          y = sy + 1;
          if (y < 34 || y > 60) continue;
          if (solidAt(world, x, y, z) || solidAt(world, x, y + 1, z)) continue;
        }
      }
      const dx = x - player.x;
      const dz = z - player.z;
      if (dx * dx + dz * dz < 100) continue;
      return this.add(typeKey, x, y, z);
    }
    return null;
  }

  desiredCount(region) {
    return COUNTS[region] || 6;
  }

  countRegion(region) {
    let n = 0;
    for (const e of this.enemies) if (e.alive && e.homeRegion === region) n++;
    return n;
  }

  // ------------------------------------------------------------ update

  update(dt, player, time) {
    const world = this.world;
    this.region = player.y >= SKY_LINE ? 'sky' : player.y < 30 ? 'cave' : 'surface';
    this.spawnTimer -= dt;

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      const d2 = (e.x - player.x) ** 2 + (e.z - player.z) ** 2 + (e.y - player.y) ** 2;
      if (!e.alive) {
        this.enemies.splice(i, 1);
        continue;
      }
      if (d2 > 105 * 105) {
        this.enemies.splice(i, 1);
        continue;
      }
      e.hurt = Math.max(0, e.hurt - dt);
      e.cooldown -= dt;

      const dx = player.x - e.x;
      const dz = player.z - e.z;
      const dy = player.y + 0.6 - (e.y + 0.5);
      const dist = Math.hypot(dx, dz);
      const aggro = dist < 24 && !player.dead;
      e.facing = Math.atan2(dz, dx);

      if (aggro) {
        e.wander = 0.5;
      } else {
        e.wander -= dt;
        if (e.wander <= 0) {
          e.wander = 1.5 + Math.random() * 3;
          const a = Math.random() * Math.PI * 2;
          e.dirX = Math.cos(a);
          e.dirZ = Math.sin(a);
        }
      }

      let mx;
      let mz;
      if (aggro) {
        mx = dist > 0.001 ? dx / dist : 0;
        mz = dist > 0.001 ? dz / dist : 0;
      } else {
        mx = e.dirX;
        mz = e.dirZ;
      }

      if (e.def.fly) {
        this.flyMove(e, dt, player, aggro, dx, dy, dz, time);
      } else {
        this.walkMove(e, dt, mx, mz);
      }

      // attack
      const reach = 1.5 + e.def.scale * 0.5;
      if (aggro && dist < reach && Math.abs(dy) < 2.4 && e.cooldown <= 0) {
        e.cooldown = 1.35 + Math.random() * 0.5;
        if (this.onHit) this.onHit(e.def.damage, e.def.name);
      }
    }

    // topping up the population around the player
    if (this.spawnTimer <= 0 && !player.dead && this.enemies.length < 30) {
      this.spawnTimer = 3.2;
      const region = this.region;
      if (this.countRegion(region) < this.desiredCount(region)) this.trySpawn(player, region);
    }
  }

  walkMove(e, dt, mx, mz) {
    const world = this.world;
    const speed = e.def.speed;
    let nx = e.x + mx * speed * dt;
    let nz = e.z + mz * speed * dt;
    if (nx < 2 || nx > WX - 2 || nz < 2 || nz > WZ - 2) {
      e.dirX *= -1;
      e.dirZ *= -1;
      return;
    }
    // walls: stop and pick another wander direction
    const head = e.y + 1.1;
    if (solidAt(world, nx, e.y + 0.3, nz) || solidAt(world, nx, head, nz)) {
      const tx = e.x + mx * speed * dt;
      if (solidAt(world, tx, e.y + 0.3, nz) || solidAt(world, tx, head, nz)) {
        nx = e.x;
      }
      const tz = e.z + mz * speed * dt;
      if (solidAt(world, nx, e.y + 0.3, tz) || solidAt(world, nx, head, tz)) {
        nz = e.z;
      }
      if (nx === e.x && nz === e.z) {
        e.dirX = Math.random() * 2 - 1;
        e.dirZ = Math.random() * 2 - 1;
        return;
      }
    }
    const floor = floorAt(world, nx, e.y, nz, 2, 6);
    if (floor === null) {
      // no floor ahead: turn instead of stepping into the dark
      e.dirX = -e.dirX;
      e.dirZ = -e.dirZ;
      return;
    }
    e.x = nx;
    e.z = nz;
    e.y += Math.max(-10 * dt, Math.min(10 * dt, floor - e.y));
    // do not wade into lava
    if (world.get(Math.floor(e.x), Math.floor(e.y + 0.1), Math.floor(e.z)) === 15) {
      e.x -= mx * speed * dt * 2;
      e.z -= mz * speed * dt * 2;
      e.dirX *= -1;
      e.dirZ *= -1;
    }
  }

  flyMove(e, dt, player, aggro, dx, dy, dz, time) {
    const world = this.world;
    const speed = e.def.speed;
    const h = Math.hypot(dx, dz) || 1;
    e.flyPhase += dt * 1.6;
    let mx;
    let mz;
    let my;
    if (aggro) {
      mx = (dx / h) * 0.85;
      mz = (dz / h) * 0.85;
      my = Math.max(-1, Math.min(1, dy * 0.4));
      if (h < 2.2) my = 0.4;
    } else {
      mx = Math.cos(e.flyPhase * 0.7) * 0.5;
      mz = Math.sin(e.flyPhase * 0.9) * 0.5;
      my = Math.sin(e.flyPhase) * 0.35;
    }
    const nx = e.x + mx * speed * dt;
    const ny = e.y + (my * speed * 0.8 + Math.sin(e.flyPhase * 2) * 0.2) * dt;
    const nz = e.z + mz * speed * dt;
    if (!solidAt(world, nx, e.y, e.z)) e.x = nx;
    if (!solidAt(world, e.x, ny, e.z)) e.y = ny;
    if (!solidAt(world, e.x, e.y, nz)) e.z = nz;
    e.y = Math.max(3, Math.min(WY - 3, e.y));
    e.x = Math.max(3, Math.min(WX - 3, e.x));
    e.z = Math.max(3, Math.min(WZ - 3, e.z));
  }

  // ------------------------------------------------------------ combat

  pick(eye, dir, range) {
    let best = null;
    let bestT = range;
    for (const e of this.enemies) {
      if (!e.alive) continue;
      const cy = e.y + 0.65 * e.def.scale;
      const ox = e.x - eye.x;
      const oy = cy - eye.y;
      const oz = e.z - eye.z;
      const t = ox * dir[0] + oy * dir[1] + oz * dir[2];
      if (t < 0.1 || t > bestT) continue;
      const px = ox - dir[0] * t;
      const py = oy - dir[1] * t;
      const pz = oz - dir[2] * t;
      const r = 0.62 * e.def.scale + 0.18;
      if (px * px + py * py + pz * pz <= r * r) {
        best = e;
        bestT = t;
      }
    }
    return best;
  }

  damage(enemy, amount) {
    if (!enemy || !enemy.alive) return false;
    enemy.hp -= amount;
    enemy.hurt = 0.35;
    if (enemy.hp <= 0) {
      enemy.alive = false;
      this.kills++;
      return true;
    }
    return false;
  }
}
