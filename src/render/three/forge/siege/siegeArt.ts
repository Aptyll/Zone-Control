import { Group, InstancedMesh, Matrix4, Quaternion, Vector3, type Scene } from 'three';
import { DT, SIEGE, UT } from '../../../../config';
import type { Game } from '../../../../game';
import type { SimEvent, Unit } from '../../../../sim/entities';
import { angleDiff } from '../../../../sim/world';
import { DECAL, DecalLayer, SPRITE } from '../../layers';
import { casings, shellMesh, type ChunkLayer } from '../../combat/debris';
import { ASH, EMBER, PALE, SMOKE, SOOT, lerp, rnd, type FxKit } from '../../combat/kit';
import { MARK } from '../../combat/marks';
import { SHEET } from '../../combat/puffs';
import type { Wardrobe } from '../skins/wardrobe';
import { loadHowitzer, type HowitzerAsset } from './asset';
import { LOOK } from './look';
import { TankLayer, type TankPose } from './tankLayer';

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
  health: number;
  hurt: number; // seconds since the last visible hit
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

const BLACK = [0, 0, 0] as const;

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
  /** Settles once the files have loaded or failed. */
  readonly loaded: Promise<void>;
  /** The vehicles alone, without shells and shade. */
  readonly group = new Group();
  private asset!: HowitzerAsset;
  private tanks!: TankLayer;
  private brass!: ChunkLayer;
  private shells!: InstancedMesh;
  private shade = new DecalLayer(1400, false);
  private shift = 0;
  private rigs = new Map<number, Rig>();
  private wrecks: Wreck[] = [];
  private trails = new Map<number, { sx: number; sy: number; t: number }>();
  private clock = 0;
  private frame = 0;
  private close = false;

  constructor(private scene: Scene, private pitch: number, private kit: FxKit, kitReady: Promise<void>) {
    this.shade.mesh.renderOrder = 1;
    scene.add(this.shade.mesh, this.group);
    this.loaded = this.load(kitReady).catch((err) => console.warn('Forge Howitzer could not load, keeping the default model:', err));
  }

  private async load(kitReady: Promise<void>): Promise<void> {
    // its smoke and marks come from the shared kit, so both have to be there
    await kitReady;
    const asset = await loadHowitzer(SIEGE.turretX);
    this.asset = asset;
    this.tanks = new TankLayer(asset, 256, SIEGE.turretX);
    this.brass = casings();
    this.shells = shellMesh(200);
    this.tanks.lodShift = this.lodShift;
    this.group.add(...this.tanks.meshes, this.tanks.shadow);
    this.scene.add(this.brass.mesh, this.shells);
    this.ready = true;
  }

  /** Levels of detail to leave out, for slow graphics cards. */
  get lodShift(): number {
    return this.shift;
  }
  set lodShift(n: number) {
    this.shift = n;
    if (this.ready) this.tanks.lodShift = n;
  }

  reset(): void {
    this.rigs.clear();
    this.trails.clear();
    this.wrecks.length = 0;
    if (this.ready) this.brass.clear();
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

  /** Puts just these Howitzers into `group`, parked. For pictures outside of a match. `density` as in TankLayer. */
  park(list: ReadonlyArray<{ x: number; z: number; yaw: number; ran: number; skin: number }>, color: readonly number[], density: number): void {
    if (!this.ready) return;
    this.tanks.begin();
    for (const { x, z, yaw, ran, skin } of list) {
      const wheel = ran / LOOK.wheelRadius;
      this.tanks.add({ x, z, heave: 0, hull: yaw, turret: 0, siege: 0, lift: 0, recoil: 0, drum: 0, wheelL: wheel, wheelR: wheel, pitch: 0, roll: 0, color, shade: 1, burn: 0, skin });
    }
    this.tanks.end(density, density);
  }

  render(game: Game, alpha: number, dt: number, team: ReadonlyArray<readonly number[]>, wardrobe: Wardrobe): void {
    if (!this.ready) return;
    this.clock += dt;
    this.frame++;
    this.close = game.cam.zoom > 18;
    const w = game.world;
    const { onView, seen } = this.kit;
    this.tanks.begin();
    this.shade.begin();

    const now = w.tick - 1 + alpha;
    for (let i = 0; i < w.unitHigh; i++) {
      const u = w.units[i];
      if (!u.alive || u.type !== UT.Howitzer) continue;
      const visible = game.unitVisible(i);
      this.howitzer(u, now, alpha, dt, team[u.owner], wardrobe.skin(u.owner, UT.Howitzer), visible, onView, game.unitSensorOnly(i), u.hp / w.maxHp(u.owner, u.type),
        u.target < 0 ? null : u.targetIsStruct ? w.structures[u.target] : w.units[u.target]);
    }
    for (const [id, r] of this.rigs) if (r.seen !== this.frame) this.rigs.delete(id);

    this.drawWrecks(dt, onView);
    this.drawShells(game, alpha, seen, team);
    this.brass.update(dt, seen);
    this.tanks.end(game.cam.zoom * this.kit.pixelRatio, game.cam.zoom);
    this.shade.end();
  }

  // ------------------------------------------------------------------ the vehicle

  private howitzer(
    u: Omit<Pose, 'cooldown' | 'tick'>, now: number, alpha: number, dt: number, color: readonly number[], skin: number, visible: boolean,
    onView: (x: number, z: number) => boolean, sensorOnly: boolean, health: number, target: { x: number; y: number } | null,
  ): void {
    const x = lerp(u.px, u.x, alpha);
    const z = lerp(u.py, u.y, alpha);
    const hull = lerpAngle(u.pFacing, u.facing, alpha);
    const turret = angleDiff(hull, lerpAngle(u.pTurret, u.turret, alpha));
    const siege = lerp(u.pSiege, u.siege, alpha);
    let r = this.rigs.get(u.id);
    if (!r || Math.hypot(r.x - x, r.z - z) > 3) {
      r = { x, z, hull, siege, lift: 0, wheelL: 0, wheelR: 0, speed: 0, pitch: 0, pitchV: 0, roll: 0, rollV: 0, health, hurt: 9, shot: u.lastShotTick, shots: 0, shotSiege: siege, tread: 0, dust: 0, smoke: 0, seen: 0, flash: null };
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
    // it leans out of its turns and jolts when hit
    if (dt > 0) r.rollV += (turned / dt) * speed * R.turn * dt;
    r.hurt += dt;
    if (health < r.health - 1e-4 && r.hurt > R.hitGap) {
      r.hurt = 0;
      r.rollV += Math.random() < 0.5 ? R.hit : -R.hit;
      r.pitchV += R.hit * 0.6;
    }
    r.health = health;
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
      this.kit.puffs.spawn({
        sheet: SHEET.Puff, x: x - cs * 1.5 - sn * s * 0.9, y: 0.16, z: z - sn * 1.5 + cs * s * 0.9, vx: -cs * 0.5, vz: -sn * 0.5, vy: 0.3,
        life: rnd(0.9, 1.5), size: 0.45, grow: 1.1, turn: rnd(-0.5, 0.5), from: 0.05, to: 0.9, alpha: 0.26, color: this.kit.soil.dust,
      });
    }
    r.smoke -= dt;
    if (r.smoke <= 0 && !sensorOnly) {
      if (health < LOOK.smokeBelow) {
        r.smoke = 0.14 + health * 0.3;
        this.kit.puffs.spawn({
          sheet: SHEET.Puff, x: x + cs * 0.68 - sn * 0.38, y: 1.1, z: z + sn * 0.68 + cs * 0.38, vy: 0.9, life: rnd(1.4, 2.2), size: 0.4, grow: 1.4,
          turn: rnd(-0.6, 0.6), from: 0.03, to: 0.95, alpha: 0.75, color: SOOT, heat: health < 0.25 ? 0.5 : 0,
        });
      } else if (Math.abs(r.speed) > 0.3 || (siege > 0.02 && siege < 0.98)) {
        r.smoke = 0.12;
        this.kit.puffs.spawn({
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
      color, shade: sensorOnly ? 0.45 : 1 + R.hitFlash * Math.max(0, 1 - r.hurt / R.hitSeconds), burn: 0, skin,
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
    if (!this.kit.soil.tracks) return;
    r.tread += Math.abs(along);
    if (r.tread < LOOK.tracks.spacing) return;
    r.tread = 0;
    for (const s of [1, -1]) {
      this.kit.marks.add({
        kind: MARK.Track, x: r.x - cs * 1.16 - sn * s * 0.94, z: r.z - sn * 1.16 + cs * s * 0.94, hx: LOOK.tracks.spacing * 0.53, hz: 0.2,
        rot: r.hull, born: this.kit.clock, seconds: LOOK.tracks.seconds, fade: 8, alpha: LOOK.tracks.alpha, heat: 0,
      });
    }
  }

  // ------------------------------------------------------------------ effects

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
      this.kit.dust.add({ x, z, radius, life: 1.1, alpha: 0.6, color: this.kit.soil.dust, yaw, bias });
      for (let i = 0; i < billows; i++) {
        const a = yaw + rnd(-1.3, 1.3);
        const v = rnd(0.5, 1.5);
        this.kit.puffs.spawn({
          sheet: SHEET.Puff, x, y: 0.12, z, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: rnd(0.15, 0.5), drag: 3,
          life: rnd(0.7, 1.4), size: rnd(0.2, 0.45), grow: rnd(0.4, 0.9), turn: rnd(-3, 3), from: 0.1, to: 1, alpha: 0.34, color: this.kit.soil.dust,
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
      const [x, z] = at(-LOOK.foot.x, s * LOOK.foot.y);
      thud(-LOOK.foot.x, s * LOOK.foot.y, 1.5, 2, hull + Math.PI, 0.35);
      if (deploying) {
        for (let i = 0; i < 6; i++) this.kit.rocks.add(x, 0.1, z, rnd(-1.6, 1.6), rnd(1.2, 3.2), rnd(-1.6, 1.6), [rnd(0.04, 0.11), rnd(0.03, 0.08), rnd(0.04, 0.11)], rnd(1.5, 2.6));
        this.kit.marks.add({ kind: MARK.Crack, x, z, hx: 0.62, hz: 0.62, rot: hull + s * 0.54, born: this.kit.clock, seconds: 40, fade: 12, alpha: 0.85, heat: 0 });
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

    this.kit.flash(m.x + dx * 0.5, m.y + dy * 0.5, m.z + dz * 0.5, 2.7 * k, 0.09, big ? 46 : 16);
    // the flash stays on the brake while the barrel kicks back; only its smoke is left behind
    const size = 4.0 * k;
    r.flash = { x: 0, y: 0, z: 0, reach: size * 0.31 };
    this.kit.puffs.spawn({
      sheet: SHEET.Flash, x: m.x, y: m.y, z: m.z, life: big ? 0.30 : 0.2, size, turn: Math.atan2(sy, sx), stretch: Math.max(0.5, Math.hypot(sx, sy)),
      from: 0, to: 0.60, color: SOOT, fadeTo: SMOKE, heat: 1.0, anchor: r.flash,
    });
    // brake smoke: two short fans, swept a little backward
    for (const s of [1, -1]) {
      for (let i = 0; i < (big ? 3 : 1); i++) {
        const v = rnd(1.5, 4.5) * k;
        this.kit.puffs.spawn({
          sheet: SHEET.Puff, x: m.x + px * s * 0.25, y: m.y, z: m.z + pz * s * 0.25, delay: 0.05 + i * 0.02,
          vx: px * s * v - dx * 0.7, vy: rnd(-0.2, 0.6), vz: pz * s * v - dz * 0.7, drag: 5, life: rnd(0.6, 1.1), size: rnd(0.25, 0.4) * k, grow: rnd(0.8, 1.5) * k,
          turn: rnd(-3, 3), from: 0.08, to: 1, alpha: 0.34, fadeIn: 0.05, color: SMOKE, fadeTo: PALE,
        });
      }
    }
    // the main cloud rolls forward out of the flash
    for (let i = 0; i < (big ? 6 : 2); i++) {
      const v = rnd(1.5, 6.5) * k;
      this.kit.puffs.spawn({
        sheet: SHEET.Puff, x: m.x + dx * rnd(0.3, 1.6) * k, y: m.y + dy * rnd(0.3, 1.6) * k, z: m.z + dz * rnd(0.3, 1.6) * k,
        vx: dx * v + rnd(-0.5, 0.5), vy: dy * v * 0.7 + rnd(0, 0.5), vz: dz * v + rnd(-0.5, 0.5), drag: 3.4, lift: 0.15, delay: 0.05 + i * 0.02,
        life: rnd(1.0, 2.1), size: rnd(0.35, 0.8) * k, grow: rnd(1.0, 2.4) * k, turn: rnd(-3, 3), spin: rnd(-0.2, 0.2), from: 0.06, to: 1, alpha: 0.38, fadeIn: 0.08, color: SMOKE, fadeTo: PALE,
      });
    }
    // the pressure wave lifts dust in front of the gun, not all around it
    const reach = big ? 1.9 : 2.3;
    this.kit.dust.add({
      x: r.x + Math.cos(m.yaw) * reach, z: r.z + Math.sin(m.yaw) * reach, radius: big ? 3.6 : 1.9, life: big ? 1.5 : 0.9, alpha: big ? 0.62 : 0.42, color: this.kit.soil.dust,
      yaw: m.yaw, bias: 0.75, delay: 0.03,
    });
    for (let i = 0; i < (big ? 14 : 6); i++) {
      const v = rnd(5, 19) * k;
      this.kit.spark(m.x, m.y, m.z, dx * v + rnd(-2, 2), dy * v + rnd(-1.4, 1.8), dz * v + rnd(-2, 2), rnd(0.08, 0.36), 0.032);
    }
    if (big) {
      // recoil digs at the spades, and the spent case drops out behind the breech a moment later
      for (const s of [1, -1]) {
        this.kit.dust.add({
          x: r.x - Math.cos(r.hull) * LOOK.foot.x - Math.sin(r.hull) * s * LOOK.foot.y, z: r.z - Math.sin(r.hull) * LOOK.foot.x + Math.cos(r.hull) * s * LOOK.foot.y,
          radius: 0.95, life: 0.9, alpha: 0.5, color: this.kit.soil.dust, yaw: r.hull + Math.PI, bias: 0.6, delay: 0.04,
        });
      }
      const back = 0.95;
      this.brass.add(r.x + Math.cos(r.hull) * SIEGE.turretX - Math.cos(m.yaw) * back + px * 0.2, 1.25, r.z + Math.sin(r.hull) * SIEGE.turretX - Math.sin(m.yaw) * back + pz * 0.2,
        -Math.cos(m.yaw) * 1.6 + px * 1.5, 2.4, -Math.sin(m.yaw) * 1.6 + pz * 1.5, [0.34, 0.12, 0.12], 7, 0.42, m.yaw);
    }
  }

  private impact(x: number, z: number, splash: number, big: boolean): void {
    const k = big ? splash / 2.8 : LOOK.hit.packed;
    this.kit.flash(x, 0.5 * k, z, 2.7 * k, 0.065, big ? 58 : 14);
    if (big) this.kit.flash(x, 1.0, z, 1.5, 0.36, 17);
    const a0 = rnd(0, 6.283);
    this.kit.fireball(x, 0.95 * k, z, LOOK.hit.fire * k, big ? 2.5 : 1.1);
    for (let i = 0; i < (big ? 3 : 1); i++) {
      const a = a0 + i * 2.1 + rnd(-0.5, 0.5);
      const v = rnd(1.0, 2.6) * k;
      this.kit.fireball(x + Math.cos(a) * 0.45 * k, rnd(0.6, 1.1) * k, z + Math.sin(a) * 0.4 * k, rnd(1.5, 2.6) * k, rnd(1.5, 2.3), 0.02 + i * 0.03, Math.cos(a) * v, Math.sin(a) * v, rnd(0.6, 1.8), 1.1);
    }
    const fingers = big ? 7 : 3;
    for (let i = 0; i < fingers; i++) this.kit.streamer(x, z, a0 + (i / fingers) * 6.283 + rnd(-0.4, 0.4), rnd(2.5, 7.5) * Math.sqrt(k), rnd(3.2, 7.5) * Math.sqrt(k), k);
    this.kit.dust.add({ x, z, radius: 4.3 * k, life: big ? 2.0 : 1.0, alpha: big ? 0.78 : 0.5, color: this.kit.soil.dust, yaw: a0, bias: 0.15 });
    for (let i = 0; i < (big ? 4 : 1); i++) {
      // a few big uneven billows roll over the dust sheet
      const a = a0 + rnd(0, 6.283);
      const v = rnd(1.8, 5.2) * Math.sqrt(k);
      this.kit.puffs.spawn({
        sheet: SHEET.Puff, x: x + Math.cos(a) * 0.6 * k, y: 0.25, z: z + Math.sin(a) * 0.6 * k, vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: rnd(0.1, 0.5), drag: 2.8, delay: rnd(0.02, 0.12),
        life: rnd(1.1, 2.3), size: rnd(0.4, 1.0) * k, grow: rnd(1.0, 2.6) * k, turn: rnd(-3, 3), from: 0.06, to: 1, alpha: 0.42, color: this.kit.soil.dirt, fadeTo: this.kit.soil.dust,
      });
    }
    // the column keeps feeding smoke that rises out of it and leans with the wind
    for (let i = 0; i < (big ? 6 : 1); i++) {
      this.kit.puffs.spawn({
        sheet: SHEET.Puff, x: x + rnd(-0.5, 0.5) * k, y: rnd(0.7, 1.5) * k, z: z + rnd(-0.4, 0.4) * k, vy: rnd(0.7, 1.4), drag: 0.5, delay: 0.25 + i * 0.22, life: rnd(2.4, 3.4),
        size: rnd(0.9, 1.5) * k, grow: rnd(1.6, 2.6) * k, turn: rnd(-3, 3), spin: rnd(-0.12, 0.12), from: 0.12, to: 1, alpha: 0.40, fadeIn: 0.22, color: SOOT, fadeTo: ASH,
      });
    }
    for (let i = 0; i < (big ? 26 : 7); i++) {
      const a = rnd(0, 6.283);
      const v = rnd(1.5, 6.5) * Math.sqrt(k);
      const s = rnd(0.04, 0.2) * Math.sqrt(k);
      this.kit.rocks.add(x, 0.25, z, Math.cos(a) * v, rnd(3, 9.5) * Math.sqrt(k), Math.sin(a) * v, [s, s * rnd(0.6, 1), s * rnd(0.7, 1.2)], rnd(1.6, 3.4));
    }
    for (let i = 0; i < (big ? 34 : 10); i++) {
      const a = rnd(0, 6.283);
      const v = rnd(2, 15) * Math.sqrt(k);
      this.kit.spark(x, 0.4, z, Math.cos(a) * v, rnd(1, 11) * Math.sqrt(k), Math.sin(a) * v, rnd(0.12, 0.75), 0.034 * Math.sqrt(k));
    }
    this.kit.scorch(x, z, 2.7 * k * rnd(0.85, 1.12), big ? LOOK.scorch.seconds : LOOK.scorch.seconds * 0.4, big ? 0.95 : 0.6);
  }

  private death(x: number, z: number, game: Game): void {
    // the unit slot still holds its last pose, so the wreck starts exactly where the tank stood
    let near: { id: number; r: Rig } | null = null;
    for (const [id, r] of this.rigs) if (Math.hypot(r.x - x, r.z - z) < 0.6 && !game.world.units[id].alive) near = { id, r };
    this.kit.flash(x, 1, z, 3.4, 0.09, 64);
    this.kit.flash(x, 1.2, z, 2.0, 0.5, 26);
    this.kit.fireball(x, 1.3, z, 4.4, 2.3, 0, 0, 0, 0.8, 1.25);
    this.kit.fireball(x + 0.7, 1.2, z + 0.3, 2.9, 1.9, 0.10, 1.0, 0.4, 1.4, 1.2);
    this.kit.fireball(x - 0.8, 1.0, z - 0.2, 2.5, 1.8, 0.20, -1.0, -0.3, 1.2, 1.15);
    this.kit.fireball(x + 0.1, 1.4, z + 0.5, 1.9, 1.5, 0.34, 0.2, 0.8, 1.9, 1.2);
    const a0 = rnd(0, 6.283);
    for (let i = 0; i < 5; i++) this.kit.streamer(x, z, a0 + i * 1.257 + rnd(-0.4, 0.4), rnd(4, 8), rnd(4, 7), 0.8);
    this.kit.dust.add({ x, z, radius: 4.8, life: 1.9, alpha: 0.7, color: this.kit.soil.dust });
    for (let i = 0; i < 26; i++) {
      const a = rnd(0, 6.283);
      const v = rnd(2, 8);
      this.kit.scrap.add(x, 1, z, Math.cos(a) * v, rnd(3, 10), Math.sin(a) * v, [rnd(0.08, 0.34), rnd(0.03, 0.07), rnd(0.07, 0.24)], rnd(2.5, 5));
    }
    for (let i = 0; i < 44; i++) {
      const a = rnd(0, 6.283);
      const v = rnd(2, 15);
      this.kit.spark(x, 1, z, Math.cos(a) * v, rnd(1, 12), Math.sin(a) * v, rnd(0.15, 0.9), 0.036);
    }
    this.kit.scorch(x, z, 3.1, LOOK.scorch.seconds, 0.95);
    if (!near) return;
    const u = game.world.units[near.id];
    const r = near.r;
    this.wrecks.push({
      x: r.x, z: r.z, heave: -0.06, hull: r.hull, turret: angleDiff(r.hull, u.turret) + rnd(-0.25, 0.25), siege: r.siege, lift: -r.siege * 0.35 - 0.05, recoil: 0.12,
      drum: 0, wheelL: r.wheelL, wheelR: r.wheelR, pitch: 0.02, roll: rnd(-0.06, 0.06), color: [0.05, 0.05, 0.05], shade: 1, burn: 0, skin: 0, born: this.clock, smoke: 0,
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
        this.kit.puffs.spawn({
          sheet: SHEET.Puff, x: t.x + rnd(-0.5, 0.5), y: 1.0, z: t.z + rnd(-0.4, 0.4), vy: rnd(1.1, 2), drag: 0.5, life: rnd(1.4, 2.6), size: 0.5, grow: rnd(1.2, 2),
          turn: rnd(-3, 3), from: 0.02, to: 1, alpha: 0.6, fadeIn: 0.08, color: SOOT, fadeTo: ASH, heat: 0,
        });
        for (let i = 0; hot && i < 3; i++) this.kit.puffs.spawn({ sheet: SHEET.Blast, x: t.x + rnd(-0.8, 0.8), y: rnd(0.9, 1.2), z: t.z + rnd(-0.45, 0.45), vy: rnd(0.9, 1.7), life: rnd(0.4, 0.75), size: rnd(0.55, 1.1), turn: rnd(-0.4, 0.4), from: 0.03, to: 0.26, alpha: 0.85, fadeIn: 0.12, color: SOOT, heat: 1.05 });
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
      this.kit.streaks.add(SPRITE.Solid, x - dir.x * (L + back), height - dir.y * (L + back), z - dir.z * (L + back), x - dir.x * L, height - dir.y * L, z - dir.z * L, 0.03, EMBER, 0.35);
      this.kit.streaks.add(SPRITE.Soft, x - dir.x * L, height - dir.y * L, z - dir.z * L, x - dir.x * L, height - dir.y * L, z - dir.z * L, 0.24, EMBER, 0.6);
      let t = this.trails.get(i);
      const flown = s * total;
      if (!t || t.sx !== p.sx || t.sy !== p.sy || t.t > flown) this.trails.set(i, (t = { sx: p.sx, sy: p.sy, t: flown }));
      // evenly spaced along the flight path, whatever the frame rate
      while (p.arcHeight > 0 && t.t + LOOK.shell.trailEvery < flown) {
        t.t += LOOK.shell.trailEvery;
        const o = L + flown - t.t;
        this.kit.puffs.spawn({
          sheet: SHEET.Puff, x: x - dir.x * o, y: height - dir.y * o, z: z - dir.z * o, vx: rnd(-0.05, 0.05), vy: rnd(-0.03, 0.06), vz: rnd(-0.05, 0.05),
          life: rnd(0.8, 1.05), size: 0.16, grow: 0.62, turn: rnd(-3, 3), from: 0.4, to: 1, alpha: 0.12, fadeIn: 0.06, color: PALE,
        });
      }
    }
    this.shells.count = n;
    this.shells.visible = n > 0;
    this.shells.instanceMatrix.needsUpdate = n > 0;
  }
}
