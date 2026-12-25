// The scenes for film.cjs. Runs inside the game's page, before the game's own code.
// Everything is played by the real simulation and drawn by the real renderer: a scene only decides who stands where,
// gives the orders a player could give, and moves the camera within the zoom a player has.
(() => {
  // smoke and sparks use Math.random; the same numbers every time make the same film
  let seed = 1;
  Math.random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const TILE = 25;
  const [TROOPER, RAIDER, BRUTE, SNIPER, HOWITZER, BUILDER] = [0, 1, 2, 3, 4, 5];
  const [BUNKER, DEPOT, SENSOR, SHIELD, TURRET, GUNSITE] = [0, 1, 2, 3, 4, 5];
  /** Real seconds played with all effects before a filmed moment. */
  const WARM_UP = 8;
  const mid = (tile) => (tile + 0.5) * TILE;
  const lerp = (a, b, k) => a + (b - a) * k;
  const clamp = (v) => Math.max(0, Math.min(1, v));
  /** Starts and stops gently between two moments. */
  const ease = (t, from, to) => {
    const k = clamp((t - from) / (to - from));
    return k * k * k * (k * (k * 6 - 15) + 10);
  };
  /** A camera path through [seconds, x, y, zoom] points, zooming at an even pace for the eye. */
  const path = (points) => (t) => {
    let i = 0;
    while (i < points.length - 2 && t > points[i + 1][0]) i++;
    const [a, b] = [points[i], points[i + 1]];
    const k = ease(t, a[0], b[0]);
    return [lerp(a[1], b[1], k), lerp(a[2], b[2], k), a[3] * Math.pow(b[3] / a[3], k)];
  };

  /** What a scene can do with the running match. */
  const stage = (g) => {
    const w = g.world;
    const s = {
      g, w,
      build: (owner, type, x, y) => w.addStructure(owner, type, x, y, true),
      bunker: (owner, col, row) => w.addStructure(owner, BUNKER, mid(col), mid(row), true),
      /** `n` soldiers in rows, facing `f`. `kinds` repeats. Returns their ids. */
      army(owner, n, kinds, x, y, f, wide = Math.ceil(Math.sqrt(n * 1.6)), gap = 2) {
        const ids = [];
        for (let i = 0; i < n; i++) {
          const a = -Math.floor(i / wide) * gap * 1.1;
          const b = ((i % wide) - (wide - 1) / 2) * gap;
          // nobody stands in perfect rows
          const [ja, jb] = [(((i * 7919) % 17) / 17 - 0.5) * 0.9, (((i * 104729) % 13) / 13 - 0.5) * 0.9];
          const u = w.spawnUnit(owner, kinds[i % kinds.length], x + (a + ja) * Math.cos(f) - (b + jb) * Math.sin(f), y + (a + ja) * Math.sin(f) + (b + jb) * Math.cos(f));
          if (!u) continue;
          u.facing = f;
          ids.push(u.id);
        }
        return ids;
      },
      attack: (player, units, x, y) => w.issue({ t: 'move', player, units, x, y, attack: true }),
      walk: (player, units, x, y) => w.issue({ t: 'move', player, units, x, y, attack: false }),
      /** Everyone of this player who can fight. */
      soldiers: (player) => w.units.filter((u) => u.alive && u.owner === player && u.type !== BUILDER).map((u) => u.id),
      /** Lands inside a simulation step, as in a match, so the bodies are thrown. */
      nuke: (owner, x, y) => w.nukes.push({ owner, x, y, launchTick: w.tick, detonateTick: w.tick + 1 }),
      /** Plays this many seconds that are not filmed. */
      skip(seconds) {
        for (let i = 0; i < Math.round(seconds * 30); i++) advance(1000 / 30, false);
      },
      /** Replaces the match by one that eight computer players play, `seconds` of game time in. scout.ts finds good ones. */
      match(seed, seconds) {
        g.restart();
        const AI = g.ais[0].constructor;
        s.w = new g.world.constructor({ seed, humanPlayer: false, mode: 'teams', randomCorners: false });
        g.show(s.w);
        g.ais = s.w.players.map((p) => new AI(p.id, 'normal'));
        while (s.w.time < seconds - WARM_UP * 1.4) {
          for (const ai of g.ais) ai.update(s.w);
          s.w.step();
          s.w.events.length = 0;
        }
        s.skip(WARM_UP); // smoke, marks on the ground and moving parts belong to the picture too
      },
      /** Takes away what the match starts with, so that a scene shows only what it needs. */
      clear() {
        for (const u of w.units) u.alive = false;
        for (const b of w.structures) b.makesUnits = false;
      },
    };
    return s;
  };

  let clock = 1e6;
  let scene = null;
  let plan = null;
  let picture = null;

  /** One step of the game's clock. The world is only drawn when it will be filmed. */
  function advance(ms, drawn) {
    const g = window.game;
    const gl = g.view.gl;
    window.film.draw ??= gl.render.bind(gl);
    gl.render = drawn ? window.film.draw : () => {};
    g.frame((clock += ms));
  }

  window.film = {
    scenes: {},
    draw: null,

    open(name, scale, sharp) {
      const g = window.game;
      g.stop();
      g.audio = null;
      scene = this.scenes[name];
      const [W, H] = scene.size.map((v) => Math.round(v * scale));
      for (const id of ['hud', 'boot']) document.getElementById(id).style.display = 'none';
      // the camera works in the film's pixels; the game draws finer than that
      g.cam.w = scene.size[0];
      g.cam.h = scene.size[1];
      g.cam.clamp = () => {};
      g.view.resize(g.cam);
      g.view.gl.setPixelRatio(scale * sharp);
      g.view.gl.setSize(g.cam.w, g.cam.h, false);
      g.view.kit.pixelRatio = scale * sharp;
      const top = document.getElementById('game');
      top.width = scene.size[0] * scale * sharp;
      top.height = scene.size[1] * scale * sharp;
      g.view.overlay.dpr = scale * sharp;
      // loading takes a different time on every run, and these clocks were running meanwhile
      g.view.time = g.view.lastTime = g.view.kit.clock = 0;
      seed = 1;
      g.last = clock;
      g.ais = [];
      g.restart({ mode: scene.mode ?? 'teams', difficulty: 'normal' });
      g.ais = [];
      g.cam.w = scene.size[0];
      g.cam.h = scene.size[1];
      for (const p of g.world.players) p.supplyCap = 400;
      plan = scene.play(stage(g)) ?? {};
      picture = document.createElement('canvas');
      picture.width = W;
      picture.height = H;
      this.fps = scene.fps ?? 30;
      this.frame = 0;
      this.cues = Object.entries(plan.at ?? {}).map(([t, f]) => [Math.round(+t * this.fps), f]);
      return { frames: Math.round(scene.seconds * this.fps), fps: this.fps };
    },

    /** Plays on to frame `to` and returns it as a JPEG in base64. */
    play(from, to) {
      const g = window.game;
      for (let i = from; i <= to; i++) {
        for (const [at, f] of this.cues) if (at === i) f();
        plan.each?.(i / this.fps);
        const [x, y, zoom] = plan.camera(i / this.fps);
        Object.assign(g.cam, { x, y, zoom });
        advance(1000 / this.fps, i === to);
      }
      const c = picture.getContext('2d');
      c.imageSmoothingQuality = 'high';
      c.drawImage(document.getElementById('game-gl'), 0, 0, picture.width, picture.height);
      c.drawImage(document.getElementById('game'), 0, 0, picture.width, picture.height);
      return picture.toDataURL('image/jpeg', 1).split(',')[1];
    },
  };
  const S = window.film.scenes;

  /** Turns a tile a quarter clockwise around the board `k` times, the way starting corners are laid out. */
  const turn = (col, row, k) => {
    for (; k > 0; k--) [col, row] = [7 - row, col];
    return [col, row];
  };

  /** A camera that falls towards one point: it keeps its place on the screen, `off` pixels from the middle, while the zoom grows. */
  const fall = (x, y, off, from, to, start, end) => (t) => {
    const zoom = from * Math.pow(to / from, ease(t, start, end));
    return [x - off / zoom, y, zoom];
  };

  // The whole board, then down into the fight for the center. Amber and Copper hold it, everyone else wants it.
  S.hero = {
    size: [1920, 1080], seconds: 16,
    play(s) {
      s.match(10, 912);
      return { camera: fall(100, 100.5, 372, 5.55, 18.5, 0.8, 16.5) };
    },
  };

  // One match from seed 21, from the first soldier to the last bunker. Blue and Aqua win it.
  const MATCH = 21;
  const moment = (seconds, camera, length = 6.5) => ({
    size: [1280, 720], seconds: length,
    play(s) {
      s.match(MATCH, seconds);
      return { camera: path(camera) };
    },
  });
  S.start = moment(3.2, [[0, 40, 185.5, 33], [6.5, 43.5, 182, 30]]);
  S.clash = moment(63, [[0, 98, 121, 27], [6.5, 99, 120, 30]]);
  S.build = moment(485, [[0, 63, 137, 33], [6.5, 64, 138, 30]]);
  S.last = moment(1303.5, [[0, 45, 17, 19], [6.5, 43, 15, 23]]);

  /** Soldiers of one kind on a tile of their ring, seen up close. Nobody in these pictures can die. */
  const soldiers = (kind, col, row, act) => ({
    size: [640, 800], seconds: 7,
    play(s) {
      s.clear();
      const [x, y] = [mid(col), mid(row)];
      const put = (owner, type, list, facing) => list.map(([dx, dy]) => {
        const u = s.w.spawnUnit(owner, type, x + dx, y + dy);
        u.facing = facing;
        u.hp = 9e4;
        return u.id;
      });
      return act(s, x, y, put);
    },
  });
  const targets = [[0, -6], [1.5, -3], [0, 0], [1.5, 3], [0, 6]];

  S.trooper = soldiers(TROOPER, 0, 4, (s, x, y, put) => {
    put(0, TROOPER, [[0.6, -5], [1.8, -1.7], [0.4, 1.4], [1.6, 4.7], [-2.4, -3.2], [-1.9, 0], [-2.7, 3.2], [-2, 6.4]], 0).forEach((id) => (s.w.units[id].hold = true));
    put(2, BRUTE, targets.map(([dx, dy]) => [dx + 10.6, dy]), Math.PI).forEach((id) => (s.w.units[id].hold = true));
    s.skip(1.5);
    return { camera: (t) => [x + 0.6, y + 0.6, 56 + t * 0.3] };
  });

  S.raider = soldiers(RAIDER, 1, 4, (s, x, y, put) => {
    // along the second ring, where every tile is a Raider tile
    const [x0, y0] = [mid(1), mid(1)];
    const ids = [];
    for (const [row, dy] of [[0, -4.6], [1, -1.6], [2, 1.5], [3, 4.7]]) {
      const file = [];
      for (let i = 0; i < 4; i++) {
        const u = s.w.spawnUnit(0, RAIDER, x0 - 6 - i * 3.3 - [0, 2.1, 0.7, 1.7][row] + [0, 0.8, -0.5, 0.4][(i + row * 3) % 4], y0 + dy + [0.5, -0.4, 0, -0.7][(i * 3 + row) % 4]);
        u.facing = 0;
        file.push(u.id);
      }
      s.walk(0, file, x0 + 128, y0 + dy);
      ids.push(...file);
    }
    s.skip(1.2);
    const middle = () => ids.reduce((n, id) => n + s.w.units[id].x, 0) / ids.length;
    const before = middle();
    s.skip(1);
    const speed = middle() - before;
    const start = middle();
    return { camera: (t) => [start + speed * t + 0.4, y0 + 0.4, 50] };
  });

  S.brute = soldiers(BRUTE, 2, 4, (s, x, y, put) => {
    put(0, BRUTE, [[-0.4, -5], [0.8, -1.4], [-0.5, 2.2], [0.7, 5.8], [-3.9, -3.2], [-3.4, 0.5], [-4.1, 4.1]], 0).forEach((id) => (s.w.units[id].hold = true));
    put(2, BRUTE, targets.map(([dx, dy]) => [dx + 10.6, dy]), Math.PI).forEach((id) => (s.w.units[id].hold = true));
    s.skip(1.6);
    return { camera: (t) => [x + 0.6, y + 0.6, 56 + t * 0.3] };
  });

  S.sniper = soldiers(SNIPER, 3, 4, (s, x, y, put) => {
    put(0, SNIPER, [[-0.4, -5], [0.8, -1.6], [-0.6, 1.8], [0.6, 5.2], [-3.8, -3.2], [-3.4, 0.2], [-4, 3.6]], 0).forEach((id) => (s.w.units[id].hold = true));
    put(2, BRUTE, targets.map(([dx, dy]) => [dx + 11, dy]), Math.PI).forEach((id) => (s.w.units[id].hold = true));
    s.skip(1.6);
    return { camera: (t) => [x + 0.6, y + 0.6, 56 + t * 0.3] };
  });

  // Crimson and Rose are about to overrun a bunker, until the nuke lands.
  S.nuke = {
    size: [1920, 1080], seconds: 10,
    play(s) {
      s.clear();
      s.bunker(0, 2, 4);
      s.bunker(1, 2, 5);
      const mix = [TROOPER, BRUTE, TROOPER, RAIDER, TROOPER, BRUTE, SNIPER];
      s.attack(0, s.army(0, 22, mix, 77, 114, -0.3, 4), 84, 110);
      s.attack(1, s.army(1, 18, mix, 78, 126, -0.4, 4), 84, 118);
      const foes = [[2, 64, 118, 92], [3, 52, 124, 106]].map(([p, n, x, y]) => [p, s.army(p, n, mix, x, y, 2.75, 9, 1.9)]);
      for (const [p, ids] of foes) s.attack(p, ids, 80, 113);
      s.skip(1.2);
      const strike = () => {
        const alive = s.w.units.filter((u) => u.alive && s.w.players[u.owner].team === 1 && u.type !== BUILDER && u.x < 125);
        const at = (k) => alive.reduce((n, u) => n + u[k], 0) / alive.length;
        s.nuke(0, at('x') + 1.5, at('y') - 1);
      };
      return { at: { 3: strike }, camera: path([[0, 91, 105.5, 21], [3, 92, 104.5, 20], [7, 92.5, 103, 16], [10, 92.5, 103, 15.6]]) };
    },
  };

  /** One thing to buy, as a picture. It stands on a tile where it could stand in a match. */
  const goods = (col, row, zoom, act) => ({
    size: [560, 560], seconds: 3,
    play(s) {
      s.clear();
      const [x, y] = [mid(col), mid(row)];
      const [dx, dy] = act(s, x, y);
      s.skip(1);
      return { camera: () => [x + dx, y + dy, zoom] };
    },
  });
  /** Soldiers who stay where they are put. Nobody in these pictures can die. */
  const guard = (s, owner, kinds, spots, facing) => spots.map(([x, y], i) => {
    const u = s.w.spawnUnit(owner, kinds[i % kinds.length], x, y);
    u.facing = facing;
    u.hold = true;
    u.hp = 9e4;
    return u;
  });
  S.buyBunker = goods(3, 4, 42, (s, x, y) => {
    s.bunker(0, 3, 4).makesUnits = false;
    guard(s, 0, [SNIPER], [[x + 5.4, y + 3.4], [x + 3, y + 6.2], [x + 6, y - 0.6]], 0.5);
    return [1.2, 0.5];
  });
  S.buyElite = goods(2, 4, 42, (s, x, y) => {
    const b = s.bunker(0, 2, 4);
    b.elite = true;
    b.makesUnits = false;
    guard(s, 0, [BRUTE], [[x + 5.6, y + 3.2], [x + 2.6, y + 6.4], [x + 6.2, y - 1]], 0.5).forEach((u) => (u.elite = true));
    return [1.2, 0.5];
  });
  S.buyHowitzer = goods(1, 2, 60, (s, x, y) => {
    const gun = s.w.spawnUnit(0, HOWITZER, x, y);
    gun.siege = gun.siegeGoal = gun.pSiege = 1;
    gun.facing = gun.turret = 0.15;
    guard(s, 2, [BRUTE], [[x + 22, y - 2], [x + 23, y + 1], [x + 22, y + 4]], Math.PI);
    guard(s, 0, [TROOPER], [[x - 3, y + 3.6], [x + 1.4, y + 4.2]], 0.1);
    return [0.5, 0.9];
  });
  S.buyTurret = goods(1, 4, 52, (s, x, y) => {
    s.build(0, TURRET, x, y);
    guard(s, 2, [BRUTE, TROOPER], [[x + 11, y - 2], [x + 11, y + 1], [x + 12, y + 3]], Math.PI);
    return [1.1, 0];
  });
  S.buyShield = goods(2, 5, 38, (s, x, y) => {
    // soldiers beside it under fire from outside the picture
    s.build(0, SHIELD, x, y);
    guard(s, 0, [BRUTE, TROOPER, SNIPER], [[x + 6.4, y - 4.6], [x + 7.4, y - 0.6], [x + 5.6, y + 3.8]], 0);
    guard(s, 2, [TROOPER], [[x + 16, y - 6], [x + 15.5, y - 2], [x + 15.5, y + 1.5], [x + 15, y + 5]], Math.PI);
    return [2.7, -0.3];
  });
  S.buyDepot = goods(0, 4, 50, (s, x, y) => {
    s.build(0, DEPOT, x, y);
    guard(s, 0, [BUILDER], [[x + 4.7, y + 2.4]], 2.6);
    return [0.7, 0.1];
  });
})();
