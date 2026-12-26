import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { BUILD, RING_SPAWN, ST, STRUCT_STATS } from '../../../config';
import type { Structure } from '../../../sim/entities';
import { rnd, type FxKit } from '../combat/kit';
import { SHEET } from '../combat/puffs';
import { STYLE3D as S } from '../style';
import type { Blueprint, Drop, Slot } from './blueprint';
import { LIFT_DEPTH, PLANS } from './buildings';
import type { ArenaMap } from './index';
import { charred } from './pieces';
import { ARENA } from './style';

const STEP = Math.PI / 4;
/** World size of a bunker, which the effects are tuned for. */
const BUNKER_HALF = STRUCT_STATS[ST.Bunker].size / 2;
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (t: number) => t * t * (3 - 2 * t);

const SMOKE = [0.12, 0.122, 0.13] as const;
const SOOT = [0.045, 0.045, 0.048] as const;
const ASH = [0.17, 0.172, 0.18] as const;

interface Site {
  /** Progress as drawn: it follows the simulation's, which moves in ticks. */
  shown: number;
  real: number;
  /** Seconds since it was finished. */
  lit: number;
  /** Seconds since it was dropped in, for a turret. */
  drop: number;
  puff: number;
  fire: number;
  weld: number;
  seen: number;
  live: boolean;
}

interface Fall extends Required<Drop> {
  slot: Slot;
  /** Its place in the blueprint's order. */
  index: number;
  /** Height it starts from, when it was not in its place yet. */
  from: number;
  thud: boolean;
}

interface Wreck {
  type: number;
  plan: Blueprint;
  /** Size of its blast against a bunker's. */
  power: number;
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
 * Draws a building's life: it goes up piece by piece, smokes when hurt and comes down when it is destroyed.
 * What each building is made of is in its blueprint (`buildings.ts` and `bunker.ts`).
 * Drawing only. It reads build progress and health, and nothing in the simulation waits for it.
 */
export class BuildingLife {
  private sites = new Map<number, Site>();
  private wrecks: Wreck[] = [];
  private frame = 0;
  private m = new Matrix4();
  private local = new Matrix4();
  private q = new Quaternion();
  private e = new Euler();
  private v = new Vector3();
  private s = new Vector3();

  /** `shade` darkens the floor around a square building. */
  constructor(private map: ArenaMap, private fx: FxKit, private shade: (x: number, y: number, half: number, tone: number) => void) {}

  reset(): void {
    this.sites.clear();
    this.wrecks = [];
  }

  begin(): void {
    this.frame++;
  }

  /**
   * Call every frame for every building in view. `live` is false for one that is only remembered: it does not smoke, and nobody works on it.
   * Draws the pieces of an unfinished bunker. Returns how bright a finished one is while it lights up, or -1 when there is nothing else to draw.
   */
  step(s: Structure, live: boolean, col: readonly number[], tone: number, dt: number): number {
    let site = this.sites.get(s.id);
    // out of view for a while, or only remembered: do not replay what was missed
    if (!site || site.seen < this.frame - 1 || (live && !site.live)) {
      site = { shown: s.built ? 1 : s.progress, real: s.progress, lit: 99, drop: 99, puff: 0, fire: 0, weld: 0, seen: 0, live };
      this.sites.set(s.id, site);
    }
    site.seen = this.frame;
    site.live = live;
    const k = s.look / PLANS[s.type].half;
    site.drop += dt;
    // an unfinished building is weaker by design, so it only burns when it has less health than its progress gives it
    const health = s.hp / (s.maxHp * (s.built ? 1 : BUILD.constructionStartHpFrac + (1 - BUILD.constructionStartHpFrac) * s.progress));
    // a Howitzer comes up through its lift, which the map draws
    if (s.type !== ST.GunSite && (!s.built || site.shown < 1)) {
      const was = site.shown;
      const goal = s.built ? 1 : s.progress;
      site.shown = goal - site.shown < 0.0004 ? goal : site.shown + (goal - site.shown) * (1 - Math.exp(-9 * dt));
      if (site.shown < 1 || !s.built) {
        const working = s.progress > site.real;
        site.real = s.progress;
        // the last piece may still be coming down when the simulation is done; it lights up after that
        this.assemble(s, site, was, k, col, s.built ? tone * S.structure.unbuiltShade : tone, live, working, dt);
        this.hurt(s, site, k, live, tone, dt, health);
        return -1;
      }
      site.lit = 0;
    }
    site.lit += dt;
    this.hurt(s, site, k, live, tone, dt, health);
    return smooth(clamp(site.lit / ARENA.assembly.power));
  }

  private assemble(s: Structure, site: Site, was: number, k: number, col: readonly number[], tone: number, live: boolean, working: boolean, dt: number): void {
    const A = ARENA.assembly;
    const plan = PLANS[s.type];
    const symbol = s.type === ST.Bunker ? RING_SPAWN[s.ring] : 0;
    const span = A.drop / STRUCT_STATS[s.type].buildTime;
    let last: Slot | null = null;
    this.map.openPieces(s.type, col, tone, symbol);
    for (const [i, slot] of plan.order.entries()) {
      const t = slot.lands === 0 ? 1 : clamp((site.shown - slot.lands) / span + 1);
      if (t <= 0) continue;
      const grow = smooth(clamp(t / 0.35));
      const down = clamp((t - 0.3) / 0.7) ** 2;
      const side = slot.slides ?? 0;
      this.put(plan, slot, s.x, s.y, k, this.v.set(side * (1 - down) * 1.6, A.height * (1 - down) * (side ? 0.5 : 1), 0), this.e.set(0, 0, 0), grow);
      this.map.addPiece(s.type, i, this.m);
      if (t < 1) continue;
      last = slot;
      if (live && slot.lands > was) this.thud(plan, s.x, s.y, k, slot, 4, 7);
    }
    this.ground(s.type, s.x, s.y, s.look, col, tone * clamp(site.shown * 8), tone * (A.line + (1 - A.line) * site.shown));
    site.weld -= dt;
    if (!live || !working || site.weld > 0 || !last || !this.fx.ready) return;
    // somebody is welding the newest piece
    site.weld = A.weld * rnd(0.4, 1.6);
    const [x, y, z] = this.at(plan, s.x, s.y, k, last, rnd(-0.5, 0.5), rnd(0.1, 0.9));
    this.fx.flash(x, y, z, 0.7, 0.1, 3);
    for (let i = 0; i < 4; i++) this.fx.spark(x, y, z, rnd(-2.5, 2.5), rnd(1, 4), rnd(-1, 3), rnd(0.2, 0.5), 0.03);
  }

  private hurt(s: Structure, site: Site, k: number, live: boolean, tone: number, dt: number, health: number): void {
    const D = ARENA.damage;
    const stage = D.stages.filter((v) => health < v).length - 1;
    if (stage < 0) return;
    const plan = PLANS[s.type];
    if (stage > 0 && s.built) {
      for (let i = 0; i < stage; i++) {
        for (const [turn, r, y, lean, size] of plan.scars[i]) {
          this.local.compose(this.v.set(0, y, r), this.q.setFromEuler(this.e.set(lean, 0, 0)), this.s.set(size, 1, size));
          this.m.makeRotationY(turn * STEP).scale(this.s.setScalar(k)).setPosition(s.x, 0, s.y).multiply(this.local);
          this.map.addScar(this.m, tone);
        }
      }
    }
    if (!live || !this.fx.ready) return;
    const big = this.size(s.look);
    site.fire -= dt;
    if (stage === 2 && site.fire <= 0) {
      site.fire = (D.flameEvery / big) * rnd(0.6, 1.4);
      const [fx, fy, fz] = plan.fires[Math.floor(rnd(0, plan.fires.length))];
      this.flame(s.x + fx * k, fy * k, s.y + fz * k, big);
    }
    site.puff -= dt;
    if (site.puff > 0) return;
    site.puff = (D.every[stage] / big) * rnd(0.7, 1.3);
    const [vx, vy, vz] = plan.vents[stage ? Math.floor(rnd(0, plan.vents.length)) : 0];
    this.smoke(s.x + (vx + rnd(-0.2, 0.2)) * k, vy * k, s.y + (vz + rnd(-0.2, 0.2)) * k, stage, big);
  }

  /** How much of a bunker's smoke and fire a smaller building makes. */
  private size(half: number): number {
    return Math.min(1, 0.35 + (0.65 * half) / BUNKER_HALF);
  }

  /** One puff of smoke, darker and larger at each stage. */
  private smoke(x: number, y: number, z: number, stage: number, scale: number): void {
    this.fx.puffs.spawn({
      sheet: SHEET.Puff, x, y, z, vx: rnd(-0.2, 0.2), vy: rnd(1.6, 2.4) + stage * 0.45, vz: -0.3, drag: 0.4, life: rnd(1.6, 2.4) + stage * 0.35,
      size: (0.7 + stage * 0.35) * scale, grow: (rnd(1.5, 2.2) + stage * 0.9) * scale, turn: rnd(-3, 3), spin: rnd(-0.3, 0.3), from: 0.02, to: 1,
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

  /** Call when a turret is dropped in at a spot in sight. */
  dropped(s: Structure): void {
    this.sites.set(s.id, { shown: 1, real: 1, lit: 99, drop: 0, puff: 0, fire: 0, weld: 0, seen: this.frame, live: true });
  }

  /** Height a turret still has to fall. Kicks up dust when it lands. */
  height(s: Structure, live: boolean, dt: number): number {
    const site = this.sites.get(s.id);
    const A = ARENA.dropIn;
    if (!site || site.drop >= A.seconds) {
      if (live && site && site.drop - dt < A.seconds) {
        const plan = PLANS[s.type];
        for (const slot of plan.order) if (slot.name === 'foot') this.thud(plan, s.x, s.y, s.look / plan.half, slot, 3, 5);
      }
      return 0;
    }
    return A.height * (1 - (site.drop / A.seconds) ** 2);
  }

  /** Call when a building is destroyed in sight. `s` is the structure as it was. */
  destroyed(s: Structure, col: readonly number[], tone: number, aim = 0): void {
    const plan = PLANS[s.type];
    const shown = s.built ? 1 : this.sites.get(s.id)?.shown ?? s.progress;
    this.sites.delete(s.id);
    const falls = plan.order.map((slot, index) => ({ slot, index })).filter(({ slot }) => s.type === ST.GunSite || slot.lands <= shown).map(({ slot, index }, i): Fall => {
      const d = plan.drop(slot, i);
      return {
        index, slot: slot.name === 'gun' ? { ...slot, yaw: -aim } : slot, to: d.to, turn: d.turn, hop: d.hop ?? 0, time: d.time ?? rnd(0.55, 0.8),
        delay: ARENA.collapse.burst + rnd(0, 0.16) + (d.delay ?? 0), from: slot.name === 'hull' ? 0.2 - LIFT_DEPTH * (1 - s.progress) : 0, thud: false,
      };
    });
    this.wrecks.push({
      type: s.type, plan, power: s.look / BUNKER_HALF, x: s.x, y: s.y, k: s.look / plan.half, half: s.look, col, symbol: s.type === ST.Bunker ? RING_SPAWN[s.ring] : 0,
      tone, age: 0, falls, burst: false, puff: 0, fire: 0,
    });
    if (!this.fx.ready) return;
    this.fx.flash(s.x, 1.6, s.y, 3.4 * this.size(s.look), 0.3, 30);
  }

  /** Draws the buildings that came down. `blocked` tells if something new stands on a spot. */
  wreckage(dt: number, inView: (x: number, y: number) => boolean, blocked: (x: number, y: number, half: number) => boolean): void {
    const C = ARENA.collapse;
    this.wrecks = this.wrecks.filter((w) => w.age < C.seconds);
    for (const w of this.wrecks) {
      w.age += dt;
      // a new building pushes the wreck out of the way
      if (w.age < C.seconds - C.sink && blocked(w.x, w.y, w.half)) w.age = C.seconds - C.sink;
      if (!inView(w.x, w.y)) continue;
      const sink = clamp((w.age - C.seconds + C.sink) / C.sink);
      const burn = smooth(clamp((w.age - C.burst) / C.char));
      const burnt = w.tone * (1 + (C.tone - 1) * burn);
      const char = 1 - (1 - C.paint) * burn;
      const paint = w.col.map((v) => v * char);
      if (!w.burst && w.age >= C.burst) {
        w.burst = true;
        this.blast(w);
      }
      // fire inside lights the slits until the walls are down
      this.map.openPieces(w.type, paint, burnt, w.symbol, charred(w.age < C.burst + 0.7 ? 1 : 0, burn));
      for (const f of w.falls) {
        const t = clamp((w.age - f.delay) / f.time);
        const drop = t * t;
        this.v.set(f.to[0] * t, f.from + f.to[1] * drop + f.hop * 4 * t * (1 - t) - C.depth * sink ** 1.5, f.to[2] * t);
        this.put(w.plan, f.slot, w.x, w.y, w.k, this.v, this.e.set(f.turn[0] * drop, f.turn[1] * t, f.turn[2] * drop), 1);
        this.map.addPiece(w.type, f.index, this.m);
        if (t < 1 || f.thud) continue;
        f.thud = true;
        this.thud(w.plan, w.x, w.y, w.k, f.slot, 3, 5, f.to);
      }
      this.ground(w.type, w.x, w.y, w.half, w.col, w.tone * (1 - sink), 0);
      this.smolder(w, dt);
    }
  }

  /** Shade on the floor around something that is not whole, and the line round a bunker's tile. */
  private ground(type: number, x: number, y: number, half: number, col: readonly number[], shade: number, line: number): void {
    if (type === ST.Bunker) this.map.addSite(x, y, half, col, shade, line);
    else this.shade(x, y, half, shade);
  }

  private blast(w: Wreck): void {
    const fx = this.fx;
    if (!fx.ready) return;
    const { x, y, half, power: p } = w;
    const r = half * 0.5;
    fx.flash(x, 1.8 * p, y, 6.5 * p, 0.45, 60 * p);
    fx.fireball(x, 0.53 * half, y, 6.5 * p, 1.9, 0, 0, 0, 1.0, 1.25);
    const n = Math.round(6 * p);
    for (let i = 0; i < n; i++) {
      const a = ((i + rnd(-0.3, 0.3)) * Math.PI * 2) / n;
      fx.fireball(x + Math.cos(a) * r * 1.25, rnd(0.27, 0.5) * half, y + Math.sin(a) * r * 1.25, rnd(2.4, 3.6) * p, rnd(1.3, 1.9), rnd(0, 0.35), Math.cos(a) * 1.6, Math.sin(a) * 1.6, rnd(0.8, 1.6), 1.15);
    }
    fx.dust.add({ x, z: y, radius: half * 2.9, life: 2.4, alpha: 0.75, color: this.fx.soil.dust });
    for (let i = 0; i < 26 * p; i++) {
      const a = rnd(0, Math.PI * 2);
      const v = rnd(3, 10) * (0.5 + 0.5 * p);
      fx.scrap.add(x + Math.cos(a) * r, 1.4 * p, y + Math.sin(a) * r, Math.cos(a) * v, rnd(3, 9), Math.sin(a) * v, [rnd(0.12, 0.5) * (0.4 + 0.6 * p), rnd(0.04, 0.1), rnd(0.1, 0.34)], rnd(4, 9));
    }
    for (let i = 0; i < 60 * p; i++) {
      const a = rnd(0, Math.PI * 2);
      const v = rnd(3, 17) * (0.5 + 0.5 * p);
      fx.spark(x, 1.6 * p, y, Math.cos(a) * v, rnd(2, 13), Math.sin(a) * v, rnd(0.2, 1.1), 0.045);
    }
    fx.scorch(x, y, half * 1.5, 38, 0.9);
  }

  /** Smoke and small fires that die down while the wreck cools. */
  private smolder(w: Wreck, dt: number): void {
    const C = ARENA.collapse;
    const heat = 1 - w.age / (C.seconds - C.sink);
    if (heat <= 0 || w.age < 0.6) return;
    if (!this.fx.ready) return;
    const spot = (): [number, number] => {
      const a = rnd(0, Math.PI * 2);
      const r = rnd(0, 0.6) * w.half;
      return [w.x + Math.cos(a) * r, w.y + Math.sin(a) * r];
    };
    w.fire -= dt;
    if (w.fire <= 0 && heat > 0.2) {
      w.fire = (ARENA.damage.flameEvery * rnd(0.6, 1.4)) / (heat * w.power);
      const [x, z] = spot();
      this.flame(x, 0.35, z, (0.6 + 0.5 * heat) * this.size(w.half));
    }
    w.puff -= dt;
    if (w.puff > 0) return;
    w.puff = (0.14 + (1 - heat) * 0.3) / w.power;
    const [x, z] = spot();
    this.smoke(x, 0.6, z - 0.8, heat > 0.6 ? 1 : 0, this.size(w.half));
  }

  /** Dust and sparks where a piece meets the ground. */
  private thud(plan: Blueprint, x: number, y: number, k: number, slot: Slot, puffs: number, sparks: number, shift?: Drop['to']): void {
    if (!this.fx.ready) return;
    for (let i = 0; i < puffs; i++) {
      const [px, , pz] = this.at(plan, x, y, k, slot, rnd(-0.8, 0.8), 0, shift);
      this.fx.puffs.spawn({
        sheet: SHEET.Puff, x: px, y: 0.15, z: pz, vx: (px - x) * rnd(0.2, 0.6), vy: rnd(0.2, 0.6), vz: (pz - y) * rnd(0.2, 0.6), drag: 2.5, life: rnd(0.7, 1.3),
        size: rnd(0.4, 0.8), grow: rnd(0.7, 1.4), turn: rnd(-3, 3), from: 0.1, to: 1, alpha: 0.4, color: this.fx.soil.dust,
      });
    }
    for (let i = 0; i < sparks; i++) {
      const [px, py, pz] = this.at(plan, x, y, k, slot, rnd(-0.8, 0.8), 0.3, shift);
      this.fx.spark(px, py, pz, rnd(-3, 3), rnd(1, 4), rnd(-3, 3), rnd(0.15, 0.4), 0.03);
    }
  }

  /** World position of a point on a piece: `along` sideways and `up` from its pivot. */
  private at(plan: Blueprint, x: number, y: number, k: number, slot: Slot, along: number, up: number, [dx, dy, dz]: Drop['to'] = [0, 0, 0]): [number, number, number] {
    const [, py, pz] = plan.pieces[slot.name].pivot;
    const c = Math.cos(slot.yaw ?? 0);
    const s = Math.sin(slot.yaw ?? 0);
    const sx = (slot.x ?? 0) + along + dx;
    const sz = pz + dz;
    return [x + (c * sx + s * sz) * k, Math.max(0.1, (py + up + dy) * k), y + (c * sz - s * sx) * k];
  }

  /** Sets `m` to a piece of the building at (x, y), shifted and turned in its own frame. */
  private put(plan: Blueprint, slot: Slot, x: number, y: number, k: number, shift: Vector3, turn: Euler, size: number): void {
    const [px, py, pz] = plan.pieces[slot.name].pivot;
    this.local.compose(shift.set(shift.x + px + (slot.x ?? 0), shift.y + py, shift.z + pz), this.q.setFromEuler(turn), this.s.setScalar(Math.max(0.001, size)));
    this.m.makeRotationY(slot.yaw ?? 0).scale(this.s.setScalar(k)).setPosition(x, 0, y).multiply(this.local);
  }
}
