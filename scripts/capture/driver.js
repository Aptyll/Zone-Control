// Injected into the game page by capture.cjs. It runs before the game's own code.
//
// 1. Replaces Math.random with a seeded PRNG so cosmetic effects (particles, shake)
//    come out the same on every run. The simulation already uses its own seeded Rng.
// 2. Exposes window.__zc, a small toolkit that drives the real game objects through
//    the public `window.game` handle that src/main.ts already sets. No gameplay code
//    is changed: the capture tool only issues the same commands a player or an AI would,
//    plus scenario setup (extra bunkers, minerals) to reach interesting moments fast.
(() => {
  const params = new URLSearchParams(location.search);
  const fxSeed = (Number(params.get('fxseed')) || 424242) >>> 0;
  let s = fxSeed;
  Math.random = () => {
    let t = (s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  let clock = 0; // virtual ms timestamp fed to game.frame()

  const zc = {
    get g() {
      return window.game;
    },

    /** Stops the game's own requestAnimationFrame loop. From now on frames only advance when we say so. */
    takeControl() {
      const g = this.g;
      g.stop();
      // The real rAF loop ran for a wall-clock-dependent number of frames while the page
      // loaded. Restart the match from its seed and reset render time so every run
      // starts from the same state.
      s = fxSeed;
      if (g.playing) g.restart();
      if (g.hud) g.hud.acc = 0;
      g.renderer.time = 0;
      this.clearEffects();
      clock = 100000;
      g.last = clock;
    },

    /** Renders one frame `dtMs` after the previous one (sim runs at game.speed). */
    frame(dtMs = 1000 / 30) {
      clock += dtMs;
      this.g.frame(clock);
    },

    /** Advances the simulation quickly with no rendering, then clears leftover effects. */
    fastForward(seconds) {
      const g = this.g;
      const ticks = Math.round(seconds * 30);
      for (let i = 0; i < ticks; i++) {
        g.world.step();
        g.afterStep();
      }
      this.clearEffects();
    },

    clearEffects() {
      const g = this.g;
      const fx = g.effects;
      fx.n = 0; // drop all particles
      fx.rings = [];
      fx.texts = [];
      fx.flashes = [];
      fx.markers = [];
      fx.shake = 0;
      g.pings = [];
      g.acc = 0;
    },

    /** Adds finished bunkers (scenario setup). Positions are snapped like a real placement. */
    addBunkers(list) {
      const g = this.g;
      const W = g.world.constructor;
      for (const [owner, x, y] of list) {
        const [sx, sy] = W.snap(0, x, y);
        g.world.addStructure(owner, 0, sx, sy, true);
      }
      g.world.recountPlayers();
      g.world.rebuildBlocked();
    },

    giveMinerals(player, amount) {
      this.g.world.players[player].minerals += amount;
    },

    armyOf(player) {
      const w = this.g.world;
      const ids = [];
      for (let i = 0; i < w.unitHigh; i++) {
        const u = w.units[i];
        if (u.alive && u.owner === player && u.type !== 5) ids.push(i);
      }
      return ids;
    },

    /** Attack-move a player's whole army, exactly like selecting the army and pressing A + click. */
    attackMove(player, x, y) {
      const units = this.armyOf(player);
      if (units.length) this.g.world.issue({ t: 'move', player, units, x, y, attack: true });
      return units.length;
    },

    rally(player, x, y) {
      this.g.world.issue({ t: 'rally', player, x, y });
    },

    /** Average position of a player's army, or of the current selection when player is 'selection'. */
    centroid(player) {
      const w = this.g.world;
      const ids = player === 'selection' ? [...this.g.selection] : this.armyOf(player);
      let x = 0, y = 0, n = 0;
      for (const id of ids) {
        x += w.units[id].x;
        y += w.units[id].y;
        n++;
      }
      return n ? [x / n, y / n, n] : null;
    },

    camera(x, y, zoom) {
      const c = this.g.cam;
      if (x != null) c.x = x;
      if (y != null) c.y = y;
      if (zoom != null) c.zoom = zoom;
      c.clamp();
    },

    /** Smoothly eases the camera toward a point; call once per frame. */
    follow(x, y, k = 0.08) {
      const c = this.g.cam;
      c.x += (x - c.x) * k;
      c.y += (y - c.y) * k;
    },

    unitCounts() {
      const w = this.g.world;
      const n = [0, 0, 0, 0];
      for (let i = 0; i < w.unitHigh; i++) if (w.units[i].alive) n[w.units[i].owner]++;
      return n;
    },

    /** Destroys every enemy structure of the human so the real end screen fires. */
    winForHuman() {
      const w = this.g.world;
      for (const s of w.structures) if (s.alive && s.owner !== this.g.human) w.destroyStruct(s, this.g.human);
    },
  };
  window.__zc = zc;
})();
