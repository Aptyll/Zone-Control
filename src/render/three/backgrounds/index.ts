import { Color, Vector2, Vector3, type Camera, type DirectionalLight, type Scene, type Texture, type WebGLRenderer } from 'three';
import { screenShake } from '../../../settings/list';
import type { Shot } from '../../camera';
import { studioLight } from '../arena';
import { aurora } from './aurora';
import { dunes } from './dunes';
import { forest } from './forest';
import { Kit, MID, type Air, type Light } from './kit';
import { noisePicture } from './noise';
import { orbit } from './orbit';
import { rig } from './rig';
import { storm } from './storm';
import { sea } from './sea';
import { AURORA, BACKGROUNDS, DUNES, FOREST, ORBIT, PLACE, RIG, SEA, STORM, TILES, type BackgroundName } from './style';
import { tiles } from './tiles';

/** The front light stays where it is while the camera moves. One that starts from another side gets a light of its own: this is the cosine of the least angle in between. */
const SAME_SIDE = 0.98;

/** Puts a background together. Returns what has to be done before each picture, if anything. */
type Build = (kit: Kit) => ((eye: Vector3, time: number) => void) | void;

const PLANS: Record<BackgroundName, [style: { air: Air; onBoard: Light }, radius: number, build: Build]> = {
  rig: [RIG, RIG.radius, rig],
  tiles: [TILES, Infinity, tiles],
  storm: [STORM, Infinity, storm],
  orbit: [ORBIT, Infinity, orbit],
  aurora: [AURORA, Infinity, aurora],
  dunes: [DUNES, Infinity, dunes],
  forest: [FOREST, Infinity, forest],
  sea: [SEA, Infinity, sea],
};

interface Built {
  kit: Kit;
  light: Light;
  radius: number;
  before?: (eye: Vector3, time: number) => void;
  /** Whether the graphics card has all of its shaders. */
  ready: Promise<void>;
  isReady: boolean;
}

/**
 * What stands around the board when it is seen from low down, see `Shot`. A player looks down on the board and never
 * past its edge, so a match shows nothing of this and pays nothing for it. The player picks one in the Collection.
 */
export class Backgrounds {
  /** For tools/backgrounds/pictures.cjs. */
  readonly names = BACKGROUNDS;
  private readonly built = new Map<BackgroundName, Built>();
  private noise: Texture | null = null;
  private wanted: BackgroundName = 'rig';
  private now: Built | null = null;
  /** Where the camera looked first. The best side of the background is there, and stays there while the camera moves. */
  private first: Shot | null = null;
  private readonly eye = new Vector3();
  private readonly dark: Color;
  /** The light of a match: the lamp, and what comes from all around. */
  private readonly home: { lamp: Color; around: Texture | null };
  /** The same in the place that was shown last, for a camera on this `side`. */
  private away: { of: Built; side: Vector3; lamp: Color; around: Texture; dispose(): void } | null = null;
  /** The side from which the camera looks at the board. */
  private readonly side = new Vector3(0, 0, 1);

  /** `horizon` is the color that the far end of the board sinks into, and `sun` the lamp over the board. */
  constructor(private readonly gl: WebGLRenderer, private readonly scene: Scene, private readonly camera: Camera, private readonly horizon: Color, private readonly sun: DirectionalLight) {
    this.dark = horizon.clone();
    this.home = { lamp: sun.color.clone(), around: scene.environment };
  }

  /** Shows another one, as soon as it is there. */
  show(name: BackgroundName): void {
    this.wanted = name;
  }

  /** Resolves when the chosen one can be shown in full. For films, which do not wait for anything. */
  async prepare(): Promise<void> {
    const next = this.get(this.wanted);
    await next.ready;
    this.change(next);
    this.lightOf(next);
    next.kit.uniforms.uShown.value = 1;
  }

  private get(name: BackgroundName): Built {
    let b = this.built.get(name);
    if (!b) {
      const [{ air, onBoard }, radius, build] = PLANS[name];
      const kit = new Kit(air, (this.noise ??= noisePicture(this.gl)));
      const before = build(kit) ?? undefined;
      const made: Built = { kit, light: onBoard, radius, before, isReady: false, ready: Promise.resolve() };
      const { room, ground } = kit;
      room.visible = ground.visible = false;
      this.scene.add(room, ground);
      made.ready = Promise.all([room, ground].map((g) => this.gl.compileAsync(g, this.camera, this.scene))).then(() => void (made.isReady = true));
      this.built.set(name, (b = made));
    }
    return b;
  }

  private change(next: Built): void {
    if (this.now === next) return;
    if (this.now) this.now.kit.room.visible = this.now.kit.ground.visible = false;
    this.now = next;
    this.first = null;
    next.kit.uniforms.uShown.value = 0;
  }

  /** Turns the best side to where a camera looks. */
  private face(shot: Shot): void {
    const { kit, radius } = this.now!;
    const [dx, dz] = [shot.at[0] - shot.eye[0], shot.at[2] - shot.eye[2]];
    const front = kit.uniforms.uFront.value.set(dx, dz).normalize();
    this.side.set(-front.x, 0, -front.y);
    // the walls are not infinitely far away: where does the look meet them?
    const meets = front.clone();
    if (radius < Infinity) {
      const from = new Vector2(shot.eye[0] - MID, shot.eye[2] - MID);
      const along = from.dot(front);
      meets.multiplyScalar(Math.sqrt(Math.max(0, along * along - from.lengthSq() + radius * radius)) - along).add(from);
    }
    kit.room.rotation.y = Math.atan2(-meets.x, -meets.y);
    this.first = shot;
  }

  /** The light of a place. Making it takes a moment, so the last one is kept for the way back from a match. */
  private lightOf(place: Built): { lamp: Color; around: Texture } {
    if (this.away?.of !== place || this.away.side.dot(this.side) < SAME_SIDE) {
      this.away?.dispose();
      const [lamp, air] = [place.light.lamp, place.light.air].map(([color, power]) => new Color(color).multiplyScalar(power));
      const { color, power, hint } = PLACE.front;
      const front = new Color(1, 1, 1).lerp(air, hint).multiply(new Color(color)).multiplyScalar(power);
      const side = this.side.clone();
      const { map, dispose } = studioLight(this.gl, { lamp, air, front, side });
      this.away = { of: place, side, lamp: lamp.multiply(this.home.lamp), around: map, dispose };
    }
    return this.away;
  }

  /** Lights the board and everybody on it like the place they stand in, or as in a match. */
  private shine(place: Built | null): void {
    const { lamp, around } = place ? this.lightOf(place) : this.home;
    this.scene.environment = around;
    this.sun.color.copy(this.home.lamp).lerp(lamp, place?.kit.uniforms.uShown.value ?? 1);
  }

  /** Before each picture. `shot` is null while the camera looks down from above. */
  update(shot: Shot | null, time: number, dt: number): void {
    if (shot) {
      const next = this.get(this.wanted);
      if (next !== this.now && next.isReady) this.change(next);
    }
    const { now } = this;
    if (!now) return;
    now.kit.room.visible = now.kit.ground.visible = !!shot;
    if (!shot) {
      if (this.first) this.shine(null);
      this.first = null;
      return;
    }
    if (!this.first) this.face(shot);
    const u = now.kit.uniforms;
    const t = screenShake.value ? time : PLACE.still;
    u.uTime.value = t;
    u.uShown.value = Math.min(1, u.uShown.value + dt / PLACE.fadeIn);
    this.shine(now);
    u.uTall.value = this.gl.domElement.height;
    u.uPixel.value = this.gl.getPixelRatio();
    this.horizon.set(now.kit.air.horizon).lerp(this.dark, 1 - u.uShown.value);
    now.before?.(this.eye.set(...shot.eye), t);
  }
}
