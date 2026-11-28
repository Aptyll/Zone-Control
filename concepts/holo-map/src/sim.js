// A small display-only battle simulation so the concept scene can move.
// It loosely follows the game's rules (ranges, cooldowns, counter chain, splash) but it is
// NOT the game's simulation and is not used for balance.
import { STATS, UT, counterMult } from './data.js';
import { mulberry32 } from './rng.js';

const TYPE_MIX = [
  [UT.Trooper, 0.42],
  [UT.Raider, 0.2],
  [UT.Brute, 0.18],
  [UT.Sniper, 0.13],
  [UT.Howitzer, 0.07],
];

function pickType(rng, depth) {
  // depth 0 = front, 1 = back. Brutes and Raiders lead; Snipers and Howitzers hang back.
  const w = TYPE_MIX.map(([t, p]) => {
    let m = 1;
    if (t === UT.Brute || t === UT.Raider) m = 1.6 - depth * 1.2;
    if (t === UT.Sniper) m = 0.3 + depth * 1.6;
    if (t === UT.Howitzer) m = depth > 0.6 ? 2.2 : 0.05;
    return [t, p * Math.max(0.02, m)];
  });
  const sum = w.reduce((a, [, p]) => a + p, 0);
  let r = rng() * sum;
  for (const [t, p] of w) { if ((r -= p) <= 0) return t; }
  return UT.Trooper;
}

export function createScenario(kind) {
  const rng = mulberry32(kind === 'stress' ? 4242 : 1337);
  const sc = {
    kind,
    rng,
    time: 0,
    units: [],
    projectiles: [],
    beams: [],
    bursts: [],
    pops: [],
    shards: [],
    decals: [],
    bunkers: [],
    crystals: [],
    scorches: [],
    rally: [],
    nuke: null,
    builder: null,
    watch: { x: 0, z: 0 },
    fog: null,
    kills: 0,
    clash: { x: -12, z: 6 },
  };

  const B = (team, x, z, ring, hp = 1) => sc.bunkers.push({ team, x, z, ring, hp, spawnT: rng() * 2 });
  // Corners: blue (you) SW, orange NW, pink NE, yellow SE.
  B(0, -84, 84, 0); B(0, -56, 60, 1); B(0, -30, 32, 2);
  B(1, -84, -84, 0); B(1, -60, -32, 1); B(1, -36, -12, 2, 0.62);
  B(2, 84, -84, 0); B(2, 56, -56, 1); B(2, 28, -34, 2);
  B(3, 84, 84, 0); B(3, 60, 58, 1, 0.4);
  if (kind === 'stress') { B(3, 34, 26, 2); B(0, -8, 32, 2); B(2, 36, -8, 2); }

  // Crystals: blue 50, red 100, purple 250, more valuable toward the center.
  const crystalSpots = [
    [-40, 72, 0], [8, 86, 0], [-88, 10, 0], [88, -6, 0], [-6, -88, 0], [70, 30, 0], [-72, -50, 0],
    [-50, 10, 1], [50, -12, 1], [12, 54, 1], [-14, -56, 1], [34, 50, 1], [-58, -58, 1],
    [-10, 24, 2], [12, -26, 2], [26, 6, 2], [-30, -26, 2], [14, 14, 2],
  ];
  for (const [x, z, k] of crystalSpots) sc.crystals.push({ x, z, kind: k, phase: rng() * 6.28 });

  sc.scorches.push({ x: 18, z: 30, r: 6, crater: true }, { x: -46, z: -40, r: 4 }, { x: 40, z: -20, r: 5 }, { x: -24, z: 44, r: 3.5 });
  sc.fog = { x0: 52, z0: 30, x1: 100, z1: 100 };

  if (kind === 'stress') {
    // Four armies of about 200 converge on the watchtower.
    sc.clash = { x: 0, z: 2 };
    const centers = [[-24, 24], [-26, -22], [24, -24], [26, 22]];
    centers.forEach(([cx, cz], team) => spawnBlob(sc, team, cx, cz, 200, 18, 11));
    sc.nuke = { x: 18, z: -18, r: 14, launch: 1e9 };
    sc.builder = { team: 0, x: -8, z: 30 };
    sc.fog = null;
  } else {
    // Three-way clash west of the watchtower: about 200 units.
    spawnBlob(sc, 0, -21, 20, 78, 13, 7.5);
    spawnBlob(sc, 1, -25, -6, 70, 12, 7);
    spawnBlob(sc, 2, 6, -2, 54, 11, 6.5);
    sc.nuke = { x: -29, z: -9, r: 14, launch: 1e9 };
    sc.builder = { team: 0, x: -36, z: 16 };
  }
  // Rally lines from the player's bunkers to the fight.
  for (const b of sc.bunkers) if (b.team === 0) sc.rally.push({ from: [b.x, b.z], to: [sc.clash.x - 6, sc.clash.z + 9] });
  if (sc.builder) {
    sc.units.push(makeUnit(sc, sc.builder.team, UT.Builder, sc.builder.x, sc.builder.z));
    sc.units[sc.units.length - 1].selected = false;
  }
  initFacing(sc);
  return sc;
}

function makeUnit(sc, team, type, x, z) {
  const st = STATS[type];
  return {
    team, type, x, z, vx: 0, vz: 0, rot: 0, hp: st.hp, maxHp: st.hp, cd: sc.rng() * st.cd,
    alive: true, selected: team === 0 && type !== UT.Builder, recoil: 0, flash: 0, goal: null,
  };
}

function spawnBlob(sc, team, cx, cz, count, a, b) {
  const rng = sc.rng;
  const dx = sc.clash.x - cx, dz = sc.clash.z - cz;
  const len = Math.hypot(dx, dz) || 1;
  const fx = dx / len, fz = dz / len; // forward
  const sx = -fz, sz = fx; // side
  const placed = [];
  let tries = 0;
  while (placed.length < count && tries < count * 200) {
    tries++;
    const u = rng() * 2 - 1, v = rng() * 2 - 1;
    if (u * u + v * v > 1) continue;
    const depth = (1 - u) / 2; // u = +1 front
    const type = pickType(rng, depth);
    const r = STATS[type].r;
    const x = cx + fx * u * b + sx * v * a;
    const z = cz + fz * u * b + sz * v * a;
    if (Math.hypot(x, z) < 5) continue; // keep off the watchtower
    let ok = true;
    for (const p of placed) {
      const dd = Math.hypot(p.x - x, p.z - z);
      if (dd < (r + STATS[p.type].r) * 1.15) { ok = false; break; }
    }
    if (!ok) continue;
    const unit = makeUnit(sc, team, type, x, z);
    unit.goal = [sc.clash.x + (rng() - 0.5) * 8, sc.clash.z + (rng() - 0.5) * 8];
    placed.push(unit);
  }
  // guarantee a few Howitzers at the back of every army so all five types show
  const back = placed.filter((p) => p.type !== UT.Howitzer).sort((p, q) => ((p.x - cx) * fx + (p.z - cz) * fz) - ((q.x - cx) * fx + (q.z - cz) * fz));
  const want = Math.max(2, Math.round(count * 0.04)) - placed.filter((p) => p.type === UT.Howitzer).length;
  for (let i = 0; i < want && i < back.length; i += 1) {
    const u = back[i * 3] || back[i];
    const h = makeUnit(sc, team, UT.Howitzer, u.x - fx * 1.5, u.z - fz * 1.5);
    h.goal = u.goal;
    Object.assign(u, h);
  }
  sc.units.push(...placed);
}

function initFacing(sc) {
  for (const u of sc.units) {
    const e = nearestEnemy(sc, u, 30);
    const tx = e ? e.x : sc.clash.x, tz = e ? e.z : sc.clash.z;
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
  if (!sc.hash) buildHash(sc);
  let best = null, bd = r * r;
  forNear(sc, u.x, u.z, r, (o) => {
    if (o.team === u.team || !o.alive || o.type === UT.Builder) return;
    const d = (o.x - u.x) ** 2 + (o.z - u.z) ** 2;
    if (d < bd) { bd = d; best = o; }
  });
  return best;
}

const SPEED_SCALE = 0.55; // slowed for readability on camera
const DMG_SCALE = 0.35; // fights last longer so the clip has a story

export function step(sc, dt) {
  sc.time += dt;
  const rng = sc.rng;
  buildHash(sc);

  for (const u of sc.units) {
    if (!u.alive) continue;
    const st = STATS[u.type];
    u.recoil = Math.max(0, u.recoil - dt * 6);
    u.flash = Math.max(0, u.flash - dt * 10);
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
    // soft separation
    let px = 0, pz = 0;
    forNear(sc, u.x, u.z, 2.5, (o) => {
      if (o === u || !o.alive) return;
      const dx = u.x - o.x, dz = u.z - o.z, d = Math.hypot(dx, dz) + 1e-4;
      const min = (st.r + STATS[o.type].r) * 1.1;
      if (d < min) { px += (dx / d) * (min - d); pz += (dz / d) * (min - d); }
    });
    const tower = Math.hypot(u.x, u.z);
    if (tower < 4.5) { px += (u.x / tower) * (4.5 - tower); pz += (u.z / tower) * (4.5 - tower); }
    const sp = st.speed * SPEED_SCALE;
    u.vx += (mx * sp - u.vx) * Math.min(1, dt * 4);
    u.vz += (mz * sp - u.vz) * Math.min(1, dt * 4);
    u.x += u.vx * dt + px * Math.min(1, dt * 8);
    u.z += u.vz * dt + pz * Math.min(1, dt * 8);
    if (want !== null) {
      let d = want - u.rot;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      u.rot += d * Math.min(1, dt * 10);
    }
  }

  // projectiles
  for (const p of sc.projectiles) {
    p.t += dt / p.dur;
    if (p.t >= 1 && !p.done) {
      p.done = true;
      impact(sc, p);
    }
  }
  sc.projectiles = sc.projectiles.filter((p) => !p.done);
  for (const b of sc.beams) b.life -= dt;
  sc.beams = sc.beams.filter((b) => b.life > 0);
  for (const b of sc.bursts) b.age += dt;
  sc.bursts = sc.bursts.filter((b) => b.age < b.dur);
  for (const p of sc.pops) p.age += dt;
  sc.pops = sc.pops.filter((p) => p.age < 1.2);
  sc.mineralGain = (sc.mineralGain || 0);
  for (const s of sc.shards) {
    s.age += dt;
    s.vy -= 14 * dt;
    s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
    if (s.y < 0.1) { s.y = 0.1; s.vy *= -0.3; s.vx *= 0.6; s.vz *= 0.6; }
    s.spin += dt * s.spinV;
  }
  sc.shards = sc.shards.filter((s) => s.age < s.life);
  for (const d of sc.decals) d.age += dt;
  sc.decals = sc.decals.filter((d) => d.age < 14);

  // nuke: 3 s warning, then 7,500 damage at the center falling off to zero at the edge
  const n = sc.nuke;
  if (n && !n.done && sc.time - n.launch >= 3) {
    n.done = true;
    n.at = sc.time;
    sc.bursts.push({ x: n.x, z: n.z, team: 0, age: 0, dur: 4, kind: 'nuke', r: n.r });
    sc.decals.push({ x: n.x, z: n.z, r: n.r * 0.9, age: -30 });
    for (const u of sc.units) {
      if (!u.alive) continue;
      const d = Math.hypot(u.x - n.x, u.z - n.z);
      if (d < n.r * (0.75 + rng() * 0.25)) applyDamage(sc, { type: -1, team: 0 }, u, 1e6);
    }
    if (sc.nukeBounty) sc.pops.push({ x: n.x, z: n.z, age: -0.6, value: sc.nukeBounty, big: true });
  }

  // bunkers trickle reinforcements toward the clash
  for (const b of sc.bunkers) {
    b.spawnT -= dt;
    if (b.spawnT <= 0) {
      b.spawnT = 1.6 + rng() * 1.2;
      const d = Math.hypot(b.x - sc.clash.x, b.z - sc.clash.z);
      if (d > 75) continue;
      const types = [UT.Trooper, UT.Raider, UT.Brute, UT.Sniper];
      const u = makeUnit(sc, b.team, types[b.ring] ?? UT.Trooper, b.x + (rng() - 0.5) * 2, b.z + (rng() - 0.5) * 2);
      u.goal = [sc.clash.x + (rng() - 0.5) * 10, sc.clash.z + (rng() - 0.5) * 10];
      u.rot = Math.atan2(u.goal[1] - u.z, u.goal[0] - u.x);
      u.spawnAge = 0;
      sc.units.push(u);
      sc.bursts.push({ x: u.x, z: u.z, team: b.team, age: 0, dur: 0.5, kind: 'spawn' });
    }
  }
  if (sc.units.length > 2400) sc.units = sc.units.filter((u) => u.alive);
}

function fire(sc, u, e, d) {
  const st = STATS[u.type];
  const rng = sc.rng;
  u.cd = st.cd * (0.85 + rng() * 0.3);
  u.recoil = 1;
  const mx = u.x + Math.cos(u.rot) * (u.type === UT.Sniper ? 1.6 : u.type === UT.Howitzer ? 2.1 : 0.7);
  const mz = u.z + Math.sin(u.rot) * (u.type === UT.Sniper ? 1.6 : u.type === UT.Howitzer ? 2.1 : 0.7);
  const my = u.type === UT.Sniper ? 0.55 : u.type === UT.Howitzer ? 0.86 : 0.3;
  const base = { from: [mx, my, mz], to: [e.x, 0.35, e.z], target: e, src: u, team: u.team, type: u.type, t: 0 };
  if (u.type === UT.Sniper) {
    sc.beams.push({ ...base, life: 0.18, max: 0.18 });
    applyDamage(sc, u, e, st.dmg);
    return;
  }
  const speed = [26, 24, 14, 0, 0][u.type];
  const dur = u.type === UT.Howitzer ? 0.8 : d / speed;
  sc.projectiles.push({ ...base, dur, to: u.type === UT.Howitzer ? [e.x + (rng() - 0.5), 0.1, e.z + (rng() - 0.5)] : base.to });
}

function impact(sc, p) {
  const st = STATS[p.type];
  if (p.type === UT.Howitzer) {
    sc.bursts.push({ x: p.to[0], z: p.to[2], team: p.team, age: 0, dur: 0.45, kind: 'shell' });
    sc.decals.push({ x: p.to[0], z: p.to[2], r: 2.2, age: 0 });
    forNear(sc, p.to[0], p.to[2], st.splash, (o) => {
      if (o.team === p.team || !o.alive) return;
      const d = Math.hypot(o.x - p.to[0], o.z - p.to[2]);
      if (d < st.splash) applyDamage(sc, p.src, o, st.dmg * (1 - d / st.splash * 0.5));
    });
  } else if (p.target.alive) {
    applyDamage(sc, p.src, p.target, st.dmg);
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
    sc.decals.push({ x: target.x, z: target.z, r: big ? 1.8 : 1.1, age: 0 });
    if (src.type === -1) { if (target.team !== 0) sc.nukeBounty = (sc.nukeBounty || 0) + STATS[target.type].bounty; }
    else if (src.team === 0 && target.team !== 0) sc.pops.push({ x: target.x, z: target.z, age: 0, value: STATS[target.type].bounty });
    const n = big ? 12 : 7;
    for (let i = 0; i < n; i++) {
      const a = sc.rng() * Math.PI * 2, s = 2 + sc.rng() * 4;
      sc.shards.push({
        x: target.x, y: 0.4, z: target.z, vx: Math.cos(a) * s, vy: 3 + sc.rng() * 5, vz: Math.sin(a) * s,
        team: target.team, age: 0, life: 0.6 + sc.rng() * 0.5, spin: 0, spinV: (sc.rng() - 0.5) * 20,
      });
    }
  }
}

// Run the fight forward a little so the first captured frame is already engaged.
export function warmup(sc, seconds) {
  const dt = 1 / 30;
  for (let t = 0; t < seconds; t += dt) step(sc, dt);
}
