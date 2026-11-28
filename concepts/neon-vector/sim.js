// Zone Control concept scene: "neon vector" style.
// A tiny deterministic battle simulation that produces a believable mid-game
// moment to render. This is NOT the game simulation in src/sim. It only exists
// so the concept frames show real formations, real projectiles and real deaths.
// Stats are copied from src/config.ts on main (2026-11-28) and kept here so the
// concept stays standalone.
'use strict';

(function () {
  const C = 100; // map center (map is 200 x 200 world units)

  // Unit names follow the names the project now uses in conversation
  // (Trooper, Striker, Warden, Marksman, Howitzer). In src/config.ts on main the
  // same slots are Trooper, Raider, Brute, Sniper, Howitzer.
  const UNITS = [
    { name: 'Trooper', hp: 50, dmg: 6, range: 5, speed: 3, cd: 0.6, radius: 0.55, bounty: 2, quad: 1.15 },
    { name: 'Striker', hp: 60, dmg: 8, range: 4, speed: 5, cd: 0.75, radius: 0.55, bounty: 3, quad: 1.1 },
    { name: 'Warden', hp: 125, dmg: 12, range: 6, speed: 3, cd: 1.0, radius: 0.75, bounty: 5, quad: 1.3 },
    { name: 'Marksman', hp: 100, dmg: 25, range: 9, speed: 3, cd: 1.5, radius: 0.6, bounty: 8, quad: 1.7 },
    { name: 'Howitzer', hp: 200, dmg: 40, range: 12, speed: 2, cd: 2.4, radius: 1.1, bounty: 15, quad: 2.5 },
  ];
  const RING_SPAWN = [0, 1, 2, 3]; // ring index -> unit type its bunkers spawn
  const RING_HALF = [100, 70, 45, 20];
  const NUKE = { warning: 3, radius: 14, damage: 7500 };

  function ringAt(x, y) {
    const d = Math.max(Math.abs(x - C), Math.abs(y - C));
    if (d < 20) return 3;
    if (d < 45) return 2;
    if (d < 70) return 1;
    return 0;
  }

  // Small seeded RNG (mulberry32) so every capture is identical.
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Crystal sites, mirrored 8 ways exactly as src/sim/map.ts does.
  const CRYSTAL_OCTANT = [
    [20, 86, 0], [5, 75, 0], [44, 79, 0],
    [15, 58, 1], [36, 51, 1],
    [20, 37, 1],
    [0, 12, 2],
  ];
  function mirror8(dx, dy) {
    const out = [];
    const seen = new Set();
    for (const [a, b] of [[dx, dy], [-dx, dy], [dx, -dy], [-dx, -dy], [dy, dx], [-dy, dx], [dy, -dx], [-dy, -dx]]) {
      const k = a + ',' + b;
      if (!seen.has(k)) { seen.add(k); out.push([C + a, C + b]); }
    }
    return out;
  }
  function crystals() {
    const out = [];
    for (const [dx, dy, kind] of CRYSTAL_OCTANT) for (const [x, y] of mirror8(dx, dy)) out.push({ x, y, kind });
    return out;
  }

  // Bunkers for a mid-game board. Team 0 is the human (blue, bottom left).
  const BUNKERS = [
    { team: 0, x: 16, y: 184, hp: 1 }, { team: 0, x: 42, y: 146, hp: 0.92 }, { team: 0, x: 70, y: 124, hp: 0.71 },
    { team: 1, x: 16, y: 16, hp: 1 }, { team: 1, x: 54, y: 42, hp: 0.88 }, { team: 1, x: 75, y: 72, hp: 0.55 },
    { team: 2, x: 184, y: 16, hp: 1 }, { team: 2, x: 146, y: 42, hp: 0.97 }, { team: 2, x: 127, y: 75, hp: 0.8 },
    { team: 3, x: 184, y: 184, hp: 1 }, { team: 3, x: 158, y: 150, hp: 0.9 },
  ];

  function makeWorld(opts) {
    const R = rng(opts.seed || 7);
    const W = {
      t: 0, R, units: [], projs: [], events: [], nextId: 1,
      crystals: crystals(),
      bunkers: BUNKERS.filter((b) => opts.teams.includes(b.team)).map((b, i) => ({
        ...b, ring: ringAt(b.x, b.y), type: RING_SPAWN[ringAt(b.x, b.y)], phase: R(), id: i,
      })),
      nukes: [], kills: [0, 0, 0, 0], step: 0, opts,
    };
    for (const b of W.bunkers) b.lastSpawn = -R() * 3;
    return W;
  }

  function addUnit(W, team, type, x, y, goal) {
    const s = UNITS[type];
    const u = {
      id: W.nextId++, team, type, x, y, vx: 0, vy: 0,
      hp: s.hp, maxHp: s.hp, cd: W.R() * s.cd,
      ang: Math.atan2(goal[1] - y, goal[0] - x), tur: 0, goal, tgt: null, retarget: 0,
      hist: [], hitT: -9, fireT: -9, slowT: -9, spawnT: W.t, dead: false,
    };
    u.tur = u.ang;
    W.units.push(u);
    return u;
  }

  // An army as a loose formation: Wardens front, Troopers and Strikers mid,
  // Marksmen behind, Howitzers at the back. dir points toward the enemy.
  function addArmy(W, team, cx, cy, goal, counts, spread) {
    const R = W.R;
    const dx = goal[0] - cx, dy = goal[1] - cy;
    const L = Math.hypot(dx, dy) || 1;
    const fx = dx / L, fy = dy / L, sx = -fy, sy = fx;
    const depth = [1.0, 2.2, 3.5, -2.5, -6.5]; // rows by type, + is forward
    const rowOrder = [2, 0, 1, 3, 4];
    const rowDepth = { 2: 4, 0: 1, 1: 1.5, 3: -3.5, 4: -8 };
    for (const type of rowOrder) {
      const n = counts[type] || 0;
      for (let i = 0; i < n; i++) {
        const lat = (R() * 2 - 1) * spread * (type === 4 ? 0.6 : 1) + (type === 1 ? (R() < 0.5 ? -1 : 1) * spread * 0.4 : 0);
        const dep = rowDepth[type] + (R() * 2 - 1) * (type === 0 ? 4 : 2.5);
        const x = cx + fx * dep + sx * lat;
        const y = cy + fy * dep + sy * lat;
        const g = [goal[0] + (R() * 2 - 1) * 7, goal[1] + (R() * 2 - 1) * 7];
        addUnit(W, team, type, x, y, g);
      }
    }
    void depth;
  }

  function teamCentroid(W, team) {
    let x = 0, y = 0, n = 0;
    for (const u of W.units) if (u.team === team) { x += u.x; y += u.y; n++; }
    return n ? [x / n, y / n] : [C, C];
  }

  // ------------------------------------------------------------------ step
  const HCELL = 4;
  function hashKey(x, y) { return ((Math.floor(y / HCELL) + 8) << 8) | (Math.floor(x / HCELL) + 8); }

  function step(W, dt) {
    W.t += dt;
    W.step++;
    const t = W.t;
    const grid = new Map();
    for (const u of W.units) {
      const k = hashKey(u.x, u.y);
      let a = grid.get(k);
      if (!a) grid.set(k, (a = []));
      a.push(u);
    }
    const near = (x, y, r, fn) => {
      const c0 = Math.floor((x - r) / HCELL), c1 = Math.floor((x + r) / HCELL);
      const r0 = Math.floor((y - r) / HCELL), r1 = Math.floor((y + r) / HCELL);
      for (let cy = r0; cy <= r1; cy++) for (let cx = c0; cx <= c1; cx++) {
        const a = grid.get(((cy + 8) << 8) | (cx + 8));
        if (a) for (const v of a) fn(v);
      }
    };

    // Bunker reinforcements, so the fight keeps getting fed.
    if (W.opts.reinforce) {
      for (const b of W.bunkers) {
        const iv = W.opts.reinforce * (1 + b.type * 0.5);
        if (t - b.lastSpawn >= iv) {
          b.lastSpawn = t;
          const goal = W.opts.goalFor(b.team, W);
          const a = Math.atan2(goal[1] - b.y, goal[0] - b.x);
          const u = addUnit(W, b.team, b.type, b.x + Math.cos(a) * 3.6, b.y + Math.sin(a) * 3.6, goal);
          u.hp = u.maxHp;
          W.events.push({ k: 'spawn', t, x: b.x, y: b.y, team: b.team });
        }
      }
    }

    for (const u of W.units) {
      const s = UNITS[u.type];
      u.cd -= dt;
      u.retarget -= dt;
      if (u.tgt && (u.tgt.dead || u.retarget <= 0)) u.tgt = null;
      if (!u.tgt) {
        u.retarget = 0.3 + W.R() * 0.2;
        let best = null, bd = (s.range + 8) ** 2;
        near(u.x, u.y, s.range + 8, (v) => {
          if (v.team === u.team || v.dead) return;
          const d = (v.x - u.x) ** 2 + (v.y - u.y) ** 2;
          if (d < bd) { bd = d; best = v; }
        });
        u.tgt = best;
      }
      let dvx = 0, dvy = 0;
      const slow = t - u.slowT < 1.5 ? 0.6 : 1;
      const spd = s.speed * slow;
      if (u.tgt) {
        const ex = u.tgt.x - u.x, ey = u.tgt.y - u.y;
        const d = Math.hypot(ex, ey);
        const aim = Math.atan2(ey, ex);
        if (d <= s.range + UNITS[u.tgt.type].radius) {
          u.tur = aim;
          if (u.type !== 4) u.ang = aim;
          if (u.cd <= 0) { fire(W, u, u.tgt); u.cd = s.cd * (0.9 + W.R() * 0.2); }
        } else {
          dvx = (ex / d) * spd; dvy = (ey / d) * spd;
        }
      } else {
        const ex = u.goal[0] - u.x, ey = u.goal[1] - u.y;
        const d = Math.hypot(ex, ey);
        if (d > 1.5) { dvx = (ex / d) * spd; dvy = (ey / d) * spd; }
      }
      const k = 1 - Math.exp(-dt * 5);
      u.vx += (dvx - u.vx) * k;
      u.vy += (dvy - u.vy) * k;
    }

    // Separation, so blobs stay as distinct shapes.
    for (const u of W.units) {
      const ru = UNITS[u.type].radius;
      near(u.x, u.y, 2.4, (v) => {
        if (v.id <= u.id) return;
        const rr = ru + UNITS[v.type].radius + 0.32;
        const dx = v.x - u.x, dy = v.y - u.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < rr * rr && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          const push = (rr - d) * 0.5;
          const nx = dx / d, ny = dy / d;
          u.x -= nx * push; u.y -= ny * push;
          v.x += nx * push; v.y += ny * push;
        }
      });
    }

    for (const u of W.units) {
      u.x += u.vx * dt;
      u.y += u.vy * dt;
      const sp = Math.hypot(u.vx, u.vy);
      if (sp > 0.4 && !(u.tgt && u.type !== 4 && Math.hypot(u.tgt.x - u.x, u.tgt.y - u.y) <= UNITS[u.type].range + 1)) {
        u.ang = lerpAngle(u.ang, Math.atan2(u.vy, u.vx), 1 - Math.exp(-dt * 10));
      }
      if (u.type === 4 && !u.tgt) u.tur = lerpAngle(u.tur, u.ang, 1 - Math.exp(-dt * 4));
      if (W.step % 2 === 0) {
        u.hist.push(u.x, u.y);
        if (u.hist.length > 24) u.hist.splice(0, 2);
      }
    }

    // Projectiles.
    for (const p of W.projs) {
      if (p.k === 'shell') {
        const f = (t - p.t0) / p.dur;
        if (f >= 1) {
          p.done = true;
          W.events.push({ k: 'impact', t, x: p.x1, y: p.y1, team: p.team });
          near(p.x1, p.y1, 2, (v) => {
            if (v.team !== p.team && !v.dead && Math.hypot(v.x - p.x1, v.y - p.y1) < 1.8) damage(W, v, UNITS[4].dmg, p.team);
          });
        }
        continue;
      }
      const tg = p.tgt;
      if (!tg.dead) { p.tx = tg.x; p.ty = tg.y; }
      const ex = p.tx - p.x, ey = p.ty - p.y;
      const d = Math.hypot(ex, ey);
      const mv = p.speed * dt;
      p.dx = ex / (d || 1); p.dy = ey / (d || 1);
      if (d <= mv + 0.3) {
        p.done = true;
        if (!tg.dead) {
          damage(W, tg, p.dmg, p.team);
          if (p.k === 'slug') tg.slowT = t;
          W.events.push({ k: 'hit', t, x: p.tx, y: p.ty, team: p.team, big: p.k === 'slug' });
        }
      } else { p.x += p.dx * mv; p.y += p.dy * mv; }
    }
    W.projs = W.projs.filter((p) => !p.done);

    // Nukes.
    for (const n of W.nukes) {
      if (!n.done && t >= n.tD) {
        n.done = true;
        for (const v of W.units) {
          if (!v.dead && Math.hypot(v.x - n.x, v.y - n.y) < NUKE.radius) damage(W, v, NUKE.damage, n.team, true);
        }
      }
    }

    const alive = [];
    for (const u of W.units) if (!u.dead) alive.push(u);
    W.units = alive;
    // Keep events for scorch marks; drop old routine ones.
    W.events = W.events.filter((e) => t - e.t < (e.k === 'death' || e.k === 'impact' ? 14 : 2));
  }

  function lerpAngle(a, b, k) {
    let d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return a + d * k;
  }

  function damage(W, v, dmg, team, nuke) {
    v.hp -= dmg;
    v.hitT = W.t;
    if (v.hp <= 0 && !v.dead) {
      v.dead = true;
      W.kills[team]++;
      W.events.push({ k: 'death', t: W.t, x: v.x, y: v.y, team: v.team, type: v.type, by: team, bounty: UNITS[v.type].bounty, nuke: !!nuke, id: v.id, vx: v.vx, vy: v.vy });
    }
  }

  function fire(W, u, tg) {
    const t = W.t;
    u.fireT = t;
    const s = UNITS[u.type];
    const ca = Math.cos(u.tur), sa = Math.sin(u.tur);
    const muzzle = [0.75, 0.55, 0.7, 1.25, 1.7][u.type];
    const mx = u.x + ca * muzzle, my = u.y + sa * muzzle;
    W.events.push({ k: 'muzzle', t, x: mx, y: my, ang: u.tur, team: u.team, type: u.type });
    if (u.type === 0) {
      W.projs.push({ k: 'bolt', x: mx, y: my, tx: tg.x, ty: tg.y, tgt: tg, speed: 42, dmg: s.dmg, team: u.team, t0: t, dx: ca, dy: sa });
    } else if (u.type === 1) {
      for (const o of [-0.22, 0.22]) {
        W.projs.push({ k: 'twin', x: mx - sa * o, y: my + ca * o, tx: tg.x, ty: tg.y, tgt: tg, speed: 48, dmg: s.dmg / 2, team: u.team, t0: t, dx: ca, dy: sa });
      }
    } else if (u.type === 2) {
      W.projs.push({ k: 'slug', x: mx, y: my, tx: tg.x, ty: tg.y, tgt: tg, speed: 30, dmg: s.dmg, team: u.team, t0: t, dx: ca, dy: sa });
    } else if (u.type === 3) {
      W.events.push({ k: 'tracer', t, x: mx, y: my, x1: tg.x, y1: tg.y, team: u.team });
      damage(W, tg, s.dmg, u.team);
    } else {
      const lead = 0.6;
      W.projs.push({ k: 'shell', x0: mx, y0: my, x1: tg.x + tg.vx * lead + (W.R() - 0.5), y1: tg.y + tg.vy * lead + (W.R() - 0.5), t0: t, dur: 1.15, team: u.team });
    }
  }

  // ------------------------------------------------------------- scenarios
  // All camera numbers are in world units and CSS pixels per world unit.
  function scenario(name) {
    if (name === 'stress') {
      const teams = [0, 1, 2, 3];
      const goalFor = (team) => [C + [-6, -6, 6, 6][team], C + [6, -6, -6, 6][team]];
      const W = makeWorld({ seed: 11, teams, goalFor, reinforce: 0 });
      const starts = [[C - 30, C + 30], [C - 30, C - 30], [C + 30, C - 30], [C + 30, C + 30]];
      for (const team of teams) {
        addArmy(W, team, starts[team][0], starts[team][1], [C, C], [80, 44, 36, 28, 12], 17);
      }
      return W;
    }
    const teams = [0, 1, 2, 3];
    const goalFor = (team) => {
      if (team === 3) return [150, 150];
      return [C + [-3, -3, 4][team], C + [4, -3, -3][team]];
    };
    const W = makeWorld({ seed: 7, teams, goalFor, reinforce: 3.2 });
    // Three armies of about 67 converge on the watchtower. Yellow holds home.
    addArmy(W, 0, C - 24, C + 22, [C - 2, C + 2], [27, 14, 12, 10, 4], 9);
    addArmy(W, 1, C - 25, C - 21, [C - 2, C - 2], [27, 14, 12, 10, 4], 9);
    addArmy(W, 2, C + 25, C - 21, [C + 2, C - 2], [27, 14, 12, 10, 4], 9);
    addArmy(W, 3, 150, 148, [150, 150], [6, 3, 3, 2, 0], 5);
    // Blue (you) calls a nuke on the densest enemy group at 7.0 s.
    W.opts.nukeAt = 7.0;
    return W;
  }

  function maybeLaunchNuke(W) {
    if (!W.opts.nukeAt || W.nukes.length || W.t < W.opts.nukeAt) return;
    // densest point of enemy units (orange and pink), sampled on a coarse grid
    let best = null, bn = -1;
    for (let gx = 60; gx <= 140; gx += 2) for (let gy = 60; gy <= 140; gy += 2) {
      let n = 0, mine = 0;
      for (const u of W.units) {
        const d2 = (u.x - gx) ** 2 + (u.y - gy) ** 2;
        if (d2 < 100) { if (u.team === 0) mine++; else n++; }
      }
      const score = n - mine * 3;
      if (score > bn) { bn = score; best = [gx, gy]; }
    }
    W.nukes.push({ x: best[0], y: best[1], tL: W.t, tD: W.t + NUKE.warning, team: 0 });
  }

  function advance(W, seconds, dt) {
    dt = dt || 1 / 30;
    const n = Math.round(seconds / dt);
    for (let i = 0; i < n; i++) { maybeLaunchNuke(W); step(W, dt); }
  }

  window.ZCSim = { UNITS, RING_HALF, NUKE, C, scenario, advance, step, ringAt, teamCentroid };
})();
