import { GAME_SPEED, LIMITS, SIEGE, UT } from '../../../config';
import type { Game } from '../../../game';
import type { SimEvent } from '../../../sim/entities';
import type { Garrison } from '../arena/garrison';
import { SPRITE, rgb } from '../layers';
import { Casings } from './casings';
import { PALE, SMOKE, rnd, type FxKit } from './kit';
import { SHEET } from './puffs';
import { FX, SHOT, type ShotLook } from './style';

type Hit = Extract<SimEvent, { t: 'hit' }>;

/** A path that stays in the air for a moment after a shot. */
interface Line {
  ax: number; ay: number; az: number;
  bx: number; by: number; bz: number;
  arc: number;
  steps: number;
  /** Seconds the shot itself needs to cover the path. */
  travel: number;
  seconds: number;
  width: number;
  alpha: number;
  col: readonly number[];
  age: number;
}

interface Pop { x: number; y: number; z: number; size: number; seconds: number; age: number }

/** A shot that hit the moment it was fired, on its way for the eye. */
interface Quick { ev: Hit; kind: number; from: Muzzle; age: number }

/** Tip of the gun a shot left: x, y and height. */
type Muzzle = readonly [number, number, number] | null;

const WHITE = [1, 1, 1] as const;
const MAX_LINES = 700;
const MAX_POPS = 700;
const MAX_QUICK = 700;

const shotOf = (type: number, struct: boolean, turret: boolean) => (turret ? SHOT.Turret : struct && type === UT.Raider ? SHOT.Charge : FX.byUnit[type]);

/**
 * Shots in the air and what happens where they land, for everything but the Howitzer's own gun and blast. Each weapon
 * has its own shape, so a glance tells what is shooting, and its owner's color, so it tells who.
 * Only draws: who shoots, what is hit and when something that flies lands come from the simulation.
 */
export class Weapons {
  readonly casings = new Casings();
  private lines: Line[] = [];
  private pops: Pop[] = [];
  private quick: Quick[] = [];
  /** Launch point of the projectile last seen in each slot, to notice new ones. */
  private known = new Float32Array(LIMITS.maxProjectiles * 2).fill(-1);
  // path of the projectile being drawn
  private a = [0, 0, 0];
  private b = [0, 0, 0];

  constructor(private kit: FxKit) {}

  reset(): void {
    this.lines.length = this.pops.length = this.quick.length = 0;
    this.known.fill(-1);
    this.casings.reset();
  }

  /** `from`: the gun in a bunker's slit that fired, if it was one. */
  onEvent(ev: SimEvent, game: Game, team: ReadonlyArray<readonly number[]>, from: Muzzle): boolean {
    if (ev.t === 'shot') {
      const u = ev.unit >= 0 ? game.world.units[ev.unit] : null;
      if (u && u.inside < 0 && game.isVisibleAt(u.x, u.y)) this.casings.eject(u.type, u.x, u.y, u.facing, this.kit.clock);
      return false;
    }
    if (ev.t !== 'hit') return false;
    if (ev.type === UT.Howitzer) {
      if (ev.arc) this.lob(ev, team[ev.owner]);
      return false;
    }
    const kind = shotOf(ev.type, ev.struct, ev.turret) ?? SHOT.Rifle;
    if (!ev.instant) this.arrive(ev, kind, game);
    else if (this.quick.length < MAX_QUICK && (this.kit.onView(ev.x, ev.y) || this.kit.onView(ev.sx, ev.sy))) this.quick.push({ ev, kind, from, age: 0 });
    return true;
  }

  private arrive(ev: Hit, kind: number, game: Game): void {
    if (!game.isVisibleAt(ev.x, ev.y)) return;
    // marks are left off screen too, so they are there when the player looks
    const S = FX.hits[kind].scuff;
    if (S && this.kit.ready) this.kit.scuff(ev.x + rnd(-0.6, 0.6), ev.y + rnd(-0.6, 0.6), S.radius * rnd(0.85, 1.15), S.alpha);
    if (this.kit.onView(ev.x, ev.y)) this.land(ev, kind, game.cam.zoom);
  }

  // ------------------------------------------------------------------ in the air

  draw(game: Game, alpha: number, dt: number, team: ReadonlyArray<readonly number[]>, garrison: Garrison | null, howitzer: boolean): void {
    const w = game.world;
    const kit = this.kit;
    const px = 1 / game.cam.zoom;
    const see = (x: number, y: number) => kit.onView(x, y) && game.isVisibleAt(x, y);
    for (let i = 0; i < w.projHigh; i++) {
      const p = w.projectiles[i];
      if (!p.alive) {
        this.known[i * 2] = -1;
        continue;
      }
      if (p.srcType === UT.Howitzer && howitzer) continue;
      const x = p.px + (p.x - p.px) * alpha;
      const y = p.py + (p.y - p.py) * alpha;
      const kind = shotOf(p.srcType, p.targetIsStruct, p.fromTurret) ?? SHOT.Slug;
      const look = FX.shots[kind];
      const slit = garrison?.shot(i, p, p.sx, p.sy, 0);
      const total = this.path(p.sx, p.sy, p.tx, p.ty, p.targetIsStruct, look, slit ? [p.sx + slit[0], p.sy + slit[1], slit[2]] : null);
      if (this.known[i * 2] !== p.sx || this.known[i * 2 + 1] !== p.sy) {
        this.known[i * 2] = p.sx;
        this.known[i * 2 + 1] = p.sy;
        this.launched(look, total / (p.speed * GAME_SPEED), team[p.owner], game.cam.zoom);
      }
      if (!see(x, y)) continue;
      const flown = Math.hypot(x - p.sx, y - p.sy);
      const q = flown / Math.max(0.01, flown + Math.hypot(p.tx - x, p.ty - y));
      this.shot(look, q, total, team[p.owner], px);
    }
    this.drawQuick(game, dt, team, px, see);
    this.drawLines(dt, px, see);
    this.drawPops(dt, px);
    this.casings.update(kit.clock, game.cam.zoom * kit.pixelRatio);
  }

  /** Shots that hit at once: the streak runs to the target in a moment, and what it does there shows when it arrives. */
  private drawQuick(game: Game, dt: number, team: ReadonlyArray<readonly number[]>, px: number, see: (x: number, y: number) => boolean): void {
    let keep = 0;
    for (const s of this.quick) {
      const { ev } = s;
      const look = FX.shots[s.kind];
      const total = this.path(ev.sx, ev.sy, ev.x, ev.y, ev.struct, look, s.from);
      const first = !s.age;
      if (first) this.launched(look, FX.quick, team[ev.owner], game.cam.zoom);
      s.age += dt;
      // even at a low frame rate every shot shows once on its way
      const q = first ? Math.min(0.5, s.age / FX.quick) : s.age / FX.quick;
      if (q >= 1) {
        this.arrive(ev, s.kind, game);
        continue;
      }
      this.quick[keep++] = s;
      if (see(ev.sx + (ev.x - ev.sx) * q, ev.sy + (ev.y - ev.sy) * q)) this.shot(look, q, total, team[ev.owner], px);
    }
    this.quick.length = keep;
  }

  /** Works out where the shot really starts and ends: at the gun, and on the near side of its target. Returns how far that is. */
  private path(sx: number, sy: number, tx: number, ty: number, struct: boolean, look: ShotLook, from: Muzzle): number {
    const d = Math.hypot(tx - sx, ty - sy) || 1;
    const dx = (tx - sx) / d;
    const dz = (ty - sy) / d;
    const { a, b } = this;
    if (from) {
      a[0] = from[0]; a[1] = from[2]; a[2] = from[1];
    } else {
      a[0] = sx - dz * look.side; a[1] = look.height; a[2] = sy + dx * look.side;
    }
    const near = struct ? 0 : Math.min(FX.hitDepth, d * 0.5);
    b[0] = tx - dx * near; b[1] = FX.hitHeight; b[2] = ty - dz * near;
    return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  }

  /** `travel`: seconds until the shot whose path was just worked out arrives. */
  private launched(look: ShotLook, travel: number, col: readonly number[], zoom: number): void {
    const [ax, ay, az] = this.a;
    const [bx, by, bz] = this.b;
    if (look.line) {
      const arc = look.arc ?? 0;
      this.line({ ax, ay, az, bx, by, bz, arc, steps: arc ? 8 : 4, travel, seconds: look.line.seconds, width: look.line.width, alpha: look.line.alpha, col, age: 0 });
    }
    const kit = this.kit;
    if (!look.smoke || !kit.wisps || !kit.ready || zoom < FX.detailZoom || kit.puffs.count > 450 || !kit.seen(ax, az)) return;
    for (let k = 0; k < look.smoke; k++) {
      const q = 0.12 + (k + Math.random() * 0.6) * 0.2;
      kit.puffs.spawn({
        sheet: SHEET.Puff, x: ax + (bx - ax) * q, y: ay, z: az + (bz - az) * q, vy: 0.3, delay: travel * q, life: rnd(0.45, 0.7), size: 0.28, grow: 0.5,
        turn: rnd(-3, 3), from: 0.2, to: 1, alpha: 0.2, color: PALE,
      });
    }
  }

  private shot(look: ShotLook, q: number, total: number, col: readonly number[], px: number): void {
    const [ax, ay, az] = this.a;
    const [bx, by, bz] = this.b;
    const L = Math.hypot(bx - ax, bz - az) || 1;
    const rx = -(bz - az) / L;
    const rz = (bx - ax) / L;
    const width = Math.max(FX.minWidthPx * px, look.width);
    const s = this.kit.streaks;
    for (const c of look.pieces) {
      const head = q * total - c.back;
      if (head <= 0) continue;
      const k = head / total;
      const j = Math.max(0, head - c.length) / total;
      // side by side bolts close in on one point
      const sk = c.side * (1 - k * 0.6);
      const sj = c.side * (1 - j * 0.6);
      const up = look.arc ? look.arc * 4 * k * (1 - k) : 0;
      const x = ax + (bx - ax) * k + rx * sk;
      const y = ay + (by - ay) * k + up;
      const z = az + (bz - az) * k + rz * sk;
      const tx = ax + (bx - ax) * j + rx * sj;
      const ty = ay + (by - ay) * j + up;
      const tz = az + (bz - az) * j + rz * sj;
      s.add(SPRITE.Soft, tx, ty, tz, x, y, z, width * 1.7, col, 1);
      s.add(SPRITE.Solid, (tx + x) / 2, (ty + y) / 2, (tz + z) / 2, x, y, z, width * look.core, WHITE, 0.8);
    }
  }

  private line(l: Line): void {
    if (this.lines.length < MAX_LINES) this.lines.push(l);
  }

  /** The path of a deployed Howitzer's shell. It lands the moment it is fired, so nothing flies, but the trail shows whose gun it was. */
  private lob(ev: Hit, col: readonly number[]): void {
    const d = Math.hypot(ev.x - ev.sx, ev.y - ev.sy);
    const L = FX.lob;
    this.line({
      ax: ev.sx, ay: SIEGE.deployed.muzzleHeight, az: ev.sy, bx: ev.x, by: 0.2, bz: ev.y,
      arc: d * SIEGE.deployed.arc, steps: L.steps, travel: 0, seconds: L.seconds, width: L.width, alpha: L.alpha, col, age: 0,
    });
  }

  private drawLines(dt: number, px: number, see: (x: number, y: number) => boolean): void {
    const s = this.kit.streaks;
    let keep = 0;
    for (const l of this.lines) {
      const since = l.age - l.travel;
      l.age += dt;
      if (since >= l.seconds) continue;
      this.lines[keep++] = l;
      const reach = l.travel > 0 ? Math.min(1, (l.age - dt) / l.travel) : 1;
      const k = Math.max(0, since) / l.seconds;
      const width = Math.max(px * 0.9, l.width * (1 + k * 0.6));
      // the end by the gun is faint and goes first, so the last thing to be seen is the hit; parts in the fog stay hidden
      const strength = l.alpha * (1 - k) ** 1.2;
      const from = k * reach;
      let x = l.ax + (l.bx - l.ax) * from, y = l.ay + (l.by - l.ay) * from + l.arc * 4 * from * (1 - from), z = l.az + (l.bz - l.az) * from;
      let before = strength * FX.trail.start;
      for (let i = 1; i <= l.steps; i++) {
        const share = i / l.steps;
        const f = from + (reach - from) * share;
        const nx = l.ax + (l.bx - l.ax) * f;
        const ny = l.ay + (l.by - l.ay) * f + l.arc * 4 * f * (1 - f);
        const nz = l.az + (l.bz - l.az) * f;
        const a = strength * (FX.trail.start + (1 - FX.trail.start) * share ** FX.trail.rise);
        if (a > 0.01 && see((x + nx) / 2, (z + nz) / 2)) s.add(SPRITE.Trail + before / a, x, y, z, nx, ny, nz, width, l.col, a);
        x = nx; y = ny; z = nz;
        before = a;
      }
    }
    this.lines.length = keep;
  }

  // ------------------------------------------------------------------ where it lands

  private land(ev: Hit, kind: number, zoom: number): void {
    const H = FX.hits[kind];
    const kit = this.kit;
    const d = Math.hypot(ev.x - ev.sx, ev.y - ev.sy) || 1;
    const dx = (ev.x - ev.sx) / d;
    const dz = (ev.y - ev.sy) / d;
    const near = ev.struct ? 0 : FX.hitDepth;
    const x = ev.x - dx * near;
    const z = ev.y - dz * near;
    const y = FX.hitHeight + rnd(-0.15, 0.25);
    for (let i = 0; i < H.pop.count; i++) {
      const side = H.pop.count > 1 ? (i - 0.5) * 0.5 : 0;
      if (this.pops.length < MAX_POPS) this.pops.push({ x: x - dz * side, y, z: z + dx * side, size: H.pop.size * rnd(0.8, 1.2), seconds: H.pop.seconds, age: i * -0.03 });
    }
    if (kind === SHOT.Charge) this.charge(x, z);
    if (zoom >= FX.detailZoom) {
      for (let i = 0; i < H.sparks; i++) {
        const v = rnd(0.4, 1) * H.sparkSpeed;
        const a = Math.atan2(-dz * H.sparkWay, -dx * H.sparkWay) + rnd(-0.75, 0.75) * (H.sparkWay > 0 ? 1.3 : 0.45);
        kit.spark(x, y, z, Math.cos(a) * v, rnd(0.8, 4), Math.sin(a) * v, rnd(0.1, 0.3), 0.04);
      }
      if (H.ring && !ev.struct) kit.ring(x, z, H.ring.radius, H.ring.seconds, H.ring.alpha);
      if (H.smoke && kit.wisps && kit.ready && kit.puffs.count < 450) {
        kit.puffs.spawn({
          sheet: SHEET.Puff, x, y: y - 0.2, z, vx: -dx * 0.6, vy: 0.7, vz: -dz * 0.6, life: rnd(0.45, 0.75), size: 0.4, grow: 0.8, turn: rnd(-3, 3), from: 0.08, to: 0.95,
          alpha: 0.34, color: SMOKE, fadeTo: PALE,
        });
      }
    }
  }

  private charge(x: number, z: number): void {
    const C = FX.charge;
    const kit = this.kit;
    kit.flash(x, 0.8, z, C.flash, 0.1, 10);
    if (!kit.ready) return;
    kit.fireball(x, 0.8, z, C.size, C.seconds);
    kit.dust.add({ x, z, radius: C.dust, life: 0.8, alpha: 0.4, color: kit.soil.dust });
  }

  private drawPops(dt: number, px: number): void {
    const s = this.kit.streaks;
    const col = rgb(FX.popColor);
    let keep = 0;
    for (const p of this.pops) {
      const k = p.age / p.seconds;
      p.age += dt;
      if (k >= 1) continue;
      this.pops[keep++] = p;
      if (k < 0) continue;
      const size = Math.max(2 * px, p.size * (1 - 0.5 * k));
      s.add(SPRITE.Soft, p.x, p.y, p.z, p.x, p.y, p.z, size, col, 0.9 * (1 - k * 0.7));
    }
    this.pops.length = keep;
  }
}
