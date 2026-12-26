import { DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, type BufferAttribute } from 'three';
import type { Skins } from '../../../../collection/catalog';
import { LIMITS, SIM_HZ, UNIT_STATS, UT, type UnitType } from '../../../../config';
import { Order, type Unit } from '../../../../sim/entities';
import { SHADOW_LAYER } from '../../style';
import { SPRITE, rgb, type SpriteLayer } from '../../layers';
import { calmSkins } from '../skins/dress';
import { SPECIALS, specialOf, type SpecialName } from '../skins/specials';
import { UNIT_OF, Wardrobe } from '../skins/wardrobe';
import { loadDetail, loadSpecial, loadUnit, waitingFor, type Clip, type UnitAsset } from './assets';
import { unitMaterial, type UnitMaterial } from './material';
import { FORGE_UNITS as F, calm, farTint } from './style';

const CAP = LIMITS.maxUnits + F.corpse.max + 64;
const SLOTS = LIMITS.maxUnits + 64;
const TAU = Math.PI * 2;

const wrap = (a: number) => {
  const d = a % TAU;
  return d > Math.PI ? d - TAU : d < -Math.PI ? d + TAU : d;
};
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/** How one body is posed. Frames index the baked animation; see material.ts for the rest. */
export interface Pose {
  idle: number;
  run: number;
  fire: number;
  flash: number;
  /** Weights of the run and fire poses, for the legs and for the upper body. */
  legRun: number;
  legFire: number;
  topRun: number;
  topFire: number;
  /** Upper body yaw relative to the legs. */
  twist: number;
  /** Lean per unit of height, forward and to the right. */
  leanX: number;
  leanZ: number;
  squash: number;
  /** Turns the whole body over around a level axis at `axis` (world yaw of the way it tumbles). */
  tumble: number;
  axis: number;
}

export const restPose = (): Pose => ({
  idle: 0, run: 0, fire: 0, flash: 0, legRun: 0, legFire: 0, topRun: 0, topFire: 0, twist: 0, leanX: 0, leanZ: 0, squash: 0, tumble: 0, axis: 0,
});

const REST = restPose();

/**
 * One unit type: three levels of detail that share their instance buffers. Only one level is drawn per frame.
 * Shadows always use the coarsest one: they are a few soft pixels, and would otherwise double the triangles.
 */
export class TypeLayer {
  readonly meshes: InstancedMesh[] = [];
  readonly mats: UnitMaterial[] = [];
  readonly shadow: InstancedMesh;
  n = 0;
  private m = new Float32Array(CAP * 16);
  private pose = new InstancedBufferAttribute(new Float32Array(CAP * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
  private blend = new InstancedBufferAttribute(new Float32Array(CAP * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
  private motion = new InstancedBufferAttribute(new Float32Array(CAP * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
  private team = new InstancedBufferAttribute(new Float32Array(CAP * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
  private skin = new InstancedBufferAttribute(new Float32Array(CAP), 1).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
  private mat = new InstancedBufferAttribute(this.m, 16).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;

  constructor(readonly type: number, readonly asset: UnitAsset, ownSteel = 0) {
    asset.lods.forEach((geo, lod) => {
      const um = unitMaterial(type, asset, lod, ownSteel);
      geo.setAttribute('iPose', this.pose);
      geo.setAttribute('iBlend', this.blend);
      geo.setAttribute('iMotion', this.motion);
      geo.setAttribute('iTeam', this.team);
      geo.setAttribute('iSkin', this.skin);
      const mesh = new InstancedMesh(geo, um.body, 1);
      mesh.instanceMatrix = this.mat;
      mesh.customDepthMaterial = um.depth;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.visible = false;
      this.meshes.push(mesh);
      this.mats.push(um);
    });
    const coarse = asset.lods.length - 1;
    this.shadow = new InstancedMesh(asset.lods[coarse], this.mats[coarse].body, 1);
    this.shadow.instanceMatrix = this.mat;
    this.shadow.customDepthMaterial = this.mats[coarse].depth;
    this.shadow.castShadow = true;
    this.shadow.frustumCulled = false;
    this.shadow.layers.set(SHADOW_LAYER);
  }

  add(x: number, y: number, z: number, s: number, yaw: number, pose: Readonly<Pose>, col: readonly number[], shade: number, skin: number): void {
    if (this.n >= CAP) return;
    const o = this.n * 16;
    const m = this.m;
    const c = Math.cos(yaw) * s;
    const n = Math.sin(yaw) * s;
    m[o] = c; m[o + 1] = 0; m[o + 2] = n; m[o + 3] = 0;
    m[o + 4] = 0; m[o + 5] = s; m[o + 6] = 0; m[o + 7] = 0;
    m[o + 8] = -n; m[o + 9] = 0; m[o + 10] = c; m[o + 11] = 0;
    m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
    if (pose.tumble) this.tumble(o, pose.tumble, pose.axis, F.thrown.pivot * s);
    const p = this.pose.array as Float32Array;
    const b = this.blend.array as Float32Array;
    const v = this.motion.array as Float32Array;
    const t = this.team.array as Float32Array;
    const k = this.n * 4;
    p[k] = pose.idle; p[k + 1] = pose.run; p[k + 2] = pose.fire; p[k + 3] = pose.flash;
    b[k] = pose.legRun; b[k + 1] = pose.legFire; b[k + 2] = pose.topRun; b[k + 3] = pose.topFire;
    v[k] = pose.twist; v[k + 1] = pose.leanX; v[k + 2] = pose.leanZ; v[k + 3] = pose.squash;
    t[k] = col[0]; t[k + 1] = col[1]; t[k + 2] = col[2]; t[k + 3] = shade;
    (this.skin.array as Float32Array)[this.n] = skin;
    this.n++;
  }

  /** Rolls the matrix at `o` forward along the direction `axis`, around a point `pivot` above its feet. */
  private tumble(o: number, angle: number, axis: number, pivot: number): void {
    const m = this.m;
    const dx = Math.cos(axis);
    const dz = Math.sin(axis);
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    for (let k = 0; k < 16; k += 4) {
      const x = k === 12 ? 0 : m[o + k];
      const y = k === 12 ? -pivot : m[o + k + 1];
      const z = k === 12 ? 0 : m[o + k + 2];
      const along = x * dx + z * dz;
      const turned = along * c + y * s;
      const px = x + (turned - along) * dx;
      const py = y * c - along * s;
      const pz = z + (turned - along) * dz;
      if (k === 12) {
        m[o + 12] += px;
        m[o + 13] += py + pivot;
        m[o + 14] += pz;
      } else {
        m[o + k] = px;
        m[o + k + 1] = py;
        m[o + k + 2] = pz;
      }
    }
  }

  flush(lod: number, teamGain: number, far: number, tint: number, quiet: number): void {
    for (const a of [this.mat, this.pose, this.blend, this.motion, this.team, this.skin] as BufferAttribute[]) {
      a.clearUpdateRanges();
      if (this.n) {
        a.addUpdateRange(0, this.n * a.itemSize);
        a.needsUpdate = true;
      }
    }
    this.shadow.visible = this.n > 0;
    this.shadow.count = this.n;
    this.meshes.forEach((mesh, i) => {
      mesh.visible = i === lod && this.n > 0;
      mesh.count = this.n;
      this.mats[i].teamGain.value = teamGain;
      this.mats[i].far.value = far;
      this.mats[i].tint.value = tint;
      this.mats[i].calm.value = quiet;
    });
  }
}

interface Corpse {
  type: number;
  owner: number;
  x: number;
  y: number;
  yaw: number;
  age: number;
  /** Ground speed, height and climb. */
  vx: number;
  vy: number;
  h: number;
  vh: number;
  /** Seconds the first flight lasts, 0 for a body that just falls over. */
  flight: number;
  /** Seconds it lies still before it sinks. */
  lie: number;
  flip: boolean;
  axis: number;
}

interface Blast {
  x: number;
  y: number;
  radius: number;
}

interface Spark {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
}

/**
 * Draws the infantry and the Builder with the Blender-made models. Purely visual: it watches
 * unit positions, facing and cooldowns and never writes to the simulation.
 */
export class ForgeUnits {
  readonly group = new Group();
  /** Who wears which skin. */
  readonly wardrobe = new Wardrobe();
  /** Visible triangles allowed before a coarser level is used. */
  triangleBudget: number = F.triangleBudget;
  private layers: Array<TypeLayer | undefined> = [];
  /** Armor of the special skins that are here, by the number of the skin. */
  private special: Array<TypeLayer | undefined> = [];
  /** Downloads of special skins: false once one has failed. */
  private asked = new Map<number, boolean>();
  private all: TypeLayer[] = [];
  private loaded: Promise<void> | null = null;
  /** Bodies are so small that a special skin could not be told from the standard look. */
  private tiny = false;
  private lod = 1;
  private dt = 0;
  private px = 1;
  private zoom = 1;
  private sprites!: SpriteLayer;
  // visual state per unit slot
  private seen = new Int8Array(SLOTS).fill(-1); // unit type, or -1
  private owner = new Int8Array(SLOTS);
  private x = new Float32Array(SLOTS);
  private y = new Float32Array(SLOTS);
  private yaw = new Float32Array(SLOTS);
  private phase = new Float32Array(SLOTS);
  private wIdle = new Float32Array(SLOTS);
  private wRun = new Float32Array(SLOTS);
  private wFire = new Float32Array(SLOTS);
  private sinceShot = new Float32Array(SLOTS);
  private cooldown = new Float32Array(SLOTS);
  private hp = new Float32Array(SLOTS);
  /** Seconds since the last visible hit. */
  private sinceHit = new Float32Array(SLOTS);
  private torso = new Float32Array(SLOTS); // world yaw of the shoulders
  /** Running average of the way a soldier heads, as a vector. It gets short when they are pushed to and fro. */
  private headX = new Float32Array(SLOTS);
  private headY = new Float32Array(SLOTS);
  private wanted = new Float32Array(SLOTS); // heading in the simulation one frame ago
  private held = new Float32Array(SLOTS); // seconds since it last jumped
  private aim = new Float32Array(SLOTS); // world yaw of the last shot
  private top = new Float32Array(SLOTS); // how far the upper body has gone into the aiming pose
  private vx = new Float32Array(SLOTS); // smoothed ground velocity
  private vy = new Float32Array(SLOTS);
  private leanX = new Float32Array(SLOTS);
  private leanZ = new Float32Array(SLOTS);
  private leanVX = new Float32Array(SLOTS);
  private leanVZ = new Float32Array(SLOTS);
  private fromX = new Float32Array(SLOTS); // direction the last shot travelled
  private fromY = new Float32Array(SLOTS);
  private pose = restPose();
  private blasts: Blast[] = [];
  private sparks: Spark[] = [];
  private bodyColor = [0, 0, 0];
  private corpses: Corpse[] = [];
  private time = 0;

  /** Loads all models. Until it resolves the caller keeps drawing the old shapes. */
  load(): Promise<void> {
    return (this.loaded ??= Promise.all(F.types.map(async (t) => this.enter(this.layers, t, new TypeLayer(t, await loadUnit(t))))).then(() => undefined));
  }

  private enter(among: Array<TypeLayer | undefined>, at: number, layer: TypeLayer): void {
    among[at] = layer;
    this.all.push(layer);
    this.group.add(...layer.meshes, layer.shadow);
  }

  /**
   * Whether a skin can be drawn. The armor of a special one is only downloaded once somebody asks here, and until it
   * has come its units wear the standard look. If it never comes, that is what they keep.
   */
  hasSkin(skin: number): boolean {
    const name = specialOf(skin);
    if (!name || this.special[skin]) return true;
    if (!this.asked.has(skin)) {
      this.asked.set(skin, true);
      this.fetchSpecial(skin, name).catch((err) => {
        this.asked.set(skin, false);
        console.warn(`special skin ${name} could not load:`, err);
      });
    }
    return !this.asked.get(skin);
  }

  private async fetchSpecial(skin: number, name: SpecialName): Promise<void> {
    await this.load();
    const type = UNIT_OF[SPECIALS[name]];
    this.enter(this.special, skin, new TypeLayer(type, await loadSpecial(name, this.layers[type]!.asset), F.calm.shapes));
  }

  /** Changes what the units of a player wear. */
  dress(owner: number, skins: Skins): void {
    this.wardrobe.dress(owner, skins);
    for (const type of F.types) this.hasSkin(this.wardrobe.skin(owner, type));
  }

  /** Share of the files `load` waits for that are here, 0 to 1. */
  get progress(): number {
    return waitingFor.here / Math.max(1, waitingFor.asked);
  }

  /** Loads the close-up textures. Not needed to play. */
  async loadDetail(): Promise<void> {
    await Promise.all(F.types.map((t) => loadDetail(t, this.layers[t]!.asset)));
  }

  has(type: number): boolean {
    return !!this.layers[type];
  }

  height(type: number): number {
    return this.layers[type]!.asset.meta.height * this.size(type);
  }

  /** How much larger than its built size a type is drawn. */
  size(type: number): number {
    return F.scale * (F.typeScale[type] ?? 1);
  }

  reset(): void {
    this.seen.fill(-1);
    this.corpses = [];
    this.sparks = [];
    this.blasts = [];
  }

  /** `time` is the view clock (stops when the game is paused in capture tools). */
  begin(time: number, zoom: number, dpr: number, sprites: SpriteLayer): void {
    this.dt = Math.min(0.1, Math.max(0, time - this.time));
    this.time = time;
    this.px = zoom * dpr;
    this.zoom = zoom;
    this.tiny = this.px < F.lodPixels[1];
    this.sprites = sprites;
    for (const l of this.all) l.n = 0;
  }

  /** Adds a body to the layer that has its armor: that of its type, or of a special skin. */
  private put(type: number, skin: number, x: number, y: number, z: number, s: number, yaw: number, pose: Readonly<Pose>, col: readonly number[], shade: number): void {
    const own = this.tiny ? undefined : this.special[skin];
    (own ?? this.layers[type]!).add(x, y, z, s, yaw, pose, col, shade, specialOf(skin) ? 0 : skin);
  }

  /** Remembers an explosion until the end of the frame, so bodies it leaves are thrown away from it. */
  blast(x: number, y: number, radius: number): void {
    this.blasts.push({ x, y, radius });
  }

  /** A shot fired from (sx, sy) reached unit `i`: it will flinch or fall the way the shot was going. */
  hitFrom(i: number, sx: number, sy: number): void {
    const dx = this.x[i] - sx;
    const dy = this.y[i] - sy;
    const d = Math.hypot(dx, dy) || 1;
    this.fromX[i] = dx / d;
    this.fromY[i] = dy / d;
  }

  /** Advances one unit's animation. Call for every living unit, drawn or not. */
  track(i: number, u: Unit, x: number, y: number, walk: { yaw: number; speed: number } | null = null): void {
    const l = this.layers[u.type];
    if (!l) return;
    const dt = this.dt;
    if (this.seen[i] !== u.type || this.owner[i] !== u.owner || Math.hypot(x - this.x[i], y - this.y[i]) > 4) {
      this.seen[i] = u.type;
      this.owner[i] = u.owner;
      this.yaw[i] = this.torso[i] = this.aim[i] = walk ? walk.yaw : u.facing;
      this.phase[i] = (i * 0.618) % 1;
      this.wIdle[i] = 1;
      this.wRun[i] = this.wFire[i] = this.top[i] = 0;
      this.vx[i] = this.vy[i] = 0;
      this.leanX[i] = this.leanZ[i] = this.leanVX[i] = this.leanVZ[i] = 0;
      this.fromX[i] = this.fromY[i] = 0;
      this.sinceShot[i] = this.sinceHit[i] = 99;
      this.cooldown[i] = u.cooldown;
      this.hp[i] = u.hp;
    }
    this.x[i] = x;
    this.y[i] = y;
    // a unit on its way in or out of a bunker is drawn on a path of its own
    const speed = walk ? walk.speed : Math.hypot(u.x - u.px, u.y - u.py) * SIM_HZ;
    let facing = walk ? walk.yaw : u.facing;
    this.sinceShot[i] += dt;
    if (u.cooldown > this.cooldown[i]) {
      this.sinceShot[i] = 0;
      this.aim[i] = facing;
    }
    this.cooldown[i] = u.cooldown;
    // the Builder never shoots; it plays the same clip, on a loop, while it works
    if (u.type === UT.Builder && speed < F.walkSpeed && (u.order === Order.Build || u.order === Order.Repair)) {
      if (this.sinceShot[i] > l.asset.meta.clips.fire.frames / l.asset.meta.fps) this.sinceShot[i] = 0;
    }
    this.sinceHit[i] += dt;
    if (u.hp < this.hp[i] - 0.01 && this.sinceHit[i] > F.hit.gap) this.struck(i, u.type, x, y);
    this.hp[i] = u.hp;

    const firing = this.sinceShot[i] < 0.25;
    const moving = speed > F.walkSpeed && !firing;
    const aiming = this.sinceShot[i] < (moving ? F.aimHoldMoving : F.aimHold);
    if (walk || firing || (aiming && !moving)) {
      this.wanted[i] = facing;
      this.headX[i] = Math.cos(facing);
      this.headY[i] = Math.sin(facing);
    } else facing = this.steady(i, facing);

    // the shoulders turn first and the legs follow; on the move they can stay on the last target
    const before = this.yaw[i];
    this.yaw[i] += wrap(facing - before) * (1 - Math.exp(-dt * F.turnRate.legs));
    const off = wrap(this.aim[i] - facing);
    const holds = aiming && (!moving || Math.abs(off) < F.maxTwist * 1.4);
    this.torso[i] += wrap((moving && holds ? this.aim[i] : facing) - this.torso[i]) * (1 - Math.exp(-dt * F.turnRate.torso));
    this.torso[i] = this.yaw[i] + clamp(wrap(this.torso[i] - this.yaw[i]), -F.maxTwist, F.maxTwist);

    // the run cycle advances with ground covered, so planted feet stay planted
    this.phase[i] = (this.phase[i] + (speed * dt) / (l.asset.meta.stride * this.size(u.type))) % 1;
    const run = moving ? Math.min(1, 0.4 + (0.6 * speed) / (F.fullRun * UNIT_STATS[u.type as UnitType].speed)) : 0;
    const fire = !moving && aiming ? 1 : 0;
    const rate = F.blendRate * (1 + F.blendSpread * (((i * 13) % 11) / 5 - 1));
    const k = 1 - Math.exp(-dt * rate * (fire ? 1.8 : 1));
    this.wRun[i] += (run - this.wRun[i]) * k;
    this.wFire[i] += (fire - this.wFire[i]) * k;
    this.wIdle[i] = Math.max(0, 1 - this.wRun[i] - this.wFire[i]);
    this.top[i] += ((holds ? 1 : 0) - this.top[i]) * (1 - Math.exp(-dt * rate * (holds ? 1.8 : 0.7)));

    this.lean(i, u.type, speed, facing, dt > 0 ? wrap(this.yaw[i] - before) / dt : 0);
  }

  /**
   * The way a walking soldier is shown to head. Behind a full front line the simulation turns them many times a second
   * while they look for a gap; shown as it is, the whole crowd twitches. A heading that has lasted a moment, as after an
   * order, is followed at once. One that keeps jumping is averaged, and while the jumps cancel out they look where they looked.
   */
  private steady(i: number, facing: number): number {
    const S = F.steady;
    this.held[i] = Math.abs(wrap(facing - this.wanted[i])) > S.jump ? 0 : this.held[i] + this.dt;
    this.wanted[i] = facing;
    const k = 1 - Math.exp(-this.dt * (this.held[i] > S.lasts ? S.march : S.jam));
    this.headX[i] += (Math.cos(facing) - this.headX[i]) * k;
    this.headY[i] += (Math.sin(facing) - this.headY[i]) * k;
    const x = this.headX[i];
    const y = this.headY[i];
    return x * x + y * y > S.sure * S.sure ? Math.atan2(y, x) : this.yaw[i];
  }

  /** Springs the body toward the lean its change of speed and direction asks for. */
  private lean(i: number, type: number, speed: number, heading: number, turning: number): void {
    const L = F.lean;
    const by = F.leanBy[type];
    const tx = Math.cos(heading) * speed;
    const ty = Math.sin(heading) * speed;
    const ax = tx - this.vx[i];
    const ay = ty - this.vy[i];
    const f = 1 - Math.exp(-this.dt * L.follow);
    this.vx[i] += ax * f;
    this.vy[i] += ay * f;
    const c = Math.cos(this.yaw[i]);
    const s = Math.sin(this.yaw[i]);
    const wantX = clamp((ax * c + ay * s) * by.start, -L.max, L.max);
    const wantZ = clamp((ay * c - ax * s) * by.start + turning * speed * by.turn, -L.max, L.max);
    // two half steps keep the spring steady at low frame rates
    const dt = this.dt / 2;
    for (let n = 0; n < 2; n++) {
      this.leanVX[i] += ((wantX - this.leanX[i]) * L.stiffness - this.leanVX[i] * L.damping) * dt;
      this.leanVZ[i] += ((wantZ - this.leanZ[i]) * L.stiffness - this.leanVZ[i] * L.damping) * dt;
      this.leanX[i] = clamp(this.leanX[i] + this.leanVX[i] * dt, -L.max, L.max);
      this.leanZ[i] = clamp(this.leanZ[i] + this.leanVZ[i] * dt, -L.max, L.max);
    }
  }

  /** A living unit lost health: flash, jolt, and sparks if it carries a shield. */
  private struck(i: number, type: number, x: number, y: number): void {
    this.sinceHit[i] = 0;
    const jolt = F.hit.jolt[type];
    const fc = Math.cos(this.yaw[i]);
    const fs = Math.sin(this.yaw[i]);
    this.leanVX[i] += jolt * (this.fromX[i] * fc + this.fromY[i] * fs);
    this.leanVZ[i] += jolt * (this.fromY[i] * fc - this.fromX[i] * fs);
    if (type !== UT.Brute || this.px < 9) return;
    const S = F.shieldSparks;
    const a = this.torso[i];
    const c = Math.cos(a);
    const s = Math.sin(a);
    for (let n = 0; n < S.count && this.sparks.length < S.max; n++) {
      const dir = a + (Math.random() - 0.5) * 2.4;
      const v = S.speed * (0.5 + Math.random() * 0.7);
      const side = S.side + (Math.random() - 0.5) * 0.5;
      this.sparks.push({
        x: x + c * S.ahead - s * side, y: S.height * (0.6 + Math.random() * 0.6), z: y + s * S.ahead + c * side,
        vx: Math.cos(dir) * v, vy: 1 + Math.random() * 3.5, vz: Math.sin(dir) * v, age: Math.random() * 0.04,
      });
    }
  }

  /** Call for a slot whose unit is not alive. Leaves a body if one was there last frame. */
  gone(i: number, visible: (x: number, y: number) => boolean): void {
    const type = this.seen[i];
    if (type < 0) return;
    this.seen[i] = -1;
    if (!visible(this.x[i], this.y[i])) return;
    if (this.corpses.length >= F.corpse.max) this.corpses.shift();
    const C = F.corpse;
    const T = F.thrown;
    const x = this.x[i];
    const y = this.y[i];
    // it keeps some of its speed and is knocked along by the last shot
    const body: Corpse = {
      type, owner: this.owner[i], x, y, yaw: this.yaw[i], age: 0, h: 0, vh: 0, flight: 0, lie: C.lie, flip: false, axis: 0,
      vx: this.vx[i] * C.keepSpeed + this.fromX[i] * C.knock,
      vy: this.vy[i] * C.keepSpeed + this.fromY[i] * C.knock,
    };
    for (const b of this.blasts) {
      const d = Math.hypot(x - b.x, y - b.y);
      const near = 1 - d / (b.radius * T.reach);
      if (near < 0) continue;
      const a = d > 0.05 ? Math.atan2(y - b.y, x - b.x) : Math.random() * TAU;
      const r = 0.8 + Math.random() * 0.4;
      const speed = (T.speed[0] + (T.speed[1] - T.speed[0]) * near) * r;
      body.vx = Math.cos(a) * speed;
      body.vy = Math.sin(a) * speed;
      body.vh = (T.up[0] + (T.up[1] - T.up[0]) * near) * r;
      body.flight = (2 * body.vh) / T.gravity;
      body.flip = body.vh > T.flipUp;
      body.axis = a;
      break;
    }
    this.corpses.push(body);
    this.thin(x, y);
  }

  /** Bodies pile up where armies meet. Past the limit around a spot, its oldest body starts to sink. */
  private thin(x: number, y: number): void {
    const C = F.corpse;
    let count = 0;
    // newest first; bodies are stored in the order they fell
    for (let k = this.corpses.length - 1; k >= 0; k--) {
      const b = this.corpses[k];
      if (b.lie === 0 || Math.abs(b.x - x) > C.near || Math.abs(b.y - y) > C.near) continue;
      if (++count > C.crowd) b.lie = 0;
    }
  }

  private frame(c: Clip, seconds: number, fps: number): number {
    const f = seconds * fps;
    return c.start + (c.loop ? f % c.frames : Math.min(f, c.frames - 0.001));
  }

  /** `quiet` leaves out its muzzle flash. */
  draw(i: number, x: number, y: number, col: readonly number[], shade: number, quiet = false): void {
    const type = this.seen[i];
    const l = this.layers[type]!;
    const { clips, fps, sockets } = l.asset.meta;
    const fIdle = this.frame(clips.idle, this.time * (0.92 + ((i * 7) % 16) / 100) + i * 0.37, fps);
    const fRun = clips.run.start + this.phase[i] * clips.run.frames;
    const fFire = this.frame(clips.fire, this.sinceShot[i], fps);
    const s = this.size(type);
    const q = this.pose;
    const hurt = Math.max(0, 1 - this.sinceHit[i] / F.hit.seconds);
    q.idle = fIdle;
    q.run = fRun;
    q.fire = fFire;
    q.flash = hurt * hurt * F.hit.strength;
    q.legRun = this.wRun[i];
    q.legFire = this.wFire[i];
    q.topFire = Math.max(this.wFire[i], this.top[i]);
    q.topRun = Math.min(this.wRun[i], 1 - q.topFire);
    q.twist = wrap(this.torso[i] - this.yaw[i]);
    q.leanX = this.leanX[i];
    q.leanZ = this.leanZ[i];
    q.squash = hurt * F.hit.squash;
    q.tumble = 0; // the pose is shared, and the last one drawn may have been a body in the air
    this.put(type, this.wardrobe.skin(this.owner[i], type), x, 0, y, s, this.yaw[i], q, col, shade * (1 - (((i * 37) % 17) / 17) * F.variation));

    if (this.px < 9 || shade < 1) return;
    // where a named point of the upper body is, with its turn and lean
    const cs = Math.cos(this.torso[i]) * s;
    const sn = Math.sin(this.torso[i]) * s;
    const lx = (Math.cos(this.yaw[i]) * q.leanX - Math.sin(this.yaw[i]) * q.leanZ) * s;
    const lz = (Math.sin(this.yaw[i]) * q.leanX + Math.cos(this.yaw[i]) * q.leanZ) * s;
    if (!quiet) {
      const p = sockets.muzzle[Math.floor(fFire)];
      this.muzzle(type, this.sinceShot[i], x + p[0] * cs - p[2] * sn + p[1] * lx, p[1] * s, y + p[0] * sn + p[2] * cs + p[1] * lz, this.torso[i]);
    }
    const thrust = this.wRun[i];
    if (type === UT.Raider && thrust > 0.1) {
      const jet = F.jet;
      const L = jet.length * thrust * (0.86 + 0.14 * Math.sin(this.time * 61 + i * 2.1));
      const f = Math.floor(fRun);
      const bx = Math.cos(this.yaw[i]) * L;
      const bz = Math.sin(this.yaw[i]) * L;
      for (const key of ['jetL', 'jetR']) {
        const p = sockets[key][f];
        const wx = x + p[0] * cs - p[2] * sn + p[1] * lx;
        const wz = y + p[0] * sn + p[2] * cs + p[1] * lz;
        const wy = p[1] * s;
        this.sprites.add(SPRITE.Soft, wx, wy, wz, wx - bx, wy - L * 0.3, wz - bz, jet.width, rgb(jet.color), 0.7 * thrust);
        this.sprites.add(SPRITE.Soft, wx, wy, wz, wx - bx * 0.4, wy - L * 0.12, wz - bz * 0.4, jet.width * 0.55, rgb(jet.core), 0.8 * thrust);
      }
    }
  }

  /** Muzzle flashes of one unit type's shot, `since` seconds after it was fired. Also used for guns that stick out of a bunker. */
  muzzle(type: number, since: number, x: number, y: number, z: number, yaw: number, scale = 1): void {
    const mz = F.muzzle[type];
    if (this.px < 9) return;
    for (const t0 of mz.shots) {
      const t = since - t0;
      if (t < 0 || t > F.muzzleSeconds) continue;
      const k = 1 - (t / F.muzzleSeconds) * 0.6;
      const c = rgb(mz.color);
      const dx = Math.cos(yaw) * mz.length * k * scale;
      const dz = Math.sin(yaw) * mz.length * k * scale;
      this.sprites.add(SPRITE.Soft, x - dx * 0.1, y, z - dz * 0.1, x + dx, y, z + dz, scale * mz.width * 1.5 * k, c, 0.9);
      this.sprites.add(SPRITE.Soft, x, y, z, x + dx * 0.55, y, z + dz * 0.55, scale * mz.width * 0.7, [1, 1, 1], 0.9);
      if (!mz.vents) continue;
      // gas out of both sides of the muzzle brake
      const v = mz.vents * k * scale;
      for (const s of [v, -v]) this.sprites.add(SPRITE.Soft, x, y, z, x - Math.sin(yaw) * s - dx * 0.15, y, z + Math.cos(yaw) * s - dz * 0.15, scale * mz.width * 0.9 * k, c, 0.75);
    }
  }

  /** A still figure, used on bunker roofs to show what the bunker makes. */
  statue(type: number, x: number, y: number, z: number, scale: number, yaw: number, col: readonly number[], shade: number, skin = 0): void {
    const l = this.layers[type]!;
    const q = Object.assign(this.pose, REST);
    q.idle = l.asset.meta.clips.idle.start;
    this.put(type, skin, x, y, z, scale, yaw, q, col, shade);
  }

  /** A figure outside of a match. It breathes with the view clock, and runs by the share `run` once it has come `ran` world units. */
  figure(type: number, x: number, z: number, yaw: number, col: readonly number[], skin: number, run = 0, ran = 0): void {
    const l = this.layers[type]!;
    const { clips, fps, stride } = l.asset.meta;
    const s = this.size(type);
    const q = Object.assign(this.pose, REST);
    q.idle = this.frame(clips.idle, this.time, fps);
    q.run = clips.run.start + ((ran / (stride * s)) % 1) * clips.run.frames;
    q.legRun = q.topRun = run;
    this.put(type, skin, x, 0, z, s, yaw, q, col, 1);
  }

  drawCorpses(team: ReadonlyArray<readonly number[]>, visible: (x: number, y: number) => boolean, solid: (x: number, y: number) => boolean): void {
    const c = F.corpse;
    const T = F.thrown;
    const dt = this.dt;
    const q = Object.assign(this.pose, REST);
    let keep = 0;
    for (const b of this.corpses) {
      b.age += dt;
      const l = this.layers[b.type]!;
      const { clips, fps } = l.asset.meta;
      const down = clips.death.frames / fps;
      const sink = Math.max(0, (b.age - Math.max(down, b.flight) - b.lie) / c.sink);
      if (sink >= 1) continue;
      this.corpses[keep++] = b;
      if (Math.abs(b.vx) + Math.abs(b.vy) > 0.05) {
        const nx = b.x + b.vx * dt;
        const ny = b.y + b.vy * dt;
        // a body that meets a wall drops at its foot
        if (solid(nx, ny)) b.vx = b.vy = 0;
        else {
          b.x = nx;
          b.y = ny;
        }
      }
      if (b.h > 0 || b.vh > 0) {
        b.vh -= T.gravity * dt;
        b.h += b.vh * dt;
        if (b.h <= 0) {
          b.h = 0;
          b.vh = b.vh < -3 ? -b.vh * T.bounce : 0;
        }
      } else {
        const f = Math.exp(-dt * c.friction);
        b.vx *= f;
        b.vy *= f;
      }
      if (!visible(b.x, b.y)) continue;
      // in the air the fall is stretched so it finishes just after landing
      const air = Math.min(b.age, b.flight);
      const t = b.flight ? (air / b.flight) * down * T.pose + Math.max(0, b.age - b.flight) : b.age;
      const turn = b.flip && b.age < b.flight ? air / b.flight : 0;
      const fallen = Math.min(1, b.age / Math.min(down, c.quick));
      const dark = 1 - (1 - c.darken) * fallen;
      const col = team[b.owner];
      const grey = (col[0] + col[1] + col[2]) / 3;
      for (let k = 0; k < 3; k++) this.bodyColor[k] = col[k] + (grey * c.tint[k] - col[k]) * c.fade * fallen;
      q.idle = this.frame(clips.death, t, fps);
      q.tumble = turn * TAU;
      q.axis = b.axis;
      q.flash = -c.floor * fallen; // below zero: see the material
      q.squash = c.flat * (b.flight ? Math.max(0, Math.min(1, (b.age - b.flight) / c.quick)) : fallen);
      this.put(b.type, this.wardrobe.skin(b.owner, b.type), b.x, b.h - c.depth * sink * sink, b.y, this.size(b.type), b.yaw, q, this.bodyColor, dark);
    }
    this.corpses.length = keep;
    this.blasts.length = 0;
    this.drawSparks();
  }

  private drawSparks(): void {
    const S = F.shieldSparks;
    const dt = this.dt;
    const color = rgb(S.color);
    let keep = 0;
    for (const p of this.sparks) {
      p.age += dt;
      if (p.age > S.seconds) continue;
      this.sparks[keep++] = p;
      p.vy -= S.gravity * dt;
      p.x += p.vx * dt;
      p.y = Math.max(0.05, p.y + p.vy * dt);
      p.z += p.vz * dt;
      const fade = 1 - p.age / S.seconds;
      this.sprites.add(SPRITE.Soft, p.x, p.y, p.z, p.x - p.vx * S.tail, p.y - p.vy * S.tail, p.z - p.vz * S.tail, S.width, color, fade);
    }
    this.sparks.length = keep;
  }

  end(): void {
    let lod = this.px >= F.lodPixels[0] ? 0 : this.px >= F.lodPixels[1] ? 1 : 2;
    const tris = (k: number) => this.all.reduce((s, l) => s + l.n * l.asset.tris[k], 0);
    // small margin so a crowd hovering at the budget does not flip back and forth
    while (lod < 2 && tris(lod) > this.triangleBudget * (lod < this.lod ? 0.85 : 1)) lod++;
    this.lod = lod;
    const far = Math.max(0, Math.min(1, (F.far.from - this.px) / (F.far.from - F.far.to)));
    const gain = F.teamGain + (F.teamGainFar - F.teamGain) * far;
    calmSkins(this.zoom);
    for (const l of this.all) l.flush(lod, gain, far, farTint(this.zoom), calm(this.zoom));
  }
}
