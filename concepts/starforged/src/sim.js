// A small display-only battle simulation so the concept scene can move. It loosely follows
// the game's rules (ranges, cooldowns, counter chain, splash) but it is NOT the game's
// simulation and says nothing about balance. Adapted from the holo-map concept's sim.
import { STATS, UT, counterMult, tileCenter } from './data.js';
import { mulberry32 } from './rng.js';

const TYPE_MIX = [
  [UT.Trooper, 0.4],
  [UT.Raider, 0.2],
  [UT.Brute, 0.19],
  [UT.Sniper, 0.14],
  [UT.Howitzer, 0.07],
];
export const RELIC_R = 4.2;

function pickType(rng, depth) {
  const w = TYPE_MIX.map(([t, p]) => {
    let m = 1;
    if (t === UT.Brute || t === UT.Raider) m = 1.6 - depth * 1.2;
    if (t === UT.Sniper) m = 0.3 + depth * 1.6;
    if (t === UT.Howitzer) m = depth > 0.6 ? 2.2 : 0.05;
    return [t, p * Math.max(0.02, m)];
  });
  const sum = w.reduce((a, [, p]) => a + p, 0);
  let r = rng() * sum;
  for (const [t, p] of w) if ((r -= p) <= 0) return t;
  return UT.Trooper;
}

const T = tileCenter; // tile column/row -> world coordinate of the tile center

export function createScenario(kind) {
  const rng = mulberry32(kind === 'stress' ? 4242 : 1337);
  const sc = {
    kind, rng, time: 0,
    units: [], projectiles: [], beams: [], bursts: [], shards: [], decals: [], flashes: [],
    bunkers: [], clashes: [], kills: 0,
  };
  // Bunkers sit inside one tile each (the tile decides the unit). Offsets keep them off-center
  // so the board does not look stamped. Player order: 0 blue bottom left (you), 1 orange top
  // left, 2 pink top right, 3 yellow bottom right.
  const B = (team, c, r, ring, hp = 1, dx = 0, dz = 0) =>
    sc.bunkers.push({ team, x: T(c) + dx, z: T(r) + dz, ring, hp, spawnT: rng() * 2 });
  B(0, 1, 7, 0, 1, 2, -1); B(0, 1, 6, 1, 0.85, -3, 2); B(0, 2, 5, 2, 0.7, 4, -3);
  B(1, 0, 1, 0, 1, 1, 3); B(1, 1, 2, 1, 1, 2, -2); B(1, 2, 3, 2, 0.55, -2, 4);
  B(2, 6, 0, 0, 1, -2, 1); B(2, 5, 1, 1, 0.9, 3, 3); B(2, 4, 2, 2, 1, -4, -2);
  B(3, 7, 6, 0, 1, -1, 2); B(3, 6, 5, 1, 0.4, 2, -3);
  if (kind === 'stress') { B(3, 5, 4, 2, 0.8, 3, 3); B(0, 3, 5, 2, 0.9, -3, -2); B(2, 5, 3, 2, 0.6, -3, 2); }

  if (kind === 'stress') {
    // Four armies of about 200 converge on the relic.
    const C = { x: 0, z: 0 };
    sc.clashes.push(C);
    const centers = [[-20, 20], [-21, -19], [20, -20], [21, 19]];
    centers.forEach(([cx, cz], team) => spawnBlob(sc, team, cx, cz, 206, 19, 11, C));
  } else {
    // Main fight: a three-way battle on the second/third ring boundary, west of the relic.
    const A = { x: -46, z: 10 };
    // Center fight: orange and pink contest the relic.
    const R = { x: 4, z: -3 };
    sc.clashes.push(A, R);
    spawnBlob(sc, 0, -44, 27, 80, 13, 7.5, A);
    spawnBlob(sc, 1, -50, -7, 70, 12, 7, A);
    spawnBlob(sc, 2, -29, 12, 52, 10, 6, A);
    spawnBlob(sc, 1, -9, -13, 34, 9, 5, R);
    spawnBlob(sc, 2, 15, 8, 34, 9, 5, R);
  }
  sc.units.push(makeUnit(sc, 0, UT.Builder, -62, 50));
  initFacing(sc);
  return sc;
}

function makeUnit(sc, team, type, x, z) {
  const st = STATS[type];
  return {
    team, type, x, z, vx: 0, vz: 0, rot: 0, hp: st.hp, maxHp: st.hp, cd: sc.rng() * st.cd,
    alive: true, recoil: 0, flash: 0, goal: null, walk: sc.rng() * 6.28, clash: null,
  };
}

function spawnBlob(sc, team, cx, cz, count, a, b, clash) {
  const rng = sc.rng;
  const dx = clash.x - cx, dz = clash.z - cz;
  const len = Math.hypot(dx, dz) || 1;
  const fx = dx / len, fz = dz / len;
  const sx = -fz, sz = fx;
  const placed = [];
  let tries = 0;
  while (placed.length < count && tries < count * 200) {
    tries++;
    const u = rng() * 2 - 1, v = rng() * 2 - 1;
    if (u * u + v * v > 1) continue;
    const depth = (1 - u) / 2;
    const type = pickType(rng, depth);
    const r = STATS[type].r;
    const x = cx + fx * u * b + sx * v * a;
    const z = cz + fz * u * b + sz * v * a;
    if (Math.hypot(x, z) < RELIC_R + 1) continue;
    let ok = true;
    for (const p of placed) {
      if (Math.hypot(p.x - x, p.z - z) < (r + STATS[p.type].r) * 1.15) { ok = false; break; }
    }
    for (const p of sc.units) {
      if (Math.abs(p.x - x) < 3 && Math.abs(p.z - z) < 3 && Math.hypot(p.x - x, p.z - z) < (r + STATS[p.type].r) * 1.15) { ok = false; break; }
    }
    if (!ok) continue;
    const unit = makeUnit(sc, team, type, x, z);
    unit.clash = clash;
    unit.goal = [clash.x + (rng() - 0.5) * 8, clash.z + (rng() - 0.5) * 8];
    placed.push(unit);
  }
  // A few Howitzers at the back of every army so all five types show.
  const back = placed.filter((p) => p.type !== UT.Howitzer)
    .sort((p, q) => ((p.x - cx) * fx + (p.z - cz) * fz) - ((q.x - cx) * fx + (q.z - cz) * fz));
  const want = Math.max(2, Math.round(count * 0.04)) - placed.filter((p) => p.type === UT.Howitzer).length;
  for (let i = 0; i < want && i < back.length; i++) {
    const u = back[i * 3] || back[i];
    const h = makeUnit(sc, team, UT.Howitzer, u.x - fx * 1.5, u.z - fz * 1.5);
    h.goal = u.goal; h.clash = clash;
    Object.assign(u, h);
  }
  sc.units.push(...placed);
}

function initFacing(sc) {
  buildHash(sc);
  for (const u of sc.units) {
    const e = nearestEnemy(sc, u, 30);
    const c = u.clash || sc.clashes[0];
    const tx = e ? e.x : c.x, tz = e ? e.z : c.z;
    u.rot = Math.atan2(tz - u.z, tx - u.x);
  }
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
  let best = null, bd = r * r;
  forNear(sc, u.x, u.z, r, (o) => {
    if (o.team === u.team || !o.alive || o.type === UT.Builder) return;
    const d = (o.x - u.x) ** 2 + (o.z - u.z) ** 2;
    if (d < bd) { bd = d; best = o; }
  });
  return best;
}

const SPEED_SCALE = 0.55; // slowed for readability on camera
const DMG_SCALE = 0.3; // fights last longer so the clip has a story

export function step(sc, dt) {
  sc.time += dt;
  const rng = sc.rng;
  buildHash(sc);

  for (const u of sc.units) {
    if (!u.alive) continue;
    const st = STATS[u.type];
    u.recoil = Math.max(0, u.recoil - dt * 6);
    u.flash = Math.max(0, u.flash - dt * 8);
    if (u.type === UT.Builder) continue;
    u.cd -= dt;
    const e = nearestEnemy(sc, u, 16);
    let mx = 0, mz = 0, want = null;
    if (e) {
      const d = Math.hypot(e.x - u.x, e.z - u.z);
      want = Math.atan2(e.z - u.z, e.x - u.x);
      if (d > st.range * 0.92) { mx = (e.x - u.x) / d; mz = (e.z - u.z) / d; }
      else if (u.cd <= 0) fire(sc, u, e, d);
    } else if (u.goal) {
      const dx = u.goal[0] - u.x, dz = u.goal[1] - u.z, d = Math.hypot(dx, dz);
      if (d > 1.5) { mx = dx / d; mz = dz / d; want = Math.atan2(dz, dx); }
    }
    let px = 0, pz = 0;
    forNear(sc, u.x, u.z, 2.8, (o) => {
      if (o === u || !o.alive) return;
      const dx = u.x - o.x, dz = u.z - o.z, d = Math.hypot(dx, dz) + 1e-4;
      const min = (st.r + STATS[o.type].r) * 1.1;
      if (d < min) { px += (dx / d) * (min - d); pz += (dz / d) * (min - d); }
    });
    const rr = Math.hypot(u.x, u.z);
    if (rr < RELIC_R + 0.8) { px += (u.x / rr) * (RELIC_R + 0.8 - rr); pz += (u.z / rr) * (RELIC_R + 0.8 - rr); }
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
      u.rot += d * Math.min(1, dt * 10);
    }
  }

  for (const p of sc.projectiles) {
    p.t += dt / p.dur;
    if (p.t >= 1 && !p.done) { p.done = true; impact(sc, p); }
  }
  sc.projectiles = sc.projectiles.filter((p) => !p.done);
  for (const b of sc.beams) b.life -= dt;
  sc.beams = sc.beams.filter((b) => b.life > 0);
  for (const f of sc.flashes) f.life -= dt;
  sc.flashes = sc.flashes.filter((f) => f.life > 0);
  for (const b of sc.bursts) b.age += dt;
  sc.bursts = sc.bursts.filter((b) => b.age < b.dur);
  for (const s of sc.shards) {
    s.age += dt;
    s.vy -= 16 * dt;
    s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
    if (s.y < s.floor + 0.08) { s.y = s.floor + 0.08; s.vy *= -0.3; s.vx *= 0.55; s.vz *= 0.55; }
    s.spin += dt * s.spinV;
  }
  sc.shards = sc.shards.filter((s) => s.age < s.life);
  for (const d of sc.decals) d.age += dt;
  sc.decals = sc.decals.filter((d) => d.age < 20);

  // Bunkers trickle reinforcements toward the nearest fight.
  for (const b of sc.bunkers) {
    b.spawnT -= dt;
    if (b.spawnT > 0) continue;
    b.spawnT = 1.8 + rng() * 1.4;
    let c = null, cd = 80;
    for (const k of sc.clashes) { const d = Math.hypot(b.x - k.x, b.z - k.z); if (d < cd) { cd = d; c = k; } }
    if (!c) continue;
    const types = [UT.Trooper, UT.Raider, UT.Brute, UT.Sniper];
    const u = makeUnit(sc, b.team, types[b.ring] ?? UT.Trooper, b.x + (rng() - 0.5) * 3, b.z + 3 + rng());
    u.clash = c;
    u.goal = [c.x + (rng() - 0.5) * 10, c.z + (rng() - 0.5) * 10];
    u.rot = Math.atan2(u.goal[1] - u.z, u.goal[0] - u.x);
    sc.units.push(u);
    sc.bursts.push({ x: u.x, z: u.z, team: b.team, age: 0, dur: 0.5, kind: 'spawn' });
  }
  if (sc.units.length > 2400) sc.units = sc.units.filter((u) => u.alive);
}

const MUZZLE = [0.75, 0.7, 0.95, 1.5, 2.6];
const MUZZLE_Y = [0.95, 0.9, 1.2, 1.15, 1.05];

function fire(sc, u, e, d) {
  const st = STATS[u.type];
  const rng = sc.rng;
  u.cd = st.cd * (0.85 + rng() * 0.3);
  u.recoil = 1;
  const c = Math.cos(u.rot), s = Math.sin(u.rot);
  const m = MUZZLE[u.type];
  const from = [u.x + c * m, MUZZLE_Y[u.type], u.z + s * m];
  sc.flashes.push({ x: from[0], y: from[1], z: from[2], team: u.team, life: 0.07, max: 0.07, size: u.type === UT.Howitzer ? 1.6 : u.type === UT.Sniper ? 1.0 : 0.6 });
  const base = { from, to: [e.x, 0.7, e.z], target: e, src: u, team: u.team, type: u.type, t: 0 };
  if (u.type === UT.Sniper) {
    sc.beams.push({ ...base, life: 0.16, max: 0.16 });
    applyDamage(sc, u, e, st.dmg);
    return;
  }
  const speed = [30, 28, 18, 0, 0][u.type];
  const dur = u.type === UT.Howitzer ? 0.85 : d / speed;
  sc.projectiles.push({ ...base, dur, to: u.type === UT.Howitzer ? [e.x + (rng() - 0.5), 0.1, e.z + (rng() - 0.5)] : base.to });
}

function impact(sc, p) {
  const st = STATS[p.type];
  if (p.type === UT.Howitzer) {
    sc.bursts.push({ x: p.to[0], z: p.to[2], team: p.team, age: 0, dur: 0.5, kind: 'shell' });
    sc.decals.push({ x: p.to[0], z: p.to[2], r: 2.4, age: 0 });
    forNear(sc, p.to[0], p.to[2], st.splash, (o) => {
      if (o.team === p.team || !o.alive) return;
      const d = Math.hypot(o.x - p.to[0], o.z - p.to[2]);
      if (d < st.splash) applyDamage(sc, p.src, o, st.dmg * (1 - (d / st.splash) * 0.5));
    });
  } else if (p.target.alive) {
    applyDamage(sc, p.src, p.target, st.dmg);
    sc.bursts.push({ x: p.to[0], z: p.to[2], team: p.team, age: 0, dur: 0.18, kind: 'hit' });
  }
}

function applyDamage(sc, src, target, dmg) {
  if (!target.alive) return;
  target.hp -= dmg * counterMult(src.type, target.type) * DMG_SCALE;
  target.flash = 1;
  if (target.hp <= 0) {
    target.alive = false;
    sc.kills++;
    const big = target.type === UT.Howitzer || target.type === UT.Brute;
    sc.bursts.push({ x: target.x, z: target.z, team: target.team, age: 0, dur: big ? 0.7 : 0.5, kind: big ? 'bigkill' : 'kill' });
    sc.decals.push({ x: target.x, z: target.z, r: big ? 1.9 : 1.2, age: 0 });
    const n = big ? 10 : 6;
    for (let i = 0; i < n; i++) {
      const a = sc.rng() * Math.PI * 2, s = 2 + sc.rng() * 4;
      sc.shards.push({
        x: target.x, y: 0.6, z: target.z, vx: Math.cos(a) * s, vy: 3 + sc.rng() * 5, vz: Math.sin(a) * s,
        team: target.team, age: 0, life: 0.7 + sc.rng() * 0.6, spin: 0, spinV: (sc.rng() - 0.5) * 20, floor: 0,
      });
    }
  }
}

export function warmup(sc, seconds) {
  const dt = 1 / 30;
  for (let t = 0; t < seconds; t += dt) step(sc, dt);
}
