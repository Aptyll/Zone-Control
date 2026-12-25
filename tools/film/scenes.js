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
  /** What stands around the arena in looks from low down, see docs/visuals/backgrounds.md. */
  const BACKGROUND = 'rig';
  /** How far behind what the camera looks at the floor begins to sink into the haze, and where it is gone. */
  const FADE = [130, 460];
  const mid = (tile) => (tile + 0.5) * TILE;
  const MID = 4 * TILE;
  const lerp = (a, b, k) => a + (b - a) * k;
  const clamp = (v) => Math.max(0, Math.min(1, v));
  /** Starts and stops gently between two moments. */
  const ease = (t, from, to) => {
    const k = clamp((t - from) / (to - from));
    return k * k * k * (k * (k * 6 - 15) + 10);
  };
  /** A player's camera, through [seconds, x, y, zoom] points, zooming at an even pace for the eye. */
  const path = (points) => (t) => {
    let i = 0;
    while (i < points.length - 2 && t > points[i + 1][0]) i++;
    const [a, b] = [points[i], points[i + 1]];
    const k = ease(t, a[0], b[0]);
    return [lerp(a[1], b[1], k), lerp(a[2], b[2], k), a[3] * Math.pow(b[3] / a[3], k)];
  };

  /**
   * A camera that is not bound to a player's view, on one smooth curve through [seconds, {...}] points. Each says which
   * spot it looks at (`x`, `y`, and `up` for the height), how many world units fit into the height of the picture there
   * (`tall`), how steeply it looks down (`pitch`), from where (`yaw`, where 0 is from the south, like a player), its
   * opening (`fov`), all in degrees, and how far the spot is to the `right` of and below (`low`) the middle of the
   * picture, as a share of its size. What a point leaves out stays as it was.
   */
  const KEYS = ['x', 'y', 'up', 'tall', 'pitch', 'yaw', 'fov', 'right', 'low'];
  const crane = (points, reach = 90) => {
    const full = { x: 0, y: 0, up: 1, tall: 10, pitch: 10, yaw: 0, fov: 30, right: 0, low: 0 };
    const rows = points.map(([t, p]) => [t, KEYS.map((k) => (k === 'tall' ? Math.log(Object.assign(full, p)[k]) : Object.assign(full, p)[k]))]);
    // the speed at each point is the average between its neighbors
    const speed = rows.map((_, i) => {
      const [[t0, a], [t1, b]] = [rows[Math.max(0, i - 1)], rows[Math.min(rows.length - 1, i + 1)]];
      return a.map((v, k) => (t1 > t0 ? (b[k] - v) / (t1 - t0) : 0));
    });
    return (t) => {
      let i = 0;
      while (i < rows.length - 2 && t > rows[i + 1][0]) i++;
      const [t0, a] = rows[i];
      const [t1, b] = rows[i + 1] ?? [t0 + 1, a];
      const d = t1 - t0;
      const u = clamp((t - t0) / d);
      const [h0, h1, h2, h3] = [(1 + 2 * u) * (1 - u) ** 2, u * (1 - u) ** 2, u * u * (3 - 2 * u), u * u * (u - 1)];
      const p = Object.fromEntries(KEYS.map((k, n) => [k, h0 * a[n] + h1 * d * speed[i][n] + h2 * b[n] + h3 * d * (speed[i + 1] ?? speed[i])[n]]));
      const tall = Math.exp(p.tall);
      const [pitch, yaw, half] = [p.pitch, p.yaw, p.fov / 2].map((v) => (v * Math.PI) / 180);
      const far = tall / 2 / Math.tan(half);
      return {
        at: [p.x, p.up, p.y],
        eye: [p.x + far * Math.cos(pitch) * Math.sin(yaw), p.up + far * Math.sin(pitch), p.y + far * Math.cos(pitch) * Math.cos(yaw)],
        fov: p.fov,
        shift: [p.right, p.low],
        // more of the board has to be there the more of it is in the picture
        reach: reach + tall * 0.6,
        fade: FADE.map((v) => far + v + tall * 2),
        detail: scene.size[1] / tall,
      };
    };
  };

  /**
   * Places on the board as the camera at `yaw` sees them: `at(across, near)` is so far to the right of x, y and so far to
   * the front of it. Whoever looks along `facing` looks at the camera. The lamp stands in the west, at about -100.
   */
  const turned = (x, y, yaw) => {
    const a = (yaw * Math.PI) / 180;
    return {
      yaw,
      facing: Math.PI / 2 - a,
      at: (across, near) => [x + across * Math.cos(a) + near * Math.sin(a), y - across * Math.sin(a) + near * Math.cos(a)],
    };
  };

  /** What a scene can do with the running match. */
  const stage = (g) => {
    const w = g.world;
    const s = {
      g, w,
      /** Where the camera is at each second: [x, y, zoom] for a player's view, or a look from anywhere from `crane`. Set it first. */
      camera: null,
      /** What happens at which second. */
      at: {},
      /**
       * The player's mouse, as [second, what, x, y] steps on the board: `move` only goes there, `press` and `drop` are the
       * two ends of a box, `click` and `send` are the left and the right button. Real mouse events, so the game answers
       * the way it does to a player.
       */
      hand: null,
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
        for (let i = 0; i < Math.round(seconds * 30); i++) {
          look(s.camera(0));
          advance(1000 / 30, false);
        }
      },
      /**
       * Replaces the match by one that eight computer players play, `seconds` of game time in. scout.ts finds good ones.
       * Blue gives no orders after `alone` seconds, because the player's mouse does.
       */
      match(seed, seconds, alone = Infinity) {
        g.restart();
        const AI = g.ais[0].constructor;
        s.w = new g.world.constructor({ seed, humanPlayer: false, mode: 'teams', randomCorners: false });
        g.show(s.w);
        g.ais = s.w.players.map((p) => new AI(p.id, 'normal'));
        while (s.w.time < seconds - WARM_UP * 1.4) {
          if (s.w.time >= alone) g.ais = g.ais.filter((ai) => ai.player);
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
  let set = null;
  let picture = null;

  /** Points the game's camera. */
  function look(at) {
    const { cam } = window.game;
    if (Array.isArray(at)) Object.assign(cam, { x: at[0], y: at[1], zoom: at[2], shot: null });
    else Object.assign(cam, { x: at.at[0], y: at.at[2], zoom: at.detail, shot: at });
  }

  /** One step of the game's clock. The world is only drawn when it will be filmed. */
  function advance(ms, drawn) {
    const g = window.game;
    const gl = g.view.gl;
    window.film.draw ??= gl.render.bind(gl);
    gl.render = drawn ? window.film.draw : () => {};
    g.frame((clock += ms));
  }

  // ---------- the player's mouse ----------

  /** How long the picture of the mouse stays beside the pointer around a press, and how large both are, in film pixels. */
  const HAND = { before: 0.3, after: 0.45, size: 1.85, mouse: [24, 35], away: [30, 22] };
  const BUTTON = { press: 0, drop: 0, click: 0, send: 2 };

  function moveHand(t, before) {
    const { cam } = window.game;
    const canvas = document.getElementById('game');
    const { hand } = set;
    let i = 0;
    while (i < hand.length - 2 && t > hand[i + 1][0]) i++;
    const [a, b] = [hand[i], hand[i + 1]];
    const k = ease(t, a[0], b[0]);
    const spot = { clientX: cam.sx(lerp(a[2], b[2], k)), clientY: cam.sy(lerp(a[3], b[3], k)) };
    const held = hand.some(([from, what], n) => what === 'press' && t >= from && before < hand.slice(n).find((h) => h[1] === 'drop')[0]);
    const fire = (type, button, buttons) => canvas.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button, buttons, ...spot }));
    fire('mousemove', 0, held ? 1 : 0);
    for (const [at, what] of hand) {
      if (at <= before || at > t || what === 'move') continue;
      const button = BUTTON[what];
      if (what !== 'drop') fire('mousedown', button, 1);
      if (what !== 'press') fire('mouseup', button, 0);
    }
    set.pointer = [spot.clientX, spot.clientY];
  }

  /** The pointer the browser would show, larger, and beside it a mouse whose button lights up when it is pressed. */
  async function drawHand(c, t, scale) {
    const [x, y] = set.pointer;
    c.save();
    c.scale(scale, scale);
    c.translate(x, y);
    const own = /url\("?(data:[^")]+)/.exec(document.getElementById('game').style.cursor)?.[1];
    if (own) {
      const image = Object.assign(new Image(), { src: own });
      await image.decode();
      const size = image.width * 1.5;
      c.drawImage(image, -size / 2, -size / 2, size, size);
    } else {
      c.save();
      c.scale(HAND.size, HAND.size);
      c.beginPath();
      [[0, 0], [0, 16.4], [3.9, 12.9], [6.6, 19], [9.4, 17.8], [6.8, 11.9], [12, 11.6]].forEach(([px, py], n) => (n ? c.lineTo(px, py) : c.moveTo(px, py)));
      c.closePath();
      Object.assign(c, { fillStyle: '#f2f5f8', strokeStyle: '#0b0e13', lineWidth: 1.6, lineJoin: 'round' });
      c.stroke();
      c.fill();
      c.restore();
    }
    let shown = 0;
    let lit = -1;
    set.hand.forEach(([at, what], n) => {
      if (what === 'move' || what === 'drop') return;
      const end = what === 'press' ? set.hand.slice(n).find((h) => h[1] === 'drop')[0] : at + 0.22;
      shown = Math.max(shown, Math.min(clamp((t - at + HAND.before) / 0.15), clamp((end + HAND.after - t) / 0.2)));
      if (t >= at && t < end) lit = BUTTON[what];
    });
    if (shown) {
      const [w, h] = HAND.mouse;
      c.globalAlpha = shown;
      c.translate(...HAND.away);
      const body = new Path2D();
      body.roundRect(0, 0, w, h, w / 2);
      c.fillStyle = 'rgba(13, 16, 20, 0.92)';
      c.fill(body);
      if (lit >= 0) {
        c.save();
        c.clip(body);
        c.fillStyle = '#38b6ff';
        c.fillRect(lit ? w / 2 : 0, 0, w / 2, h * 0.45);
        c.restore();
      }
      Object.assign(c, { strokeStyle: '#dde3ea', lineWidth: 2 });
      c.beginPath();
      c.moveTo(1, h * 0.45);
      c.lineTo(w - 1, h * 0.45);
      c.moveTo(w / 2, 1);
      c.lineTo(w / 2, h * 0.45);
      c.stroke();
      c.stroke(body);
    }
    c.restore();
  }

  /**
   * Two things are drawn for a look from above and get in the way from low down: spent casings are as long as an arm,
   * and the walls of a new building come down out of the sky. From there the casings stay away and the walls start low.
   * And a camera that rises out of a hall goes through its ceiling, which covers the picture for a moment. So the walls
   * and the ceiling are gone once the upper edge of the picture is well below the horizon.
   */
  function forLowLooks(g) {
    const { around, life, weapons: { casings } } = g.view;
    const { update } = around;
    around.update = (shot, ...rest) => {
      update.call(around, shot, ...rest);
      if (!shot) return;
      const down = shot.eye.map((v, i) => v - shot.at[i]);
      const top = (Math.asin(down[1] / Math.hypot(...down)) * 180) / Math.PI - shot.fov / 2;
      if (top > 8) around.now.kit.room.visible = false;
    };
    const { eject } = casings;
    casings.eject = (...a) => g.cam.shot || eject.apply(casings, a);
    const { assemble, put } = life;
    let building = false;
    life.assemble = (...a) => {
      building = true;
      assemble.apply(life, a);
      building = false;
    };
    life.put = (plan, slot, x, y, k, shift, ...rest) => {
      if (building && g.cam.shot) shift.y *= 0.2;
      put.call(life, plan, slot, x, y, k, shift, ...rest);
    };
  }

  // ---------- what film.cjs calls ----------

  window.film = {
    scenes: {},
    draw: null,

    async open(name, scale, sharp) {
      const g = window.game;
      g.stop();
      g.audio = null;
      scene = this.find(name);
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
      // looks from low down need sharper shadows
      g.view.light.setShadows(4096);
      g.view.models.triangleBudget *= 6;
      forLowLooks(g);
      g.view.background(scene.place ?? BACKGROUND);
      g.view.background = () => {}; // a new match would bring back the player's own
      await g.view.around.prepare();
      Object.defineProperty(g, 'scenic', { configurable: true, get: () => !!g.cam.shot });
      // loading takes a different time on every run, and these clocks were running meanwhile
      g.view.time = g.view.lastTime = g.view.kit.clock = 0;
      seed = 1;
      g.last = clock;
      g.ais = [];
      g.restart({ mode: scene.mode ?? 'teams', difficulty: 'normal' });
      g.intro?.stop();
      g.ais = [];
      g.cam.w = scene.size[0];
      g.cam.h = scene.size[1];
      for (const p of g.world.players) p.supplyCap = 400;
      set = stage(g);
      scene.play(set);
      picture = document.createElement('canvas');
      picture.width = W;
      picture.height = H;
      this.scale = scale;
      this.fps = scene.fps ?? 30;
      this.cues = Object.entries(set.at).map(([t, f]) => [Math.round(+t * this.fps), f]);
      return { frames: Math.round(scene.seconds * this.fps), fps: this.fps };
    },

    /** Plays on to frame `to` and returns it as a JPEG in base64. */
    async play(from, to) {
      for (let i = from; i <= to; i++) {
        for (const [at, f] of this.cues) if (at === i) f();
        look(set.camera(i / this.fps));
        if (set.hand) moveHand(i / this.fps, i ? (i - 1) / this.fps : -1);
        advance(1000 / this.fps, i === to);
      }
      const c = picture.getContext('2d');
      c.imageSmoothingQuality = 'high';
      c.drawImage(document.getElementById('game-gl'), 0, 0, picture.width, picture.height);
      c.drawImage(document.getElementById('game'), 0, 0, picture.width, picture.height);
      if (set.hand) await drawHand(c, to / this.fps, this.scale);
      return picture.toDataURL('image/jpeg', 1).split(',')[1];
    },
  };
  const S = window.film.scenes;

  // ---------- the opening ----------

  // Blue and Aqua meet Crimson and Rose in the center, Blue's nuke lands, and the camera rises from the shoulders of the
  // soldiers until it sees the whole board. A moment of one match between computer players, without a cut. It ends before
  // the enemy's own nuke comes back.
  S.hero = {
    size: [1920, 1080], seconds: 12.7,
    play(s) {
      s.camera = crane([
        [0, { x: 84, y: 126, up: 1.5, tall: 12, pitch: 7, yaw: -14, fov: 24, right: 0.16 }],
        [2.2, { x: 85, y: 119, tall: 13.5, pitch: 7.5, yaw: -13 }],
        [4.4, { x: 85, y: 114, tall: 17, pitch: 9, yaw: -12 }],
        [6.6, { x: 87, y: 112, tall: 22, pitch: 11.5, fov: 26 }],
        [8, { x: 89, y: 110, up: 1, tall: 34, pitch: 18, yaw: -13, fov: 27 }],
        [10.6, { x: 96, y: 105, up: 0, tall: 86, pitch: 32, yaw: -15, fov: 26 }],
        [14, { x: 100, y: 103, tall: 130, pitch: 37, yaw: -17, fov: 24 }],
      ]);
      s.match(21, 648.0);
    },
  };

  // ---------- how a match goes, from where a player sees it ----------

  /** A moment of a match between computer players. `more` adds the player's mouse, for Blue, who gives no orders after `alone` seconds. */
  const moment = (from, seconds, camera, length = 6.5, more = () => {}, alone = Infinity) => ({
    size: [1280, 720], seconds: length,
    play(s) {
      s.camera = path(camera);
      s.match(from, seconds, alone);
      more(s);
    },
  });
  // all but the last from one match
  S.start = moment(11, 13, [[0, 41, 184.5, 32], [6.5, 43.5, 181.5, 30]], 6.5, () => {}, 0);
  S.send = moment(11, 30, [[0, 44, 180, 30], [2.6, 44, 180, 30], [6.5, 54, 168, 27]], 6.5, (s) => {
    s.hand = [[0, 'move', 60, 190], [0.9, 'press', 30, 172], [2.1, 'drop', 55, 191.5], [3.2, 'send', 60, 168], [4.6, 'move', 62, 170], [6.5, 'move', 64, 169]];
  }, 0);
  S.clash = moment(11, 209, [[0, 77, 113.5, 28], [6.5, 77, 112, 31]]);
  S.place = moment(11, 344, [[0, 63, 139, 25], [4, 63, 139, 26]], 4, (s) => {
    s.w.players[0].minerals = 1200;
    s.at[0.5] = () => {
      s.g.selectBuilders();
      s.g.input.setMode({ kind: 'build', struct: BUNKER });
    };
    s.hand = [[0, 'move', 70, 145], [1.5, 'click', 62.5, 137.5], [2.6, 'move', 70, 146], [4, 'move', 72, 148]];
  }, 318);
  S.made = moment(11, 433.2, [[0, 63, 139, 26], [4, 63, 139, 28]], 4);
  S.last = moment(20, 1247.4, [[0, 63, 92, 25], [6.5, 63, 91, 28]]);

  // ---------- the four soldiers, from close by ----------

  /** Somebody who stays where they are put, and cannot die. */
  const post = (s, owner, kind, x, y, facing) => {
    const u = s.w.spawnUnit(owner, kind, x, y);
    Object.assign(u, { facing, hold: true, hp: 9e4 });
    return u;
  };
  /** A camera that swings this many degrees to each side and is back where it began after so many frames, so the film can start over there (see encode.sh). */
  const sway = (frames, degrees, from, reach) => (t) => crane([[0, { ...from, yaw: from.yaw - degrees * Math.cos((60 * Math.PI * t) / frames) }]], reach)(0);
  /** One soldier up close with more of them behind, on the tile that makes them, shooting past the camera. A loop is a whole number of shots. */
  const portrait = (kind, col, row, near, squad, loop) => ({
    size: [640, 800], seconds: 7.5,
    play(s) {
      const { at, facing } = turned(mid(col), mid(row), near.yaw);
      const [x, y] = at(0, 0);
      s.camera = sway(loop, 5, { x, y, fov: 26, ...near }, 40);
      s.clear();
      for (const spot of [[0, 0], ...squad]) post(s, 0, kind, ...at(...spot), facing + 0.115);
      for (const spot of [[-1, 9.5], [1.8, 9.5], [-3.7, 8.8]]) post(s, 2, BUILDER, ...at(...spot), facing + Math.PI); // who never shoot back
      s.skip(1.5);
    },
  });
  const behind = [[-0.7, -3.8], [2.4, -4.1], [-4.4, -3.5], [-1.4, -7.6]];
  S.trooper = portrait(TROOPER, 0, 4, { up: 0.95, tall: 2.9, pitch: 5, yaw: -58 }, behind, 182);
  S.brute = portrait(BRUTE, 2, 4, { up: 1.25, tall: 3.7, pitch: 3, yaw: -40 }, [[-0.8, -4.5], [2.8, -4.8], [-5.4, -4.2], [-1.8, -8.9]], 193);
  S.sniper = portrait(SNIPER, 3, 4, { up: 0.95, tall: 2.9, pitch: 5, yaw: -78, right: 0.08 }, behind, 193);

  /** Raiders racing down the second ring, where every tile makes them, with the lamp in front of them. */
  S.raider = {
    size: [640, 800], seconds: 6.5,
    play(s) {
      const [x0, y0] = [mid(1), mid(1)];
      s.camera = () => [x0, y0, 30];
      s.clear();
      const ids = [];
      for (const [side, back] of [[0, 0], [1.9, 3.2], [-2.2, 2.4], [-0.6, 6], [2.8, 6.6], [-2.6, 8.6]]) {
        const u = s.w.spawnUnit(0, RAIDER, x0 + side, y0 - 6 - back);
        u.facing = Math.PI / 2;
        s.walk(0, [u.id], x0 + side, y0 + 128 - back);
        ids.push(u.id);
      }
      s.skip(1.2);
      const first = s.w.units[ids[0]];
      const before = first.y;
      s.skip(1);
      const [start, speed] = [first.y, first.y - before];
      const beside = sway(182, 4, { x: x0, y: 0, up: 1, tall: 3, pitch: 5, yaw: -34, fov: 26 }, 40);
      s.camera = (t) => {
        const c = beside(t);
        const y = start + speed * t;
        return { ...c, at: [c.at[0], c.at[1], c.at[2] + y], eye: [c.eye[0], c.eye[1], c.eye[2] + y] };
      };
    },
  };

  // ---------- the nuke ----------

  // Crimson and Rose are about to overrun Blue, until the nuke lands.
  S.nuke = {
    size: [1920, 1080], seconds: 10,
    play(s) {
      s.camera = crane([
        [0, { x: 98, y: 106, up: 1, tall: 19, pitch: 13, yaw: -36, fov: 34, right: 0.1 }],
        [3, { x: 100, y: 105, up: 2, tall: 22, pitch: 13, yaw: -34 }],
        [4.2, { x: 101, y: 104, up: 4, tall: 29, pitch: 16, yaw: -32 }],
        [10, { x: 102, y: 104, up: 1, tall: 37, pitch: 25, yaw: -26 }],
      ]);
      s.clear();
      const mix = [TROOPER, BRUTE, TROOPER, RAIDER, TROOPER, BRUTE, SNIPER];
      s.attack(0, s.army(0, 28, mix, 73, 112, -0.3, 7), 79, 110);
      s.attack(1, s.army(1, 20, mix, 76, 126, -0.4, 6), 82, 121);
      for (const [p, n, x, y] of [[2, 64, 118, 92], [3, 52, 124, 106]]) s.attack(p, s.army(p, n, mix, x, y, 2.75, 9, 1.9), 80, 113);
      s.skip(1.2);
      s.at[3] = () => {
        const alive = s.w.units.filter((u) => u.alive && s.w.players[u.owner].team === 1 && u.type !== BUILDER && u.x < 125);
        const at = (k) => alive.reduce((n, u) => n + u[k], 0) / alive.length;
        s.nuke(0, at('x') + 1.5, at('y') - 1);
      };
    },
  };

  // ---------- the end of the page ----------

  // A whole army on the center tiles, waiting for an order.
  S.army = {
    size: [1920, 1080], seconds: 11,
    play(s) {
      const { at, facing, yaw } = turned(MID, MID, -45);
      const [x, y] = at(0, 13);
      s.camera = sway(300, 6, { x, y, up: 3.7, tall: 10, pitch: 4, yaw, fov: 32, low: 0.01 }, 70);
      s.clear();
      const line = (kinds, n, near, gap) => {
        for (let i = 0; i < n; i++) post(s, 0, kinds[i % kinds.length], ...at((i - (n - 1) / 2) * gap + (((i * 7919) % 17) / 17 - 0.5) * 0.4, near + (((i * 104729) % 13) / 13 - 0.5) * 0.5), facing);
      };
      line([TROOPER, SNIPER], 11, 14.4, 1.95);
      line([BRUTE], 9, 11.6, 2.7);
      line([TROOPER, RAIDER], 14, 8.6, 2.1);
      line([BRUTE], 13, 5.4, 2.8);
      line([TROOPER, SNIPER], 18, 2, 2.2);
      line([BRUTE], 16, -1.6, 2.9);
      s.skip(2);
    },
  };

  // ---------- skins ----------

  /** What each of the four wears, where that is not the same for all of them. */
  const SETS = { knight: { trooper: 'knight', raider: 'hussar', brute: 'bastion', sniper: 'lancer' } };
  /** The same four soldiers at the same moment, in one skin and in one place (src/render/three/backgrounds/style.ts). */
  const four = (skin, place) => ({
    size: [1920, 1080], seconds: 1, place, skins: SETS[skin] ?? { trooper: skin, raider: skin, brute: skin, sniper: skin },
    play(s) {
      // more from the side than the portraits, or the shield would mirror the lamp
      const { at, facing, yaw } = turned(mid(4), mid(4), -30);
      const [x, y] = at(0.05, 0);
      s.camera = crane([[0, { x, y, up: 1.3, tall: 5.2, pitch: 5, yaw, fov: 24 }]], 40);
      s.clear();
      s.g.view.wear(0, this.skins);
      post(s, 0, SNIPER, ...at(-2.55, -0.1), facing - 0.35);
      post(s, 0, BRUTE, ...at(-0.75, 0.1), facing + 0.12);
      post(s, 0, TROOPER, ...at(1.05, 0.45), facing - 0.15);
      post(s, 0, RAIDER, ...at(2.7, -0.1), facing + 0.4);
      s.skip(1.5);
    },
  });
  /** A scene by its name. Every skin has one in every place, such as skin-frost-aurora. */
  window.film.find = (name) => S[name] ?? four(...name.split('-').slice(1));

  // ---------- what kills buy ----------

  /** One thing to buy, as a picture, on a tile where it could stand in a match. */
  const goods = (col, row, near, act) => ({
    size: [720, 560], seconds: 3,
    play(s) {
      const { across = 0, near: closer = 0, ...from } = near;
      const view = turned(mid(col), mid(row), -28);
      const [x, y] = view.at(across, closer);
      s.camera = crane([[0, { x, y, up: 1.4, pitch: 24, yaw: view.yaw, fov: 24, ...from }]], 50);
      s.clear();
      act(s, view, ...view.at(0, 0));
      s.skip(1);
    },
  });
  /** Soldiers who stay where they are put. */
  const guard = (s, owner, kinds, spots, facing) => spots.map(([x, y], i) => post(s, owner, kinds[i % kinds.length], x, y, facing));
  S.buyBunker = goods(3, 4, { tall: 13.5, across: 0.4, near: 1.35 }, (s, { at, facing }) => {
    s.bunker(0, 3, 4).makesUnits = false;
    guard(s, 0, [SNIPER], [at(3.2, 5.5), at(-0.3, 6.9), at(5.6, 2.3)], facing - 0.18);
  });
  S.buyElite = goods(2, 4, { tall: 13.5, across: 0.4, near: 1.35 }, (s, { at, facing }) => {
    Object.assign(s.bunker(0, 2, 4), { elite: true, makesUnits: false });
    guard(s, 0, [BRUTE], [at(3.4, 5.5), at(-0.7, 6.9), at(5.9, 2)], facing - 0.18).forEach((u) => (u.elite = true));
  });
  S.buyHowitzer = goods(1, 2, { tall: 9, across: 0.35, near: 0.6 }, (s, { at, facing }, x, y) => {
    const gun = s.w.spawnUnit(0, HOWITZER, x, y);
    gun.siege = gun.siegeGoal = gun.pSiege = 1;
    gun.facing = gun.turret = facing - 0.73;
    guard(s, 2, [BRUTE], [at(16.6, 15.6), at(14.3, 17.8), at(13.8, 20.9)], facing + Math.PI);
    guard(s, 0, [TROOPER], [at(-3.3, 2.8), at(-0.4, 5)], facing - 0.48);
  });
  S.buyDepot = goods(0, 4, { tall: 8 }, (s, { at, facing }, x, y) => {
    s.build(0, DEPOT, x, y);
    guard(s, 0, [BUILDER], [at(1.6, 4.7)], facing + 2.8);
  });
  S.buyTurret = goods(1, 4, { tall: 7, up: 1 }, (s, { at, facing }, x, y) => {
    s.build(0, TURRET, x, y);
    guard(s, 2, [BRUTE, TROOPER], [at(5.6, 8.6), at(3.3, 10.8), at(6.9, 10.5)], facing + Math.PI);
  });
  S.buyShield = goods(2, 5, { tall: 12, across: 1.8, near: 0.9 }, (s, { at, facing }, x, y) => {
    // soldiers beside it under fire from outside the picture
    s.build(0, SHIELD, x, y);
    guard(s, 0, [BRUTE, TROOPER, SNIPER], [at(6.9, 0.7), at(4.9, 4.4), at(0.8, 6.1)], facing - 0.58);
    guard(s, 2, [TROOPER], [at(13.2, 9.3), at(11.3, 11.7), at(7.9, 13.8), at(4.1, 15.8)], facing + Math.PI);
  });
})();
