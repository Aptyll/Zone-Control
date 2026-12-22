import { InstancedMesh, Matrix4, PointLight, Quaternion, Vector3, type Scene, type Texture } from 'three';
import { DT, SIEGE, UT } from '../../../../config';
import type { Game } from '../../../../game';
import type { SimEvent, Unit } from '../../../../sim/entities';
import { angleDiff } from '../../../../sim/world';
import { DECAL, DecalLayer, SPRITE, SpriteLayer } from '../../layers';
import { loadFlipbook, loadHowitzer, loadGroundMarks, type HowitzerAsset } from './asset';
import { casings, rockChunks, scrapChunks, shellMesh, type ChunkLayer } from './debris';
import { LOOK } from './look';
import { MARK, MarkLayer } from './marks';
import { PuffLayer, SHEET } from './puffs';
import { TankLayer, type TankPose } from './tankLayer';

/** Remembered between frames for each Howitzer on the map. */
interface Rig {
  x: number;
  z: number;
  hull: number;
  siege: number;
  lift: number;
  wheelL: number;
  wheelR: number;
  speed: number;
  pitch: number;
  pitchV: number;
  roll: number;
  rollV: number;
  shot: number; // lastShotTick already handled
  shots: number;
  shotSiege: number;
  tread: number;
  dust: number;
  smoke: number;
  seen: number;
}

interface Wreck extends TankPose {
  born: number;
  smoke: number;
}

interface Spark { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; width: number; hot: number }
interface Flash { x: number; y: number; z: number; age: number; life: number; size: number; power: number }

const DUST = [0.235, 0.195, 0.150] as const;
const DIRT = [0.105, 0.080, 0.060] as const;
const SMOKE = [0.105, 0.100, 0.097] as const;
const PALE = [0.33, 0.32, 0.31] as const;
const SOOT = [0.055, 0.052, 0.052] as const;
const WARM = [1.0, 0.62, 0.28] as const;
const HOT = [1.0, 0.84, 0.55] as const;
const BLACK = [0, 0, 0] as const;

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const ease = (t: number) => t * t * (3 - 2 * t);
const lerpAngle = (a: number, b: number, k: number) => a + angleDiff(a, b) * k;

/** Extra elevation for a distance, radians: short shots go up steeply, long ones flatten out. */
function liftFor(d: number): number {
  const { near, far } = LOOK.elevation;
  const { minRange, range } = SIEGE.deployed;
  const k = Math.min(1, Math.max(0, (d - minRange) / (range - minRange)));
  return (lerp(near, far, k) * Math.PI) / 180;
}

const m4 = new Matrix4();
const v3 = new Vector3();
const dir = new Vector3();
const quat = new Quaternion();
const one = new Vector3(1, 1, 1);
const X = new Vector3(1, 0, 0);

/**
 * Draws Howitzers, their shells and everything they do to the ground, under `?art=forge`.
 * It only reads the simulation. If the files are still loading (or fail), `ready` stays false and the
 * caller keeps drawing the default Howitzer.
 */
export class SiegeArt {
  ready = false;
  private asset!: HowitzerAsset;
  private tanks!: TankLayer;
  private puffs!: PuffLayer;
  private marks!: MarkLayer;
  private rocks!: ChunkLayer;
  private scrap!: ChunkLayer;
  private brass!: ChunkLayer;
  private shells!: InstancedMesh;
  private shade = new DecalLayer(400, false);
  private light = new DecalLayer(300, true);
  private sparksLayer = new SpriteLayer(1600, true);
  private lamps = [new PointLight('#ffb066', 0, 14, 1.6), new PointLight('#ffb066', 0, 14, 1.6)];
  private rigs = new Map<number, Rig>();
  private wrecks: Wreck[] = [];
  private sparks: Spark[] = [];
  private flashes: Flash[] = [];
  private trails = new Map<number, { sx: number; sy: number; t: number }>();
  private clock = 0;
  private frame = 0;

  constructor(private scene: Scene, private pitch: number) {
    for (const l of this.lamps) scene.add(l);
    this.shade.mesh.renderOrder = 1;
    this.light.mesh.renderOrder = 6;
    this.sparksLayer.mesh.renderOrder = 7;
    scene.add(this.shade.mesh, this.light.mesh, this.sparksLayer.mesh);
    this.load().catch((err) => console.warn('Forge Howitzer could not load, keeping the default model:', err));
  }

  private async load(): Promise<void> {
    const [asset, blast, puff, jet, ground] = await Promise.all([
      loadHowitzer(SIEGE.turretX), loadFlipbook('blast'), loadFlipbook('puff'), loadFlipbook('jet'), loadGroundMarks(),
    ]) as [HowitzerAsset, Texture, Texture, Texture, Texture];
    this.asset = asset;
    this.tanks = new TankLayer(asset, 256, SIEGE.turretX);
    this.puffs = new PuffLayer({ blast, puff, jet });
    this.marks = new MarkLayer(ground, LOOK.tracks.max + LOOK.scorch.max);
    this.rocks = rockChunks();
    this.scrap = scrapChunks();
    this.brass = casings();
    this.shells = shellMesh(200);
    this.marks.mesh.renderOrder = 1;
    this.puffs.mesh.renderOrder = 5.5;
    this.scene.add(...this.tanks.meshes, this.puffs.mesh, this.marks.mesh, this.rocks.mesh, this.scrap.mesh, this.brass.mesh, this.shells);
    this.ready = true;
  }

  reset(): void {
    this.rigs.clear();
    this.trails.clear();
    this.wrecks.length = this.sparks.length = this.flashes.length = 0;
    if (!this.ready) return;
    this.puffs.clear();
    this.marks.clear();
    for (const c of [this.rocks, this.scrap, this.brass]) c.clear();
  }

  /** Returns true when the event was a Howitzer effect this class draws instead of the default one. */
  onEvent(ev: SimEvent, game: Game): boolean {
    if (!this.ready) return false;
    if (ev.t === 'hit' && ev.type === UT.Howitzer) {
      if (game.isVisibleAt(ev.x, ev.y)) {
        this.impact(ev.x, ev.y, ev.splash, ev.arc);
        if (ev.arc && game.onScreen(ev.x, ev.y)) game.effects.shake = Math.min(0.5, game.effects.shake + LOOK.shake);
      }
      return true;
    }
    if (ev.t === 'shot' && ev.type === UT.Howitzer) return true; // drawn when the gun's own frame comes up
    if (ev.t === 'death' && ev.type === UT.Howitzer) {
      if (game.isVisibleAt(ev.x, ev.y)) this.death(ev.x, ev.y, game);
      return true;
    }
    return false;
  }

  render(game: Game, alpha: number, dt: number, team: ReadonlyArray<readonly number[]>): void {
    if (!this.ready) return;
    this.clock += dt;
    this.frame++;
    const w = game.world;
    const b = game.cam.bounds(7);
    const onView = (x: number, z: number) => x > b.x0 && x < b.x1 && z > b.y0 && z < b.y1;
    const seen = (x: number, z: number) => onView(x, z) && game.isVisibleAt(x, z);
    this.tanks.begin();
    this.shade.begin();
    this.light.begin();
    this.sparksLayer.begin();

    const now = w.tick - 1 + alpha;
    for (let i = 0; i < w.unitHigh; i++) {
      const u = w.units[i];
      if (!u.alive || u.type !== UT.Howitzer) continue;
      const visible = game.unitVisible(i);
      this.howitzer(u, now, alpha, dt, team[u.owner], visible, onView, game.unitSensorOnly(i), u.hp / w.maxHp(u.owner, u.type),
        u.target < 0 ? null : u.targetIsStruct ? w.structures[u.target] : w.units[u.target]);
    }
    for (const [id, r] of this.rigs) if (r.seen !== this.frame) this.rigs.delete(id);

    this.drawWrecks(dt, onView);
    this.drawShells(game, alpha, seen, team);
    this.puffs.update(dt);
    this.puffs.upload(seen);
    this.marks.upload(this.clock, onView);
    for (const c of [this.rocks, this.scrap, this.brass]) c.update(dt, seen);
    this.drawSparks(dt, seen);
    this.tanks.end(game.cam.zoom * Math.min(2, window.devicePixelRatio || 1));
    this.shade.end();
    this.light.end();
    this.sparksLayer.end();
  }

  // ------------------------------------------------------------------ the vehicle

  private howitzer(
    u: Unit, now: number, alpha: number, dt: number, color: readonly number[], visible: boolean,
    onView: (x: number, z: number) => boolean, sensorOnly: boolean, health: number, target: { x: number; y: number } | null,
  ): void {
    const x = lerp(u.px, u.x, alpha);
    const z = lerp(u.py, u.y, alpha);
    const hull = lerpAngle(u.pFacing, u.facing, alpha);
    const turret = angleDiff(hull, lerpAngle(u.pTurret, u.turret, alpha));
    const siege = lerp(u.pSiege, u.siege, alpha);
    let r = this.rigs.get(u.id);
    if (!r || Math.hypot(r.x - x, r.z - z) > 3) {
      r = { x, z, hull, siege, lift: 0, wheelL: 0, wheelR: 0, speed: 0, pitch: 0, pitchV: 0, roll: 0, rollV: 0, shot: u.lastShotTick, shots: 0, shotSiege: siege, tread: 0, dust: 0, smoke: 0, seen: 0 };
      this.rigs.set(u.id, r);
    }
    r.seen = this.frame;

    // wheels turn by the distance the ground really moves under each side
    const cs = Math.cos(hull);
    const sn = Math.sin(hull);
    const along = (x - r.x) * cs + (z - r.z) * sn;
    const turned = angleDiff(r.hull, hull);
    r.wheelL += (along + turned * 0.94) / LOOK.wheelRadius;
    r.wheelR += (along - turned * 0.94) / LOOK.wheelRadius;
    const speed = dt > 0 ? along / dt : r.speed;
    const accel = dt > 0 ? (speed - r.speed) / Math.max(dt, 0.016) : 0;
    r.speed = lerp(r.speed, speed, Math.min(1, dt * 10));
    r.x = x; r.z = z; r.hull = hull;

    // springs: the body squats when it pulls away, dips when it brakes, and rocks after a shot
    const R = LOOK.rock;
    r.pitchV += (Math.max(-9, Math.min(9, accel)) * 0.045 - r.pitch * R.frequency * R.frequency - r.pitchV * 2 * R.damping) * dt;
    r.pitch += r.pitchV * dt;
    r.rollV += (-r.roll * R.frequency * R.frequency - r.rollV * 2 * R.damping) * dt;
    r.roll += r.rollV * dt;

    let wantLift = 0;
    if (siege >= 1 && target) wantLift = liftFor(Math.hypot(target.x - x, target.y - z));
    r.lift = lerp(r.lift, wantLift * siege, Math.min(1, dt * 3.5));

    const from = r.siege;
    r.siege = siege;
    if (visible && onView(x, z) && !sensorOnly) this.transformDust(r, from, siege, hull);

    // a new shot since the last frame
    if (u.lastShotTick !== r.shot) {
      r.shot = u.lastShotTick;
      r.shots++;
      r.shotSiege = siege;
      const kick = siege > 0.5 ? R.deployed : R.packed;
      r.pitchV += kick * Math.cos(turret) * R.frequency * 1.5;
      r.rollV += kick * Math.sin(turret) * R.frequency * 1.5;
      if (visible && onView(x, z)) this.muzzleBlast(r, turret, siege > 0.5);
    }
    const since = (now - u.lastShotTick) * DT;
    if (!visible || !onView(x, z)) return;

    // engine smoke and drive dust
    r.dust -= dt;
    if (Math.abs(r.speed) > 0.5 && r.dust <= 0 && !sensorOnly) {
      r.dust = 0.11;
      const s = Math.random() < 0.5 ? 1 : -1;
      this.puffs.spawn({
        sheet: SHEET.Puff, x: x - cs * 1.5 - sn * s * 0.9, y: 0.16, z: z - sn * 1.5 + cs * s * 0.9, vx: -cs * 0.5, vz: -sn * 0.5, vy: 0.3,
        life: rnd(0.9, 1.5), size: 0.45, grow: 1.1, turn: rnd(-0.5, 0.5), from: 0.05, to: 0.9, alpha: 0.26, color: DUST,
      });
    }
    r.smoke -= dt;
    if (r.smoke <= 0 && !sensorOnly) {
      if (health < LOOK.smokeBelow) {
        r.smoke = 0.14 + health * 0.3;
        this.puffs.spawn({
          sheet: SHEET.Puff, x: x + cs * 0.68 - sn * 0.38, y: 1.1, z: z + sn * 0.68 + cs * 0.38, vy: 0.9, life: rnd(1.4, 2.2), size: 0.4, grow: 1.4,
          turn: rnd(-0.6, 0.6), from: 0.03, to: 0.95, alpha: 0.75, color: SOOT, heat: health < 0.25 ? 0.5 : 0,
        });
      } else if (Math.abs(r.speed) > 0.3 || (siege > 0.02 && siege < 0.98)) {
        r.smoke = 0.12;
        this.puffs.spawn({
          sheet: SHEET.Puff, x: x + cs * 0.18 - sn * 0.68, y: 1.25, z: z + sn * 0.18 + cs * 0.68, vy: 1.1, life: 0.8, size: 0.16, grow: 0.6,
          turn: rnd(-0.6, 0.6), from: 0.05, to: 0.9, alpha: 0.30, color: SMOKE,
        });
      }
    }
    this.treads(r, along, cs, sn);

    const drumT = Math.min(1, Math.max(0, (since - LOOK.drumDelay) / LOOK.drumTime));
    const bob = Math.sin(this.clock * 31 + u.id) * LOOK.driveBob * Math.min(1, Math.abs(r.speed) / 2);
    this.tanks.add({
      x, z, heave: bob, hull, turret, siege, lift: r.lift,
      recoil: this.recoil(since, r.shotSiege), drum: (r.shots - 1 + ease(drumT)) * LOOK.drumStep,
      wheelL: r.wheelL, wheelR: r.wheelR, pitch: r.pitch, roll: r.roll,
      color, shade: sensorOnly ? 0.45 : 1, burn: 0, glow: lerp(LOOK.glow.packed, LOOK.glow.deployed, siege),
    });
  }

  private recoil(t: number, siege: number): number {
    const K = LOOK.recoil;
    const len = siege > 0.5 ? K.deployed : K.packed;
    if (t < 0 || t > K.out + K.hold + K.back) return 0;
    if (t < K.out) return len * (1 - (1 - t / K.out) ** 3);
    const b = Math.max(0, (t - K.out - K.hold) / K.back);
    return len * (1 - ease(b));
  }

  /** Muzzle position and firing direction in the world for a rig in its current pose. */
  private muzzle(r: Rig, turret: number): { x: number; y: number; z: number; yaw: number; up: number } {
    const f = Math.min(this.asset.frames - 1, Math.max(0, Math.round(r.siege * (this.asset.frames - 1))));
    const [mx, my] = this.asset.muzzle[f];
    const [tx, ty] = this.asset.trunnion[f];
    const c = Math.cos(r.lift);
    const s = Math.sin(r.lift);
    const px = tx + (mx - tx) * c - (my - ty) * s;
    const py = ty + (mx - tx) * s + (my - ty) * c;
    const yaw = r.hull + turret;
    return {
      x: r.x + Math.cos(r.hull) * SIEGE.turretX + Math.cos(yaw) * px, y: py,
      z: r.z + Math.sin(r.hull) * SIEGE.turretX + Math.sin(yaw) * px, yaw, up: this.asset.elevation[f] + r.lift,
    };
  }

  private treads(r: Rig, along: number, cs: number, sn: number): void {
    r.tread += Math.abs(along);
    if (r.tread < LOOK.tracks.spacing) return;
    r.tread = 0;
    for (const s of [1, -1]) {
      this.marks.add({
        kind: MARK.Track, x: r.x - cs * 1.16 - sn * s * 0.94, z: r.z - sn * 1.16 + cs * s * 0.94, hx: LOOK.tracks.spacing * 0.53, hz: 0.2,
        rot: r.hull, born: this.clock, seconds: LOOK.tracks.seconds, fade: 8, alpha: LOOK.tracks.alpha, heat: 0,
      });
    }
  }

  // ------------------------------------------------------------------ effects

  private spark(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, width: number, hot = 1): void {
    if (this.sparks.length < 700) this.sparks.push({ x, y, z, vx, vy, vz, age: 0, life, width, hot });
  }

  private flash(x: number, y: number, z: number, size: number, life: number, power: number): void {
    this.flashes.push({ x, y, z, size, life, power, age: 0 });
  }

  /** Dust and jolts at the moments something heavy meets the ground, in both directions. */
  private transformDust(r: Rig, from: number, to: number, hull: number): void {
    if (from === to) return;
    const crossed = (p: number) => (from < p && to >= p) || (from > p && to <= p);
    const cs = Math.cos(hull);
    const sn = Math.sin(hull);
    const at = (fx: number, side: number): [number, number] => [r.x + cs * fx - sn * side, r.z + sn * fx + cs * side];
    const thud = (fx: number, side: number, n: number, size: number) => {
      const [x, z] = at(fx, side);
      for (let i = 0; i < n; i++) {
        const a = rnd(0, 6.28);
        const v = rnd(0.7, 1.9);
        this.puffs.spawn({
          sheet: SHEET.Puff, x: x + Math.cos(a) * 0.15, y: 0.12, z: z + Math.sin(a) * 0.15, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: rnd(0.2, 0.7), drag: 3,
          life: rnd(0.8, 1.5), size: size * rnd(0.5, 0.8), grow: size * 1.6, turn: rnd(-0.7, 0.7), from: 0.04, to: 0.9, alpha: 0.5, color: DUST,
        });
      }
    };
    if (crossed(0.17)) {
      for (const s of [1, -1]) thud(rnd(-0.8, 0.8), s * 1.1, 3, 0.4);
      r.pitchV += 0.10;
    }
    if (crossed(0.31)) {
      thud(2.35, 0.45, 4, 0.45);
      thud(2.35, -0.45, 4, 0.45);
      r.pitchV += 0.16;
    }
    if (crossed(0.485)) {
      for (const s of [1, -1]) {
        const [x, z] = at(-3.1, s * 1.82);
        thud(-3.1, s * 1.82, 6, 0.55);
        for (let i = 0; i < 5; i++) this.rocks.add(x, 0.1, z, rnd(-1.6, 1.6), rnd(1.2, 3), rnd(-1.6, 1.6), [rnd(0.05, 0.12), rnd(0.04, 0.09), rnd(0.05, 0.12)], rnd(1.5, 2.6));
        if (to > from) this.marks.add({ kind: MARK.Crack, x, z, hx: 0.85, hz: 0.85, rot: hull + Math.PI + s * 0.5, born: this.clock, seconds: 40, fade: 12, alpha: 0.8, heat: 0 });
      }
      r.pitchV -= 0.22;
    }
    if (crossed(0.93)) r.pitchV += 0.12; // barrel locks at full length
  }

  private muzzleBlast(r: Rig, turret: number, big: boolean): void {
    const m = this.muzzle(r, turret);
    const k = big ? 1 : 0.55;
    const ch = Math.cos(m.up);
    const dx = Math.cos(m.yaw) * ch;
    const dz = Math.sin(m.yaw) * ch;
    const dy = Math.sin(m.up);
    // direction of the barrel on screen, for sprites that point along it
    const screen = Math.atan2(-dz * Math.sin(this.pitch) + dy * Math.cos(this.pitch), dx);
    const px = -Math.sin(m.yaw);
    const pz = Math.cos(m.yaw);

    this.flash(m.x + dx * 0.4, m.y + dy * 0.4, m.z + dz * 0.4, 3.4 * k, 0.10, big ? 60 : 22);
    this.puffs.spawn({
      sheet: SHEET.Jet, x: m.x + dx * 1.25 * k, y: m.y + dy * 1.25 * k, z: m.z + dz * 1.25 * k, vx: dx * 1.2, vy: dy * 1.2, vz: dz * 1.2, drag: 4,
      life: big ? 0.95 : 0.6, size: 3.6 * k, grow: 1.0 * k, turn: screen, from: 0, to: 0.72, alpha: 1, color: PALE, heat: 1.15,
    });
    // side jets from the brake ports
    for (const s of [1, -1]) {
      for (let i = 0; i < (big ? 3 : 1); i++) {
        const v = rnd(3, 6.5) * k;
        this.puffs.spawn({
          sheet: SHEET.Puff, x: m.x - dx * 0.25 + px * s * 0.25, y: m.y - dy * 0.25, z: m.z - dz * 0.25 + pz * s * 0.25,
          vx: px * s * v - dx * 0.8, vy: rnd(-0.3, 0.5), vz: pz * s * v - dz * 0.8, drag: 5.5, life: rnd(0.8, 1.4), size: 0.35 * k, grow: 1.5 * k, turn: rnd(-0.8, 0.8),
          from: 0.02, to: 0.95, alpha: 0.6, color: PALE,
        });
      }
    }
    // smoke that hangs in front of the gun
    for (let i = 0; i < (big ? 7 : 3); i++) {
      const v = rnd(1.2, 6) * k;
      this.puffs.spawn({
        sheet: SHEET.Puff, x: m.x + dx * rnd(0.2, 1.4) * k, y: m.y + dy * rnd(0.2, 1.4) * k, z: m.z + dz * rnd(0.2, 1.4) * k,
        vx: dx * v + rnd(-0.5, 0.5), vy: dy * v * 0.7 + rnd(-0.1, 0.5), vz: dz * v + rnd(-0.5, 0.5), drag: 3.4, lift: 0.12, delay: 0.03 + i * 0.012,
        life: rnd(1.5, 2.8), size: 0.55 * k, grow: rnd(1.4, 2.4) * k, turn: rnd(-0.8, 0.8), spin: rnd(-0.2, 0.2), from: 0.03, to: 1, alpha: 0.42, fadeIn: 0.05, color: PALE,
      });
    }
    // the blast slaps dust off the ground, more of it when the gun points low
    const gx = r.x + Math.cos(m.yaw) * (big ? 2.2 : 2.6);
    const gz = r.z + Math.sin(m.yaw) * (big ? 2.2 : 2.6);
    const ring = big ? 16 : 7;
    for (let i = 0; i < ring; i++) {
      const a = (i / ring) * 6.283 + rnd(-0.15, 0.15);
      const v = rnd(3.2, 5.4) * (big ? 1 : 0.6);
      this.puffs.spawn({
        sheet: SHEET.Puff, x: gx + Math.cos(a) * 0.7, y: 0.14, z: gz + Math.sin(a) * 0.7, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: rnd(0.1, 0.4), drag: 3.2,
        life: rnd(0.8, 1.6), size: 0.4, grow: rnd(0.9, 1.6), turn: rnd(-0.8, 0.8), from: 0.04, to: 0.92, alpha: big ? 0.38 : 0.24, color: DUST,
      });
    }
    for (let i = 0; i < (big ? 14 : 6); i++) {
      const v = rnd(7, 17) * k;
      this.spark(m.x, m.y, m.z, dx * v + rnd(-2, 2), dy * v + rnd(-1.4, 1.8), dz * v + rnd(-2, 2), rnd(0.12, 0.34), 0.05);
    }
    if (big) {
      // recoil digs at the spades, and the spent case drops out behind the breech a moment later
      for (const s of [1, -1]) {
        const cx = r.x - Math.cos(r.hull) * 3.1 - Math.sin(r.hull) * s * 1.82;
        const cz = r.z - Math.sin(r.hull) * 3.1 + Math.cos(r.hull) * s * 1.82;
        for (let i = 0; i < 3; i++) {
          this.puffs.spawn({ sheet: SHEET.Puff, x: cx, y: 0.1, z: cz, vx: rnd(-1, 1), vy: rnd(0.3, 0.8), vz: rnd(-1, 1), drag: 3, life: rnd(0.7, 1.3), size: 0.35, grow: 0.9, turn: rnd(-0.8, 0.8), from: 0.05, to: 0.9, alpha: 0.42, color: DUST });
        }
      }
      const back = 0.95;
      this.brass.add(r.x + Math.cos(r.hull) * SIEGE.turretX - Math.cos(m.yaw) * back + px * 0.2, 1.25, r.z + Math.sin(r.hull) * SIEGE.turretX - Math.sin(m.yaw) * back + pz * 0.2,
        -Math.cos(m.yaw) * 1.6 + px * 1.5, 2.4, -Math.sin(m.yaw) * 1.6 + pz * 1.5, [0.34, 0.12, 0.12], 7, 0.42, m.yaw);
    }
  }

  private impact(x: number, z: number, splash: number, big: boolean): void {
    const k = big ? splash / 2.8 : 0.42;
    this.flash(x, 0.5 * k, z, 4.6 * k, 0.12, big ? 85 : 20);
    if (big) this.flash(x, 1.0, z, 2.6, 0.42, 26);
    // fireball first, then the earth it throws up
    this.puffs.spawn({ sheet: SHEET.Blast, x, y: 1.05 * k, z, life: big ? 1.7 : 0.8, size: 4.3 * k, grow: 1.3 * k, turn: rnd(-0.3, 0.3), from: 0, to: 0.95, color: SMOKE, heat: 1.2, vy: 0.5 });
    if (big) this.puffs.spawn({ sheet: SHEET.Blast, x: x + rnd(-0.5, 0.5), y: 0.8, z: z + rnd(-0.4, 0.4), delay: 0.05, life: 1.35, size: 2.9, grow: 1.2, turn: rnd(-0.8, 0.8), from: 0, to: 0.9, color: SMOKE, heat: 1.05, vy: 1.3 });
    const plumes = big ? 9 : 3;
    for (let i = 0; i < plumes; i++) {
      const a = rnd(0, 6.283);
      const out = rnd(0.4, 2.0) * k;
      this.puffs.spawn({
        sheet: SHEET.Puff, x: x + Math.cos(a) * 0.3 * k, y: 0.3, z: z + Math.sin(a) * 0.3 * k, vx: Math.cos(a) * out, vz: Math.sin(a) * out, vy: rnd(3.5, 8.5) * k, drag: 2.7, lift: -2.2,
        delay: rnd(0, 0.05), life: rnd(1.0, 1.8), size: 0.55 * k, grow: rnd(1.2, 2.0) * k, turn: rnd(-0.8, 0.8), from: 0.02, to: 0.95, alpha: 0.85, color: DIRT,
      });
    }
    const ring = big ? 20 : 7;
    for (let i = 0; i < ring; i++) {
      const a = (i / ring) * 6.283 + rnd(-0.14, 0.14);
      const v = rnd(4.6, 7.6) * Math.sqrt(k);
      this.puffs.spawn({
        sheet: SHEET.Puff, x: x + Math.cos(a) * 0.5 * k, y: 0.14, z: z + Math.sin(a) * 0.5 * k, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: rnd(0.1, 0.5), drag: 3.5, delay: 0.02,
        life: rnd(1.0, 2.0), size: 0.5 * k, grow: rnd(1.1, 1.9) * k, turn: rnd(-0.8, 0.8), from: 0.03, to: 0.95, alpha: 0.5, color: DUST,
      });
    }
    // smoke that stays over the crater
    for (let i = 0; i < (big ? 6 : 1); i++) {
      this.puffs.spawn({
        sheet: SHEET.Puff, x: x + rnd(-0.7, 0.7) * k, y: 0.4, z: z + rnd(-0.6, 0.6) * k, vy: rnd(0.5, 1.1), drag: 0.6, delay: rnd(0.25, 0.9), life: rnd(2.2, 3.6),
        size: 1.1 * k, grow: rnd(1.8, 2.8) * k, turn: rnd(-0.8, 0.8), spin: rnd(-0.12, 0.12), from: 0.1, to: 1, alpha: 0.32, fadeIn: 0.2, color: SMOKE,
      });
    }
    for (let i = 0; i < (big ? 26 : 7); i++) {
      const a = rnd(0, 6.283);
      const v = rnd(1.5, 6.5) * Math.sqrt(k);
      const s = rnd(0.05, 0.19) * Math.sqrt(k);
      this.rocks.add(x, 0.25, z, Math.cos(a) * v, rnd(3, 9.5) * Math.sqrt(k), Math.sin(a) * v, [s, s * rnd(0.6, 1), s * rnd(0.7, 1.2)], rnd(1.6, 3.4));
    }
    for (let i = 0; i < (big ? 30 : 10); i++) {
      const a = rnd(0, 6.283);
      const v = rnd(4, 13) * Math.sqrt(k);
      this.spark(x, 0.4, z, Math.cos(a) * v, rnd(2, 11) * Math.sqrt(k), Math.sin(a) * v, rnd(0.2, 0.6), 0.055 * Math.sqrt(k));
    }
    const S = LOOK.scorch;
    this.marks.add({
      kind: Math.random() < 0.5 ? MARK.ScorchA : MARK.ScorchB, x, z, hx: 3.1 * k, hz: 3.1 * k, rot: rnd(0, 6.28), born: this.clock,
      seconds: big ? S.seconds : S.seconds * 0.4, fade: S.fade, alpha: big ? 0.92 : 0.6, heat: big ? S.emberSeconds : 1,
    });
  }

  private death(x: number, z: number, game: Game): void {
    // the unit slot still holds its last pose, so the wreck starts exactly where the tank stood
    let near: { id: number; r: Rig } | null = null;
    for (const [id, r] of this.rigs) if (Math.hypot(r.x - x, r.z - z) < 0.6 && !game.world.units[id].alive) near = { id, r };
    this.flash(x, 1, z, 5.5, 0.16, 90);
    this.flash(x, 1.2, z, 3.2, 0.5, 34);
    this.puffs.spawn({ sheet: SHEET.Blast, x, y: 1.3, z, life: 1.8, size: 5.2, grow: 1.6, turn: rnd(-0.3, 0.3), color: SOOT, heat: 1.25, vy: 0.8 });
    this.puffs.spawn({ sheet: SHEET.Blast, x: x + 0.7, y: 1.2, z: z + 0.3, delay: 0.12, life: 1.5, size: 3.2, grow: 1.4, turn: 1.2, color: SOOT, heat: 1.15, vy: 1.4 });
    this.puffs.spawn({ sheet: SHEET.Blast, x: x - 0.8, y: 1.0, z: z - 0.2, delay: 0.22, life: 1.4, size: 2.7, grow: 1.4, turn: -1.4, color: SOOT, heat: 1.1, vy: 1.2 });
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * 6.283;
      this.puffs.spawn({ sheet: SHEET.Puff, x: x + Math.cos(a), y: 0.15, z: z + Math.sin(a), vx: Math.cos(a) * rnd(4, 7), vz: Math.sin(a) * rnd(4, 7), vy: 0.3, drag: 3.4, life: rnd(1, 1.8), size: 0.6, grow: 1.6, turn: rnd(-0.8, 0.8), from: 0.03, to: 0.95, alpha: 0.45, color: DUST });
    }
    for (let i = 0; i < 26; i++) {
      const a = rnd(0, 6.283);
      const v = rnd(2, 8);
      this.scrap.add(x, 1, z, Math.cos(a) * v, rnd(3, 10), Math.sin(a) * v, [rnd(0.08, 0.34), rnd(0.03, 0.07), rnd(0.07, 0.24)], rnd(2.5, 5));
    }
    for (let i = 0; i < 44; i++) {
      const a = rnd(0, 6.283);
      const v = rnd(4, 14);
      this.spark(x, 1, z, Math.cos(a) * v, rnd(2, 12), Math.sin(a) * v, rnd(0.25, 0.8), 0.06);
    }
    this.marks.add({ kind: MARK.ScorchB, x, z, hx: 3, hz: 3, rot: rnd(0, 6.28), born: this.clock, seconds: LOOK.scorch.seconds, fade: LOOK.scorch.fade, alpha: 0.95, heat: 2 });
    if (!near) return;
    const u = game.world.units[near.id];
    const r = near.r;
    this.wrecks.push({
      x: r.x, z: r.z, heave: -0.06, hull: r.hull, turret: angleDiff(r.hull, u.turret) + rnd(-0.25, 0.25), siege: r.siege, lift: -r.siege * 0.35 - 0.05, recoil: 0.12,
      drum: 0, wheelL: r.wheelL, wheelR: r.wheelR, pitch: 0.02, roll: rnd(-0.06, 0.06), color: [0.05, 0.05, 0.05], shade: 1, burn: 0, glow: 0, born: this.clock, smoke: 0,
    });
    this.rigs.delete(near.id);
  }

  private drawWrecks(dt: number, onView: (x: number, z: number) => boolean): void {
    const W = LOOK.wreck;
    this.wrecks = this.wrecks.filter((t) => this.clock - t.born < W.seconds);
    for (const t of this.wrecks) {
      const age = this.clock - t.born;
      t.burn = Math.min(1, 0.55 + age / W.burn) + Math.max(0, (age - W.seconds + W.ash) / W.ash);
      if (!onView(t.x, t.z)) continue;
      this.tanks.add(t);
      t.smoke -= dt;
      if (t.smoke <= 0 && age < W.seconds - 0.8) {
        t.smoke = 0.11;
        const hot = age < W.seconds * 0.6;
        this.puffs.spawn({
          sheet: SHEET.Puff, x: t.x + rnd(-0.5, 0.5), y: 1.0, z: t.z + rnd(-0.4, 0.4), vy: rnd(1.1, 2), drag: 0.5, life: rnd(1.4, 2.6), size: 0.5, grow: rnd(1.2, 2),
          turn: rnd(-0.8, 0.8), from: 0.02, to: 1, alpha: 0.7, fadeIn: 0.05, color: SOOT, heat: 0,
        });
        for (let i = 0; hot && i < 3; i++) this.puffs.spawn({ sheet: SHEET.Blast, x: t.x + rnd(-0.8, 0.8), y: rnd(0.9, 1.2), z: t.z + rnd(-0.45, 0.45), vy: rnd(0.9, 1.7), life: rnd(0.4, 0.75), size: rnd(0.55, 1.1), turn: rnd(-0.4, 0.4), from: 0.03, to: 0.26, alpha: 0.85, fadeIn: 0.12, color: SOOT, heat: 1.05 });
      }
    }
  }

  private drawShells(game: Game, alpha: number, seen: (x: number, z: number) => boolean, team: ReadonlyArray<readonly number[]>): void {
    const w = game.world;
    let n = 0;
    for (let i = 0; i < w.projHigh; i++) {
      const p = w.projectiles[i];
      if (!p.alive || p.srcType !== UT.Howitzer) {
        this.trails.delete(i);
        continue;
      }
      const x = lerp(p.px, p.x, alpha);
      const z = lerp(p.py, p.y, alpha);
      const total = Math.hypot(p.tx - p.sx, p.ty - p.sy) || 1;
      const s = Math.min(1, Math.hypot(x - p.sx, z - p.sy) / total);
      const height = p.launchHeight * (1 - s) + p.arcHeight * 4 * s * (1 - s) + 0.12;
      const climb = (-p.launchHeight + p.arcHeight * 4 * (1 - 2 * s)) / total;
      dir.set((p.tx - p.sx) / total, climb, (p.ty - p.sy) / total).normalize();
      if (!seen(x, z) && !seen(p.tx, p.ty)) continue;
      if (p.arcHeight > 0 && seen(p.tx, p.ty)) {
        // where it will land: a ring in the owner's color that closes as the shell comes down
        const rr = p.splash * lerp(1.12, 0.8, s);
        this.shade.add(DECAL.Ring, p.tx, 0.05, p.ty, rr, team[p.owner], 0.16 + 0.42 * s, 1, 0.07 / rr);
        this.shade.add(DECAL.Disc, p.tx, 0.045, p.ty, p.splash * s, BLACK, 0.28 * s * s, 1, 0.1);
      }
      if (!seen(x, z)) continue;
      quat.setFromUnitVectors(X, dir);
      if (n < 200) this.shells.setMatrixAt(n++, m4.compose(v3.set(x, height, z), quat, one));
      const back = p.arcHeight > 0 ? 0.55 : 1.5;
      const L = LOOK.shell.length * 0.5;
      this.sparksLayer.add(SPRITE.Solid, x - dir.x * (L + back), height - dir.y * (L + back), z - dir.z * (L + back), x - dir.x * L, height - dir.y * L, z - dir.z * L, 0.045, WARM, 0.45);
      this.sparksLayer.add(SPRITE.Soft, x - dir.x * L, height - dir.y * L, z - dir.z * L, x - dir.x * L, height - dir.y * L, z - dir.z * L, 0.34, WARM, 0.55);
      let t = this.trails.get(i);
      const flown = s * total;
      if (!t || t.sx !== p.sx || t.sy !== p.sy || t.t > flown) this.trails.set(i, (t = { sx: p.sx, sy: p.sy, t: flown }));
      // evenly spaced along the flight path, whatever the frame rate
      while (p.arcHeight > 0 && t.t + LOOK.shell.trailEvery < flown) {
        t.t += LOOK.shell.trailEvery;
        const o = L + flown - t.t;
        this.puffs.spawn({
          sheet: SHEET.Puff, x: x - dir.x * o, y: height - dir.y * o, z: z - dir.z * o, vx: rnd(-0.05, 0.05), vy: rnd(-0.03, 0.06), vz: rnd(-0.05, 0.05),
          life: rnd(0.8, 1.05), size: 0.26, grow: 0.5, turn: rnd(-3, 3), from: 0.3, to: 1, alpha: 0.17, fadeIn: 0.06, color: PALE,
        });
      }
    }
    this.shells.count = n;
    this.shells.visible = n > 0;
    this.shells.instanceMatrix.needsUpdate = n > 0;
  }

  private drawSparks(dt: number, seen: (x: number, z: number) => boolean): void {
    let k = 0;
    for (const s of this.sparks) {
      s.age += dt;
      if (s.age >= s.life) continue;
      this.sparks[k++] = s;
      const drag = Math.exp(-2.2 * dt);
      s.vx *= drag; s.vz *= drag;
      s.vy = s.vy * drag - 14 * dt;
      s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
      if (s.y < 0.03) { s.y = 0.03; s.vy *= -0.35; }
      if (!seen(s.x, s.z)) continue;
      const f = 1 - s.age / s.life;
      const len = 0.035;
      this.sparksLayer.add(SPRITE.Solid, s.x - s.vx * len, s.y - s.vy * len, s.z - s.vz * len, s.x, s.y, s.z, s.width * (0.4 + 0.6 * f), f > 0.55 ? HOT : WARM, f * s.hot);
    }
    this.sparks.length = k;

    let brightest: Flash[] = [];
    this.flashes = this.flashes.filter((f) => (f.age += dt) < f.life + dt);
    for (const f of this.flashes) {
      const v = Math.max(0, 1 - (f.age - dt) / f.life) ** 1.6;
      if (v <= 0 || !seen(f.x, f.z)) continue;
      this.light.add(DECAL.Disc, f.x, 0.06, f.z, f.size * 1.15, WARM, 0.34 * v, 1, 0);
      this.sparksLayer.add(SPRITE.Soft, f.x, f.y, f.z, f.x, f.y, f.z, f.size * 0.75, WARM, 0.5 * v);
      this.sparksLayer.add(SPRITE.Soft, f.x, f.y, f.z, f.x, f.y, f.z, f.size * 0.34, HOT, 0.9 * v);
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
