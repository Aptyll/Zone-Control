import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { BUILD, RING_SPAWN, ST, STRUCT_STATS } from '../../../config';
import type { Structure } from '../../../sim/entities';
import { rnd, type FxKit } from '../combat/kit';
import { SHEET } from '../combat/puffs';
import type { FlashLight } from '../flashLight';
import { rgb } from '../layers';
import { STYLE3D as S } from '../style';
import type { ArenaMap } from './index';
import { BUNKER, PIECES, type PieceName } from './bunker';
import { ARENA } from './style';

const STEP = Math.PI / 4;
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (t: number) => t * t * (3 - 2 * t);

const SMOKE = [0.12, 0.122, 0.13] as const;
const SOOT = [0.045, 0.045, 0.048] as const;
const ASH = [0.17, 0.172, 0.18] as const;
const FIRE = rgb('#ff8a3a');

interface Slot { name: PieceName; yaw: number; /** Share of the build at which it has landed. */ lands: number }

/** The order a bunker goes up in: floor, machinery, ribs in opposite pairs, armor between them, gate, roof. */
const ORDER: Slot[] = [
  { name: 'base', yaw: 0, lands: 0 },
  { name: 'core', yaw: 0, lands: 0.07 },
  ...[3, 7, 1, 5, 2, 6, 0, 4].map((i, k): Slot => ({ name: 'rib', yaw: (i + 0.5) * STEP, lands: 0.13 + k * 0.045 })),
  ...[4, 3, 5, 2, 6, 1, 7].map((i, k): Slot => ({ name: 'side', yaw: i * STEP, lands: 0.5 + k * 0.05 })),
  { name: 'gate', yaw: 0, lands: 0.87 },
  { name: 'roofLeft', yaw: 0, lands: 0.98 },
  { name: 'roofRight', yaw: 0, lands: 0.98 },
];

/** Where smoke comes out, on a bunker of the modeled size: the back edge first, so it drifts up the screen and off the roof symbol. */
const VENTS: Array<[x: number, y: number, z: number]> = [[-1.5, 1.95, -1.3], [1.75, 1.75, -0.9]];
/** Where flames come out: the burnt holes the camera sees best. */
const FIRES: Array<[x: number, y: number, z: number]> = [[-2.15, 1.05, 2.0], [-1.3, 2.2, -0.9], [2.15, 1.05, 2.0], [1.4, 2.2, -0.6]];

interface Site {
  /** Progress as drawn: it follows the simulation's, which moves in ticks. */
  shown: number;
  real: number;
  /** Seconds since it was finished. */
  lit: number;
  puff: number;
  fire: number;
  weld: number;
  seen: number;
}

interface Fall {
  slot: Slot;
  delay: number;
  /** Seconds until it lies still. */
  time: number;
  /** Shift from its place, in its own frame: sideways, up, outward. */
  to: Vector3;
  turn: Euler;
  hop: number;
  thud: boolean;
}

interface Wreck {
  x: number;
  y: number;
  k: number;
  half: number;
  col: readonly number[];
  symbol: number;
  tone: number;
  age: number;
  falls: Fall[];
  burst: boolean;
  puff: number;
  fire: number;
}

/**
 * Draws a bunker's life: it goes up piece by piece, smokes when hurt and comes down when it is destroyed.
 * Drawing only. It reads build progress and health, and nothing in the simulation waits for it.
 */
export class BunkerLife {
  private sites = new Map<number, Site>();
  private wrecks: Wreck[] = [];
  private frame = 0;
  private m = new Matrix4();
  private local = new Matrix4();
  private q = new Quaternion();
  private e = new Euler();
  private v = new Vector3();
  private s = new Vector3();

  constructor(private map: ArenaMap, private fx: FxKit, private light: FlashLight) {}

  reset(): void {
    this.sites.clear();
    this.wrecks = [];
  }

  begin(): void {
    this.frame++;
  }

  /**
   * Call every frame for every bunker in view. `live` is false for one that is only remembered, which gives nothing away.
   * Draws the pieces of an unfinished bunker. Returns how bright a finished one is while it lights up, or -1 when there is nothing else to draw.
   */
  step(s: Structure, live: boolean, col: readonly number[], tone: number, dt: number): number {
    let site = this.sites.get(s.id);
    // out of view for a while: do not replay what was missed
    if (!site || site.seen < this.frame - 1) {
      site = { shown: s.built ? 1 : s.progress, real: s.progress, lit: 99, puff: 0, fire: 0, weld: 0, seen: 0 };
      this.sites.set(s.id, site);
    }
    site.seen = this.frame;
    const k = s.half / BUNKER.half;
    if (!s.built || site.shown < 1) {
      const was = site.shown;
      const goal = s.built ? 1 : s.progress;
      site.shown = goal - site.shown < 0.0004 ? goal : site.shown + (goal - site.shown) * (1 - Math.exp(-9 * dt));
      if (site.shown < 1 || !s.built) {
        const working = s.progress > site.real;
        site.real = s.progress;
        // the last piece may still be coming down when the simulation is done; it lights up after that
        this.assemble(s, site, was, k, col, s.built ? tone * S.structure.unbuiltShade : tone, live, working, dt);
        this.hurt(s, site, k, live, tone, dt, s.hp / (s.maxHp * (BUILD.constructionStartHpFrac + (1 - BUILD.constructionStartHpFrac) * s.progress)));
        return -1;
      }
      site.lit = 0;
    }
    site.lit += dt;
    this.hurt(s, site, k, live, tone, dt, s.hp / s.maxHp);
    return smooth(clamp(site.lit / ARENA.assembly.power));
  }

  private assemble(s: Structure, site: Site, was: number, k: number, col: readonly number[], tone: number, live: boolean, working: boolean, dt: number): void {
    const A = ARENA.assembly;
    const span = A.drop / STRUCT_STATS[ST.Bunker].buildTime;
    let last: Slot | null = null;
    for (const slot of ORDER) {
      const t = slot.lands === 0 ? 1 : clamp((site.shown - slot.lands) / span + 1);
      if (t <= 0) continue;
      const grow = smooth(clamp(t / 0.35));
      const down = clamp((t - 0.3) / 0.7) ** 2;
      const side = slot.name === 'roofLeft' ? -1 : slot.name === 'roofRight' ? 1 : 0;
      this.put(slot, s.x, s.y, k, this.v.set(side * (1 - down) * 1.6, A.height * (1 - down) * (side ? 0.5 : 1), 0), this.e.set(0, 0, 0), grow);
      this.map.addPiece(slot.name, this.m, col, tone, RING_SPAWN[s.ring]);
      if (t < 1) continue;
      last = slot;
      if (live && slot.lands > was) this.thud(s.x, s.y, k, slot, 4, 7);
    }
    this.map.addSite(s.x, s.y, s.half, col, tone * clamp(site.shown * 8), tone * site.shown);
    site.weld -= dt;
    if (!live || !working || site.weld > 0 || !last || !this.fx.ready) return;
    // somebody is welding the newest piece
    site.weld = A.weld * rnd(0.4, 1.6);
    const [x, y, z] = this.at(s.x, s.y, k, last, rnd(-0.5, 0.5), rnd(0.1, 0.9));
    this.fx.flash(x, y, z, 0.7, 0.1, 3);
    for (let i = 0; i < 4; i++) this.fx.spark(x, y, z, rnd(-2.5, 2.5), rnd(1, 4), rnd(-1, 3), rnd(0.2, 0.5), 0.03);
  }

  private hurt(s: Structure, site: Site, k: number, live: boolean, tone: number, dt: number, health: number): void {
    const D = ARENA.damage;
    const stage = D.stages.filter((v) => health < v).length - 1;
    if (stage < 0) return;
    if (stage > 0 && s.built) this.map.addScars(stage - 1, s.x, s.y, s.half, tone);
    if (!live) return;
    if (stage === 2) {
      const beat = 0.8 + 0.2 * Math.sin(this.frame * 0.31 + s.id) * Math.sin(this.frame * 0.17);
      this.light.add(s.x - 1, s.y, s.half * 3, FIRE, D.fireLight * beat);
    }
    if (!this.fx.ready) return;
    site.fire -= dt;
    if (stage === 2 && site.fire <= 0) {
      site.fire = D.flameEvery * rnd(0.6, 1.4);
      const [fx, fy, fz] = FIRES[Math.floor(rnd(0, FIRES.length))];
      this.flame(s.x + fx * k, fy * k, s.y + fz * k, 1);
    }
    site.puff -= dt;
    if (site.puff > 0) return;
    site.puff = D.every[stage] * rnd(0.7, 1.3);
    const [vx, vy, vz] = VENTS[stage ? Math.floor(rnd(0, VENTS.length)) : 0];
    this.smoke(s.x + (vx + rnd(-0.2, 0.2)) * k, vy * k, s.y + (vz + rnd(-0.2, 0.2)) * k, stage);
  }

  /** One puff of smoke, darker and larger at each stage. */
  private smoke(x: number, y: number, z: number, stage: number): void {
    this.fx.puffs.spawn({
      sheet: SHEET.Puff, x, y, z, vx: rnd(-0.2, 0.2), vy: rnd(1.6, 2.4) + stage * 0.45, vz: -0.3, drag: 0.4, life: rnd(1.6, 2.4) + stage * 0.35,
      size: 0.7 + stage * 0.35, grow: rnd(1.5, 2.2) + stage * 0.9, turn: rnd(-3, 3), spin: rnd(-0.3, 0.3), from: 0.02, to: 1,
      alpha: 0.4 + stage * 0.18, fadeIn: 0.1, color: stage ? SOOT : SMOKE, fadeTo: stage ? SMOKE : ASH,
    });
  }

  private flame(x: number, y: number, z: number, size: number): void {
    this.fx.puffs.spawn({
      sheet: SHEET.Blast, x: x + rnd(-0.25, 0.25), y: y + 0.1, z: z + rnd(-0.15, 0.25), vy: rnd(1.2, 2.2), life: rnd(0.45, 0.8), size: rnd(1.1, 1.8) * size,
      turn: rnd(-0.4, 0.4), from: 0.03, to: 0.26, alpha: 0.95, fadeIn: 0.12, color: SOOT, heat: 1.25,
    });
    if (Math.random() < 0.08) this.fx.spark(x, y, z, rnd(-1.5, 1.5), rnd(3, 6), rnd(-1.5, 1.5), rnd(0.4, 0.9), 0.035);
  }

  /** Call when a bunker is destroyed in sight. `s` is the structure as it was. */
  destroyed(s: Structure, col: readonly number[], tone: number): void {
    const shown = s.built ? 1 : this.sites.get(s.id)?.shown ?? s.progress;
    this.sites.delete(s.id);
    const falls = ORDER.filter((slot) => slot.lands <= shown).map((slot, i) => this.fall(slot, i));
    this.wrecks.push({ x: s.x, y: s.y, k: s.half / BUNKER.half, half: s.half, col, symbol: RING_SPAWN[s.ring], tone, age: 0, falls, burst: false, puff: 0, fire: 0 });
    if (!this.fx.ready) return;
    this.fx.flash(s.x, 1.6, s.y, 3.4, 0.3, 30);
  }

  /** How one piece comes down. Walls lean in already, so most fall in; the blast throws a few out. */
  private fall(slot: Slot, i: number): Fall {
    const f: Fall = { slot, delay: ARENA.collapse.burst + rnd(0, 0.16), time: rnd(0.55, 0.8), to: new Vector3(), turn: new Euler(), hop: 0, thud: false };
    if (slot.name === 'side') {
      if (i % 3 === 1) {
        // thrown onto its face, outside the foundation
        f.to.set(rnd(-0.5, 0.5), 0.05, rnd(0.2, 1.1));
        f.turn.set(rnd(2.05, 2.25), rnd(-0.6, 0.6), rnd(-0.15, 0.15));
      } else {
        // slides down into the middle at its own angle
        f.to.set(rnd(-0.4, 0.4), rnd(-0.35, -0.1), rnd(-1.0, 0));
        f.turn.set(rnd(-1.25, -0.55), rnd(-0.6, 0.6), rnd(-0.35, 0.35));
      }
    } else if (slot.name === 'rib') {
      const far = i % 2 === 0;
      f.to.set(rnd(-0.9, 0.9), far ? -0.5 : -0.75, far ? rnd(0.7, 2.4) : rnd(-1.5, -0.4));
      f.turn.set(rnd(-0.35, 0.35), rnd(-1.4, 1.4), (Math.random() < 0.5 ? -1 : 1) * rnd(1.2, 1.7));
      f.hop = far ? rnd(1, 2.4) : 0.3;
    } else if (slot.name === 'gate') {
      f.delay += 0.2;
      f.to.set(rnd(-0.2, 0.2), -1.05, 0.2);
      f.turn.set(rnd(0.15, 0.3), rnd(-0.15, 0.15), (Math.random() < 0.5 ? -1 : 1) * rnd(0.16, 0.3));
    } else if (slot.name === 'roofLeft') {
      // one half breaks through the middle, the other slides off over the wall
      f.time = 0.7;
      f.to.set(rnd(-0.2, 0.1), -1.35, rnd(-0.6, -0.2));
      f.turn.set(rnd(-0.35, -0.2), rnd(0.3, 0.6), rnd(-0.5, -0.32));
      f.hop = 0.5;
    } else if (slot.name === 'roofRight') {
      f.time = 0.9;
      f.to.set(rnd(1.2, 1.7), -1.4, rnd(0.2, 0.8));
      f.turn.set(rnd(0, 0.15), rnd(-0.9, -0.5), rnd(-0.3, -0.18));
      f.hop = 1.5;
    } else if (slot.name === 'core') {
      f.to.set(0, -0.6, 0);
      f.turn.set(0.15, 0, 0.12);
    }
    return f;
  }

  /** Draws the bunkers that came down. `blocked` tells if something new stands on a spot. */
  wreckage(dt: number, inView: (x: number, y: number) => boolean, blocked: (x: number, y: number, half: number) => boolean): void {
    const C = ARENA.collapse;
    this.wrecks = this.wrecks.filter((w) => w.age < C.seconds);
    for (const w of this.wrecks) {
      w.age += dt;
      // a new building pushes the wreck out of the way
      if (w.age < C.seconds - C.sink && blocked(w.x, w.y, w.half)) w.age = C.seconds - C.sink;
      if (!inView(w.x, w.y)) continue;
      const sink = clamp((w.age - C.seconds + C.sink) / C.sink);
      const burnt = w.tone * (1 + (C.tone - 1) * smooth(clamp((w.age - C.burst) / C.char)));
      const char = 1 - (1 - C.paint) * smooth(clamp((w.age - C.burst) / C.char));
      const paint = w.col.map((v) => v * char);
      if (!w.burst && w.age >= C.burst) {
        w.burst = true;
        this.blast(w);
      }
      for (const f of w.falls) {
        const t = clamp((w.age - f.delay) / f.time);
        const drop = t * t;
        this.v.copy(f.to).multiplyScalar(t);
        this.v.y = f.to.y * drop + f.hop * 4 * t * (1 - t) - 1.1 * sink ** 1.5;
        this.put(f.slot, w.x, w.y, w.k, this.v, this.e.set(f.turn.x * drop, f.turn.y * t, f.turn.z * drop), 1);
        // fire inside lights the slits until the walls are down
        this.map.addPiece(f.slot.name, this.m, paint, burnt, w.symbol, t < 1 ? 1 : 0);
        if (t < 1 || f.thud) continue;
        f.thud = true;
        this.thud(w.x, w.y, w.k, f.slot, 3, 5, f.to);
      }
      this.map.addSite(w.x, w.y, w.half, w.col, w.tone * (1 - sink), 0);
      this.smolder(w, dt);
    }
  }

  private blast(w: Wreck): void {
    const fx = this.fx;
    if (!fx.ready) return;
    const { x, y, k } = w;
    fx.flash(x, 1.8, y, 6.5, 0.45, 60);
    fx.fireball(x, 1.6 * k, y, 6.5, 1.9, 0, 0, 0, 1.0, 1.25);
    for (let i = 0; i < 6; i++) {
      const a = (i + rnd(-0.3, 0.3)) * (Math.PI / 3);
      fx.fireball(x + Math.cos(a) * 1.9 * k, rnd(0.8, 1.5) * k, y + Math.sin(a) * 1.9 * k, rnd(2.4, 3.6), rnd(1.3, 1.9), rnd(0, 0.35), Math.cos(a) * 1.6, Math.sin(a) * 1.6, rnd(0.8, 1.6), 1.15);
    }
    fx.dust.add({ x, z: y, radius: w.half * 2.9, life: 2.4, alpha: 0.75, color: this.fx.soil.dust });
    for (let i = 0; i < 26; i++) {
      const a = rnd(0, Math.PI * 2);
      const v = rnd(3, 10);
      fx.scrap.add(x + Math.cos(a) * 2, 1.4, y + Math.sin(a) * 2, Math.cos(a) * v, rnd(3, 9), Math.sin(a) * v, [rnd(0.12, 0.5), rnd(0.04, 0.1), rnd(0.1, 0.34)], rnd(4, 9));
    }
    for (let i = 0; i < 60; i++) {
      const a = rnd(0, Math.PI * 2);
      const v = rnd(3, 17);
      fx.spark(x, 1.6, y, Math.cos(a) * v, rnd(2, 13), Math.sin(a) * v, rnd(0.2, 1.1), 0.045);
    }
    fx.scorch(x, y, w.half * 1.5, 38, 0.9);
  }

  /** Smoke and small fires that die down while the wreck cools. */
  private smolder(w: Wreck, dt: number): void {
    const C = ARENA.collapse;
    const heat = 1 - w.age / (C.seconds - C.sink);
    if (heat <= 0 || w.age < 0.6) return;
    this.light.add(w.x, w.y, w.half * 3, FIRE, C.fireLight * heat ** 2);
    if (!this.fx.ready) return;
    const spot = (): [number, number] => {
      const a = rnd(0, Math.PI * 2);
      const r = rnd(0, 2.2) * w.k;
      return [w.x + Math.cos(a) * r, w.y + Math.sin(a) * r];
    };
    w.fire -= dt;
    if (w.fire <= 0 && heat > 0.2) {
      w.fire = (ARENA.damage.flameEvery * rnd(0.6, 1.4)) / heat;
      const [x, z] = spot();
      this.flame(x, 0.35, z, 0.6 + 0.5 * heat);
    }
    w.puff -= dt;
    if (w.puff > 0) return;
    w.puff = 0.14 + (1 - heat) * 0.3;
    const [x, z] = spot();
    this.smoke(x, 0.6, z - 0.8, heat > 0.6 ? 1 : 0);
  }

  /** Dust and sparks where a piece meets the ground. */
  private thud(x: number, y: number, k: number, slot: Slot, puffs: number, sparks: number, shift?: Vector3): void {
    if (!this.fx.ready) return;
    for (let i = 0; i < puffs; i++) {
      const [px, , pz] = this.at(x, y, k, slot, rnd(-0.8, 0.8), 0, shift);
      this.fx.puffs.spawn({
        sheet: SHEET.Puff, x: px, y: 0.15, z: pz, vx: (px - x) * rnd(0.2, 0.6), vy: rnd(0.2, 0.6), vz: (pz - y) * rnd(0.2, 0.6), drag: 2.5, life: rnd(0.7, 1.3),
        size: rnd(0.4, 0.8), grow: rnd(0.7, 1.4), turn: rnd(-3, 3), from: 0.1, to: 1, alpha: 0.4, color: this.fx.soil.dust,
      });
    }
    for (let i = 0; i < sparks; i++) {
      const [px, py, pz] = this.at(x, y, k, slot, rnd(-0.8, 0.8), 0.3, shift);
      this.fx.spark(px, py, pz, rnd(-3, 3), rnd(1, 4), rnd(-3, 3), rnd(0.15, 0.4), 0.03);
    }
  }

  /** World position of a point on a piece: `along` sideways and `up` from its pivot. */
  private at(x: number, y: number, k: number, slot: Slot, along: number, up: number, shift?: Vector3): [number, number, number] {
    const [, py, pz] = PIECES[slot.name].pivot;
    const c = Math.cos(slot.yaw);
    const s = Math.sin(slot.yaw);
    const sx = along + (shift?.x ?? 0);
    const sz = pz + (shift?.z ?? 0);
    return [x + (c * sx + s * sz) * k, Math.max(0.1, (py + up + (shift?.y ?? 0)) * k), y + (c * sz - s * sx) * k];
  }

  /** Sets `m` to a piece of the bunker at (x, y), shifted and turned in its own frame. */
  private put(slot: Slot, x: number, y: number, k: number, shift: Vector3, turn: Euler, size: number): void {
    const [px, py, pz] = PIECES[slot.name].pivot;
    this.local.compose(shift.set(shift.x + px, shift.y + py, shift.z + pz), this.q.setFromEuler(turn), this.s.setScalar(Math.max(0.001, size)));
    this.m.makeRotationY(slot.yaw).scale(this.s.setScalar(k)).setPosition(x, 0, y).multiply(this.local);
  }
}
