import { DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, type BufferAttribute } from 'three';
import { LIMITS, SIM_HZ, UT } from '../../../../config';
import { Order, type Unit } from '../../../../sim/entities';
import { SPRITE, rgb, type SpriteLayer } from '../../layers';
import { loadUnit, type Clip, type UnitAsset } from './assets';
import { unitMaterial, type UnitMaterial } from './material';
import { FORGE_UNITS as F, farTint } from './style';

const CAP = LIMITS.maxUnits + F.corpse.max + 64;
const TAU = Math.PI * 2;

/** One unit type: three levels of detail that share their instance buffers. Only one level is drawn per frame. */
export class TypeLayer {
  readonly meshes: InstancedMesh[] = [];
  readonly mats: UnitMaterial[] = [];
  n = 0;
  private m = new Float32Array(CAP * 16);
  private pose = new InstancedBufferAttribute(new Float32Array(CAP * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
  private team = new InstancedBufferAttribute(new Float32Array(CAP * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
  private mat = new InstancedBufferAttribute(this.m, 16).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;

  constructor(readonly type: number, readonly asset: UnitAsset) {
    asset.lods.forEach((geo, lod) => {
      const um = unitMaterial(asset, lod);
      geo.setAttribute('iPose', this.pose);
      geo.setAttribute('iTeam', this.team);
      const mesh = new InstancedMesh(geo, um.body, 1);
      mesh.instanceMatrix = this.mat;
      mesh.customDepthMaterial = um.depth;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.visible = false;
      this.meshes.push(mesh);
      this.mats.push(um);
    });
  }

  add(x: number, y: number, z: number, s: number, yaw: number, fa: number, fb: number, w: number, flash: number, col: readonly number[], shade: number): void {
    if (this.n >= CAP) return;
    const o = this.n * 16;
    const m = this.m;
    const c = Math.cos(yaw) * s;
    const n = Math.sin(yaw) * s;
    m[o] = c; m[o + 1] = 0; m[o + 2] = n; m[o + 3] = 0;
    m[o + 4] = 0; m[o + 5] = s; m[o + 6] = 0; m[o + 7] = 0;
    m[o + 8] = -n; m[o + 9] = 0; m[o + 10] = c; m[o + 11] = 0;
    m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
    const p = this.pose.array as Float32Array;
    const t = this.team.array as Float32Array;
    const k = this.n * 4;
    p[k] = fa; p[k + 1] = fb; p[k + 2] = w; p[k + 3] = flash;
    t[k] = col[0]; t[k + 1] = col[1]; t[k + 2] = col[2]; t[k + 3] = shade;
    this.n++;
  }

  flush(lod: number, teamGain: number, far: number, tint: number): void {
    for (const a of [this.mat, this.pose, this.team] as BufferAttribute[]) {
      a.clearUpdateRanges();
      if (this.n) {
        a.addUpdateRange(0, this.n * a.itemSize);
        a.needsUpdate = true;
      }
    }
    this.meshes.forEach((mesh, i) => {
      mesh.visible = i === lod && this.n > 0;
      mesh.count = this.n;
      this.mats[i].teamGain.value = teamGain;
      this.mats[i].far.value = far;
      this.mats[i].tint.value = tint;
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
}

/**
 * Draws the infantry and the Builder with the Blender-made models. Purely visual: it watches
 * unit positions, facing and cooldowns and never writes to the simulation.
 */
export class ForgeUnits {
  readonly group = new Group();
  private layers: Array<TypeLayer | undefined> = [];
  private lod = 1;
  private dt = 0;
  private px = 1;
  private zoom = 1;
  private sprites!: SpriteLayer;
  // visual state per unit slot
  private seen = new Int8Array(LIMITS.maxUnits + 64).fill(-1); // unit type, or -1
  private owner = new Int8Array(LIMITS.maxUnits + 64);
  private x = new Float32Array(LIMITS.maxUnits + 64);
  private y = new Float32Array(LIMITS.maxUnits + 64);
  private yaw = new Float32Array(LIMITS.maxUnits + 64);
  private phase = new Float32Array(LIMITS.maxUnits + 64);
  private wIdle = new Float32Array(LIMITS.maxUnits + 64);
  private wRun = new Float32Array(LIMITS.maxUnits + 64);
  private wFire = new Float32Array(LIMITS.maxUnits + 64);
  private sinceShot = new Float32Array(LIMITS.maxUnits + 64);
  private cooldown = new Float32Array(LIMITS.maxUnits + 64);
  private hp = new Float32Array(LIMITS.maxUnits + 64);
  private flash = new Float32Array(LIMITS.maxUnits + 64);
  private corpses: Corpse[] = [];
  private time = 0;

  /** Loads all models. Until it resolves the caller keeps drawing the old shapes. */
  async load(): Promise<void> {
    await Promise.all(F.types.map(async (t) => {
      const layer = new TypeLayer(t, await loadUnit(t));
      this.layers[t] = layer;
      this.group.add(...layer.meshes);
    }));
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
  }

  /** `time` is the view clock (stops when the game is paused in capture tools). */
  begin(time: number, zoom: number, dpr: number, sprites: SpriteLayer): void {
    this.dt = Math.min(0.1, Math.max(0, time - this.time));
    this.time = time;
    this.px = zoom * dpr;
    this.zoom = zoom;
    this.sprites = sprites;
    for (const l of this.layers) if (l) l.n = 0;
  }

  /** Advances one unit's animation. Call for every living unit, drawn or not. */
  track(i: number, u: Unit, x: number, y: number, walk: { yaw: number; speed: number } | null = null): void {
    const l = this.layers[u.type];
    if (!l) return;
    const dt = this.dt;
    if (this.seen[i] !== u.type || this.owner[i] !== u.owner || Math.hypot(x - this.x[i], y - this.y[i]) > 4) {
      this.seen[i] = u.type;
      this.owner[i] = u.owner;
      this.yaw[i] = walk ? walk.yaw : u.facing;
      this.phase[i] = (i * 0.618) % 1;
      this.wIdle[i] = 1;
      this.wRun[i] = this.wFire[i] = 0;
      this.sinceShot[i] = 99;
      this.cooldown[i] = u.cooldown;
      this.hp[i] = u.hp;
      this.flash[i] = 0;
    }
    this.x[i] = x;
    this.y[i] = y;
    // a unit on its way in or out of a bunker is drawn on a path of its own
    const speed = walk ? walk.speed : Math.hypot(u.x - u.px, u.y - u.py) * SIM_HZ;
    const facing = walk ? walk.yaw : u.facing;
    this.sinceShot[i] += dt;
    if (u.cooldown > this.cooldown[i]) this.sinceShot[i] = 0;
    this.cooldown[i] = u.cooldown;
    // the Builder never shoots; it plays the same clip, on a loop, while it works
    if (u.type === UT.Builder && speed < F.walkSpeed && (u.order === Order.Build || u.order === Order.Repair)) {
      if (this.sinceShot[i] > l.asset.meta.clips.fire.frames / l.asset.meta.fps) this.sinceShot[i] = 0;
    }
    if (u.hp < this.hp[i] - 0.01) this.flash[i] = F.hitFlash.seconds;
    this.hp[i] = u.hp;
    this.flash[i] = Math.max(0, this.flash[i] - dt);

    let d = (facing - this.yaw[i]) % TAU;
    if (d > Math.PI) d -= TAU;
    if (d < -Math.PI) d += TAU;
    this.yaw[i] += d * (1 - Math.exp(-dt * F.turnRate));

    // the run cycle advances with ground covered, so planted feet stay planted
    this.phase[i] = (this.phase[i] + (speed * dt) / (l.asset.meta.stride * this.size(u.type))) % 1;
    const aiming = this.sinceShot[i] < F.aimHold;
    const run = speed > F.walkSpeed && !(this.sinceShot[i] < 0.25) ? 1 : 0;
    const fire = !run && aiming ? 1 : 0;
    const k = 1 - Math.exp(-dt * F.blendRate * (fire ? 1.8 : 1));
    this.wRun[i] += (run - this.wRun[i]) * k;
    this.wFire[i] += (fire - this.wFire[i]) * k;
    this.wIdle[i] += (1 - run - fire - this.wIdle[i]) * k;
  }

  /** Call for a slot whose unit is not alive. Leaves a body if one was there last frame. */
  gone(i: number, visible: (x: number, y: number) => boolean): void {
    const type = this.seen[i];
    if (type < 0) return;
    this.seen[i] = -1;
    if (!visible(this.x[i], this.y[i])) return;
    if (this.corpses.length >= F.corpse.max) this.corpses.shift();
    this.corpses.push({ type, owner: this.owner[i], x: this.x[i], y: this.y[i], yaw: this.yaw[i], age: 0 });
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
    // two poses fit in an instance, so remove the weakest of the three evenly. This never pops.
    const lo = Math.min(this.wIdle[i], this.wRun[i], this.wFire[i]);
    const wi = this.wIdle[i] - lo;
    const wr = this.wRun[i] - lo;
    const wf = this.wFire[i] - lo;
    let a = fIdle;
    let b = fRun;
    let wb = wr;
    let wa = wi;
    if (wf > 0 || (wi === 0 && wr === 0)) {
      b = fFire;
      wb = wf;
      if (wr > wi) {
        a = fRun;
        wa = wr;
      }
    }
    const w = wb / Math.max(1e-5, wa + wb);
    const s = this.size(type);
    const flash = (this.flash[i] / F.hitFlash.seconds) * F.hitFlash.strength;
    l.add(x, 0, y, s, this.yaw[i], a, b, w, flash, col, shade * (1 - (((i * 37) % 17) / 17) * F.variation));

    if (this.px < 9 || shade < 1) return;
    const cs = Math.cos(this.yaw[i]) * s;
    const sn = Math.sin(this.yaw[i]) * s;
    if (!quiet) {
      const p = sockets.muzzle[Math.floor(fFire)];
      this.muzzle(type, this.sinceShot[i], x + p[0] * cs - p[2] * sn, p[1] * s, y + p[0] * sn + p[2] * cs, this.yaw[i]);
    }
    if (type === UT.Raider) {
      const jet = F.jet;
      const power = Math.max(jet.idle, this.wRun[i]) * (0.86 + 0.14 * Math.sin(this.time * 61 + i * 2.1));
      const f = Math.floor(w > 0.5 ? b : a);
      for (const key of ['jetL', 'jetR']) {
        const p = sockets[key][f];
        const wx = x + p[0] * cs - p[2] * sn;
        const wz = y + p[0] * sn + p[2] * cs;
        const wy = p[1] * s;
        const L = jet.length * power;
        const ex = wx - Math.cos(this.yaw[i]) * L;
        const ez = wz - Math.sin(this.yaw[i]) * L;
        this.sprites.add(SPRITE.Soft, wx, wy, wz, ex, wy - L * 0.3, ez, jet.width * (0.7 + 0.5 * power), rgb(jet.color), 0.75 * power + 0.1);
        this.sprites.add(SPRITE.Soft, wx, wy, wz, wx + (ex - wx) * 0.45, wy - L * 0.13, wz + (ez - wz) * 0.45, jet.width * 0.6, rgb(jet.core), 0.9 * power);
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
  statue(type: number, x: number, y: number, z: number, scale: number, yaw: number, col: readonly number[], shade: number): void {
    const l = this.layers[type]!;
    l.add(x, y, z, scale, yaw, l.asset.meta.clips.idle.start, 0, 0, 0, col, shade);
  }

  drawCorpses(team: ReadonlyArray<readonly number[]>, visible: (x: number, y: number) => boolean): void {
    const c = F.corpse;
    let keep = 0;
    for (const b of this.corpses) {
      b.age += this.dt;
      const l = this.layers[b.type]!;
      const { clips, fps } = l.asset.meta;
      const down = clips.death.frames / fps;
      const sink = Math.max(0, (b.age - down - c.lie) / c.sink);
      if (sink >= 1) continue;
      this.corpses[keep++] = b;
      if (!visible(b.x, b.y)) continue;
      const dark = 1 - (1 - c.darken) * Math.min(1, b.age / down);
      const f = this.frame(clips.death, b.age, fps);
      l.add(b.x, -c.depth * sink * sink, b.y, this.size(b.type), b.yaw, f, f, 0, 0, team[b.owner], dark);
    }
    this.corpses.length = keep;
  }

  end(): void {
    let lod = this.px >= F.lodPixels[0] ? 0 : this.px >= F.lodPixels[1] ? 1 : 2;
    const tris = (k: number) => this.layers.reduce((s, l) => s + (l ? l.n * l.asset.meta.tris[k] : 0), 0);
    // small margin so a crowd hovering at the budget does not flip back and forth
    while (lod < 2 && tris(lod) > F.triangleBudget * (lod < this.lod ? 0.85 : 1)) lod++;
    this.lod = lod;
    const far = Math.max(0, Math.min(1, (F.far.from - this.px) / (F.far.from - F.far.to)));
    const gain = F.teamGain + (F.teamGainFar - F.teamGain) * far;
    for (const l of this.layers) l?.flush(lod, gain, far, farTint(this.zoom));
  }
}
