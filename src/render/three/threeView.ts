import {
  CanvasTexture, DoubleSide, LinearFilter, Mesh, MeshLambertMaterial, MeshStandardMaterial, OrthographicCamera, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2, WebGLRenderer,
  type InstancedBufferGeometry, type InstancedMesh,
} from 'three';
import {
  CRYSTALS, LIMITS, MAP, NUKE, RING_SPAWN, ST, SIM_HZ, STRUCT_STATS, TILE, TURRET, UNIT_STATS, UT, type UnitType,
} from '../../config';
import type { Skins } from '../../collection/catalog';
import type { Game } from '../../game';
import type { SimEvent, Structure } from '../../sim/entities';
import type { World } from '../../sim/world';
import { Camera, type Shot } from '../camera';
import { backdrop } from './backdrop';
import { Backgrounds } from './backgrounds';
import { PLACE, type BackgroundName } from './backgrounds/style';
import { BarLayer } from './healthBars';
import { TEAM, TEAM_HUD, TEAM_LIGHT, barShown, buildingBarShown, cornerColor, healthColor } from '../palette';
import { Renderer } from '../renderer';
import { spawnFraction, viewOffset, type ViewStats, type WorldView } from '../view';
import { FlashLight } from './flashLight';
import { FORGE } from './forge/flag';
import { ArenaMap, studioLight } from './arena';
import { FEEDBACK, SelectionPop } from '../feedback';
import { DoorWalk } from './arena/doorWalk';
import { BuildingLife } from './arena/buildingLife';
import { Garrison } from './arena/garrison';
import { Mist } from './arena/mist';
import { ARENA } from './arena/style';
import { FxKit } from './combat/kit';
import { NukeArt } from './combat/nuke';
import { Weapons } from './combat/weapons';
import { createForgeFog } from './forge/map/fog';
import { createForgeLighting, type ForgeLighting } from './forge/lighting';
import { ForgeMap } from './forge/map';
import { MAP_STYLE } from './forge/map/style';
import { SiegeArt } from './forge/siege/siegeArt';
import { ForgeUnits } from './forge/units/forgeUnits';
import { FORGE_UNITS } from './forge/units/style';
import { DECAL, DecalLayer, ModelLayer, SPRITE, SpriteLayer, rgb } from './layers';
import { gemModel, rocksModel, unitModel } from './models';
import { Studio } from './studio/studio';
import { quality, type QualityLevel } from '../quality';
import { dashesOn, lineOf, reaches, squares } from '../reach';
import { openAt } from '../words';
import { QUALITY, STYLE3D as S } from './style';
import { report } from '../../report';
import { drawSignals } from '../../team/draw';

/** Once the soldiers are here, a match waits at most this long for the effects to load and warm up. */
const WARM_WAIT_MS = 4000;

const BLACK = [0, 0, 0] as const;
const WHITE = [1, 1, 1] as const;
const UNIT_TYPES: UnitType[] = [UT.Trooper, UT.Raider, UT.Brute, UT.Sniper, UT.Howitzer, UT.Builder];
/** What Howitzer shells throw up: earth in the quarry, pale grey dust off the arena floor. */
const EARTH = { dust: [0.235, 0.195, 0.15], dirt: [0.105, 0.08, 0.06], tracks: true } as const;
const CLEAN = { dust: [0.12, 0.13, 0.15], dirt: [0.06, 0.065, 0.075], tracks: false } as const;

/**
 * three.js world renderer. Lit low-poly pieces under a fixed tilted orthographic camera.
 *
 * Division of labor:
 * - WebGL draws the board, rocks, crystals, structures, units, shadows, fog, particles,
 *   tracers and health bars, each as one instanced draw call.
 * - A transparent Canvas 2D layer on top reuses the original `Renderer` for things that are
 *   mostly text and dashed lines: nuke warnings, build placement, builder plans, order
 *   markers, floating numbers and the selection box. It is squashed vertically to lie on
 *   the tilted ground, so new overlays added to `Renderer` appear here without extra work.
 *
 * The camera is orthographic, so screen-to-world stays linear and `Camera` (with `ky` set)
 * remains the single source of truth for input.
 */
export class ThreeView implements WorldView {
  readonly name = 'three';
  time = 0;

  private gl: WebGLRenderer;
  private glCanvas: HTMLCanvasElement;
  private scene = new Scene();
  private cam3 = new OrthographicCamera(-1, 1, 1, -1, 1, 4000);
  /** For looks across the board from low down, see Shot. */
  private lens = new PerspectiveCamera(30, 1, 1, S.lensFar);
  /** What such a look sees behind the board. The quarry has only a dark sky. */
  private around: Backgrounds | null = null;
  private behind = FORGE ? backdrop() : null;
  private overlay: Renderer;
  private flat = new Camera();
  private ky: number;
  private tilt: number;

  private rocks: Mesh | null = null;
  private rockMat = new MeshLambertMaterial({ color: S.rock.color, flatShading: true, side: DoubleSide });
  private units: ModelLayer[] = [];
  private gems: ModelLayer;
  private decals = new DecalLayer(6000, false);
  /** The ground that buildings are going to take, above the fog. */
  private sites = new DecalLayer(128, false);
  private glow = new DecalLayer(1500, true);
  private sprites = new SpriteLayer(7200, true);
  private bars = new BarLayer(LIMITS.maxUnits + 300);
  private frameDt = 0;
  /** Health share each bar still shows as just lost, by unit slot and by building. */
  private lostUnit = new Float32Array(LIMITS.maxUnits + 64).fill(1);
  private lostBuilding = new Map<number, number>();
  private fogMesh: Mesh;
  private fogMat: ShaderMaterial;
  private fogTex: CanvasTexture | null = null;
  private readonly mist = new Mist();
  private team: Array<[number, number, number]> = [];
  private teamLight: Array<[number, number, number]> = [];
  private world: World;
  private light: ForgeLighting;
  /** The board and everything built on it: the Light Lines arena, or the quarry under ?art=forge. */
  readonly map: ArenaMap | ForgeMap;
  private siege: SiegeArt;
  /** Smoke, fire, sparks and ground marks for every weapon. */
  private kit: FxKit;
  private weapons: Weapons;
  private nuke: NukeArt;
  /** Light from shots, blasts and fires. Any effect may add to it. */
  readonly flash = new FlashLight();
  private pop = new SelectionPop();
  private popStructs = new SelectionPop();
  private lit = new WeakSet<MeshStandardMaterial>();
  private litObjects = -1;
  private doors = new DoorWalk();
  /** Who goes in and out of bunkers, and the guns in their slits. The quarry's bunkers have no slits. */
  private garrison = FORGE ? null : new Garrison();
  /** Buildings going up, burning and coming down. */
  private life: BuildingLife | null = null;
  /** Destroyed buildings that already came down, because two can stand on one spot after another. */
  private fallen = new Set<number>();
  private lastTime = 0;
  private drawnAt: QualityLevel = QUALITY[0];
  /** Resolves when the models have loaded and every shader and texture is on the graphics card, so nothing has to stop for one mid-fight. */
  readonly warm: Promise<void>;
  private warmed: (() => void) | null = null;
  /** Set once the infantry models have loaded. Until then units use the simple shapes in models.ts. */
  infantry: ForgeUnits | null = null;
  ready = false;
  private models: ForgeUnits;
  private modelsReady: Promise<void>;
  private room: Studio | null = null;

  constructor(canvas: HTMLCanvasElement, world: World) {
    this.world = world;
    // WebGL goes on its own canvas underneath; if it cannot start, nothing else has been touched yet.
    this.glCanvas = document.createElement('canvas');
    this.glCanvas.id = 'game-gl';
    this.glCanvas.style.cssText = 'position:fixed;inset:0;display:block;';
    try {
      this.gl = new WebGLRenderer({ canvas: this.glCanvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    } catch (err) {
      throw new Error(`WebGL2 could not start: ${String(err)}`);
    }
    canvas.parentElement!.insertBefore(this.glCanvas, canvas);
    this.overlay = new Renderer(canvas, world, true);
    if (this.garrison) this.overlay.countDrop = 1.9; // keeps the door in view
    this.overlay.sites = FORGE;

    const pitch = (S.pitchDeg * Math.PI) / 180;
    this.ky = Math.sin(pitch);
    this.tilt = Math.cos(pitch);
    this.cam3.up.set(0, 0, -1);

    this.readPalette();

    if (FORGE) {
      this.light = createForgeLighting(this.gl, this.scene);
      this.map = new ForgeMap(this.gl, this.scene, this.corners());
    } else {
      this.light = createForgeLighting(this.gl, this.scene, ARENA, studioLight(this.gl));
      this.map = new ArenaMap(this.gl, this.scene, this.corners());
      this.around = new Backgrounds(this.gl, this.scene, this.lens, this.map.horizon, this.light.sun);
    }
    this.kit = new FxKit(this.scene, FORGE ? EARTH : CLEAN, FORGE);
    this.weapons = new Weapons(this.kit);
    this.nuke = new NukeArt(this.kit, this.gl);
    this.scene.add(this.weapons.casings.mesh, this.nuke.mesh);
    // Downloads go in the order a match needs them: soldiers, then effects and the Howitzer, then close-up textures.
    const infantry = new ForgeUnits();
    this.models = infantry;
    const soldiers = infantry.load().then(
      () => {
        this.scene.add(infantry.group);
        this.infantry = infantry;
      },
      (err) => {
        console.error('unit models could not load, keeping the simple shapes:', err);
        report('download', err);
      },
    );
    this.modelsReady = soldiers;
    const kitReady = soldiers.then(() => this.kit.load());
    void kitReady.catch(() => undefined).then(() => this.infantry?.loadDetail())
      .catch((err) => console.warn('close-up textures could not load, keeping the smaller ones:', err));
    kitReady.catch((err) => console.warn('effect pictures could not load, keeping the simple effects:', err));
    this.siege = new SiegeArt(this.scene, pitch, this.kit, kitReady);
    if (this.map instanceof ArenaMap) this.life = new BuildingLife(this.map, this.kit, (x, y, half, tone) => this.shade(x, y, half, ARENA.contact.building * tone));

    // instanced pieces share one lit material; vertex colors scale the per-instance team color
    const lit = new MeshLambertMaterial({ vertexColors: true, flatShading: true });
    for (const t of UNIT_TYPES) {
      const layer = new ModelLayer(unitModel(t), lit, LIMITS.maxUnits + 64);
      this.units[t] = layer;
      this.scene.add(layer.mesh);
    }
    this.gems = new ModelLayer(gemModel(), lit, 512);
    this.scene.add(this.gems.mesh);

    // fog: a sheet over the board that dims instead of hiding, so the map stays readable
    this.fogMat = createForgeFog(FORGE ? MAP_STYLE.fog : ARENA.fog);
    const c = MAP.size / 2;
    const sheet = MAP.size * 4;
    this.fogMesh = new Mesh(new PlaneGeometry(sheet, sheet), this.fogMat);
    this.fogMesh.rotation.x = -Math.PI / 2;
    this.fogMesh.position.set(c, 0, c);
    this.fogMesh.frustumCulled = false;
    this.fogMesh.visible = false;

    this.decals.mesh.renderOrder = 1;
    this.fogMesh.renderOrder = 5;
    this.scene.add(this.mist.mesh);
    this.sites.mesh.renderOrder = ARENA.ghost.order - 0.1;
    this.glow.mesh.renderOrder = 6;
    this.sprites.mesh.renderOrder = 7;
    this.bars.mesh.renderOrder = 8;
    if (this.behind) this.scene.add(this.behind);
    this.scene.add(this.decals.mesh, this.fogMesh, this.sites.mesh, this.glow.mesh, this.sprites.mesh, this.bars.mesh);

    this.buildRocks();
    this.warm = Promise.allSettled([kitReady, this.siege.loaded]).then(() => this.compileAll());
    const enough = soldiers.then(() => new Promise<void>((done) => setTimeout(done, WARM_WAIT_MS)));
    void Promise.race([this.warm.catch(() => undefined), enough]).then(() => {
      this.ready = true;
    });
  }

  /** Compiles in the background first, then asks the next frame to draw one of everything. */
  private async compileAll(): Promise<void> {
    if (!FORGE) this.lightMaterials();
    await this.gl.compileAsync(this.scene, this.cam3);
    await new Promise<void>((done) => (this.warmed = done));
  }

  /**
   * Draws one of every layer, also the ones nothing has used yet, into a single pixel that the real frame then covers.
   * Compiling alone is not enough: shadow shaders, textures and buffers only reach the graphics card when drawn. It has
   * to be the real canvas, because drawing to a texture uses other shaders.
   */
  private drawOneOfEach(): void {
    const undo: Array<() => void> = [];
    this.scene.traverse((o) => {
      const m = o as InstancedMesh;
      if (!m.isMesh) return;
      const { visible, count } = m;
      const g = m.geometry as InstancedBufferGeometry;
      const instances = g.instanceCount;
      undo.push(() => {
        m.visible = visible;
        if (m.isInstancedMesh) m.count = count;
        if (g.isInstancedBufferGeometry) g.instanceCount = instances;
      });
      m.visible = true;
      if (m.isInstancedMesh) m.count = 1;
      if (g.isInstancedBufferGeometry) g.instanceCount = 1;
    });
    const { width, height } = this.gl.getSize(new Vector2());
    this.gl.setViewport(0, 0, 1, 1);
    this.gl.render(this.scene, this.cam3);
    this.gl.setViewport(0, 0, width, height);
    // the other way round, because levels of detail share a geometry
    for (const f of undo.reverse()) f();
  }

  get progress(): number {
    return this.models.progress;
  }

  get studio(): Studio {
    return (this.room ??= new Studio(this.gl, this.scene, this.models, this.siege, this.modelsReady));
  }

  get fogCanvas(): HTMLCanvasElement | null {
    return this.overlay.fogCanvas;
  }

  onSimEvent(ev: SimEvent, game: Game): boolean {
    if (ev.t === 'nukeBlast') this.infantry?.blast(ev.x, ev.y, NUKE.radius);
    if (ev.t === 'hit' && !ev.struct && ev.target >= 0) this.infantry?.hitFrom(ev.target, ev.sx, ev.sy);
    if (ev.t === 'hit' && ev.splash > 0) this.infantry?.blast(ev.x, ev.y, ev.splash);
    if (!FORGE) this.castLight(ev, game);
    if (ev.t === 'shot' && ev.unit >= 0 && this.garrison) this.garrison.fired(ev.unit, game.world.units[ev.unit], game.world);
    if (ev.t === 'structDeath' && this.life && game.isVisibleAt(ev.x, ev.y)) {
      const s = game.world.structures.find((q) => !q.alive && q.type === ev.type && q.owner === ev.owner && q.x === ev.x && q.y === ev.y && !this.fallen.has(q.id));
      if (s) {
        this.fallen.add(s.id);
        this.life.destroyed(s, this.team[s.owner], this.toneOf(s), s.aim);
        return true;
      }
    }
    if (ev.t === 'built' && ev.type === ST.Turret && this.life && game.isVisibleAt(ev.x, ev.y)) {
      const s = game.world.structures.find((q) => q.alive && q.type === ST.Turret && q.x === ev.x && q.y === ev.y);
      if (s) this.life.dropped(s);
    }
    if (ev.t === 'nukeBlast') {
      this.nuke.blast(ev.x, ev.y, this.team[ev.owner]);
      return this.kit.ready;
    }
    const drawn = this.weapons.onEvent(ev, game, this.teamLight, ev.t === 'hit' ? this.garrison?.muzzle(ev.unit) ?? null : null);
    return this.siege.onEvent(ev, game) || drawn;
  }

  /** The light an event throws on the floor and on everything around it. */
  private castLight(ev: SimEvent, game: Game): void {
    if (ev.t !== 'shot' && ev.t !== 'hit' && ev.t !== 'structDeath' && ev.t !== 'nukeBlast') return;
    if (ev.t !== 'nukeBlast' && !game.isVisibleAt(ev.x, ev.y)) return;
    const L = ARENA.flash;
    if (ev.t === 'shot') {
      const l = L.shot[ev.type];
      if (!l) return;
      // just ahead of the shooter, or outside the wall it shoots through
      const from = ev.unit >= 0 ? game.world.units[ev.unit].inside : -1;
      const ahead = from >= 0 ? game.world.structures[from].half + L.ahead : L.ahead;
      const d = Math.hypot(ev.tx - ev.x, ev.ty - ev.y) || 1;
      this.flash.burst(ev.x + ((ev.tx - ev.x) / d) * ahead, ev.y + ((ev.ty - ev.y) / d) * ahead, l.radius, rgb(L.color), l.strength, l.seconds);
    } else if (ev.t === 'hit') {
      if (ev.type === UT.Raider && ev.struct) this.flash.burst(ev.x, ev.y, L.charge.radius, rgb(L.color), L.charge.strength, L.charge.seconds);
      if (ev.splash > 0) this.flash.burst(ev.x, ev.y, ev.splash * L.blast.radius, rgb(L.color), L.blast.strength, L.blast.seconds);
    } else {
      const l = ev.t === 'nukeBlast' ? L.nuke : L.collapse;
      const size = ev.t === 'nukeBlast' ? NUKE.radius : ev.size;
      this.flash.burst(ev.x, ev.y, size * l.radius, rgb(L.color), l.strength, l.seconds);
    }
  }

  /** Lets every solid material in the scene take light from flashes. Runs when something was added to the scene, or the armor of a special skin has come. */
  private lightMaterials(): void {
    const n = this.scene.children.length + this.models.group.children.length + this.siege.tanks.group.children.length;
    if (n === this.litObjects) return;
    this.litObjects = n;
    this.scene.traverse((o) => {
      const m = (o as Mesh).material;
      if (!(m instanceof MeshStandardMaterial) || this.lit.has(m)) return;
      this.lit.add(m);
      this.flash.receive(m, m.userData.flat === true);
    });
  }

  /** True once this unit type has its own shots and death animation, so the generic effects stay small. */
  animates(type: UnitType): boolean {
    return this.infantry?.has(type) ?? false;
  }

  unitRise(type: UnitType): number {
    const fit = S.healthBar.fit[type];
    if (fit && this.infantry?.has(type)) return fit.rise * this.infantry.size(type);
    return S.unitTop[type] * UNIT_STATS[type].radius * S.unitScale * this.tilt;
  }

  roofRise(s: Pick<Structure, 'type' | 'look'>): number {
    return this.map.loaded ? this.map.roof(s.type, s.look) * this.tilt : 0;
  }

  private gpu: string | null = null;

  stats(): ViewStats {
    if (this.gpu === null) {
      const gl = this.gl.getContext();
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      this.gpu = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    }
    const { render } = this.gl.info;
    return { gpu: this.gpu, width: this.gl.domElement.width, height: this.gl.domElement.height, calls: render.calls, triangles: render.triangles };
  }

  private corners = () => [0, 1, 2, 3].map((k) => this.team[TEAM.indexOf(cornerColor(k))]);

  /** How calm the paint is, 0 to 1. See `PLACE.calmPaint`. */
  private calmness = 0;

  private readPalette(): void {
    const k = this.calmness;
    this.team = TEAM.map((c, i) => {
      const [strong, calm] = [rgb(c), rgb(TEAM_HUD[i])];
      const mixed = (j: number) => strong[j] + (calm[j] - strong[j]) * k;
      return [mixed(0), mixed(1), mixed(2)];
    });
    this.teamLight = TEAM_LIGHT.map((c) => rgb(c));
  }

  /** Paint is calmer on soldiers who are seen large. In a match, where the camera is far up, it never is. */
  private calmPaint({ shot, zoom }: Camera): void {
    const { from, to } = PLACE.calmPaint;
    const k = shot ? Math.min(1, Math.max(0, (zoom - from) / (to - from))) : 0;
    if (k === this.calmness) return;
    this.calmness = k;
    this.repaint();
  }

  repaint(): void {
    this.readPalette();
    if (this.map instanceof ArenaMap) this.map.setCorners(this.corners());
  }

  wear(player: number, skins: Skins): void {
    this.models.dress(player, skins);
    this.siege.tanks.hasSkin(this.models.wardrobe.skin(player, UT.Howitzer)); // asks for its armor
  }

  background(name: BackgroundName): void {
    this.around?.show(name);
  }

  setWorld(world: World): void {
    this.world = world;
    this.repaint();
    this.overlay.setWorld(world);
    this.infantry?.reset();
    this.lostUnit.fill(1);
    this.lostBuilding.clear();
    this.kit.reset();
    this.weapons.reset();
    this.nuke.reset();
    this.siege.reset();
    this.flash.reset();
    this.doors.reset();
    this.garrison?.reset();
    this.life?.reset();
    this.fallen.clear();
    this.buildRocks();
  }

  resize(cam: Camera): void {
    cam.ky = this.ky;
    this.overlay.resize(cam);
    const ratio = Math.min(2, window.devicePixelRatio || 1, Math.sqrt(quality.look.pixels / Math.max(1, cam.w * cam.h)));
    this.kit.pixelRatio = ratio;
    this.gl.setPixelRatio(ratio);
    this.gl.setSize(cam.w, cam.h, false);
    this.glCanvas.style.width = `${cam.w}px`;
    this.glCanvas.style.height = `${cam.h}px`;
  }

  /** Follows the graphics quality, which the player or the game itself can change at any time. */
  private applyQuality(cam: Camera): void {
    const q = quality.look;
    if (this.kit.ready) this.kit.puffs.smooth = q.smoothSmoke;
    if (q === this.drawnAt) return;
    this.drawnAt = q;
    this.kit.wisps = q.wisps;
    this.models.triangleBudget = FORGE_UNITS.triangleBudget * q.triangles;
    this.siege.tanks.lodShift = q.tankLod;
    this.light.setShadows((FORGE ? MAP_STYLE : ARENA).shadow.size * q.shadows);
    this.resize(cam);
  }

  private buildRocks(): void {
    if (this.rocks) {
      this.scene.remove(this.rocks);
      this.rocks.geometry.dispose();
      this.rocks = null;
    }
    const geo = rocksModel(this.overlay.rockShapes, S.rock.height);
    if (geo && this.world.map.rocks.length) {
      this.rocks = new Mesh(geo, this.rockMat);
      this.rocks.frustumCulled = false;
      this.scene.add(this.rocks);
    }
  }

  private syncCamera(cam: Camera): void {
    const c = this.cam3;
    const hw = cam.w / 2 / cam.zoom;
    const hh = cam.h / 2 / cam.zoom;
    c.left = -hw;
    c.right = hw;
    c.top = hh;
    c.bottom = -hh;
    const dist = 1500;
    c.position.set(cam.x, dist * this.ky, cam.y + dist * Math.sqrt(1 - this.ky * this.ky));
    c.lookAt(cam.x, 0, cam.y);
    c.updateProjectionMatrix();
    // the same view for legacy 2D code: a taller flat viewport that the overlay squashes by ky
    const f = this.flat;
    f.x = cam.x;
    f.y = cam.y;
    f.zoom = cam.zoom;
    f.w = cam.w;
    f.h = cam.h / this.ky;
  }

  private aimLens(cam: Camera, shot: Shot): PerspectiveCamera {
    const c = this.lens;
    c.fov = shot.fov;
    c.aspect = cam.w / cam.h;
    const [x, y, z] = shot.at.map((v, i) => v - shot.eye[i]);
    c.near = Math.max(1, (x * x + y * y + z * z) / S.lensNear ** 2);
    c.position.set(...shot.eye);
    c.lookAt(...shot.at);
    c.setViewOffset(cam.w, cam.h, -cam.w * shot.shift[0], -cam.h * shot.shift[1], cam.w, cam.h);
    return c;
  }

  render(game: Game, alpha: number): void {
    const cam = game.cam;
    const { shot } = cam;
    const w = game.world;
    this.applyQuality(cam);
    this.calmPaint(cam);
    const dt = (this.frameDt = Math.min(0.1, Math.max(0, this.time - this.lastTime)));
    if (this.map instanceof ArenaMap) this.map.closeUp(cam.shot !== null);
    if (!FORGE) this.lightMaterials(); // the studio draws with the same shaders
    if (this.room?.update(this.time, dt, cam.w, cam.h)) {
      this.lastTime = this.time;
      this.overlay.clear();
      return;
    }
    const [ox, oy] = viewOffset(game);
    cam.x += ox;
    cam.y += oy;
    this.syncCamera(cam);

    this.kit.begin(game, dt);
    if (this.map.loaded) this.map.begin();
    for (const t of UNIT_TYPES) this.units[t].begin();
    this.gems.begin();
    this.decals.begin();
    this.sites.begin();
    this.glow.begin();
    this.sprites.begin();
    this.bars.begin(this.gl.domElement.width, this.gl.domElement.height, this.gl.getPixelRatio(), game.hud?.words ?? []);
    this.infantry?.begin(this.time, cam.zoom, this.gl.getPixelRatio(), this.sprites);

    this.addCrystals(game);
    this.addWatchtower(w);
    this.mist.draw(this.time, !shot);
    this.addStructures(game, dt);
    if (this.map instanceof ArenaMap && !shot) this.addSites(game, this.map);
    if (!shot) this.addReaches(game);
    this.garrison?.begin();
    this.addUnits(game, alpha, dt);
    this.infantry?.drawCorpses(this.team, (x, y) => game.isVisibleAt(x, y), (x, y) => w.structures.some((s) => s.alive && Math.abs(x - s.x) < s.look && Math.abs(y - s.y) < s.look));
    this.weapons.draw(game, alpha, dt, this.teamLight, this.garrison, this.siege.ready);
    this.nuke.draw();
    this.addEffects(game);
    this.updateFog(game);

    for (const t of UNIT_TYPES) this.units[t].end();
    this.infantry?.end();
    this.gems.end();
    this.decals.end();
    this.sites.end();
    this.glow.end();
    this.sprites.end();
    this.bars.end();
    this.bars.mesh.visible &&= !game.scenic;
    if (this.behind) this.behind.visible = !!shot;
    this.around?.update(shot, this.time, dt);
    this.siege.render(game, alpha, dt, this.team, this.models.wardrobe);
    this.kit.end();
    this.lastTime = this.time;
    this.map.end(this.time, cam);
    this.light.update(cam);
    if (!FORGE) {
      this.lightMaterials();
      if (this.warmed) this.flash.add(cam.x, cam.y, 0.01, WHITE, 1e-4); // its shader too, see drawOneOfEach
      this.flash.render(this.gl, cam, dt);
    }
    if (this.warmed) {
      this.drawOneOfEach();
      this.warmed();
      this.warmed = null;
    }
    this.gl.render(this.scene, shot ? this.aimLens(cam, shot) : this.cam3);

    if (shot) this.overlay.clear();
    else this.drawOverlay(game);
    cam.x -= ox;
    cam.y -= oy;
  }

  // ------------------------------------------------------------------ world pieces

  private addUnits(game: Game, alpha: number, dt: number): void {
    const w = game.world;
    const cam = game.cam;
    const px = 1 / cam.zoom;
    const b = cam.bounds(4);
    this.pop.keep((id) => game.markOf(w.units[id])?.soft === false);
    this.popStructs.keep((id) => game.markOf(w.structures[id])?.soft === false);
    const hb = S.healthBar;
    const scale = S.unitScale;
    const visibleAt = (x: number, y: number) => game.isVisibleAt(x, y);
    const siege = this.siege.ready;
    const shade = ARENA.contact;
    const out = Math.max(0, Math.min(1, (shade.nearZoom - cam.zoom) / (shade.nearZoom - shade.farZoom))) ** 2;
    const contact = FORGE ? shade.near : shade.near + (shade.far - shade.near) * out;
    for (let i = 0; i < w.unitHigh; i++) {
      const u = w.units[i];
      const forge = this.infantry?.has(u.type) ? this.infantry : null;
      let [x, y] = this.doors.step(i, u, u.px + (u.x - u.px) * alpha, u.py + (u.y - u.py) * alpha, dt, w);
      let walk = this.doors.walk;
      const manned = this.garrison?.step(i, u, x, y, dt, w) ?? false;
      if (manned) {
        [x, y] = this.garrison!.pos;
        walk = this.garrison!.walk;
      }
      if (!u.alive) {
        this.infantry?.gone(i, visibleAt);
        this.lostUnit[i] = 1;
        continue;
      }
      forge?.track(i, u, x, y, walk);
      if (x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1) continue;
      if (u.inside >= 0 && this.garrison) {
        if (!game.unitVisible(i)) continue;
        // walking in through the door; after that only its gun shows
        if (manned && forge) forge.draw(i, x, y, this.team[u.owner], 1, true);
        const gun = this.garrison.gun(i, u, dt, w, game.revealAll || w.allied(u.owner, game.human));
        if (!gun) continue;
        (this.map as ArenaMap).addBarrel(gun.x, gun.height, gun.y, gun.scale, gun.yaw, this.team[u.owner]);
        this.infantry?.muzzle(u.type, gun.sinceShot, gun.tip[0], gun.height, gun.tip[1], gun.yaw, ARENA.garrison.flash);
        continue;
      }
      if (!game.unitDrawn(i)) continue;
      const r = u.radius * scale;
      const sensorOnly = game.unitSensorOnly(i);
      const ownArt = siege && u.type === UT.Howitzer;
      if (forge) {
        forge.draw(i, x, y, this.team[u.owner], sensorOnly ? 0.5 : 1);
        // forge units cast real shadows and only need a soft contact patch
        this.decals.add(DECAL.Shade, x, 0.03, y, r * ARENA.contact.reach, BLACK, contact, 0);
      } else if (!ownArt) {
        this.units[u.type].add(x, 0, y, r, r, r, u.facing, this.team[u.owner], sensorOnly ? 0.5 : 1);
        this.decals.add(DECAL.Disc, x + S.shadow.offsetX * r, 0.03, y + S.shadow.offsetZ * r, r * S.shadow.scale, BLACK, S.shadow.alpha, 1, 0.45);
      }
      if (u.elite && !sensorOnly && !game.scenic) {
        // soldiers of an elite bunker have a short bright arc at their feet, a mark like the circles
        const E = S.elite;
        const rr = r + 0.12;
        this.decals.add(DECAL.Ring, x, 0.045, y, rr, this.teamLight[u.owner], E.alpha, E.share, Math.max(1.5 * px, E.line) / rr, 0.5 - E.share / 2);
      }
      const mark = game.markOf(u);
      if (mark) {
        const U = FEEDBACK.unit;
        const tone = U.alpha * (mark.soft ? FEEDBACK.pointed.alpha : 1);
        const line = Math.max(U.minPx * px, U.line) * (mark.soft ? FEEDBACK.pointed.line : 1);
        const rr = r * U.size * (mark.soft ? 1 : this.pop.scale(i, this.time));
        this.decals.add(DECAL.Ring, x, 0.049, y, rr + px, BLACK, 0.55 * tone, 1, (line + 2 * px) / (rr + px));
        this.decals.add(DECAL.Ring, x, 0.05, y, rr, rgb(FEEDBACK[mark.kind]), tone, 1, line / rr);
      }
      if (sensorOnly) {
        const rr = r + 0.5;
        this.decals.add(DECAL.Ring, x, 0.05, y, rr, WHITE, 0.5, 1, Math.max(px, 0.05) / rr);
      }
      if (manned) continue; // on the way out through the door, where a bar would show through the roof
      const max = w.maxHp(u.owner, u.type, u.elite);
      const f = Math.max(0, Math.min(1, u.hp / max));
      const before = (this.lostUnit[i] = Math.max(f, this.lostUnit[i] - hb.drain * dt));
      if (barShown(f)) {
        const fit = forge ? hb.fit[u.type] : undefined;
        const size = forge ? forge.size(u.type) : 1;
        const wide = Math.max(hb.minWidthPx, (fit ? fit.width * size : r * hb.width) * cam.zoom);
        const thick = Math.max(hb.minThicknessPx, Math.min(hb.maxThicknessPx, hb.thickness * cam.zoom));
        // a height of h climbs h * tilt on screen
        const by = fit ? (fit.rise * size) / this.tilt : ownArt ? 2.9 : S.unitTop[u.type] * r + hb.gap;
        this.bars.add(x, by, y, wide, thick, f, before, rgb(healthColor(f)), 1, cam.zoom >= hb.frameZoom);
      }
    }
    this.doors.endFrame();
    this.garrison?.endFrame();
  }

  private toneOf(s: World['structures'][number]): number {
    const st = S.structure;
    return (s.built ? 1 : st.unbuiltShade) * (s.retired ? st.retiredShade : 1);
  }

  private addStructures(game: Game, dt: number): void {
    if (!this.map.loaded) return;
    this.life?.begin();
    // wide enough that a tile's edge line does not vanish while its bunker is just off screen
    const b = game.cam.bounds(TILE);
    const st = S.structure;
    const M = st.remembered;
    const remembered = M.far + (M.near - M.far) * Math.min(1, Math.max(0, (game.cam.zoom - M.farZoom) / (M.nearZoom - M.farZoom)));
    for (const s of game.buildings()) {
      if (s.x < b.x0 || s.x > b.x1 || s.y < b.y0 || s.y > b.y1) continue;
      const live = !game.isMemory(s);
      let tone = (live ? 1 : remembered) * this.toneOf(s);
      const col = this.team[s.owner];
      const top = this.map.roof(s.type, s.look);
      if (this.life) {
        const lit = this.life.step(s, live, col, tone, dt);
        if (lit < 0) {
          this.addStructureMarks(game, s, live, top);
          continue;
        }
        tone *= st.unbuiltShade + (1 - st.unbuiltShade) * lit;
      }
      const D = ARENA.dropIn;
      const look = s.type === ST.Turret && this.life
        ? { aim: s.aim, lift: this.life.height(s, live, dt), kick: (D.kick * s.cooldown) / (TURRET.period * SIM_HZ) }
        : s;
      const ready = s.built && live ? spawnFraction(s) : undefined;
      this.map.addStructure(s.type, s.x, s.y, s.look, col, tone, s.built ? 1 : s.progress, this.time, ready, look, live ? this.garrison?.light(s.id) : 0);
      // bunkers bring their own, shaped like their walls
      if (!FORGE && s.type !== ST.Bunker) this.shade(s.x, s.y, s.look, ARENA.contact.building * tone);
      if (FORGE && s.type === ST.Bunker && s.built) this.addTurntable(game, s, top, tone, ready);
      if (FORGE && s.type === ST.Shield && s.built) {
        this.gems.add(s.x, 1.45 + Math.sin(this.time * 2 + s.x) * 0.1, s.y, 0.36, 0.56, 0.36, this.time, this.teamLight[s.owner], 1.2 * tone);
      }
      this.addStructureMarks(game, s, live, top);
    }
    this.life?.wreckage(dt, (x, y) => x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1, (x, y, half) => [...game.buildings()].some(
      (s) => Math.abs(s.x - x) < s.look + half && Math.abs(s.y - y) < s.look + half));
  }

  /** Buildings that do not stand yet: the one at the mouse, and those that Builders of the player have in mind. */
  private addSites(game: Game, map: ArenaMap): void {
    const G = ARENA.ghost;
    const px = 1 / game.cam.zoom;
    const add = (type: number, x: number, y: number, col: readonly number[], alpha: number, holds: readonly number[] | null, over = 0) => {
      const half = (STRUCT_STATS[type].look ?? STRUCT_STATS[type].size) / 2;
      const rr = half + FEEDBACK.buildingGap;
      const line = Math.max(2 * px, 0.16);
      const up = over * this.ky;
      const near = y + over * Math.sqrt(1 - this.ky * this.ky);
      this.sites.add(DECAL.Corners, x, 0.049 + up, near, rr + px, BLACK, 0.55 * alpha, 2 * FEEDBACK.corner + px / rr, (line + 2 * px) / (rr + px));
      this.sites.add(DECAL.Corners, x, 0.05 + up, near, rr, col, alpha, 2 * FEEDBACK.corner, line / rr);
      map.addGhost(type, x, y, half, col, alpha, holds, up, near);
    };
    for (const s of game.planned()) add(s.type, s.x, s.y, this.team[s.owner], G.planned, this.team[s.owner]);
    const { mode } = game.input;
    if (mode.kind !== 'build' || !game.input.overBoard) return;
    const { x, y, err } = game.placement(mode.struct, ...game.input.mouseWorld());
    add(mode.struct, x, y, rgb(err ? FEEDBACK.attack : FEEDBACK.go), G.alpha, err ? null : this.team[game.focus], err ? G.over : 0);
  }

  /** Circles that show a reach and marked squares lie on the floor, under everybody who stands there. The fog does not dim them. */
  private addReaches(game: Game): void {
    const px = 1 / game.cam.zoom;
    const { sites } = this;
    for (const { look, x, y, radius: r, color } of reaches(game)) {
      const col = rgb(color);
      const line = lineOf(look, px);
      if (look.shade) sites.add(DECAL.Band, x, 0.04, y, r, col, look.shade, look.band! / r);
      if (look.dashed) {
        sites.add(DECAL.Dashes, x, 0.05, y, r, col, look.alpha, dashesOn(r), line / r, FEEDBACK.reach.dash.share);
        continue;
      }
      sites.add(DECAL.Ring, x, 0.049, y, r + px, BLACK, 0.55 * look.alpha, 1, (line + 2 * px) / (r + px));
      sites.add(DECAL.Ring, x, 0.05, y, r, col, look.alpha, 1, line / r);
      if (look.ticks) sites.add(DECAL.Ticks, x, 0.05, y, r, col, look.alpha, look.ticks / r, line / r);
    }
    const K = FEEDBACK.square;
    for (const { x, y, half, color, strength = 1 } of squares(game)) {
      const col = rgb(color);
      sites.add(DECAL.Band, x, 0.04, y, half, col, K.shade * strength, K.band / half, 0, 1);
      sites.add(DECAL.Square, x, 0.05, y, half, col, Math.min(1, K.alpha * strength), 1, Math.max(K.minPx * px, K.line) / half);
    }
  }

  /** Soft shade on the floor around something square, so it sits on the board. */
  private shade(x: number, z: number, half: number, alpha: number): void {
    const r = half + ARENA.contact.spread;
    this.decals.add(DECAL.Shade, x, 0.02, z, r, BLACK, alpha, (half * ARENA.contact.core) / r);
  }

  /** The quarry bunker shows a figure of the unit it makes, inside a ring that fills until the next one. */
  private addTurntable(game: Game, s: World['structures'][number], top: number, tone: number, ready: number | undefined): void {
    const light = this.teamLight[s.owner];
    const ur = s.look * 0.32;
    const made = RING_SPAWN[s.ring];
    if (this.infantry?.has(made)) this.infantry.statue(made, s.x, top, s.y, 1.35, Math.PI / 2 - 0.5, this.team[s.owner], tone);
    else this.units[made].add(s.x, top, s.y, ur, ur, ur, -Math.PI / 2, light, tone);
    if (ready !== undefined) this.decals.add(DECAL.Ring, s.x, top + 0.08, s.y, 1.5, light, 0.95, ready, Math.max(1.5 / game.cam.zoom, 0.16) / 1.5);
  }

  /** Selection square, build progress and health bar. `top` is the height of the structure's roof. */
  private addStructureMarks(game: Game, s: World['structures'][number], live: boolean, top: number): void {
    const px = 1 / game.cam.zoom;
    const hb = S.healthBar;
    const wide = 2 * s.look * game.cam.zoom;
    const thick = Math.max(hb.building.minThicknessPx, Math.min(hb.building.maxThicknessPx, hb.building.thickness * game.cam.zoom));
    const mark = game.markOf(s);
    if (mark) {
      const tone = mark.soft ? FEEDBACK.pointed.alpha : 1;
      const line = Math.max(2 * px, 0.16) * (mark.soft ? FEEDBACK.pointed.line : 1);
      const rr = (s.look + FEEDBACK.buildingGap) * (mark.soft ? 1 : this.popStructs.scale(s.id, this.time));
      this.decals.add(DECAL.Corners, s.x, 0.049, s.y, rr + px, BLACK, 0.55 * tone, 2 * FEEDBACK.corner + px / rr, (line + 2 * px) / (rr + px));
      this.decals.add(DECAL.Corners, s.x, 0.05, s.y, rr, rgb(FEEDBACK[mark.kind]), tone, 2 * FEEDBACK.corner, line / rr);
    }
    if (!s.built) this.bars.add(s.x, 0, s.y + s.look + 0.7, wide, thick, s.progress, 0, rgb(hb.progress), live ? 1 : 0.5);
    const f = Math.max(0, Math.min(1, s.hp / s.maxHp));
    // (kept up to date without a bar too, so that the first hit shows what it took)
    const before = Math.max(f, (this.lostBuilding.get(s.id) ?? f) - hb.drain * this.frameDt);
    if (live) this.lostBuilding.set(s.id, before);
    else this.lostBuilding.delete(s.id); // what it lost out of sight is not a hit
    if (buildingBarShown(s, !!mark)) {
      this.bars.add(s.x, top + 1.2, s.y - s.look, wide, thick, f, before, rgb(healthColor(f)), live ? 1 : 0.5, true, hb.building.sections);
    }
  }

  private addCrystals(game: Game): void {
    const b = game.cam.bounds(3);
    const t = this.time;
    for (const c of game.world.crystals) {
      if (c.x < b.x0 || c.x > b.x1 || c.y < b.y0 || c.y > b.y1) continue;
      const col = rgb(CRYSTALS[c.kind].color);
      if (!game.isVisibleAt(c.x, c.y)) continue;
      const pulse = 0.5 + 0.5 * Math.sin(t * 3 + c.y);
      if (this.map.loaded) this.map.addCrystal(c.kind, c.x, c.y, col, 0.9 + 0.2 * pulse);
    }
  }

  private addWatchtower(w: World): void {
    const c = MAP.size / 2;
    const owner = w.watchtowerController();
    const col = owner >= 0 ? this.team[owner] : rgb('#cfd8e6');
    if (this.map instanceof ArenaMap) {
      this.map.addTower(owner >= 0 ? col : null);
      this.shade(c, c, ARENA.contact.tower, ARENA.contact.building);
    }
    if (FORGE) this.gems.add(c, 4.1 + Math.sin(this.time * 2) * 0.1, c, 0.5, 0.7, 0.5, this.time, col, owner >= 0 ? ARENA.towerGem.held : ARENA.towerGem.neutral);
  }

  private addEffects(game: Game): void {
    const fx = game.effects;
    const cam = game.cam;
    const px = 1 / cam.zoom;
    const b = cam.bounds(6);
    for (const f of fx.flashes) {
      if (f.x < b.x0 - f.r || f.x > b.x1 + f.r || f.y < b.y0 - f.r || f.y > b.y1 + f.r) continue;
      this.glow.add(DECAL.Disc, f.x, 0.06, f.y, f.r, rgb(f.color), 1 - f.t / f.dur, 1, 0);
    }
    for (const r of fx.rings) {
      const k = r.t / r.dur;
      const e = 1 - (1 - k) * (1 - k);
      const wd = Math.max(px, r.width * (1 - k * 0.6));
      const rad = r.r0 + (r.r1 - r.r0) * e + wd / 2;
      this.glow.add(DECAL.Ring, r.x, 0.06, r.y, rad, rgb(r.color), 1 - k, 1, wd / rad);
    }
    for (let i = 0; i < fx.n; i++) {
      const x = fx.x[i];
      const y = fx.y[i];
      if (x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1) continue;
      const k = fx.life[i] / fx.maxLife[i];
      const s = Math.max(0.8 * px, fx.size[i] * k * S.particleScale);
      // round sparks stretched along their path instead of squares
      this.sprites.add(SPRITE.Soft, x, 0.6, y, x - fx.vx[i] * 0.05, 0.6, y - fx.vy[i] * 0.05, s * 1.3, rgb(fx.color[i]), 1);
    }
  }

  private updateFog(game: Game): void {
    if (game.revealAll) {
      this.overlay.liftFog();
      this.fogMesh.visible = false;
      return;
    }
    const changed = this.overlay.updateFogCanvas(game.world, game.human, this.time);
    const canvas = this.overlay.fogCanvas!;
    if (!this.fogTex || this.fogTex.image !== canvas) {
      this.fogTex?.dispose();
      this.fogTex = new CanvasTexture(canvas);
      this.fogTex.minFilter = this.fogTex.magFilter = LinearFilter;
      this.fogTex.generateMipmaps = false;
      this.fogMat.uniforms.uFog.value = this.fogTex;
    } else if (changed) {
      this.fogTex.needsUpdate = true;
    }
    this.fogMesh.visible = true;
  }

  // ------------------------------------------------------------------ 2D overlay

  private drawOverlay(game: Game): void {
    const o = this.overlay;
    const f = this.flat;
    const w = game.world;
    o.time = this.time;
    o.words = game.hud?.words ?? [];
    o.clear();
    o.beginFrame(this.ky);
    if (!game.scenic) {
      this.drawCrystalValues(game);
      o.drawStructureExtras(f, game);
    }
    o.drawNukes(f, w);
    game.effects.drawMarkers(o.ctx, f, o.words, 1 / this.ky);
    o.drawOverlay(f, game);
    o.beginFrame();
    game.scenario?.drawWorld?.(o.ctx, game.cam);
    drawSignals(o.ctx, game);
    if (game.input.box) o.drawSelectionBox(game.input.box);
  }

  private drawCrystalValues(game: Game): void {
    const f = this.flat;
    const z = f.zoom;
    if (z < 10) return;
    const ctx = this.overlay.ctx;
    const b = f.bounds(2);
    ctx.font = `700 ${Math.round(0.55 * z)}px Rajdhani, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    for (const c of game.world.crystals) {
      if (c.x < b.x0 || c.x > b.x1 || c.y < b.y0 || c.y > b.y1) continue;
      if (!game.isVisibleAt(c.x, c.y)) continue;
      const x = f.sx(c.x);
      const y = f.sy(c.y + 1.5);
      ctx.save();
      ctx.globalAlpha = openAt(this.overlay.words, x, y * this.ky);
      ctx.translate(x, y);
      ctx.scale(1, 1 / this.ky);
      ctx.fillText(String(CRYSTALS[c.kind].value), 0, 0);
      ctx.restore();
    }
  }
}
