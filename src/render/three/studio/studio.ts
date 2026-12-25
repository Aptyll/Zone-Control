import { Color, DataTexture, Matrix4, Mesh, MeshStandardMaterial, PMREMGenerator, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2, Vector3, Vector4, type Texture, type WebGLRenderer } from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { SkinUnit } from '../../../collection/catalog';
import { UT } from '../../../config';
import { Camera } from '../../camera';
import { pieceMaterial } from '../arena/pieces';
import { ARENA } from '../arena/style';
import { createForgeLighting, type ForgeLighting } from '../forge/lighting';
import type { SiegeArt } from '../forge/siege/siegeArt';
import { loadPatterns } from '../forge/skins/dress';
import { skinNumber, specialOf } from '../forge/skins/specials';
import { UNIT_OF } from '../forge/skins/wardrobe';
import type { ForgeUnits } from '../forge/units/forgeUnits';
import { DECAL, DecalLayer, SPRITE, SpriteLayer, rgb } from '../layers';
import { Crate } from './crate';
import { Plaques, halfWidth, type Plaque } from './plaque';
import { STUDIO as S, type Framing } from './style';

const BLACK = [0, 0, 0] as const;

type Spot = readonly [x: number, y: number, z: number];

/** One unit that stands in the studio. */
export interface Figure {
  unit: SkinUnit;
  /** Name of a finish. The standard look when left out. */
  finish?: string;
  x: number;
  z: number;
  /** Which way it looks, in radians: 0 is to the right, a quarter turn faces the camera. */
  yaw: number;
  /** How much it runs, 0 to 1, and how far it has come. */
  run?: number;
  ran?: number;
}

/** Everything that is in one picture. */
export interface Shot {
  figures: readonly Figure[];
  /** Profile pictures and backgrounds. */
  plaques?: readonly Plaque[];
  /** Player color, as in CSS. */
  color: string;
  /** The camera looks at this spot, and shows `size` world units around it. It looks `down` by this many degrees, or as usual. */
  at: Spot;
  size: number;
  down?: number;
  /** Lit like a portrait of the console. */
  portrait?: boolean;
  /** Tiles of the arena on the floor: middle, half the width, how bright the line in the player's color is, and how much of the tile is there. */
  tiles?: ReadonlyArray<{ x: number; z: number; half: number; light: number; alpha?: number }>;
  /** The crate, `open` from 0 to 1. */
  crate?: { x: number; y: number; z: number; open: number };
  /** Soft clouds of dust. */
  dust?: ReadonlyArray<{ x: number; y: number; z: number; size: number; alpha: number }>;
  /** Paints figures anew: above this height, in world units, they still wear the finishes of `before`. */
  wipe?: { height: number; before: readonly Figure[] };
}

/** Part of the window, in CSS pixels. */
export interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What a picture of one unit shows: all of it, its head and shoulders, or those the way the portraits of the console do. */
export type View = 'body' | 'face' | 'console';

/** Whether a skin can be shown. The armor of a special one is only downloaded once somebody asks, and until it is here the unit wears the standard look. */
export type IsHere = (skin: Pick<Figure, 'unit' | 'finish'>) => boolean;

/** What the window shows in place of the match. Called every frame with the seconds since the last one. */
export type Act = (dt: number, isHere: IsHere) => Shot & { frame: Frame };

/** The same soft light from every side, for units that turn in front of the camera. */
function evenLight(gl: WebGLRenderer, intensity: number): { map: Texture; intensity: number } {
  const pm = new PMREMGenerator(gl);
  const map = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  pm.dispose();
  return { map, intensity };
}

/**
 * A place apart from the board where units can be looked at from close by. It borrows the models, light and canvas of
 * the game, so a unit in here looks exactly like in a match and nothing is loaded twice.
 *
 * It takes single pictures, and it can fill the window with an act of its own for as long as `play` says so. Pictures
 * are drawn into a corner of the game's canvas right before the frame that covers it again, and copied from there.
 */
export class Studio {
  /** Resolves when the models and the patterns of all skins are here. */
  readonly ready: Promise<void>;
  private readonly scene = new Scene();
  private readonly cam = new PerspectiveCamera(S.lens, 1, 0.5, 300);
  private readonly light: ForgeLighting;
  private readonly floor = new Floor();
  private readonly wall = new Backdrop();
  private readonly shade = new DecalLayer(16, false);
  private readonly crate: Crate;
  private readonly plaques: Plaques;
  private readonly sprites = new SpriteLayer(256, true);
  private readonly dust = new SpriteLayer(S.dust.most, false);
  private readonly area = new Camera();
  private readonly orders: Array<{ shot: Shot; into: HTMLCanvasElement }> = [];
  private act: Act | null = null;
  /** From the act's world to the window, as in its last frame. Pictures use the same camera, so it is kept apart. */
  private readonly seen = new Matrix4();
  private loaded = false;
  private readonly isHere: IsHere = ({ unit, finish }) => this.models.hasSkin(skinNumber(unit, finish));

  /** `home` is the scene the models live in while the studio is not using them. */
  constructor(private readonly gl: WebGLRenderer, private readonly home: Scene, private readonly models: ForgeUnits, private readonly siege: SiegeArt, modelsReady: Promise<unknown>) {
    this.light = createForgeLighting(gl, this.scene, { ...ARENA, sun: S.light.sun, shadow: { ...ARENA.shadow, size: S.shadow } }, evenLight(gl, S.light.fill * S.fill));
    this.scene.add(this.wall.mesh, this.floor.mesh, this.shade.mesh, this.sprites.mesh, this.dust.mesh);
    this.shade.mesh.renderOrder = 1;
    this.dust.mesh.renderOrder = 2;
    const steel = pieceMaterial(new DataTexture(new Uint8Array(4), 1, 1));
    this.crate = new Crate(this.scene, steel);
    this.plaques = new Plaques(this.scene, steel);
    this.ready = Promise.all([modelsReady, siege.loaded, loadPatterns()]).then(() => void (this.loaded = true));
  }

  /** Whether a picture asked for now is there within the next frames. */
  get isReady(): boolean {
    return this.loaded;
  }

  /** A picture of one unit. The canvas comes back at once and is filled within the next frames, or once the armor of a special skin is here. */
  picture(unit: SkinUnit, finish: string | undefined, color: string, width: number, height: number, view: View = 'body'): HTMLCanvasElement {
    const into = document.createElement('canvas');
    into.width = Math.round(width);
    into.height = Math.round(height);
    const special = specialOf(skinNumber(unit, finish));
    const f: Framing = special && view !== 'body' ? S.specialFace[special] : S[view][unit];
    this.orders.push({ into, shot: { figures: [{ unit, finish, x: 0, z: 0, yaw: Math.PI / 2 - S.turn }], color, at: [f.aside, f.up, 0], size: f.size, down: f.down, portrait: view === 'console' } });
    return into;
  }

  /** The act that fills the window. */
  get showing(): Act | null {
    return this.act;
  }

  /** Shows an act in place of the match. Returns the function that brings back what was there before. */
  play(act: Act): () => void {
    const before = this.act;
    this.act = act;
    return () => {
      if (this.act === act) this.act = before;
    };
  }

  /** Every frame, before the match is drawn. True when an act has filled the window, so there is no need for the match. `w` and `h` are those of the window. */
  update(time: number, dt: number, w: number, h: number): boolean {
    if (!this.loaded) return false;
    const start = performance.now();
    while (this.orders.length && performance.now() - start < S.budget) {
      const next = this.orders.findIndex(({ shot }) => shot.figures.every(this.isHere));
      if (next < 0) break;
      this.take(this.orders.splice(next, 1)[0], time);
    }
    if (!this.act) return false;
    const shot = this.act(dt, this.isHere);
    const density = shot.frame.height / shot.size;
    this.aim(shot, w, h, shot.frame);
    this.seen.multiplyMatrices(this.cam.projectionMatrix, this.cam.matrixWorldInverse);
    this.wall.light(S.wall.act, w, h, shot.frame);
    this.floor.lay(shot.tiles ?? [], rgb(shot.color));
    this.draw(shot, time, density);
    if (shot.wipe) this.wipe(shot, shot.wipe, time, density, w, h);
    return true;
  }

  /** Draws the part of the window above a height a second time, as it was before, with a thin line between the two. */
  private wipe({ at, color }: Shot, { height, before }: NonNullable<Shot['wipe']>, time: number, density: number, w: number, h: number): void {
    const { gl } = this;
    const y = Math.round(h - this.toWindow([at[0], height, at[2]], w, h).y);
    if (y >= h) return;
    gl.setScissorTest(true);
    gl.setScissor(0, y, w, h - y);
    this.draw({ figures: before, color, at, size: 0 }, time, density);
    gl.setScissorTest(false);
  }

  /** Where a spot of the act is in the window, in CSS pixels. */
  toWindow(at: Spot, w: number, h: number): { x: number; y: number } {
    const p = new Vector3(...at).applyMatrix4(this.seen);
    return { x: ((p.x + 1) / 2) * w, y: ((1 - p.y) / 2) * h };
  }

  private take({ shot, into }: { shot: Shot; into: HTMLCanvasElement }, time: number): void {
    const { gl } = this;
    const { width: w, height: h } = into;
    const canvas = gl.domElement;
    const k = gl.getPixelRatio();
    const frame = { x: 0, y: 0, width: w, height: h };
    this.aim(shot, w, h, frame);
    this.wall.light(shot.portrait ? S.wall.portrait : S.wall.picture, w, h, frame);
    this.floor.lay([], BLACK);
    gl.setScissorTest(true);
    gl.setScissor(0, 0, w / k, h / k);
    gl.setViewport(0, 0, w / k, h / k);
    const { scene, light: { sun } } = this;
    const usual = [sun.intensity, scene.environmentIntensity];
    if (shot.portrait) [sun.intensity, scene.environmentIntensity] = [S.portrait.sun, S.portrait.fill];
    this.draw(shot, time, h / shot.size);
    [sun.intensity, scene.environmentIntensity] = usual;
    gl.setScissorTest(false);
    gl.setViewport(0, 0, canvas.width / k, canvas.height / k);
    into.getContext('2d')!.drawImage(canvas, 0, canvas.height - h, w, h, 0, 0, w, h);
  }

  /** Points the camera. `frame` is the part of a view of w by h that the shot has to fit into. */
  private aim({ at, size, down: degrees = S.pitch }: Shot, w: number, h: number, frame: Frame): void {
    const { cam } = this;
    const down = (degrees * Math.PI) / 180;
    const across = (size * h) / Math.min(frame.width, frame.height);
    const far = across / 2 / Math.tan((S.lens * Math.PI) / 360);
    cam.aspect = w / h;
    cam.position.set(at[0], at[1] + Math.sin(down) * far, at[2] + Math.cos(down) * far);
    cam.lookAt(...at);
    cam.setViewOffset(w, h, w / 2 - frame.x - frame.width / 2, h / 2 - frame.y - frame.height / 2, w, h);
    cam.updateMatrixWorld();
  }

  /** `density` is roughly how many pixels a world unit gets. */
  private draw({ figures, plaques = [], color: css, crate, dust = [] }: Shot, time: number, density: number): void {
    const { gl, scene, models, siege, shade, sprites, area } = this;
    const color = rgb(css);
    scene.add(models.group, siege.group);
    models.begin(time, density, gl.getPixelRatio(), sprites);
    shade.begin();
    sprites.begin();
    const tanks = [];
    for (const f of figures) {
      const type = UNIT_OF[f.unit];
      const skin = skinNumber(f.unit, f.finish);
      if (type === UT.Howitzer) tanks.push({ ...f, ran: f.ran ?? 0, skin });
      else if (f.run === undefined) models.statue(type, f.x, 0, f.z, models.size(type), f.yaw, color, 1, skin);
      else models.figure(type, f.x, f.z, f.yaw, color, skin, f.run, f.ran);
      shade.add(DECAL.Shade, f.x, 0.02, f.z, S.radius[f.unit] * S.contact.reach, BLACK, S.contact.alpha, 0);
    }
    this.plaques.draw(plaques, color);
    // three spots next to each other, because a plaque is wide and thin
    for (const { picture, x, z, yaw } of plaques) for (const k of [-0.46, 0, 0.46]) {
      const aside = k * halfWidth(picture);
      shade.add(DECAL.Shade, x - Math.sin(yaw) * aside, 0.02, z + Math.cos(yaw) * aside, S.plaque.half * S.contact.plaque, BLACK, S.contact.alpha, 0);
    }
    this.crate.draw(crate, color);
    this.dust.begin();
    for (const d of dust) this.dust.add(SPRITE.Soft, d.x, d.y, d.z, d.x, d.y, d.z, d.size, rgb(S.dust.color), d.alpha);
    this.dust.end();
    models.end();
    siege.park(tanks, color, density);
    shade.end();
    sprites.end();
    // the crate stands behind the middle and is large
    const k = crate ? S.crate.area : 1;
    Object.assign(area, { x: 0, y: crate ? crate.z / 2 : 0, w: S.area * k, h: S.area * k, zoom: 1 });
    this.light.update(area);
    gl.render(scene, this.cam);
    this.home.add(models.group, siege.group);
  }
}

/** A soft light on the wall behind everything, so dark armor stands out from the dark. Its colors are exactly what the screen shows. */
class Backdrop {
  readonly mesh: Mesh;
  private readonly uniforms = { uAt: { value: new Vector2() }, uReach: { value: new Vector2(1, 1) }, uNear: { value: new Color() }, uFar: { value: new Color() } };

  constructor() {
    this.mesh = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: this.uniforms,
      vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = vec4(position.xy, 1.0, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec2 vP;
        uniform vec2 uAt;
        uniform vec2 uReach;
        uniform vec3 uNear;
        uniform vec3 uFar;
        void main() {
          float k = 1.0 - smoothstep(0.0, 1.0, length((vP - uAt) / uReach));
          gl_FragColor = vec4(mix(uFar, uNear, k), 1.0);
          #include <colorspace_fragment>
          // a little noise, or so dark a gradient would show its steps
          gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
        }`,
    }));
    this.mesh.renderOrder = -1;
    this.mesh.frustumCulled = false;
  }

  /** `frame` is the part of a view of w by h that the light is centered on. */
  light({ near, far, reach, up }: { near: string; far: string; reach: number; up: number }, w: number, h: number, frame: Frame): void {
    const u = this.uniforms;
    const size = Math.max(frame.width, frame.height) * reach;
    u.uAt.value.set(((frame.x + frame.width / 2) / w) * 2 - 1, 1 - ((frame.y + frame.height * (1 - up)) / h) * 2);
    u.uReach.value.set((size / w) * 2, (size / h) * 2);
    u.uNear.value.set(near);
    u.uFar.value.set(far);
  }
}

/**
 * The floor: dark, with tiles of the arena on it. A tile has the thin inlaid frame of the board and a
 * line in the player's color, like one that holds a bunker. All of it fades into the dark away from the middle.
 */
class Floor {
  readonly mesh: Mesh;
  /** Middle, half the width, and how bright the line is. */
  private readonly tiles = Array.from({ length: S.floor.tiles }, () => new Vector4());
  private readonly there = this.tiles.map(() => 1);
  private readonly team = new Color();

  constructor() {
    const F = S.floor;
    const mat = new MeshStandardMaterial({ roughness: F.rough, metalness: 0.1, transparent: true, depthWrite: false });
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uTile: { value: this.tiles }, uThere: { value: this.there }, uTeam: { value: this.team }, uBase: { value: new Color(F.color) }, uPanel: { value: new Color(F.panel) } });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = vec2(position.x, -position.y);');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', /* glsl */ `#include <common>
          varying vec2 vAt;
          uniform vec4 uTile[${F.tiles}];
          uniform float uThere[${F.tiles}];
          uniform vec3 uTeam;
          uniform vec3 uBase;
          uniform vec3 uPanel;
          /** Coverage of a line of half width w at distance d, for a pixel that covers p. A thinner one dims instead of flickering. */
          float ln(float d, float w, float p) { return clamp((w - abs(d)) / p + 0.5, 0.0, 1.0) * min(1.0, 2.0 * w / p); }`)
        .replace('#include <map_fragment>', /* glsl */ `
          vec3 paint = uBase;
          vec3 lit = vec3(0.0);
          float keep = 1.0;
          for (int i = 0; i < ${F.tiles}; i++) {
            vec4 t = uTile[i];
            vec2 q = abs(vAt - t.xy);
            float edge = t.z - max(q.x, q.y);
            float p = max(fwidth(edge), 1e-4);
            if (t.z <= 0.0) continue;
            float k = uThere[i];
            paint = mix(paint, uPanel, k * clamp(edge / p + 0.5, 0.0, 1.0));
            paint += uPanel * ${F.lift.toFixed(2)} * k * ln(edge - ${F.frame.toFixed(3)}, ${F.line.toFixed(3)}, p);
            keep *= 1.0 - 0.9 * k * ln(edge, ${F.seam.toFixed(3)}, p);
            lit += uTeam * k * t.w * ln(edge - ${F.team.toFixed(3)}, ${F.line.toFixed(3)}, p);
          }
          diffuseColor.rgb = paint;`)
        .replace('#include <opaque_fragment>', `outgoingLight = outgoingLight * keep + lit;
          diffuseColor.a = 1.0 - smoothstep(${F.fade[0].toFixed(2)}, ${F.fade[1].toFixed(2)}, length(vAt));
          #include <opaque_fragment>`);
    };
    this.mesh = new Mesh(new PlaneGeometry(80, 80), mat);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.receiveShadow = true;
  }

  lay(tiles: NonNullable<Shot['tiles']>, color: readonly number[]): void {
    this.team.setRGB(color[0], color[1], color[2]);
    this.tiles.forEach((t, i) => {
      const { x, z, half, light, alpha = 1 } = tiles[i] ?? { x: 0, z: 0, half: 0, light: 0 };
      t.set(x, z, half, light * S.floor.light);
      this.there[i] = alpha;
    });
  }
}
