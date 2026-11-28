// A small display-only battle so the concept scene can move. It loosely follows the game's
// rules (keeps spawn the unit of their tile's ring, ranged fights, splash for the siege unit)
// but it is NOT the game's simulation and is not used for balance.
import { STATS, UT, ringAt, tileCenter } from './data.js';
import { mulberry32 } from './rng.js';

const SPEED_SCALE = 0.6; // slowed for readability on camera
const DMG_SCALE = 0.42; // fights last longer so a clip has a story
const CORPSE_TIME = 6;

// Standing stones of the center circle and the altar: obstacles units walk around.
export const STONE_CIRCLE = { r: 17.5, count: 14 };
export function circleStones() {
  const out = [];
  for (let i = 0; i < STONE_CIRCLE.count; i++) {
    const a = (i / STONE_CIRCLE.count) * Math.PI * 2 + 0.11;
    out.push({ x: Math.cos(a) * STONE_CIRCLE.r, z: Math.sin(a) * STONE_CIRCLE.r, a, i });
  }
  return out;
}

export function createScenario(kind) {
  const rng = mulberry32(kind === 'stress' ? 4242 : 2027);
  const sc = {
    kind, rng, time: 0,
    units: [], projectiles: [], stuck: [], puffs: [], sparks: [], keeps: [], rubble: [],
    obstacles: [], volley: [0.3, 1.1, 0.7, 0], kills: 0,
  };
  for (const s of circleStones()) sc.obstacles.push({ x: s.x, z: s.z, r: 1.6 });
  sc.obstacles.push({ x: 0, z: 0, r: 3.2 });

  const K = (team, col, row, dx = 0, dz = 0, hp = 1) => {
    const x = tileCenter(col) + dx, z = tileCenter(row) + dz;
    const k = { team, x, z, ring: ringAt(x, z), hp, maxHp: 1, spawnT: rng() * 2, alive: true };
    sc.keeps.push(k);
    sc.obstacles.push({ x, z, r: 3.4 });
  };
  // Blue (south-west), Orange (north-west), Pink (north-east). Yellow (south-east) has been
  // knocked out: its keeps are rubble.
  K(0, 0, 6, 2, -3); K(0, 1, 6, -1, 2); K(0, 2, 5, 3, 0); K(0, 2, 4, -4, 3, 0.82);
  K(1, 1, 0, 0, 3); K(1, 1, 1, 2, -2); K(1, 2, 2, -2, 2, 0.7); K(1, 3, 3, -4, -6, 0.48);
  K(2, 7, 1, -2, 2); K(2, 6, 2, 1, -2); K(2, 5, 3, 3, -3, 0.9);
  sc.rubble.push({ x: tileCenter(6) + 2, z: tileCenter(6) - 1 }, { x: tileCenter(7) - 2, z: tileCenter(5) + 3 }, { x: tileCenter(5) - 2, z: tileCenter(5) });
  if (kind === 'stress') { K(2, 6, 4, 0, 0); }

  if (kind === 'stress') {
    sc.clash = { x: 0, z: 2 };
    blob(sc, 0, -14, 20, 280, 21, 11);
    blob(sc, 1, -16, -17, 270, 21, 11);
    blob(sc, 2, 20, -2, 250, 20, 11);
  } else {
    // A three-way clash in the stone circle plus a skirmish in the western ruins.
    sc.clash = { x: 0, z: 1 };
    blob(sc, 0, -9, 15, 68, 12, 6);
    blob(sc, 1, -13, -12, 62, 11, 6);
    blob(sc, 2, 15, -5, 54, 10, 6);
    // skirmish at the ruins/forest boundary west of center
    blob(sc, 0, -48, 8, 14, 6, 4, { x: -46, z: -6 });
    blob(sc, 1, -45, -16, 12, 6, 4, { x: -47, z: 2 });
  }
  for (const u of sc.units) {
    const e = nearestEnemy(sc, u, 30);
    const tx = e ? e.x : sc.clash.x, tz = e ? e.z : sc.clash.z;
    u.rot = Math.atan2(tz - u.z, tx - u.x);
  }
  return sc;
}

const MIX = [[UT.Slinger, 0.24], [UT.Shortbow, 0.3], [UT.Longbow, 0.26], [UT.Arcane, 0.15], [UT.Ballista, 0.05]];
function pickType(rng, depth) {
  const w = MIX.map(([t, p]) => {
    let m = 1;
    if (t === UT.Slinger || t === UT.Shortbow) m = 1.5 - depth;
    if (t === UT.Longbow || t === UT.Arcane) m = 0.4 + depth * 1.3;
    if (t === UT.Ballista) m = depth > 0.7 ? 2.4 : 0.02;
    return [t, p * Math.max(0.02, m)];
  });
  let r = rng() * w.reduce((a, [, p]) => a + p, 0);
  for (const [t, p] of w) if ((r -= p) <= 0) return t;
  return UT.Shortbow;
}

function makeUnit(sc, team, type, x, z) {
  const st = STATS[type];
  return { team, type, x, z, vx: 0, vz: 0, rot: 0, hp: st.hp, maxHp: st.hp, cd: sc.rng() * st.cd, alive: true,
    recoil: 0, walk: sc.rng() * 6, goal: null, deadAge: 0, fallDir: 0, seed: sc.rng() };
}

function blocked(sc, x, z, r) {
  for (const o of sc.obstacles) if (Math.hypot(o.x - x, o.z - z) < o.r + r + 0.3) return true;
  return false;
}

function blob(sc, team, cx, cz, count, a, b, goal = sc.clash) {
  const rng = sc.rng;
  const dx = goal.x - cx, dz = goal.z - cz, len = Math.hypot(dx, dz) || 1;
  const fx = dx / len, fz = dz / len, sx = -fz, sz = fx;
  const placed = [];
  let tries = 0;
  while (placed.length < count && tries < count * 300) {
    tries++;
    const u = rng() * 2 - 1, v = rng() * 2 - 1;
    if (u * u + v * v > 1) continue;
    const type = pickType(rng, (1 - u) / 2);
    const r = STATS[type].r;
    const x = cx + fx * u * b + sx * v * a, z = cz + fz * u * b + sz * v * a;
    if (blocked(sc, x, z, r)) continue;
    if (placed.some((p) => Math.hypot(p.x - x, p.z - z) < (r + STATS[p.type].r) * 1.2)) continue;
    const un = makeUnit(sc, team, type, x, z);
    un.goal = [goal.x + (rng() - 0.5) * 10, goal.z + (rng() - 0.5) * 10];
    placed.push(un);
  }
  sc.units.push(...placed);
}

// ---- spatial hash ----
const CELL = 6;
function buildHash(sc) {
  const h = new Map();
  for (const u of sc.units) {
    if (!u.alive) continue;
    const k = ((Math.floor(u.x / CELL) + 100) << 8) | (Math.floor(u.z / CELL) + 100);
    let a = h.get(k);
    if (!a) h.set(k, (a = []));
    a.push(u);
  }
  sc.hash = h;
}
function forNear(sc, x, z, r, fn) {
  const c0 = Math.floor((x - r) / CELL), c1 = Math.floor((x + r) / CELL);
  const d0 = Math.floor((z - r) / CELL), d1 = Math.floor((z + r) / CELL);
  for (let i = c0; i <= c1; i++) for (let j = d0; j <= d1; j++) {
    const a = sc.hash?.get(((i + 100) << 8) | (j + 100));
    if (a) for (const u of a) fn(u);
  }
}
function nearestEnemy(sc, u, r) {
  if (!sc.hash) buildHash(sc);
  let best = null, bd = r * r;
  forNear(sc, u.x, u.z, r, (o) => {
    if (o.team === u.team || !o.alive) return;
    const d = (o.x - u.x) ** 2 + (o.z - u.z) ** 2;
    if (d < bd) { bd = d; best = o; }
  });
  return best;
}

export function step(sc, dt) {
  sc.time += dt;
  const rng = sc.rng;
  buildHash(sc);

  // Team volley clocks: bow units loose together, so arrows fly in visible waves.
  const volleyNow = [];
  for (let t = 0; t < 4; t++) {
    sc.volley[t] -= dt;
    volleyNow[t] = sc.volley[t] <= 0;
    if (volleyNow[t]) sc.volley[t] = 2.1 + rng() * 0.5;
  }

  for (const u of sc.units) {
    if (!u.alive) { u.deadAge += dt; continue; }
    const st = STATS[u.type];
    u.recoil = Math.max(0, u.recoil - dt * 3);
    u.cd -= dt;
    if (u.pending !== undefined) {
      u.pending -= dt;
      if (u.pending <= 0) {
        if (u.pendingTarget && u.pendingTarget.alive) fire(sc, u, u.pendingTarget);
        u.pending = undefined;
      }
    }
    const e = nearestEnemy(sc, u, 20);
    let mx = 0, mz = 0, want = null;
    if (e) {
      const d = Math.hypot(e.x - u.x, e.z - u.z);
      want = Math.atan2(e.z - u.z, e.x - u.x);
      if (d > st.range * 0.95) { mx = (e.x - u.x) / d; mz = (e.z - u.z) / d; }
      else if (u.cd <= 0 && u.pending === undefined) {
        const bow = u.type === UT.Shortbow || u.type === UT.Longbow;
        if (!bow || volleyNow[u.team] || u.cd < -2.5) {
          u.pending = bow ? rng() * 0.22 : 0;
          u.pendingTarget = e;
          u.cd = st.cd * (0.9 + rng() * 0.25) + (bow ? 0.6 : 0);
          if (!bow) { fire(sc, u, e); u.pending = undefined; }
        }
      }
    } else if (u.goal) {
      const dx = u.goal[0] - u.x, dz = u.goal[1] - u.z, d = Math.hypot(dx, dz);
      if (d > 1.5) { mx = dx / d; mz = dz / d; want = Math.atan2(dz, dx); }
    }
    let px = 0, pz = 0;
    forNear(sc, u.x, u.z, 3, (o) => {
      if (o === u || !o.alive) return;
      const dx = u.x - o.x, dz = u.z - o.z, d = Math.hypot(dx, dz) + 1e-4;
      const min = (st.r + STATS[o.type].r) * 1.15;
      if (d < min) { px += (dx / d) * (min - d); pz += (dz / d) * (min - d); }
    });
    for (const o of sc.obstacles) {
      const dx = u.x - o.x, dz = u.z - o.z, d = Math.hypot(dx, dz) + 1e-4, min = o.r + st.r;
      if (d < min) { px += (dx / d) * (min - d); pz += (dz / d) * (min - d); }
      else if (d < min + 2.5 && (mx || mz)) {
        // slide around obstacles in the way
        const dot = -(dx * mx + dz * mz) / d;
        if (dot > 0.3) { mx += (-dz / d) * 0.8; mz += (dx / d) * 0.8; }
      }
    }
    const sp = st.speed * SPEED_SCALE;
    u.vx += (mx * sp - u.vx) * Math.min(1, dt * 4);
    u.vz += (mz * sp - u.vz) * Math.min(1, dt * 4);
    u.x += u.vx * dt + px * Math.min(1, dt * 8);
    u.z += u.vz * dt + pz * Math.min(1, dt * 8);
    u.walk += Math.hypot(u.vx, u.vz) * dt * 3.2;
    if (want !== null) {
      let d = want - u.rot;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      u.rot += d * Math.min(1, dt * 8);
    }
  }

  for (const p of sc.projectiles) {
    p.t += dt / p.dur;
    if (p.t >= 1 && !p.done) { p.done = true; impact(sc, p); }
  }
  sc.projectiles = sc.projectiles.filter((p) => !p.done);
  for (const s of sc.stuck) s.age += dt;
  sc.stuck = sc.stuck.filter((s) => s.age < 7);
  for (const p of sc.puffs) p.age += dt;
  sc.puffs = sc.puffs.filter((p) => p.age < p.dur);
  for (const s of sc.sparks) {
    s.age += dt; s.vy -= 9 * dt;
    s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
  }
  sc.sparks = sc.sparks.filter((s) => s.age < s.life);

  // keeps send reinforcements toward the fight
  for (const k of sc.keeps) {
    k.spawnT -= dt;
    if (k.spawnT > 0) continue;
    k.spawnT = (sc.kind === 'stress' ? 0.9 : 1.7) + rng() * 1.3;
    const alive = sc.units.reduce((n, u) => n + (u.alive ? 1 : 0), 0);
    if (alive > (sc.kind === 'stress' ? 820 : 215)) continue;
    const a = Math.atan2(sc.clash.z - k.z, sc.clash.x - k.x) + (rng() - 0.5) * 0.8;
    const u = makeUnit(sc, k.team, k.ring, k.x + Math.cos(a) * 4.2, k.z + Math.sin(a) * 4.2);
    u.goal = [sc.clash.x + (rng() - 0.5) * 14, sc.clash.z + (rng() - 0.5) * 14];
    u.rot = a;
    sc.units.push(u);
    sc.puffs.push({ x: u.x, y: 0.3, z: u.z, age: 0, dur: 0.8, size: 2.2, kind: 'dust' });
  }
  sc.units = sc.units.filter((u) => u.alive || u.deadAge < CORPSE_TIME);
}

function fire(sc, u, e) {
  const st = STATS[u.type];
  const rng = sc.rng;
  u.recoil = 1;
  const c = Math.cos(u.rot), s = Math.sin(u.rot);
  const fwd = u.type === UT.Ballista ? 1.8 : 0.5;
  const from = [u.x + c * fwd, u.type === UT.Ballista ? 1.3 : 1.4, u.z + s * fwd];
  const d = Math.hypot(e.x - u.x, e.z - u.z);
  // lead the target a little, and miss sometimes (misses stick in the turf)
  const miss = u.type !== UT.Arcane && rng() < 0.28;
  let tx = e.x + e.vx * d / st.pv, tz = e.z + e.vz * d / st.pv;
  if (miss) { const a = rng() * 6.28, m = 0.8 + rng() * 1.6; tx += Math.cos(a) * m; tz += Math.sin(a) * m; }
  const arc = [0.14, 0.17, 0.24, 0.05, 0.05][u.type] * d;
  sc.projectiles.push({
    from, to: [tx, u.type === UT.Ballista ? 0.4 : (miss ? 0 : 0.9), tz], arc, target: e, src: u, team: u.team,
    type: u.type, t: 0, dur: d / st.pv, miss,
  });
}

function impact(sc, p) {
  const st = STATS[p.type];
  const rng = sc.rng;
  if (p.type === UT.Ballista) {
    sc.puffs.push({ x: p.to[0], y: 0.4, z: p.to[2], age: 0, dur: 1.1, size: 5, kind: 'dust' });
    forNear(sc, p.to[0], p.to[2], st.splash, (o) => {
      if (o.team === p.team || !o.alive) return;
      const d = Math.hypot(o.x - p.to[0], o.z - p.to[2]);
      if (d < st.splash) damage(sc, p.src, o, st.dmg * (1 - (d / st.splash) * 0.5), p);
    });
    sc.stuck.push({ x: p.to[0], z: p.to[2], rot: Math.atan2(p.to[2] - p.from[2], p.to[0] - p.from[0]), age: 0, type: p.type, tilt: 0.35 });
    return;
  }
  if (p.type === UT.Arcane) {
    sc.puffs.push({ x: p.to[0], y: 0.9, z: p.to[2], age: 0, dur: 0.4, size: 1.6, kind: 'arcane' });
    for (let i = 0; i < 5; i++) {
      const a = rng() * 6.28, v = 1.5 + rng() * 2.5;
      sc.sparks.push({ x: p.to[0], y: 0.9, z: p.to[2], vx: Math.cos(a) * v, vy: 1.5 + rng() * 2.5, vz: Math.sin(a) * v, age: 0, life: 0.35 + rng() * 0.3 });
    }
  }
  if (p.miss || !p.target.alive) {
    if (p.type === UT.Shortbow || p.type === UT.Longbow) {
      sc.stuck.push({ x: p.to[0], z: p.to[2], rot: Math.atan2(p.to[2] - p.from[2], p.to[0] - p.from[0]), age: 0, type: p.type, tilt: 0.7 + rng() * 0.3 });
    }
    if (p.type === UT.Slinger) sc.puffs.push({ x: p.to[0], y: 0.1, z: p.to[2], age: 0, dur: 0.5, size: 0.9, kind: 'dust' });
    return;
  }
  damage(sc, p.src, p.target, st.dmg, p);
}

function damage(sc, src, target, dmg, p) {
  if (!target.alive) return;
  target.hp -= dmg * DMG_SCALE;
  if (target.hp <= 0) {
    target.alive = false;
    target.deadAge = 0;
    sc.kills++;
    target.fallDir = Math.atan2(p.to[2] - p.from[2], p.to[0] - p.from[0]);
    sc.puffs.push({ x: target.x, y: 0.4, z: target.z, age: 0, dur: 0.9, size: target.type === UT.Ballista ? 4.5 : 1.8, kind: 'dust' });
  }
}

export function warmup(sc, seconds) {
  const dt = 1 / 30;
  for (let t = 0; t < seconds; t += dt) step(sc, dt);
}
