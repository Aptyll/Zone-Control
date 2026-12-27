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
  /** Frames that a scene with the whole screen plays before its first one, for the console to open and come to rest. */
  const LEAD = 20;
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
   * picture, as a share of its size. What a point leaves out stays as it was. It moves on through every point, unless
   * that one says `rest`.
   */
  const KEYS = ['x', 'y', 'up', 'tall', 'pitch', 'yaw', 'fov', 'right', 'low'];
  const crane = (points, reach = 90) => {
    const full = { x: 0, y: 0, up: 1, tall: 10, pitch: 10, yaw: 0, fov: 30, right: 0, low: 0 };
    const rows = points.map(([t, p]) => [t, KEYS.map((k) => (k === 'tall' ? Math.log(Object.assign(full, p)[k]) : Object.assign(full, p)[k]))]);
    // the speed at each point is the average between its neighbors
    const speed = rows.map((_, i) => {
      const [[t0, a], [t1, b]] = [rows[Math.max(0, i - 1)], rows[Math.min(rows.length - 1, i + 1)]];
      return a.map((v, k) => (t1 > t0 && !points[i][1].rest ? (b[k] - v) / (t1 - t0) : 0));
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
    const s = {
      g, w: g.world,
      /**
       * Where the camera is at each second: [x, y, zoom] for a player's view, or a look from anywhere from `crane`. Set it
       * first. A look with `then`, another camera, and its `share` of the picture turns into that one.
       */
      camera: null,
      /** What happens at which second. */
      at: {},
      /**
       * The player's mouse, as [second, what, x, y] steps on the board, or [second, what, selector] for something of the
       * console: `move` only goes there, `press` and `drop` are the two ends of a box, `click` and `send` are the left and
       * the right button. A number behind x and y lets the way there lean to the right, around something that should not
       * light up. The game gets the same events as from a player, so it answers the same way.
       */
      hand: null,
      /** Something of the console that gets a frame around it for a while, as [from, to, selector]. */
      mark: null,
      build: (owner, type, x, y) => s.w.addStructure(owner, type, x, y, true),
      bunker: (owner, col, row) => s.w.addStructure(owner, BUNKER, mid(col), mid(row), true),
      /** `n` soldiers in rows, facing `f`. `kinds` repeats. Returns their ids. */
      army(owner, n, kinds, x, y, f, wide = Math.ceil(Math.sqrt(n * 1.6)), gap = 2) {
        const ids = [];
        for (let i = 0; i < n; i++) {
          const a = -Math.floor(i / wide) * gap * 1.1;
          const b = ((i % wide) - (wide - 1) / 2) * gap;
          // nobody stands in perfect rows
          const [ja, jb] = [(((i * 7919) % 17) / 17 - 0.5) * 0.9, (((i * 104729) % 13) / 13 - 0.5) * 0.9];
          const u = s.w.spawnUnit(owner, kinds[i % kinds.length], x + (a + ja) * Math.cos(f) - (b + jb) * Math.sin(f), y + (a + ja) * Math.sin(f) + (b + jb) * Math.cos(f));
          if (!u) continue;
          u.facing = f;
          ids.push(u.id);
        }
        return ids;
      },
      attack: (player, units, x, y) => s.w.issue({ t: 'move', player, units, x, y, attack: true }),
      walk: (player, units, x, y) => s.w.issue({ t: 'move', player, units, x, y, attack: false }),
      /** Everyone of this player who can fight. */
      soldiers: (player) => s.w.units.filter((u) => u.alive && u.owner === player && u.type !== BUILDER).map((u) => u.id),
      /** Lands inside a simulation step, as in a match, so the bodies are thrown. */
      nuke: (owner, x, y) => s.w.nukes.push({ owner, x, y, launchTick: s.w.tick, detonateTick: s.w.tick + 1 }),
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
        const unseen = WARM_UP + (scene.screen ? LEAD / 30 : 0);
        while (s.w.time < seconds - unseen * 1.4) {
          if (s.w.time >= alone) g.ais = g.ais.filter((ai) => ai.player);
          for (const ai of g.ais) ai.update(s.w);
          s.w.step();
          s.w.events.length = 0;
        }
        if (alone < seconds) g.ais = g.ais.filter((ai) => ai.player);
        s.skip(WARM_UP); // smoke, marks on the ground and moving parts belong to the picture too
      },
      /** Takes away what the match starts with, so that a scene shows only what it needs. */
      clear() {
        for (const u of s.w.units) u.alive = false;
        for (const b of s.w.structures) b.makesUnits = false;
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
    if (!at) return; // the game has its own view of the end of a match
    const { cam } = window.game;
    if (Array.isArray(at)) Object.assign(cam, { x: at[0], y: at[1], zoom: at[2], shot: null });
    else Object.assign(cam, { x: at.at[0], y: at.at[2], zoom: at.detail, shot: at });
  }

  // ---------- the page around the board ----------

  const timers = new Map();
  const moving = new WeakSet();

  /** From now on everything on the page follows the film's clock: timers, and what asks for the time. */
  function holdTime() {
    const stop = window.clearTimeout.bind(window);
    let last = 1e7;
    window.setTimeout = (run, ms = 0, ...args) => {
      timers.set(++last, { at: clock + ms, run: () => run(...args) });
      return last;
    };
    window.clearTimeout = (id) => timers.delete(id) || stop(id);
    const start = Date.now() - clock;
    Date.now = () => Math.round(start + clock);
    performance.now = () => clock;
    Object.defineProperty(Event.prototype, 'timeStamp', { get: () => clock });
    document.hasFocus = () => true;
  }

  /** Moves everything that glides or fades on by this much. What has only just started waits at its beginning. */
  function glide(ms) {
    for (const a of document.getAnimations()) {
      if (!moving.has(a)) {
        moving.add(a);
        a.pause();
        a.currentTime = 0;
        continue;
      }
      const t = a.currentTime + ms;
      if (t >= a.effect.getComputedTiming().endTime) a.finish();
      else a.currentTime = t;
    }
  }

  /** One step of the game's clock. The world is only drawn when it will be filmed. */
  function advance(ms, drawn) {
    const g = window.game;
    const gl = g.view.gl;
    window.film.draw ??= gl.render.bind(gl);
    // the light of a place is drawn once, too, and that may be in a frame that nobody sees
    gl.render = (world, camera) => { if (drawn || world !== g.view.scene) window.film.draw(world, camera); };
    clock += ms;
    if (!scene.screen) return g.frame(clock);
    // in the order of a browser: what moves by itself, then the game, which may look where things are
    glide(ms);
    for (const [id, { at, run }] of [...timers].sort((a, b) => a[1].at - b[1].at)) if (at <= clock && timers.delete(id)) run();
    g.frame(clock);
    glide(0);
  }

  /** Puts what the game has drawn into the picture, over what is there if it gets only a share. */
  function paint(share) {
    const c = picture.getContext('2d');
    c.imageSmoothingQuality = 'high';
    c.globalAlpha = share;
    for (const id of ['game-gl', 'game']) c.drawImage(document.getElementById(id), 0, 0, picture.width, picture.height);
    c.globalAlpha = 1;
  }

  // ---------- the player's mouse ----------

  /** How long the picture of the mouse stays beside the pointer around a press, how much larger than in the game the pointer is, and the size of the mouse, in film pixels. */
  const HAND = { before: 0.3, after: 0.45, size: 1.6, mouse: [24, 35], away: [36, 26] };
  const BUTTON = { press: 0, drop: 0, click: 0, send: 2 };

  /** Where a step of the hand is in the window: a place on the board, or the middle of something of the console. */
  function placeOf([, , x, y]) {
    const { cam } = window.game;
    if (typeof x === 'function') [x, y] = x();
    if (typeof x === 'number') return [cam.sx(x), cam.sy(y)];
    const r = document.querySelector(x)?.getBoundingClientRect();
    return r?.width ? [r.x + r.width / 2, r.y + r.height / 2] : null;
  }

  /** Where the mouse is at second `t`, and the buttons that went down or up since `before`, as ['down' or 'up', button]. */
  function handAt(t, before) {
    const { hand } = set;
    let i = 0;
    while (i < hand.length - 2 && t > hand[i + 1][0]) i++;
    const [a, b] = [hand[i], hand[i + 1]];
    const k = ease(t, a[0], b[0]);
    const from = placeOf(a) ?? set.pointer;
    const to = placeOf(b) ?? from;
    // a hand moves in arcs, and some lean on purpose
    const lean = (2 * k * (1 - k) * (b[4] ?? 0)) / (Math.hypot(to[0] - from[0], to[1] - from[1]) || 1);
    set.pointer = [lerp(from[0], to[0], k) - (to[1] - from[1]) * lean, lerp(from[1], to[1], k) + (to[0] - from[0]) * lean];
    const presses = [];
    for (const [at, what] of hand) {
      if (at <= before || at > t || what === 'move') continue;
      if (what !== 'drop') presses.push(['down', BUTTON[what]]);
      if (what !== 'press') presses.push(['up', BUTTON[what]]);
    }
    return { at: set.pointer, presses, held: hand.some(([from, what], n) => what === 'press' && t >= from && before < hand.slice(n).find((h) => h[1] === 'drop')[0]) };
  }

  /** The same as mouse events for the board, where the page itself is not in the picture. */
  function moveHand(t, before) {
    const { at: [clientX, clientY], presses, held } = handAt(t, before);
    const fire = (type, button, buttons) => document.getElementById('game').dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button, buttons, clientX, clientY }));
    fire('mousemove', 0, held ? 1 : 0);
    for (const [way, button] of presses) fire(`mouse${way}`, button, way === 'down' ? 1 : 0);
  }

  /** The game draws its pointers as fine as the screen. Here they are shown larger, so they have to be finer. */
  function finePointers({ input }) {
    const real = window.devicePixelRatio;
    let dots = real;
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: () => dots });
    const show = input.showCursor;
    input.showCursor = () => {
      dots = 4;
      show.call(input);
      dots = real;
    };
  }

  const signs = new Map();
  /** The pointer the game shows, larger, and beside it a mouse whose button lights up when it is pressed. */
  async function drawHand(c, t, scale) {
    const [x, y] = set.pointer;
    const over = (scene.screen && document.elementFromPoint(x, y)) || document.getElementById('game');
    const [, src, left, top] = /url\("([^"]+)"\).*? ([\d.]+) ([\d.]+), [\w-]+$/.exec(getComputedStyle(over).cursor);
    if (!signs.has(src)) {
      const image = Object.assign(new Image(), { src });
      await image.decode();
      signs.set(src, image);
    }
    c.save();
    c.scale(scale, scale);
    c.translate(x, y);
    c.imageSmoothingQuality = 'high';
    c.drawImage(signs.get(src), -left * HAND.size, -top * HAND.size, 32 * HAND.size, 32 * HAND.size);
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
      const [right, down] = HAND.away;
      c.translate(right, y + down + h < scene.size[1] ? down : -h); // above the pointer where there is no room below it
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

  /** A frame around something of the console, in the lines of the drawn mouse. It closes in on it at first. */
  function drawMark(c, t, scale) {
    const [from, to, on] = set.mark;
    const shown = Math.min(clamp((t - from) / 0.25), clamp((to - t) / 0.35));
    if (!shown) return;
    const { x, y, width, height } = document.querySelector(on).getBoundingClientRect();
    const room = 7 + 16 * (1 - ease(t, from, from + 0.5));
    c.save();
    c.scale(scale, scale);
    c.globalAlpha = shown;
    Object.assign(c, { strokeStyle: '#dde3ea', lineWidth: 2 });
    c.beginPath();
    c.roundRect(x - room, y - room, width + 2 * room, height + 2 * room, 6);
    c.stroke();
    c.restore();
  }

  /**
   * Two things are drawn for a look from above and get in the way from low down: spent casings are as long as an arm,
   * and the walls of a new building come down out of the sky. From there the casings stay away and the walls start low.
   * And a camera that rises out of a hall goes through its ceiling, which covers the picture for a moment. So the walls
   * and the ceiling are gone once the upper edge of the picture is well below the horizon, and from there on the light of
   * the hall turns into the light of a match. A picture that fades into the one of another camera uses both in every
   * frame, and neither the hall nor its light may turn with them.
   */
  function forLowLooks(g) {
    const { around, life, weapons: { casings } } = g.view;
    const { face, update } = around;
    let first = null;
    around.face = (shot) => face.call(around, (first ??= shot));
    around.update = (shot, ...rest) => {
      update.call(around, shot, ...rest);
      if (!shot) return;
      const down = shot.eye.map((v, i) => v - shot.at[i]);
      const top = (Math.asin(down[1] / Math.hypot(...down)) * 180) / Math.PI - shot.fov / 2;
      if (top > 8) around.now.kit.room.visible = false;
      around.sun.color.lerp(around.home.lamp, clamp((top - 8) / 40));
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
      scale *= scene.scale ?? 1;
      const [W, H] = scene.size.map((v) => Math.round(v * scale));
      for (const id of scene.screen ? ['boot'] : ['hud', 'boot']) document.getElementById(id).style.display = 'none';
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
      finePointers(g);
      g.noFog = !scene.screen;
      g.view.background(scene.place ?? BACKGROUND);
      g.view.background = () => {}; // a new match would bring back the player's own
      await g.view.around.prepare();
      Object.defineProperty(g, 'scenic', { configurable: true, get: () => !!g.cam.shot || g.hud.end.isOpen }); // no circles and no health bars then
      if (scene.screen) holdTime(); // not before, because loading waits for timers too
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
      if (scene.screen) {
        // only the mouse is drawn into it. The rest of the picture is the page itself.
        picture.style.cssText = 'position: fixed; inset: 0; z-index: 2147483647; width: 100vw; height: 100vh; pointer-events: none';
        document.body.append(picture);
      }
      this.scale = scale;
      this.fps = scene.fps ?? 30;
      this.cues = Object.entries(set.at).map(([t, f]) => [Math.round(+t * this.fps), f]);
      return { frames: Math.round(scene.seconds * this.fps), fps: this.fps, first: scene.screen ? -LEAD : 0 };
    },

    /** Plays on to frame `to` and returns it as a JPEG in base64. */
    async play(from, to) {
      for (let i = from; i <= to; i++) {
        const [t, drawn] = [i / this.fps, i === to];
        for (const [at, f] of this.cues) if (at === i) f();
        const at = set.camera(t);
        look(at);
        if (set.hand && t >= set.hand[0][0]) moveHand(t, i ? (i - 1) / this.fps : -1);
        advance(1000 / this.fps, drawn);
        if (drawn) paint(1);
        if (at.share) {
          // the same moment from the second camera, over the picture of the first
          look(at.then);
          advance(0, drawn);
          if (drawn) paint(at.share);
        }
      }
      const c = picture.getContext('2d');
      if (set.pointer) await drawHand(c, to / this.fps, this.scale);
      return this.jpeg();
    },

    /** What the mouse does in frame `i` of a scene with the whole screen: where it goes, and what it presses there. film.cjs has a real one. */
    mouse(i) {
      const t = i / this.fps;
      return set.hand && t >= set.hand[0][0] ? handAt(t, i ? (i - 1) / this.fps : -1) : null;
    },

    /** Frame `i` of such a scene, after the mouse. film.cjs takes the picture. */
    async step(i, drawn) {
      for (const [at, f] of this.cues) if (at === i) f();
      look(set.camera(i / this.fps));
      advance(1000 / this.fps, drawn);
      const c = picture.getContext('2d');
      c.clearRect(0, 0, picture.width, picture.height);
      if (set.mark) drawMark(c, i / this.fps, this.scale);
      if (set.pointer) await drawHand(c, i / this.fps, this.scale);
    },

    /** This moment from another camera: a point as for `crane`, or [x, y, zoom] for a player's view. */
    see(from) {
      look(Array.isArray(from) ? from : crane([[0, from]])(0));
      advance(0, true);
      if (scene.screen) return;
      paint(1);
      return this.jpeg();
    },

    jpeg: () => picture.toDataURL('image/jpeg', 1).split(',')[1],
  };
  const S = window.film.scenes;

  // ---------- the opening ----------

  /**
   * The whole game in one shot: Blue charges at a red wall in front of a red bunker, Blue's nuke lands on the wall, the
   * camera rises from the shoulders of the soldiers to where a player sees the board from, and the player's mouse sends
   * everyone on to the bunker. What matters stays in the right half of the picture, because words cover the left one.
   */
  S.hero = {
    size: [1920, 1080], seconds: 13.2,
    play(s) {
      const RISEN = 6;
      const above = [[RISEN, 122, 101.5, 30], [8.6, 122, 101.5, 30], [11.4, 123, 98, 33]];
      const { at, facing } = turned(114, 116, -30);
      const away = facing + Math.PI;
      const rise = crane([
        [0, { x: 116, y: 114, up: 1.5, tall: 9, pitch: 11, yaw: -36, fov: 34, right: 0.2 }],
        [2.1, { x: 116.1, y: 111.3, tall: 9.8, pitch: 10, yaw: -34.5, right: 0.21 }],
        [3.1, { x: 117, y: 107.5, up: 4, tall: 27, pitch: 13, yaw: -31, right: 0.2 }],
        [4.2, { x: 119, y: 105, up: 2, tall: 33, pitch: 26, yaw: -23, fov: 26, right: 0.12 }],
        [RISEN, { x: above[0][1], y: above[0][2], up: 0, tall: 1080 / above[0][3], pitch: 60, yaw: 0, fov: 3, right: 0, rest: true }],
      ]);
      const player = path(above);
      s.camera = (t) => (t > RISEN + 0.6 ? player(t) : { ...rise(t), then: player(t), share: ease(t, RISEN, RISEN + 0.6) });
      s.clear();
      const base = s.bunker(2, 5, 3);
      Object.assign(base, { makesUnits: false, hp: 9000 });
      const mix = [TROOPER, BRUTE, TROOPER, RAIDER, TROOPER, SNIPER, BRUTE];
      s.attack(0, s.army(0, 28, mix, ...at(7.5, -4), away, 6, 2.5), ...at(7, -14));
      s.attack(2, s.army(2, 49, [BRUTE, TROOPER, BRUTE, TROOPER, RAIDER, TROOPER, SNIPER], ...at(6, -17), facing, 7, 2.1), ...at(7, 0));
      // for the second half: more of both come in from the right, where the first camera does not look
      s.attack(0, s.army(0, 24, mix, 124, 130, -1.4, 6, 2.4), 127, 111);
      s.attack(2, s.army(2, 36, [TROOPER, BRUTE, TROOPER, RAIDER, TROOPER], 156, 100, 2.9, 7, 2.1), 124, 108);
      s.skip(0.8);
      s.at[2.2] = () => s.nuke(0, ...at(5, -32));
      s.at[3.4] = () => s.attack(0, s.soldiers(0), ...at(8, -14));
      s.hand = [[RISEN + 0.3, 'move', 113, 108], [6.9, 'press', 112.5, 96], [7.8, 'drop', 146, 116.5], [8.7, 'send', 137.5, 87.5], [10.2, 'move', 131, 98], [13.2, 'move', 132, 99]];
    },
  };

  // ---------- how a match goes, on the screen of a player ----------

  /**
   * All of it comes from one match between computer players, which the blue ones win after 29:48. scout.ts finds such
   * matches. Any change of the rules or the computer players makes another match of it, so look again before filming again.
   */
  const MATCH = 12;
  /** What a player sees, with the console around it. The window is small, so that its words can still be read in a film that is only a part of a page. */
  const screen = (camera, play, settings = {}) => ({
    size: [1152, 648], scale: 5 / 3, screen: true, seconds: camera.at(-1)[0], settings: { scoreboardOpen: false, tips: false, interfaceSize: '1', ...settings },
    play(s) {
      s.camera = path(camera);
      play(s);
    },
  });
  /** What happens somewhere else would stand in the picture: a partner's calls, and news about the watchtower. */
  const quiet = ({ g: { hud, signals } }) => {
    signals.add = () => {};
    signals.clear();
    hud.notice = () => {};
  };
  S.start = screen([[0, 40.5, 187, 30], [4.5, 43, 186.5, 22]], (s) => {
    s.match(MATCH, 13, 0);
    s.g.hud.tips.followed = true; // or it would turn gray, because the player had time to read it
  }, { tips: true });
  S.send = screen([[0, 44, 186, 22], [1.7, 44, 186, 22], [5.5, 54, 173, 20.5]], (s) => {
    s.match(MATCH, 30, 0);
    s.hand = [[0, 'move', 33, 176], [0.5, 'press', 33, 173], [1.6, 'drop', 54.5, 189.5], [2.5, 'send', 56.5, 172], [3.5, 'move', 60, 173], [5.5, 'move', 61, 172]];
  });
  S.clash = screen([[0, 86.5, 137.5, 18.5], [6.5, 86.5, 137, 20]], (s) => {
    s.match(MATCH, 341);
    s.g.selectArmy();
    s.mark = [0.8, 5.2, '#resources .res'];
  });
  S.place = screen([[0, 62.5, 166, 19], [7, 62.5, 166, 20]], (s) => {
    s.match(MATCH, 428, 416);
    const builder = s.w.units.find((u) => u.alive && u.owner === 0 && u.type === BUILDER);
    s.walk(0, [builder.id], 54, 170);
    s.skip(5);
    quiet(s);
    s.hand = [[0, 'move', 72, 170], [1.1, 'click', () => [builder.x, builder.y - 0.6]], [2.6, 'click', '#cmdcard [data-key="Z"]'], [4.3, 'click', 62.5, 162.5, 70], [5.6, 'move', 69.5, 166.2], [7, 'move', 70, 166.5]]; // around the tabs, which would open their tooltips, and to rest on the floor
  });
  S.made = screen([[0, 62.5, 166, 20], [4, 63, 165, 23]], (s) => {
    s.match(MATCH, 496.3, 440);
    quiet(s);
  });
  S.won = screen([[0, 112.5, 187, 17], [11.5, 112.5, 187, 19]], (s) => {
    const { camera } = s;
    s.camera = (t) => (s.w.winner < 0 ? camera(t) : null); // the end of a match has a camera of its own
    s.g.options.fixedCorners = false; // a match for testing would earn nothing
    s.match(MATCH, 1784.5);
    s.g.selectArmy();
  });

  // ---------- the four soldiers, from close by ----------

  /** Somebody who stays where they are put, and cannot die. */
  const post = (s, owner, kind, x, y, facing) => {
    const u = s.w.spawnUnit(owner, kind, x, y);
    Object.assign(u, { facing, hold: true, hp: 9e4 });
    return u;
  };
  /** A camera that swings this many degrees to each side and is back where it began after so many frames, so the film can start over there (see encode.sh). */
  const sway = (frames, degrees, from, reach) => (t) => crane([[0, { ...from, yaw: from.yaw - degrees * Math.cos((60 * Math.PI * t) / frames) }]], reach)(0);
  /** All four through the same lens from the same distance, so that a Brute looks as much bigger as it is. */
  const LENS = { up: 1.2, tall: 3.5, pitch: 8, fov: 30 };
  /** One soldier up close with more of them behind, on the tile that makes them, shooting past the camera. A loop is a whole number of shots. */
  const portrait = (kind, col, row, near, squad, loop) => ({
    size: [640, 800], seconds: 7.5,
    play(s) {
      const { at, facing } = turned(mid(col), mid(row), near.yaw);
      const [x, y] = at(0, 0);
      s.camera = sway(loop, 5, { x, y, ...LENS, ...near }, 40);
      s.clear();
      for (const spot of [[0, 0], ...squad]) post(s, 0, kind, ...at(...spot), facing + 0.115);
      for (const spot of [[-1, 9.5], [1.8, 9.5], [-3.7, 8.8]]) post(s, 2, BUILDER, ...at(...spot), facing + Math.PI); // who never shoot back
      s.skip(1.5);
    },
  });
  S.trooper = portrait(TROOPER, 0, 4, { yaw: -58 }, [[-1.3, -3.6], [1.55, -7.4], [-1.7, -7.8], [0.1, -11.6], [3, -12], [-3.2, -12.2]], 182);
  S.brute = portrait(BRUTE, 2, 4, { yaw: -40 }, [[1.45, -9.6], [-1.6, -9.4], [0, -14.4], [3.2, -15], [-3.3, -14.8]], 193);
  S.sniper = portrait(SNIPER, 3, 4, { yaw: -78, right: 0.08 }, [[-1.3, -3.6], [1.2, -7.4], [-2, -7.8], [-0.3, -11.6], [2.4, -12], [-3.6, -12.2]], 193);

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
      const beside = sway(182, 4, { x: x0, y: 0, ...LENS, yaw: -34 }, 40);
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
  const wardrobe = (skin) => SETS[skin] ?? { trooper: skin, raider: skin, brute: skin, sniper: skin };
  /** Places that are turned to the right by some degrees: here for the sun to stand beside the words. */
  const TURN = { dunes: 11 };
  /** Who stands where, wide for a computer, and closer together for a phone held upright. */
  const ROWS = {
    wide: { size: [1920, 1080], spots: [[SNIPER, -2.55, -0.1, -0.35], [BRUTE, -0.75, 0.1, 0.12], [TROOPER, 1.05, 0.45, -0.15], [RAIDER, 2.7, -0.1, 0.4]] },
    tall: { size: [1080, 1080], spots: [[SNIPER, -1.95, -1.5, -0.2], [BRUTE, -0.45, 0.1, 0.12], [TROOPER, 1.5, 0.5, -0.15], [RAIDER, 0.72, -1.9, 0.3]] },
  };
  /** The same four soldiers at the same moment, in one skin and in one place (src/render/three/backgrounds/style.ts). */
  const four = (skin, place, shape = 'wide') => ({
    size: ROWS[shape].size, seconds: 1, place, skins: wardrobe(skin),
    play(s) {
      // more from the side than the portraits, or the shield would mirror the lamp
      const { at, facing, yaw } = turned(mid(4), mid(4), -30);
      const [x, y] = at(0.05, 0);
      const from = (yaw) => crane([[0, { x, y, up: 1.3, tall: 5.2, pitch: 5, yaw, fov: 24 }]], 40);
      s.clear();
      s.g.view.wear(0, this.skins);
      for (const [kind, across, near, turn] of ROWS[shape].spots) post(s, 0, kind, ...at(across, near), facing + turn);
      // a place turns its best side to the first camera it sees
      s.camera = from(yaw - (TURN[place] ?? 0));
      s.skip(0.1);
      s.camera = from(yaw);
      s.skip(1.4);
    },
  });
  /** What the button of a skin shows: the shield of a Brute who wears it, always in the same place, because the pattern is what tells them apart. */
  const piece = (skin) => ({
    size: [360, 240], seconds: 1, skins: wardrobe(skin),
    play(s) {
      const { at, facing, yaw } = turned(mid(4), mid(4), -30);
      const [x, y] = at(0.6, 0);
      s.camera = crane([[0, { x, y, up: 1.16, tall: 1.05, pitch: 17, yaw, fov: 18 }]], 40);
      s.clear();
      s.g.view.wear(0, this.skins);
      post(s, 0, BRUTE, ...at(0, 0), facing + 0.12);
      s.skip(1.5);
    },
  });
  /** A scene by its name. Every skin has a button, such as piece-frost, and one picture in every place, such as skin-frost-aurora. */
  window.film.find = (name) => {
    const [kind, ...rest] = name.split('-');
    return S[name] ?? { skin: four, piece }[kind](...rest);
  };

  // ---------- the board, and who starts where ----------

  /** The empty board from straight above. */
  S.board = {
    size: [960, 960], seconds: 1,
    play(s) {
      s.camera = crane([[0, { x: MID, y: MID, up: 0, tall: 201, pitch: 89.9, yaw: 0, fov: 8 }]], 120);
      s.clear();
      for (const b of s.w.structures) b.alive = false;
    },
  };
  /** The start of a match as seen from behind your own bunker, which has made its first soldiers. */
  const beginning = (mode, look) => ({
    size: [1280, 720], seconds: 1, mode,
    play(s) {
      s.camera = crane([[0, look]], 260);
      for (const b of s.w.structures.filter((b) => b.type === BUNKER)) {
        const f = Math.atan2(MID - b.y, MID - b.x);
        s.army(b.owner, 9, [TROOPER], b.x + Math.cos(f) * 12, b.y + Math.sin(f) * 12, f, 5, 2.6);
      }
      s.skip(0.5);
    },
  });
  S.teams = beginning('teams', { x: 34, y: 166, up: 2, tall: 41, pitch: 13, yaw: -45, fov: 50, low: 0.02 });
  S.ffa = beginning('ffa', { x: 42, y: 176, up: 2, tall: 28, pitch: 13, yaw: -45, fov: 50, low: 0.06 });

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
  // The first two show the same soldiers, because the tile decides who comes out and not the bunker: one more tile with a
  // bunker on it, and then those soldiers as elite ones, large.
  S.buyBunker = goods(2, 4, { tall: 20, across: 4.4, near: -3.2 }, (s, { at, facing }) => {
    for (const [col, row] of [[2, 4], [3, 3]]) s.bunker(0, col, row).makesUnits = false;
    guard(s, 0, [BRUTE], [at(3.4, 5.5), at(-0.7, 6.9), at(5.9, 2)], facing - 0.18);
  });
  S.buyElite = goods(2, 4, { tall: 8.6, pitch: 13, across: 1.7, near: 5 }, (s, { at, facing }) => {
    Object.assign(s.bunker(0, 2, 4), { elite: true, makesUnits: false });
    guard(s, 0, [BRUTE], [at(0.2, 7.2), at(3.4, 6.6), at(5.2, 3.8)], facing - 0.18).forEach((u) => (u.elite = true));
  });
  // dug in, with a bunker far behind the seam under fire
  S.buyHowitzer = goods(1, 2, { tall: 12.5, pitch: 14, across: 1.6, near: -6, fov: 28 }, (s, { at }, x, y) => {
    const gun = s.w.spawnUnit(0, HOWITZER, x, y);
    gun.siege = gun.siegeGoal = gun.pSiege = 1;
    const base = Object.assign(s.bunker(2, 2, 1), { makesUnits: false, hp: 16000 });
    gun.facing = gun.turret = Math.atan2(base.y - y, base.x - x);
    s.w.issue({ t: 'attack', player: 0, units: [gun.id], target: base.id, isStruct: true });
  });
  // with the soldiers it makes room for
  S.buyDepot = goods(0, 4, { tall: 11.5, across: 1.2, near: 0.9 }, (s, { at, facing }, x, y) => {
    s.build(0, DEPOT, x, y);
    guard(s, 0, [BUILDER], [at(0.2, 5)], facing + 2.8);
    guard(s, 0, [TROOPER], [at(4.2, 4.6), at(5.6, 2.4), at(6.6, 0.1)], facing - 0.3);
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
