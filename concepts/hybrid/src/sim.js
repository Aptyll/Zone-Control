// A tiny visual battle simulation for the concept scene. It is NOT the game's simulation:
// it only exists so the concept can show believable motion (units advancing, firing,
// dying, reinforcements walking in, a nuke landing). Stats are loosely based on
// src/config.ts on main, with damage scaled down so a 15 second clip stays readable.

export const UNIT = {
  trooper: { hp: 50, dmg: 6, range: 5, speed: 3, cd: 0.6, radius: 0.55, bounty: 2, height: 0.6, flight: 0.09 },
  raider: { hp: 60, dmg: 8, range: 4, speed: 5, cd: 0.75, radius: 0.55, bounty: 3, height: 0.4, flight: 0.08 },
  brute: { hp: 125, dmg: 12, range: 6, speed: 3, cd: 1.0, radius: 0.78, bounty: 5, height: 0.8, flight: 0.16 },
  sniper: { hp: 100, dmg: 25, range: 9, speed: 3, cd: 1.5, radius: 0.6, bounty: 8, height: 1.0, flight: 0 },
  howitzer: { hp: 200, dmg: 40, range: 12, speed: 2, cd: 2.4, radius: 1.15, bounty: 15, height: 1.2, flight: 0.8, splash: 2.5 },
  builder: { hp: 120, dmg: 0, range: 0, speed: 4, cd: 1, radius: 0.7, bounty: 35, height: 0.7, flight: 0 },
};

export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DAMAGE_SCALE = 0.22;
const SPEED_SCALE = 0.55;

export function createSim(scnIn, seed = 7) {
  const scn = structuredClone(scnIn);
  const rand = rng(seed);
  const units = [];
  const projectiles = [];
  const fx = []; // events for the renderer, drained every frame
  const nukes = [];
  let nextId = 1;
  let time = 0;

  function addUnit(team, type, x, z, angle, goal) {
    const s = UNIT[type];
    const u = {
      id: nextId++, team, type, x, z, angle, turret: angle, hp: s.hp, maxHp: s.hp,
      cd: rand() * s.cd, target: null, retarget: rand() * 0.3, flash: 0, push: 0, pushA: 0,
      alive: true, goal, recoil: 0, selected: false, slow: 0, idleJitter: rand() * 6.28,
    };
    units.push(u);
    return u;
  }

  // Place an army in an ellipse. Front rows get melee-ish units, back rows ranged ones.
  function placeArmy(a) {
    const fx_ = Math.cos(a.facing), fz = Math.sin(a.facing);
    const placed = [];
    let tries = 0;
    while (placed.length < a.count && tries < a.count * 400) {
      tries++;
      const r = Math.sqrt(rand());
      const th = rand() * Math.PI * 2;
      const lx = Math.cos(th) * r * a.depth; // along facing
      const lz = Math.sin(th) * r * a.width; // across
      const x = a.x + lx * fx_ - lz * fz;
      const z = a.z + lx * fz + lz * fx_;
      const depth01 = (lx / a.depth + 1) / 2; // 1 = front
      let type;
      const q = rand();
      if (depth01 < 0.22 && q < 0.55) type = 'howitzer';
      else if (depth01 < 0.45 && q < 0.5) type = 'sniper';
      else if (depth01 > 0.6 && q < 0.32) type = 'raider';
      else if (q < 0.22) type = 'brute';
      else type = 'trooper';
      if (a.mix && a.mix[type] === 0) type = 'trooper';
      const rad = UNIT[type].radius;
      let ok = true;
      for (const p of placed) {
        const dx = p.x - x, dz = p.z - z;
        if (dx * dx + dz * dz < (rad + p.rad + 0.25) ** 2) { ok = false; break; }
      }
      if (!ok) continue;
      placed.push({ x, z, rad, type });
    }
    for (const p of placed) {
      const u = addUnit(a.team, p.type, p.x, p.z, a.facing + (rand() - 0.5) * 0.4, { x: a.goalX, z: a.goalZ });
      u.hold = a.hold ?? 0;
      if (a.selectAll && a.team === 0) u.selected = true;
    }
  }

  for (const a of scn.armies) placeArmy(a);
  for (const b of scn.builders ?? []) addUnit(b.team, 'builder', b.x, b.z, b.a ?? 0, null);

  // ---- spatial grid ----
  const CELL = 6;
  let grid = new Map();
  function rebuildGrid() {
    grid = new Map();
    for (const u of units) {
      if (!u.alive) continue;
      const k = ((Math.floor(u.x / CELL) + 500) << 11) | (Math.floor(u.z / CELL) + 500);
      let c = grid.get(k);
      if (!c) grid.set(k, (c = []));
      c.push(u);
    }
  }
  function query(x, z, r, fn) {
    const x0 = Math.floor((x - r) / CELL), x1 = Math.floor((x + r) / CELL);
    const z0 = Math.floor((z - r) / CELL), z1 = Math.floor((z + r) / CELL);
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) {
      const c = grid.get(((i + 500) << 11) | (j + 500));
      if (c) for (const u of c) fn(u);
    }
  }

  function kill(u, killer, cause) {
    if (!u.alive) return;
    u.alive = false;
    fx.push({ type: 'death', x: u.x, z: u.z, team: u.team, unit: u.type, bounty: UNIT[u.type].bounty, byYou: killer && killer.team === 0, cause, angle: killer ? Math.atan2(u.z - killer.z, u.x - killer.x) : 0 });
  }

  function damage(u, amount, from) {
    if (!u.alive) return;
    u.hp -= amount * DAMAGE_SCALE;
    u.flash = 0.05;
    if (from) { u.push = 0.06; u.pushA = Math.atan2(u.z - from.z, u.x - from.x); }
    if (u.hp <= 0) kill(u, from, 'shot');
  }

  function fire(u, t) {
    const s = UNIT[u.type];
    const ang = Math.atan2(t.z - u.z, t.x - u.x);
    const muzzle = u.type === 'howitzer' ? 1.9 : u.type === 'sniper' ? 1.55 : 0.75;
    const sx = u.x + Math.cos(ang) * muzzle, sz = u.z + Math.sin(ang) * muzzle;
    u.recoil = 0.08;
    fx.push({ type: 'muzzle', x: sx, z: sz, y: s.height * 0.8, team: u.team, unit: u.type });
    if (u.type === 'sniper') {
      fx.push({ type: 'beam', sx, sz, tx: t.x, tz: t.z, team: u.team });
      damage(t, s.dmg, u);
      return;
    }
    // Lead nothing; projectiles home onto the target's position at launch (visual only).
    const jx = (rand() - 0.5) * 0.4, jz = (rand() - 0.5) * 0.4;
    projectiles.push({
      kind: u.type, team: u.team, sx, sz, sy: s.height * 0.75, tx: t.x + jx, tz: t.z + jz,
      t: 0, dur: u.type === 'howitzer' ? s.flight : Math.max(0.05, Math.hypot(t.x - sx, t.z - sz) / (u.type === 'brute' ? 28 : 55)),
      target: t, from: u,
    });
  }

  function step(dt) {
    time += dt;
    rebuildGrid();
    for (const u of units) {
      if (!u.alive) continue;
      const s = UNIT[u.type];
      u.flash = Math.max(0, u.flash - dt);
      u.push = Math.max(0, u.push - dt * 0.6);
      u.recoil = Math.max(0, u.recoil - dt);
      u.slow = Math.max(0, u.slow - dt);
      u.cd -= dt;
      if (u.type === 'builder') continue;
      u.retarget -= dt;
      if (u.retarget <= 0 || (u.target && !u.target.alive)) {
        u.retarget = 0.25 + rand() * 0.15;
        let best = null, bd = 1e9;
        query(u.x, u.z, 16, (v) => {
          if (v.team === u.team || !v.alive) return;
          const d = (v.x - u.x) ** 2 + (v.z - u.z) ** 2;
          if (d < bd) { bd = d; best = v; }
        });
        u.target = best;
      }
      let mx = 0, mz = 0;
      let wantAngle = u.angle;
      const t = u.target;
      if (t && t.alive) {
        const dx = t.x - u.x, dz = t.z - u.z;
        const d = Math.hypot(dx, dz);
        const ta = Math.atan2(dz, dx);
        if (d <= s.range + t.type.length * 0 + UNIT[t.type].radius) {
          if (u.type === 'howitzer') u.turret = turn(u.turret, ta, dt * 4);
          else wantAngle = ta;
          if (u.cd <= 0 && time > (u.hold || 0)) {
            u.cd = s.cd * (0.85 + rand() * 0.3);
            fire(u, t);
          }
        } else if (time > (u.hold || 0)) {
          mx = dx / d; mz = dz / d;
          wantAngle = ta;
        }
      } else if (u.goal && time > (u.hold || 0)) {
        const dx = u.goal.x - u.x, dz = u.goal.z - u.z;
        const d = Math.hypot(dx, dz);
        if (d > 2) { mx = dx / d; mz = dz / d; wantAngle = Math.atan2(dz, dx); }
      }
      const sp = s.speed * SPEED_SCALE * (u.slow > 0 ? 0.6 : 1);
      u.x += mx * sp * dt;
      u.z += mz * sp * dt;
      if (u.type === 'howitzer' && !(t && t.alive)) u.turret = turn(u.turret, u.angle, dt * 3);
      u.angle = turn(u.angle, wantAngle, dt * 10);
    }
    // Separation.
    rebuildGrid();
    for (const u of units) {
      if (!u.alive) continue;
      const ru = UNIT[u.type].radius;
      query(u.x, u.z, 3, (v) => {
        if (v === u || !v.alive) return;
        const dx = u.x - v.x, dz = u.z - v.z;
        const min = ru + UNIT[v.type].radius + 0.1;
        const d2 = dx * dx + dz * dz;
        if (d2 < min * min && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          const p = (min - d) * 0.35;
          u.x += (dx / d) * p; u.z += (dz / d) * p;
        }
      });
    }
    // Projectiles.
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const p = projectiles[i];
      p.t += dt;
      if (p.t >= p.dur) {
        projectiles.splice(i, 1);
        if (p.kind === 'howitzer') {
          fx.push({ type: 'shell', x: p.tx, z: p.tz, team: p.team });
          query(p.tx, p.tz, 3, (v) => {
            if (v.team === p.team || !v.alive) return;
            const d = Math.hypot(v.x - p.tx, v.z - p.tz);
            if (d < UNIT.howitzer.splash) damage(v, UNIT.howitzer.dmg * (1 - d / 4), p.from);
          });
        } else {
          if (p.target.alive) {
            fx.push({ type: 'hit', x: p.target.x, z: p.target.z, team: p.team });
            damage(p.target, UNIT[p.kind].dmg, p.from);
            if (p.kind === 'brute') { p.target.slow = 1.2; fx.push({ type: 'frost', x: p.target.x, z: p.target.z }); }
          }
        }
      }
    }
    // Reinforcements keep each army near its size so the clip never runs dry.
    for (const r of scn.reinforce ?? []) {
      r.acc = (r.acc ?? 0) + dt * r.rate;
      while (r.acc >= 1) {
        r.acc -= 1;
        const alive = units.filter((u) => u.alive && u.team === r.team).length;
        if (alive >= r.cap) continue;
        const types = ['trooper', 'trooper', 'trooper', 'raider', 'brute', 'sniper'];
        const type = types[Math.floor(rand() * types.length)];
        const x = r.x + (rand() - 0.5) * r.spread, z = r.z + (rand() - 0.5) * r.spread;
        addUnit(r.team, type, x, z, Math.atan2(r.goalZ - z, r.goalX - x), { x: r.goalX, z: r.goalZ });
      }
    }
    // Nukes.
    for (const n of scn.nukes ?? []) {
      if (!n.launched && time >= n.at) {
        n.launched = true;
        nukes.push({ x: n.x, z: n.z, r: n.r, t0: n.at, team: n.team, impacted: false });
        fx.push({ type: 'nukeLaunch', x: n.x, z: n.z, r: n.r, t0: n.at });
      }
    }
    for (const n of nukes) {
      if (!n.impacted && time >= n.t0 + 3) {
        n.impacted = true;
        fx.push({ type: 'nukeImpact', x: n.x, z: n.z, r: n.r });
        for (const u of units) {
          if (!u.alive) continue;
          const d = Math.hypot(u.x - n.x, u.z - n.z);
          if (d < n.r) {
            const fall = 1 - (d / n.r) * 0.75;
            if (fall > 0.45 || rand() < fall) kill(u, { team: n.team, x: n.x, z: n.z }, 'nuke');
          }
        }
      }
    }
    // Cull dead units occasionally so arrays stay small.
    if (units.length > 4000) {
      for (let i = units.length - 1; i >= 0; i--) if (!units[i].alive) units.splice(i, 1);
    }
  }

  return {
    units, projectiles, fx, nukes, step,
    get time() { return time; },
    aliveCount: () => units.reduce((n, u) => n + (u.alive ? 1 : 0), 0),
  };
}

function turn(a, b, k) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * Math.min(1, k);
}
