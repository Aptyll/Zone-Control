import { PointLight, type Scene } from 'three';
import type { Game } from '../../../game';
import { DECAL, DecalLayer, SPRITE, SpriteLayer, rgb } from '../layers';
import { loadFlipbook, loadGroundMarks } from '../forge/siege/asset';
import { LOOK } from '../forge/siege/look';
import { rockChunks, scrapChunks, type ChunkLayer } from './debris';
import { DustLayer } from './dust';
import { MARK, MarkLayer, type Mark } from './marks';
import { PuffLayer, SHEET } from './puffs';
import { FX } from './style';

/** What explosions throw up from the ground, and whether wheels leave tracks in it. */
export interface Soil {
  dust: readonly [number, number, number];
  dirt: readonly [number, number, number];
  tracks: boolean;
}

type Tint = readonly [number, number, number];
interface Spark { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; width: number; hot: number }
interface Flash { x: number; y: number; z: number; age: number; life: number; size: number; power: number; color: Tint }
interface Ring { x: number; z: number; radius: number; seconds: number; alpha: number; age: number }

export const SMOKE = [0.090, 0.096, 0.106] as const;
export const PALE = [0.31, 0.32, 0.335] as const;
export const SOOT = [0.046, 0.049, 0.056] as const;
export const ASH = [0.17, 0.165, 0.16] as const;
const WARM = [1.0, 0.62, 0.28] as const;
export const EMBER = [1.0, 0.36, 0.09] as const;
const HOT = [1.0, 0.84, 0.55] as const;

export const rnd = (a: number, b: number) => a + Math.random() * (b - a);
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

const SCORCHES = [MARK.ScorchA, MARK.ScorchB, MARK.ScorchC, MARK.ScorchD];

const MAX_SPARKS = 1100;
const MAX_FLASHES = 300;
const MAX_RINGS = 300;

/**
 * Smoke, fire, dust, sparks, rubble, flashes and ground marks, shared by everything that shoots, burns or blows up.
 * Each kind is one draw call. Purely visual, and nothing here glows unless something just happened.
 *
 * Per frame: `begin`, then whatever draws effects, then `end`. Until `ready`, the picture files are still loading.
 */
export class FxKit {
  ready = false;
  puffs!: PuffLayer;
  marks!: MarkLayer;
  rocks!: ChunkLayer;
  scrap!: ChunkLayer;
  readonly dust = new DustLayer();
  /** Bright lines and points, for this frame only. */
  readonly streaks = new SpriteLayer(MAX_SPARKS * 2 + 6000, true);
  /** Rings of pushed air. They lie on the floor, under units. */
  private rings: Ring[] = [];
  private ringLayer = new DecalLayer(MAX_RINGS, false);
  /** Only the quarry uses these two. In the arena, ThreeView.flash lights the floor. */
  private floor: DecalLayer | null = null;
  private lamps: PointLight[] = [];
  private scuffs = new Map<number, Mark>();
  /** Places shown whatever the fog hides, for blasts that everyone sees. */
  private open: Array<{ x: number; z: number; r: number; until: number }> = [];
  private sparks: Spark[] = [];
  private spare: Spark[] = [];
  private flashes: Flash[] = [];
  /** Whether single shots and hits leave a little smoke. */
  wisps = true;
  /** Drawn pixels per CSS pixel, which is lower at lower graphics quality. */
  pixelRatio = 1;
  /** Seconds of effect time. */
  clock = 0;
  private dt = 0;
  /** On screen, whatever the fog hides. */
  onView: (x: number, z: number) => boolean = () => false;
  /** On screen and in sight of the player. */
  seen: (x: number, z: number) => boolean = () => false;

  constructor(private scene: Scene, readonly soil: Soil, lamps: boolean) {
    if (lamps) {
      this.lamps = [new PointLight('#ffb066', 0, 14, 1.6), new PointLight('#ffb066', 0, 14, 1.6)];
      this.floor = new DecalLayer(MAX_FLASHES, true);
      this.floor.mesh.renderOrder = 6;
      scene.add(...this.lamps, this.floor.mesh);
    }
    this.ringLayer.mesh.renderOrder = 1.5;
    this.dust.mesh.renderOrder = 4.8;
    this.streaks.mesh.renderOrder = 7;
    scene.add(this.dust.mesh, this.ringLayer.mesh, this.streaks.mesh);
  }

  async load(): Promise<void> {
    const [blast, puff, flash, ground] = await Promise.all([loadFlipbook('blast'), loadFlipbook('puff'), loadFlipbook('flash'), loadGroundMarks()]);
    this.puffs = new PuffLayer({ blast, puff, flash });
    this.marks = new MarkLayer(ground, LOOK.tracks.max + LOOK.scorch.max);
    this.rocks = rockChunks();
    this.scrap = scrapChunks();
    this.marks.mesh.renderOrder = 1;
    this.puffs.mesh.renderOrder = 5.5;
    this.scene.add(this.puffs.mesh, this.marks.mesh, this.rocks.mesh, this.scrap.mesh);
    this.ready = true;
  }

  reset(): void {
    this.sparks.length = this.flashes.length = this.rings.length = this.open.length = 0;
    this.scuffs.clear();
    this.dust.clear();
    if (!this.ready) return;
    this.puffs.clear();
    this.marks.clear();
    this.rocks.clear();
    this.scrap.clear();
  }

  begin(game: Game, dt: number): void {
    this.clock += dt;
    this.dt = dt;
    const b = game.cam.bounds(7);
    this.onView = (x, z) => x > b.x0 && x < b.x1 && z > b.y0 && z < b.y1;
    this.seen = (x, z) => this.onView(x, z) && (game.isVisibleAt(x, z) || this.isOpen(x, z));
    for (let i = this.open.length - 1; i >= 0; i--) if (this.open[i].until < this.clock) this.open.splice(i, 1);
    this.streaks.begin();
    this.floor?.begin();
    this.ringLayer.begin();
  }

  end(): void {
    if (this.ready) {
      this.dust.update(this.dt, this.seen);
      this.puffs.update(this.dt);
      this.puffs.upload(this.seen);
      this.marks.upload(this.clock, this.onView);
      this.rocks.update(this.dt, this.seen);
      this.scrap.update(this.dt, this.seen);
    }
    this.drawSparks();
    this.drawFlashes();
    this.drawRings();
    this.streaks.end();
    this.floor?.end();
    this.ringLayer.end();
  }

  // ------------------------------------------------------------------ things to set off

  spark(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, width: number, hot = 1): void {
    if (this.sparks.length >= MAX_SPARKS) return;
    const s = this.spare.pop() ?? ({} as Spark);
    s.x = x; s.y = y; s.z = z; s.vx = vx; s.vy = vy; s.vz = vz;
    s.age = 0; s.life = life; s.width = width; s.hot = hot;
    this.sparks.push(s);
  }

  /** A blink of light that also falls on the floor. The strongest two at any moment light models too, by `power`. */
  flash(x: number, y: number, z: number, size: number, life: number, power: number, color: Tint = WARM): void {
    if (this.flashes.length < MAX_FLASHES) this.flashes.push({ x, y, z, size, life, power, color, age: 0 });
  }

  /** Air pushed outward along the floor. */
  ring(x: number, z: number, radius: number, seconds: number, alpha: number): void {
    if (this.rings.length < MAX_RINGS) this.rings.push({ x, z, radius, seconds, alpha, age: 0 });
  }

  /** Shows effects in a circle for a while even where the player has no sight. */
  uncover(x: number, z: number, r: number, seconds: number): void {
    this.open.push({ x, z, r, until: this.clock + seconds });
  }

  private isOpen(x: number, z: number): boolean {
    for (const o of this.open) if ((o.x - x) ** 2 + (o.z - z) ** 2 < o.r * o.r) return true;
    return false;
  }

  /** A small smudge. Each patch of floor holds one, which gets renewed and a little darker, never a pile of them. */
  scuff(x: number, z: number, radius: number, alpha: number): void {
    const S = FX.scuff;
    const key = Math.floor(x / S.cell) * 4096 + Math.floor(z / S.cell);
    const old = this.scuffs.get(key);
    if (old && this.clock - old.born < old.seconds - S.fade * 0.5) {
      old.born = this.clock - 1;
      old.heat = 0;
      old.alpha = Math.min(S.maxAlpha, old.alpha + 0.05);
      old.hx = Math.max(old.hx, radius);
      old.hz = Math.max(Math.abs(old.hz), radius) * Math.sign(old.hz);
      return;
    }
    const mark: Mark = {
      kind: SCORCHES[Math.floor(Math.random() * 4)], x, z, hx: radius, hz: radius * (Math.random() < 0.5 ? -1 : 1), rot: rnd(0, 6.28), born: this.clock,
      seconds: S.seconds, fade: S.fade, alpha, heat: S.heat, rise: 0.12,
    };
    this.scuffs.set(key, mark);
    this.marks.add(mark);
  }

  /** One burst of burning gas and soot in the same volume: it glows in the folds, then cools to grey. With `to` under 1 it fades while still burning. */
  fireball(x: number, y: number, z: number, size: number, life: number, delay = 0, vx = 0, vz = 0, vy = 0.7, heat = 1.2, to = 1): void {
    this.puffs.spawn({
      sheet: SHEET.Blast, x, y, z, vx, vy, vz, drag: 1.8, delay, life, size, grow: size * 0.42, turn: rnd(-0.7, 0.7), spin: rnd(-0.12, 0.12), from: 0.01, to,
      color: SOOT, fadeTo: ASH, heat,
    });
  }

  /** Earth thrown out in jagged fingers: each is a string of puffs laid along one ballistic arc, thinner toward the tip. */
  streamer(x: number, z: number, angle: number, out: number, up: number, k: number): void {
    const n = 7;
    for (let i = 0; i < n; i++) {
      const t = 0.03 + i * 0.045;
      const f = i / (n - 1);
      this.puffs.spawn({
        sheet: SHEET.Puff, x: x + Math.cos(angle) * out * t, y: 0.15 + up * t - 6 * t * t, z: z + Math.sin(angle) * out * t,
        vx: Math.cos(angle) * out * 0.35, vz: Math.sin(angle) * out * 0.35, vy: up * 0.25 - 3 * t, lift: -3.5, drag: 1.6,
        delay: t * 0.7, life: rnd(0.55, 0.95) * (1.1 - 0.3 * f), size: lerp(0.62, 0.16, f) * k, grow: lerp(1.0, 0.45, f) * k, turn: rnd(-3, 3), from: 0.04, to: 0.42,
        alpha: lerp(0.62, 0.36, f), color: this.soil.dirt, fadeTo: this.soil.dirt,
      });
    }
  }

  /** The burn appears under the dust, so nobody sees it switch on. */
  scorch(x: number, z: number, radius: number, seconds: number, alpha: number): void {
    this.marks.add({
      kind: SCORCHES[Math.floor(Math.random() * 4)], x, z, hx: radius, hz: radius * (Math.random() < 0.5 ? -1 : 1) * rnd(0.88, 1), rot: rnd(0, 6.28), born: this.clock,
      seconds, fade: LOOK.scorch.fade, alpha, heat: LOOK.scorch.emberSeconds, rise: 0.22,
    });
  }

  private drawSparks(): void {
    const { dt, seen } = this;
    let k = 0;
    for (const s of this.sparks) {
      s.age += dt;
      if (s.age >= s.life) {
        this.spare.push(s);
        continue;
      }
      this.sparks[k++] = s;
      const drag = Math.exp(-2.2 * dt);
      s.vx *= drag; s.vz *= drag;
      s.vy = s.vy * drag - 14 * dt;
      s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
      if (s.y < 0.03) { s.y = 0.03; s.vy *= -0.35; }
      if (!seen(s.x, s.z)) continue;
      const f = 1 - s.age / s.life;
      // a bright head and a thinner, dimmer tail; both get longer with speed
      const len = 0.022;
      const w = s.width * (0.45 + 0.55 * f);
      const mx = s.x - s.vx * len, my = s.y - s.vy * len, mz = s.z - s.vz * len;
      this.streaks.add(SPRITE.Solid, mx, my, mz, s.x, s.y, s.z, w, f > 0.6 ? HOT : EMBER, f * s.hot);
      this.streaks.add(SPRITE.Solid, mx - s.vx * len * 1.3, my - s.vy * len * 1.3, mz - s.vz * len * 1.3, mx, my, mz, w * 0.5, EMBER, 0.55 * f * s.hot);
    }
    this.sparks.length = k;
  }

  private drawRings(): void {
    const col = rgb(FX.ringColor);
    let keep = 0;
    for (const r of this.rings) {
      const k = r.age / r.seconds;
      r.age += this.dt;
      if (k >= 1) continue;
      this.rings[keep++] = r;
      if (!this.seen(r.x, r.z)) continue;
      const rad = r.radius * (0.25 + 0.75 * (1 - (1 - k) ** 2));
      this.ringLayer.add(DECAL.Ring, r.x, 0.055, r.z, rad, col, r.alpha * (1 - k), 1, 0.3 * (1 - k) + 0.06);
    }
    this.rings.length = keep;
  }

  private drawFlashes(): void {
    const { dt, seen } = this;
    let brightest: Flash[] = [];
    this.flashes = this.flashes.filter((f) => (f.age += dt) < f.life + dt);
    for (const f of this.flashes) {
      const v = Math.max(0, 1 - (f.age - dt) / f.life) ** 1.6;
      if (v <= 0 || !seen(f.x, f.z)) continue;
      this.floor?.add(DECAL.Disc, f.x, 0.06, f.z, f.size * 1.15, f.color, 0.34 * v, 1, 0);
      this.streaks.add(SPRITE.Soft, f.x, f.y, f.z, f.x, f.y, f.z, f.size * 0.75, f.color, 0.5 * v);
      this.streaks.add(SPRITE.Soft, f.x, f.y, f.z, f.x, f.y, f.z, f.size * 0.34, HOT, 0.9 * v);
      brightest.push(f);
    }
    brightest = brightest.sort((a, b) => b.power * (1 - b.age / b.life) - a.power * (1 - a.age / a.life)).slice(0, this.lamps.length);
    this.lamps.forEach((l, i) => {
      const f = brightest[i];
      l.intensity = f ? f.power * Math.max(0, 1 - (f.age - dt) / f.life) ** 1.4 : 0;
      if (f) l.position.set(f.x, f.y + 0.9, f.z);
    });
  }
}
