import { InstancedMesh, Matrix4, PointLight, Quaternion, Vector3, type Scene, type Texture } from 'three';
import { DT, SIEGE, UT } from '../../../../config';
import type { Game } from '../../../../game';
import type { SimEvent, Unit } from '../../../../sim/entities';
import { angleDiff } from '../../../../sim/world';
import { DECAL, DecalLayer, SPRITE, SpriteLayer } from '../../layers';
import { loadFlipbook, loadHowitzer, loadGroundMarks, type HowitzerAsset } from './asset';
import { casings, rockChunks, scrapChunks, shellMesh, type ChunkLayer } from './debris';
import { DustLayer } from './dust';
import { LOOK } from './look';
import { MARK, MarkLayer } from './marks';
import { PuffLayer, SHEET } from './puffs';
import { TankLayer, type TankPose } from './tankLayer';

/** What shells throw up from the ground, and whether wheels leave tracks in it. */
export interface Soil {
  dust: readonly [number, number, number];
  dirt: readonly [number, number, number];
  tracks: boolean;
}

/** The part of a unit the drawing code needs. A siege Howitzer has all of it already. */
type Pose = Pick<Unit, 'id' | 'px' | 'x' | 'py' | 'y' | 'pFacing' | 'facing' | 'pTurret' | 'turret' | 'pSiege' | 'siege' | 'lastShotTick'> & { cooldown: number; tick: number };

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
  flash: { x: number; y: number; z: number; reach: number } | null;
}

interface Wreck extends TankPose {
  born: number;
  smoke: number;
}

interface Spark { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; width: number; hot: number }
interface Flash { x: number; y: number; z: number; age: number; life: number; size: number; power: number }

const SMOKE = [0.105, 0.100, 0.097] as const;
const PALE = [0.33, 0.32, 0.31] as const;
const SOOT = [0.055, 0.052, 0.052] as const;
const ASH = [0.17, 0.165, 0.16] as const;
const WARM = [1.0, 0.62, 0.28] as const;
const EMBER = [1.0, 0.36, 0.09] as const;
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
 * Draws Howitzers, their shells and everything they do to the ground, with or without siege mode.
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
  private dust = new DustLayer();
  private shade = new DecalLayer(1400, false);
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
  private close = false;

  /** Plain Howitzers have no turret or shot time in the simulation, so their pose is worked out here. */
  private plain = new Map<number, Pose>();

  constructor(private scene: Scene, private pitch: number, private soil: Soil) {
    for (const l of this.lamps) scene.add(l);
    this.shade.mesh.renderOrder = 1;
    this.light.mesh.renderOrder = 6;
    this.sparksLayer.mesh.renderOrder = 7;
    scene.add(this.shade.mesh, this.light.mesh, this.sparksLayer.mesh);
    this.load().catch((err) => console.warn('Forge Howitzer could not load, keeping the default model:', err));
  }

  private async load(): Promise<void> {
    const [asset, blast, puff, flash, ground] = await Promise.all([
      loadHowitzer(SIEGE.turretX), loadFlipbook('blast'), loadFlipbook('puff'), loadFlipbook('flash'), loadGroundMarks(),
    ]) as [HowitzerAsset, Texture, Texture, Texture, Texture];
    this.asset = asset;
    this.tanks = new TankLayer(asset, 256, SIEGE.turretX);
    this.puffs = new PuffLayer({ blast, puff, flash });
    this.marks = new MarkLayer(ground, LOOK.tracks.max + LOOK.scorch.max);
    this.rocks = rockChunks();
    this.scrap = scrapChunks();
    this.brass = casings();
    this.shells = shellMesh(200);
    this.marks.mesh.renderOrder = 1;
    this.dust.mesh.renderOrder = 4.8;
    this.puffs.mesh.renderOrder = 5.5;
    this.scene.add(...this.tanks.meshes, this.puffs.mesh, this.dust.mesh, this.marks.mesh, this.rocks.mesh, this.scrap.mesh, this.brass.mesh, this.shells);
    this.ready = true;
  }

  reset(): void {
    this.rigs.clear();
    this.plain.clear();
    this.trails.clear();
    this.wrecks.length = this.sparks.length = this.flashes.length = 0;
    if (!this.ready) return;
    this.puffs.clear();
    this.marks.clear();
    this.dust.clear();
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
    this.close = game.cam.zoom > 18;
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
      this.howitzer(w.siege ? u : this.pose(u, w.tick), now, alpha, dt, team[u.owner], visible, onView, game.unitSensorOnly(i), u.hp / w.maxHp(u.owner, u.type),
        u.target < 0 ? null : u.targetIsStruct ? w.structures[u.target] : w.units[u.target]);
    }
    for (const [id, r] of this.rigs) if (r.seen !== this.frame) this.rigs.delete(id);
    for (const id of this.plain.keys()) if (!this.rigs.has(id)) this.plain.delete(id);

    this.drawWrecks(dt, onView);
    this.drawShells(game, alpha, seen, team);
    this.dust.update(dt, seen);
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

  /** Without siege mode a Howitzer only has a facing: the hull follows its travel and the gun its facing. */
  private pose(u: Unit, tick: number): Pose {
    let p = this.plain.get(u.id);
    if (!p || Math.hypot(p.x - u.px, p.y - u.py) > 3) {
      p = { id: u.id, px: u.px, x: u.x, py: u.py, y: u.y, pFacing: u.facing, facing: u.facing, pTurret: u.facing, turret: u.facing, pSiege: 0, siege: 0, lastShotTick: -9999, cooldown: u.cooldown, tick };
      this.plain.set(u.id, p);
    }
    if (p.tick !== tick) {
      const dt = Math.min(6, Math.max(1, tick - p.tick)) * DT;
      const turn = (from: number, to: number, rate: number) => from + Math.max(-rate * dt, Math.min(rate * dt, angleDiff(from, to)));
      const dx = u.x - u.px;
      const dy = u.y - u.py;
      const moving = Math.hypot(dx, dy) > 0.02;
      p.pFacing = p.facing;
      p.pTurret = p.turret;
      if (moving) p.facing = turn(p.facing, Math.atan2(dy, dx), SIEGE.hullTurnRate);
      p.turret = turn(p.turret, u.target >= 0 ? u.facing : p.facing, SIEGE.mobile.turretRate * 2);
      if (u.cooldown > p.cooldown) {
        p.lastShotTick = tick;
        p.pTurret = p.turret = u.facing; // the shell leaves along the simulation's facing, so the gun must point there
      }
      p.cooldown = u.cooldown;
      p.tick = tick;
    }
    p.px = u.px; p.x = u.x; p.py = u.py; p.y = u.y;
    return p;
  }

  private howitzer(
    u: Omit<Pose, 'cooldown' | 'tick'>, now: number, alpha: number, dt: number, color: readonly number[], visible: boolean,
    onView: (x: number, z: number) => boolean, sensorOnly: boolean, health: number, target: { x: number; y: number } | null,
  ): void {
    const x = lerp(u.px, u.x, alpha);
    const z = lerp(u.py, u.y, alpha);
    const hull = lerpAngle(u.pFacing, u.facing, alpha);
    const turret = angleDiff(hull, lerpAngle(u.pTurret, u.turret, alpha));
    const siege = lerp(u.pSiege, u.siege, alpha);
    let r = this.rigs.get(u.id);
    if (!r || Math.hypot(r.x - x, r.z - z) > 3) {
      r = { x, z, hull, siege, lift: 0, wheelL: 0, wheelR: 0, speed: 0, pitch: 0, pitchV: 0, roll: 0, rollV: 0, shot: u.lastShotTick, shots: 0, shotSiege: siege, tread: 0, dust: 0, smoke: 0, seen: 0, flash: null };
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
        life: rnd(0.9, 1.5), size: 0.45, grow: 1.1, turn: rnd(-0.5, 0.5), from: 0.05, to: 0.9, alpha: 0.26, color: this.soil.dust,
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
    const recoil = this.recoil(since, r.shotSiege);
    if (r.flash) {
      if (since > 0.6) r.flash = null;
      else {
        const m = this.muzzle(r, turret);
        const ch = Math.cos(m.up);
        const d = r.flash.reach - recoil;
        r.flash.x = m.x + Math.cos(m.yaw) * ch * d;
        r.flash.y = m.y + Math.sin(m.up) * d;
        r.flash.z = m.z + Math.sin(m.yaw) * ch * d;
      }
    }
    // soft contact shade: a broad patch under the hull and a tight one at every tire
    this.shade.add(DECAL.Disc, x + cs * 0.75, 0.02, z + sn * 0.75, 1.25, BLACK, 0.42, 1, 0.25);
    this.shade.add(DECAL.Disc, x - cs * 0.8, 0.02, z - sn * 0.8, 1.25, BLACK, 0.42, 1, 0.25);
    if (this.close) for (const w of [1.12, -0.02, -1.16]) {
      for (const s of [0.98, -0.98]) this.shade.add(DECAL.Disc, x + cs * w - sn * s, 0.022, z + sn * w + cs * s, 0.36, BLACK, 0.6, 1, 0.2);
    }
    this.tanks.add({
      x, z, heave: bob, hull, turret, siege, lift: r.lift,
      recoil, drum: (r.shots - 1 + ease(drumT)) * LOOK.drumStep,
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
    if (!this.soil.tracks) return;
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
    const deploying = to > from;
    const cs = Math.cos(hull);
    const sn = Math.sin(hull);
    const at = (fx: number, side: number): [number, number] => [r.x + cs * fx - sn * side, r.z + sn * fx + cs * side];
    const thud = (fx: number, side: number, radius: number, billows: number, yaw: number, bias: number) => {
      const [x, z] = at(fx, side);
      this.dust.add({ x, z, radius, life: 1.1, alpha: 0.6, color: this.soil.dust, yaw, bias });
      for (let i = 0; i < billows; i++) {
        const a = yaw + rnd(-1.3, 1.3);
        const v = rnd(0.5, 1.5);
        this.puffs.spawn({
          sheet: SHEET.Puff, x, y: 0.12, z, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: rnd(0.15, 0.5), drag: 3,
          life: rnd(0.7, 1.4), size: rnd(0.2, 0.45), grow: rnd(0.4, 0.9), turn: rnd(-3, 3), from: 0.1, to: 1, alpha: 0.34, color: this.soil.dust,
        });
      }
    };
    if (crossed(0.325)) {
      // the front blade drops
      thud(2.3, 0, 1.5, 3, hull, 0.5);
      r.pitchV += 0.14;
    }
    for (const [s, p] of [[-1, 0.512], [1, 0.547]] as const) {
      // each trail lands on its own beat
      if (!crossed(p)) continue;
      const [x, z] = at(-3.1, s * 1.82);
      thud(-3.1, s * 1.82, 1.35, 2, hull + Math.PI, 0.35);
      if (deploying) {
        for (let i = 0; i < 6; i++) this.rocks.add(x, 0.1, z, rnd(-1.6, 1.6), rnd(1.2, 3.2), rnd(-1.6, 1.6), [rnd(0.04, 0.11), rnd(0.03, 0.08), rnd(0.04, 0.11)], rnd(1.5, 2.6));
        this.marks.add({ kind: MARK.Crack, x, z, hx: 0.62, hz: 0.62, rot: hull + s * 0.54, born: this.clock, seconds: 40, fade: 12, alpha: 0.85, heat: 0 });
      }
      r.pitchV -= 0.10;
      r.rollV += s * 0.12;
    }
    if (crossed(0.925)) r.pitchV += 0.20; // the barrel hits its stop at full length
  }

  private muzzleBlast(r: Rig, turret: number, big: boolean): void {
    const m = this.muzzle(r, turret);
    const k = big ? 1 : 0.58;
    const ch = Math.cos(m.up);
    const dx = Math.cos(m.yaw) * ch;
    const dz = Math.sin(m.yaw) * ch;
    const dy = Math.sin(m.up);
    // the barrel's direction and apparent length on screen, for the flash that lies along it
    const sx = dx;
    const sy = -dz * Math.sin(this.pitch) + dy * Math.cos(this.pitch);
    const px = -Math.sin(m.yaw);
    const pz = Math.cos(m.yaw);

    this.flash(m.x + dx * 0.5, m.y + dy * 0.5, m.z + dz * 0.5, 2.7 * k, 0.09, big ? 46 : 16);
    // the flash stays on the brake while the barrel kicks back; only its smoke is left behind
    const size = 4.0 * k;
    r.flash = { x: 0, y: 0, z: 0, reach: size * 0.31 };
    this.puffs.spawn({
      sheet: SHEET.Flash, x: m.x, y: m.y, z: m.z, life: big ? 0.30 : 0.2, size, turn: Math.atan2(sy, sx), stretch: Math.max(0.5, Math.hypot(sx, sy)),
      from: 0, to: 0.60, color: SOOT, fadeTo: SMOKE, heat: 1.0, anchor: r.flash,
    });
    // brake smoke: two short fans, swept a little backward
    for (const s of [1, -1]) {
      for (let i = 0; i < (big ? 3 : 1); i++) {
        const v = rnd(1.5, 4.5) * k;
        this.puffs.spawn({
          sheet: SHEET.Puff, x: m.x + px * s * 0.25, y: m.y, z: m.z + pz * s * 0.25, delay: 0.05 + i * 0.02,
          vx: px * s * v - dx * 0.7, vy: rnd(-0.2, 0.6), vz: pz * s * v - dz * 0.7, drag: 5, life: rnd(0.6, 1.1), size: rnd(0.25, 0.4) * k, grow: rnd(0.8, 1.5) * k,
          turn: rnd(-3, 3), from: 0.08, to: 1, alpha: 0.34, fadeIn: 0.05, color: SMOKE, fadeTo: PALE,
        });
      }
    }
    // the main cloud rolls forward out of the flash
    for (let i = 0; i < (big ? 6 : 2); i++) {
      const v = rnd(1.5, 6.5) * k;
      this.puffs.spawn({
        sheet: SHEET.Puff, x: m.x + dx * rnd(0.3, 1.6) * k, y: m.y + dy * rnd(0.3, 1.6) * k, z: m.z + dz * rnd(0.3, 1.6) * k,
        vx: dx * v + rnd(-0.5, 0.5), vy: dy * v * 0.7 + rnd(0, 0.5), vz: dz * v + rnd(-0.5, 0.5), drag: 3.4, lift: 0.15, delay: 0.05 + i * 0.02,
        life: rnd(1.0, 2.1), size: rnd(0.35, 0.8) * k, grow: rnd(1.0, 2.4) * k, turn: rnd(-3, 3), spin: rnd(-0.2, 0.2), from: 0.06, to: 1, alpha: 0.38, fadeIn: 0.08, color: SMOKE, fadeTo: PALE,
      });
    }
    // the pressure wave lifts dust in front of the gun, not all around it
    const reach = big ? 1.9 : 2.3;
    this.dust.add({
      x: r.x + Math.cos(m.yaw) * reach, z: r.z + Math.sin(m.yaw) * reach, radius: big ? 3.6 : 1.9, life: big ? 1.5 : 0.9, alpha: big ? 0.62 : 0.42, color: this.soil.dust,
      yaw: m.yaw, bias: 0.75, delay: 0.03,
    });
    for (let i = 0; i < (big ? 14 : 6); i++) {
      const v = rnd(5, 19) * k;
      this.spark(m.x, m.y, m.z, dx * v + rnd(-2, 2), dy * v + rnd(-1.4, 1.8), dz * v + rnd(-2, 2), rnd(0.08, 0.36), 0.032);
    }
    if (big) {
      // recoil digs at the spades, and the spent case drops out behind the breech a moment later
      for (const s of [1, -1]) {
        this.dust.add({
          x: r.x - Math.cos(r.hull) * 3.1 - Math.sin(r.hull) * s * 1.82, z: r.z - Math.sin(r.hull) * 3.1 + Math.cos(r.hull) * s * 1.82,
          radius: 0.95, life: 0.9, alpha: 0.5, color: this.soil.dust, yaw: r.hull + Math.PI, bias: 0.6, delay: 0.04,
        });
      }
      const back = 0.95;
      this.brass.add(r.x + Math.cos(r.hull) * SIEGE.turretX - Math.cos(m.yaw) * back + px * 0.2, 1.25, r.z + Math.sin(r.hull) * SIEGE.turretX - Math.sin(m.yaw) * back + pz * 0.2,
        -Math.cos(m.yaw) * 1.6 + px * 1.5, 2.4, -Math.sin(m.yaw) * 1.6 + pz * 1.5, [0.34, 0.12, 0.12], 7, 0.42, m.yaw);
    }
  }

  /** Earth thrown out in jagged fingers: each is a string of puffs laid along one ballistic arc, thinner toward the tip. */
  private streamer(x: number, z: number, angle: number, out: number, up: number, k: number): void {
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

  /** One burst of burning gas and soot in the same volume: it glows in the folds, then cools to grey. */
  private fireball(x: number, y: number, z: number, size: number, life: number, delay = 0, vx = 0, vz = 0, vy = 0.7, heat = 1.2): void {
    this.puffs.spawn({
      sheet: SHEET.Blast, x, y, z, vx, vy, vz, drag: 1.8, delay, life, size, grow: size * 0.42, turn: rnd(-0.7, 0.7), spin: rnd(-0.12, 0.12), from: 0.01, to: 1,
      color: SOOT, fadeTo: ASH, heat,
    });
  }

  private impact(x: number, z: number, splash: number, big: boolean): void {
    const k = big ? splash / 2.8 : 0.42;
    this.flash(x, 0.5 * k, z, 2.7 * k, 0.065, big ? 58 : 14);
    if (big) this.flash(x, 1.0, z, 1.5, 0.36, 17);
    const a0 = rnd(0, 6.283);
    this.fireball(x, 0.95 * k, z, 3.7 * k, big ? 2.5 : 1.1);
    for (let i = 0; i < (big ? 3 : 1); i++) {
      const a = a0 + i * 2.1 + rnd(-0.5, 0.5);
      const v = rnd(1.0, 2.6) * k;
      this.fireball(x + Math.cos(a) * 0.45 * k, rnd(0.6, 1.1) * k, z + Math.sin(a) * 0.4 * k, rnd(1.5, 2.6) * k, rnd(1.5, 2.3), 0.02 + i * 0.03, Math.cos(a) * v, Math.sin(a) * v, rnd(0.6, 1.8), 1.1);
    }
    const fingers = big ? 7 : 3;
    for (let i = 0; i < fingers; i++) this.streamer(x, z, a0 + (i / fingers) * 6.283 + rnd(-0.4, 0.4), rnd(2.5, 7.5) * Math.sqrt(k), rnd(3.2, 7.5) * Math.sqrt(k), k);
    this.dust.add({ x, z, radius: 4.3 * k, life: big ? 2.0 : 1.0, alpha: big ? 0.78 : 0.5, color: this.soil.dust, yaw: a0, bias: 0.15 });
    for (let i = 0; i < (big ? 4 : 1); i++) {
      // a few big uneven billows roll over the dust sheet
      const a = a0 + rnd(0, 6.283);
      const v = rnd(1.8, 5.2) * Math.sqrt(k);
      this.puffs.spawn({
        sheet: SHEET.Puff, x: x + Math.cos(a) * 0.6 * k, y: 0.25, z: z + Math.sin(a) * 0.6 * k, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: rnd(0.1, 0.5), drag: 2.8, delay: rnd(0.02, 0.12),
        life: rnd(1.1, 2.3), size: rnd(0.4, 1.0) * k, grow: rnd(1.0, 2.6) * k, turn: rnd(-3, 3), from: 0.06, to: 1, alpha: 0.42, color: this.soil.dirt, fadeTo: this.soil.dust,
      });
    }
    // the column keeps feeding smoke that rises out of it and leans with the wind
    for (let i = 0; i < (big ? 6 : 1); i++) {
      this.puffs.spawn({
        sheet: SHEET.Puff, x: x + rnd(-0.5, 0.5) * k, y: rnd(0.7, 1.5) * k, z: z + rnd(-0.4, 0.4) * k, vy: rnd(0.7, 1.4), drag: 0.5, delay: 0.25 + i * 0.22, life: rnd(2.4, 3.4),
        size: rnd(0.9, 1.5) * k, grow: rnd(1.6, 2.6) * k, turn: rnd(-3, 3), spin: rnd(-0.12, 0.12), from: 0.12, to: 1, alpha: 0.40, fadeIn: 0.22, color: SOOT, fadeTo: ASH,
      });
    }
    for (let i = 0; i < (big ? 26 : 7); i++) {
      const a = rnd(0, 6.283);
      const v = rnd(1.5, 6.5) * Math.sqrt(k);
      const s = rnd(0.04, 0.2) * Math.sqrt(k);
      this.rocks.add(x, 0.25, z, Math.cos(a) * v, rnd(3, 9.5) * Math.sqrt(k), Math.sin(a) * v, [s, s * rnd(0.6, 1), s * rnd(0.7, 1.2)], rnd(1.6, 3.4));
    }
    for (let i = 0; i < (big ? 34 : 10); i++) {
      const a = rnd(0, 6.283);
      const v = rnd(2, 15) * Math.sqrt(k);
      this.spark(x, 0.4, z, Math.cos(a) * v, rnd(1, 11) * Math.sqrt(k), Math.sin(a) * v, rnd(0.12, 0.75), 0.034 * Math.sqrt(k));
    }
    this.scorch(x, z, 2.7 * k * rnd(0.85, 1.12), big ? LOOK.scorch.seconds : LOOK.scorch.seconds * 0.4, big ? 0.95 : 0.6);
  }

  /** The burn appears under the dust, so nobody sees it switch on. */
  private scorch(x: number, z: number, radius: number, seconds: number, alpha: number): void {
    const kinds = [MARK.ScorchA, MARK.ScorchB, MARK.ScorchC, MARK.ScorchD];
    this.marks.add({
      kind: kinds[Math.floor(Math.random() * 4)], x, z, hx: radius, hz: radius * (Math.random() < 0.5 ? -1 : 1) * rnd(0.88, 1), rot: rnd(0, 6.28), born: this.clock,
      seconds, fade: LOOK.scorch.fade, alpha, heat: LOOK.scorch.emberSeconds, rise: 0.22,
    });
  }

  private death(x: number, z: number, game: Game): void {
    // the unit slot still holds its last pose, so the wreck starts exactly where the tank stood
    let near: { id: number; r: Rig } | null = null;
    for (const [id, r] of this.rigs) if (Math.hypot(r.x - x, r.z - z) < 0.6 && !game.world.units[id].alive) near = { id, r };
    this.flash(x, 1, z, 3.4, 0.09, 64);
    this.flash(x, 1.2, z, 2.0, 0.5, 26);
    this.fireball(x, 1.3, z, 4.4, 2.3, 0, 0, 0, 0.8, 1.25);
    this.fireball(x + 0.7, 1.2, z + 0.3, 2.9, 1.9, 0.10, 1.0, 0.4, 1.4, 1.2);
    this.fireball(x - 0.8, 1.0, z - 0.2, 2.5, 1.8, 0.20, -1.0, -0.3, 1.2, 1.15);
    this.fireball(x + 0.1, 1.4, z + 0.5, 1.9, 1.5, 0.34, 0.2, 0.8, 1.9, 1.2);
    const a0 = rnd(0, 6.283);
    for (let i = 0; i < 5; i++) this.streamer(x, z, a0 + i * 1.257 + rnd(-0.4, 0.4), rnd(4, 8), rnd(4, 7), 0.8);
    this.dust.add({ x, z, radius: 4.8, life: 1.9, alpha: 0.7, color: this.soil.dust });
    for (let i = 0; i < 26; i++) {
      const a = rnd(0, 6.283);
      const v = rnd(2, 8);
      this.scrap.add(x, 1, z, Math.cos(a) * v, rnd(3, 10), Math.sin(a) * v, [rnd(0.08, 0.34), rnd(0.03, 0.07), rnd(0.07, 0.24)], rnd(2.5, 5));
    }
    for (let i = 0; i < 44; i++) {
      const a = rnd(0, 6.283);
      const v = rnd(2, 15);
      this.spark(x, 1, z, Math.cos(a) * v, rnd(1, 12), Math.sin(a) * v, rnd(0.15, 0.9), 0.036);
    }
    this.scorch(x, z, 3.1, LOOK.scorch.seconds, 0.95);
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
          turn: rnd(-3, 3), from: 0.02, to: 1, alpha: 0.6, fadeIn: 0.08, color: SOOT, fadeTo: ASH, heat: 0,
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
      const launch = p.launchHeight || SIEGE.mobile.muzzleHeight; // plain Howitzer shells carry no height
      const height = launch * (1 - s) + p.arcHeight * 4 * s * (1 - s) + 0.12;
      const climb = (-launch + p.arcHeight * 4 * (1 - 2 * s)) / total;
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
      this.sparksLayer.add(SPRITE.Solid, x - dir.x * (L + back), height - dir.y * (L + back), z - dir.z * (L + back), x - dir.x * L, height - dir.y * L, z - dir.z * L, 0.03, EMBER, 0.35);
      this.sparksLayer.add(SPRITE.Soft, x - dir.x * L, height - dir.y * L, z - dir.z * L, x - dir.x * L, height - dir.y * L, z - dir.z * L, 0.24, EMBER, 0.6);
      let t = this.trails.get(i);
      const flown = s * total;
      if (!t || t.sx !== p.sx || t.sy !== p.sy || t.t > flown) this.trails.set(i, (t = { sx: p.sx, sy: p.sy, t: flown }));
      // evenly spaced along the flight path, whatever the frame rate
      while (p.arcHeight > 0 && t.t + LOOK.shell.trailEvery < flown) {
        t.t += LOOK.shell.trailEvery;
        const o = L + flown - t.t;
        this.puffs.spawn({
          sheet: SHEET.Puff, x: x - dir.x * o, y: height - dir.y * o, z: z - dir.z * o, vx: rnd(-0.05, 0.05), vy: rnd(-0.03, 0.06), vz: rnd(-0.05, 0.05),
          life: rnd(0.8, 1.05), size: 0.16, grow: 0.62, turn: rnd(-3, 3), from: 0.4, to: 1, alpha: 0.12, fadeIn: 0.06, color: PALE,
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
      // a bright head and a thinner, dimmer tail; both get longer with speed
      const len = 0.022;
      const w = s.width * (0.45 + 0.55 * f);
      const mx = s.x - s.vx * len, my = s.y - s.vy * len, mz = s.z - s.vz * len;
      this.sparksLayer.add(SPRITE.Solid, mx, my, mz, s.x, s.y, s.z, w, f > 0.6 ? HOT : EMBER, f * s.hot);
      this.sparksLayer.add(SPRITE.Solid, mx - s.vx * len * 1.3, my - s.vy * len * 1.3, mz - s.vz * len * 1.3, mx, my, mz, w * 0.5, EMBER, 0.55 * f * s.hot);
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
