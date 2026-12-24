import {
  CanvasTexture, Color, CylinderGeometry, DirectionalLight, DoubleSide, HemisphereLight, LinearFilter, Mesh,
  MeshLambertMaterial, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, SRGBColorSpace, WebGLRenderer,
} from 'three';
import {
  CRYSTALS, LIMITS, MAP, NUKE, PLAYER_COLORS, RING_SPAWN, ST, UNIT_STATS, UT, WATCHTOWER, type UnitType,
} from '../../config';
import type { Game } from '../../game';
import { WATCHTOWER_RADIUS } from '../../sim/map';
import type { SimEvent } from '../../sim/entities';
import type { World } from '../../sim/world';
import { Camera } from '../camera';
import { HEALTH, TEAM_LIGHT, healthColor } from '../palette';
import { Renderer } from '../renderer';
import { shakeOffset, spawnFraction, type WorldView } from '../view';
import { FORGE } from './forge/flag';
import { createForgeFog } from './forge/map/fog';
import { createForgeLighting, type ForgeLighting } from './forge/lighting';
import { ForgeMap } from './forge/map';
import { SiegeArt } from './forge/siege/siegeArt';
import { ForgeUnits } from './forge/units/forgeUnits';
import { FORGE_UNITS } from './forge/units/style';
import { createGround } from './ground';
import { DECAL, DecalLayer, ModelLayer, SPRITE, SpriteLayer, rgb } from './layers';
import { boxModel, gemModel, rocksModel, unitModel } from './models';
import { STYLE3D as S } from './style';

const BLACK = [0, 0, 0] as const;
const BAR_BACK = rgb(HEALTH.back);
const WHITE = [1, 1, 1] as const;
const UNIT_TYPES: UnitType[] = [UT.Trooper, UT.Raider, UT.Brute, UT.Sniper, UT.Howitzer, UT.Builder];
const LABEL_TEX = 2048;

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
  private overlay: Renderer;
  private flat = new Camera();
  private ky: number;
  private tilt: number;

  private ground: ReturnType<typeof createGround>;
  private labelCanvas: HTMLCanvasElement;
  private labelTex: CanvasTexture;
  private rocks: Mesh | null = null;
  private rockMat = new MeshLambertMaterial({ color: S.rock.color, flatShading: true, side: DoubleSide });
  private units: ModelLayer[] = [];
  private boxes: ModelLayer;
  private gems: ModelLayer;
  private decals = new DecalLayer(6000, false);
  private glow = new DecalLayer(1500, true);
  private sprites = new SpriteLayer(LIMITS.maxProjectiles * 2 + 5200, true);
  private bars = new SpriteLayer(LIMITS.maxUnits * 2 + 600, false);
  private fogMesh: Mesh;
  private fogMat: ShaderMaterial;
  private fogTex: CanvasTexture | null = null;
  private team: Array<[number, number, number]>;
  private teamLight: Array<[number, number, number]>;
  private scorches: Array<{ x: number; y: number; born: number }> = [];
  private pendingNukes = new Map<string, { x: number; y: number }>();
  private world: World;
  /** Set under ?art=forge: the detailed map and its lighting replace the board, rocks and default lights. */
  readonly forge: { light: ForgeLighting; map: ForgeMap; siege: SiegeArt } | null = null;
  private lastTime = 0;
  /** Set under ?art=forge once the infantry models have loaded. */
  infantry: ForgeUnits | null = null;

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
    this.gl.setClearColor(new Color(S.background));
    this.overlay = new Renderer(canvas, world, true);

    const pitch = (S.pitchDeg * Math.PI) / 180;
    this.ky = Math.sin(pitch);
    this.tilt = Math.cos(pitch);
    this.cam3.up.set(0, 0, -1);

    this.team = PLAYER_COLORS.map((c) => rgb(c));
    this.teamLight = TEAM_LIGHT.map((c) => rgb(c));

    // lights
    if (FORGE) {
      this.forge = {
        light: createForgeLighting(this.gl, this.scene),
        map: new ForgeMap(this.gl, this.scene, this.team),
        siege: new SiegeArt(this.scene, pitch),
      };
      const infantry = new ForgeUnits();
      void infantry.load().then(
        () => {
          this.scene.add(infantry.group);
          this.infantry = infantry;
        },
        (err) => console.error('forge infantry could not load, keeping the default shapes:', err),
      );
    } else {
      const key = new DirectionalLight(S.light.color, S.light.intensity);
      key.position.set(...S.light.from);
      this.scene.add(key, new HemisphereLight(S.light.sky, S.light.ground, S.light.ambient));
    }

    // board
    this.labelCanvas = document.createElement('canvas');
    this.labelCanvas.width = this.labelCanvas.height = LABEL_TEX;
    this.labelTex = new CanvasTexture(this.labelCanvas);
    this.labelTex.colorSpace = SRGBColorSpace;
    this.ground = createGround(this.labelTex);
    if (!this.forge) this.scene.add(this.ground.mesh);
    this.paintLabels();
    // web fonts may arrive after the first paint
    void document.fonts?.ready.then(() => this.paintLabels());

    // watchtower base
    const c = MAP.size / 2;
    const base = new Mesh(new CylinderGeometry(WATCHTOWER_RADIUS * 0.92, WATCHTOWER_RADIUS, 0.9, 8), new MeshLambertMaterial({ color: S.watchtower.base, flatShading: true }));
    base.position.set(c, 0.45, c);
    base.rotation.y = Math.PI / 8;
    const tower = new Mesh(new CylinderGeometry(WATCHTOWER_RADIUS * 0.4, WATCHTOWER_RADIUS * 0.55, 1.8, 8), new MeshLambertMaterial({ color: S.watchtower.tower, flatShading: true }));
    tower.position.set(c, 1.8, c);
    tower.rotation.y = Math.PI / 8;
    if (!this.forge) this.scene.add(base, tower);

    // instanced pieces share one lit material; vertex colors scale the per-instance team color
    const lit = new MeshLambertMaterial({ vertexColors: true, flatShading: true });
    for (const t of UNIT_TYPES) {
      const layer = new ModelLayer(unitModel(t), lit, LIMITS.maxUnits + 64);
      this.units[t] = layer;
      this.scene.add(layer.mesh);
    }
    this.boxes = new ModelLayer(boxModel(), lit, 2048);
    this.gems = new ModelLayer(gemModel(), lit, 512);
    this.scene.add(this.boxes.mesh, this.gems.mesh);

    // fog: a sheet over the board that dims instead of hiding, so the map stays readable
    this.fogMat = new ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        uFog: { value: null },
        uColor: { value: new Color(S.fog.color) },
        uExplored: { value: S.fog.explored },
        uUnexplored: { value: S.fog.unexplored },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uFog;
        uniform vec3 uColor;
        uniform float uExplored;
        uniform float uUnexplored;
        varying vec2 vUv;
        void main() {
          // the shared fog image stores 0 for visible, about 0.45 for explored, about 0.8 for unexplored
          float a = texture2D(uFog, vUv).a;
          float o = a < 0.451 ? a / 0.451 * uExplored : mix(uExplored, uUnexplored, clamp((a - 0.451) / 0.353, 0.0, 1.0));
          gl_FragColor = vec4(uColor, o);
          #include <colorspace_fragment>
        }`,
    });
    if (this.forge) this.fogMat = createForgeFog();
    const sheet = this.forge ? MAP.size * 4 : MAP.size;
    this.fogMesh = new Mesh(new PlaneGeometry(sheet, sheet), this.fogMat);
    this.fogMesh.rotation.x = -Math.PI / 2;
    this.fogMesh.position.set(c, 0, c);
    this.fogMesh.frustumCulled = false;
    this.fogMesh.visible = false;

    this.decals.mesh.renderOrder = 1;
    this.fogMesh.renderOrder = 5;
    this.glow.mesh.renderOrder = 6;
    this.sprites.mesh.renderOrder = 7;
    this.bars.mesh.renderOrder = 8;
    this.scene.add(this.decals.mesh, this.fogMesh, this.glow.mesh, this.sprites.mesh, this.bars.mesh);

    this.buildRocks();
  }

  get fogCanvas(): HTMLCanvasElement | null {
    return this.overlay.fogCanvas;
  }

  onSimEvent(ev: SimEvent, game: Game): boolean {
    return this.forge?.siege.onEvent(ev, game) ?? false;
  }

  setWorld(world: World): void {
    this.world = world;
    this.overlay.setWorld(world);
    this.scorches = [];
    this.infantry?.reset();
    this.pendingNukes.clear();
    this.forge?.siege.reset();
    this.buildRocks();
    this.paintLabels();
  }

  resize(cam: Camera): void {
    cam.ky = this.ky;
    this.overlay.resize(cam);
    this.gl.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.gl.setSize(cam.w, cam.h, false);
    this.glCanvas.style.width = `${cam.w}px`;
    this.glCanvas.style.height = `${cam.h}px`;
  }

  private buildRocks(): void {
    if (this.rocks) {
      this.scene.remove(this.rocks);
      this.rocks.geometry.dispose();
      this.rocks = null;
    }
    const geo = rocksModel(this.overlay.rockShapes, S.rock.height);
    if (geo && !(this.forge && !this.world.map.rocks.length)) {
      this.rocks = new Mesh(geo, this.rockMat);
      this.rocks.frustumCulled = false;
      this.scene.add(this.rocks);
    }
  }

  /** Paints the bay artwork and ring labels once into a map-sized texture so they sit on the board, under units and fog. */
  private paintLabels(): void {
    const painter = new Renderer(this.labelCanvas, this.world, true);
    const cam = new Camera();
    cam.x = cam.y = MAP.size / 2;
    cam.w = cam.h = LABEL_TEX;
    cam.zoom = LABEL_TEX / MAP.size;
    painter.clear();
    painter.beginFrame();
    painter.drawBays(cam);
    painter.drawRingLabels(cam);
    this.labelTex.needsUpdate = true;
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
    this.ground.setPixelSize(1 / cam.zoom);
        // the same view for legacy 2D code: a taller flat viewport that the overlay squashes by ky
    const f = this.flat;
    f.x = cam.x;
    f.y = cam.y;
    f.zoom = cam.zoom;
    f.w = cam.w;
    f.h = cam.h / this.ky;
  }

  render(game: Game, alpha: number): void {
    const cam = game.cam;
    const w = game.world;
    const [ox, oy] = shakeOffset(game);
    cam.x += ox;
    cam.y += oy;
    this.syncCamera(cam);

    const map = this.forge?.map;
    map?.begin();
    for (const t of UNIT_TYPES) this.units[t].begin();
    this.boxes.begin();
    this.gems.begin();
    this.decals.begin();
    this.glow.begin();
    this.sprites.begin();
    this.bars.begin();
    this.infantry?.begin(this.time, cam.zoom, this.gl.getPixelRatio(), this.sprites);

    this.trackNukes(w);
    this.addScorches();
    this.addCrystals(game);
    this.addWatchtower(w);
    this.addStructures(game);
    this.addUnits(game, alpha);
    this.infantry?.drawCorpses(this.team, (x, y) => game.isVisibleAt(x, y));
    this.addProjectiles(game, alpha);
    this.addEffects(game);
    this.updateFog(game);

    for (const t of UNIT_TYPES) this.units[t].end();
    this.infantry?.end();
    this.boxes.end();
    this.gems.end();
    this.decals.end();
    this.glow.end();
    this.sprites.end();
    this.bars.end();
    this.forge?.siege.render(game, alpha, Math.min(0.1, Math.max(0, this.time - this.lastTime)), this.team);
    this.lastTime = this.time;
    map?.end(this.time, cam);
    this.forge?.light.update(cam);
    this.gl.render(this.scene, this.cam3);

    this.drawOverlay(game);
    cam.x -= ox;
    cam.y -= oy;
  }

  // ------------------------------------------------------------------ world pieces

  private addUnits(game: Game, alpha: number): void {
    const w = game.world;
    const cam = game.cam;
    const px = 1 / cam.zoom;
    const b = cam.bounds(4);
    const sel = rgb(S.selection);
    const hb = S.healthBar;
    const scale = S.unitScale;
    const visibleAt = (x: number, y: number) => game.isVisibleAt(x, y);
    const siege = this.forge?.siege.ready ?? false;
    for (let i = 0; i < w.unitHigh; i++) {
      const u = w.units[i];
      const forge = this.infantry?.has(u.type) ? this.infantry : null;
      if (!u.alive) {
        this.infantry?.gone(i, visibleAt);
        continue;
      }
      const x = u.px + (u.x - u.px) * alpha;
      const y = u.py + (u.y - u.py) * alpha;
      forge?.track(i, u, x, y);
      if (x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1) continue;
      if (!game.unitVisible(i)) continue;
      const r = u.radius * scale;
      const sensorOnly = game.unitSensorOnly(i);
      const ownArt = siege && u.type === UT.Howitzer;
      if (forge) {
        forge.draw(i, x, y, this.team[u.owner], sensorOnly ? 0.5 : 1);
        // forge units cast real shadows and only need a soft contact patch
        this.decals.add(DECAL.Disc, x, 0.03, y, r * 1.25, BLACK, 0.5, 1, 0.25);
      } else if (!ownArt) {
        this.units[u.type].add(x, 0, y, r, r, r, u.facing, this.team[u.owner], sensorOnly ? 0.5 : 1);
        this.decals.add(DECAL.Disc, x + S.shadow.offsetX * r, 0.03, y + S.shadow.offsetZ * r, r * S.shadow.scale, BLACK, S.shadow.alpha, 1, 0.45);
      }
      if (game.selection.has(i)) {
        const rr = r + 0.32;
        this.decals.add(DECAL.Ring, x, 0.05, y, rr, sel, 1, 1, Math.max(1.4 * px, 0.11) / rr);
      }
      if (sensorOnly) {
        const rr = r + 0.5;
        this.decals.add(DECAL.Ring, x, 0.05, y, rr, WHITE, 0.5, 1, Math.max(px, 0.05) / rr);
      }
      const max = w.maxHp(u.owner, u.type);
      if (u.hp < max) {
        const f = Math.max(0, u.hp / max);
        const bw = Math.max(hb.minWidthPx * px, r * hb.width);
        const bh = Math.max(hb.minThicknessPx * px, hb.thickness);
        const rise = hb.rise[u.type];
        // a height of h climbs h * tilt on screen
        const by = forge ? (rise !== undefined ? rise / this.tilt : forge.height(u.type) + hb.gap) : ownArt ? 2.9 : S.unitTop[u.type] * r + hb.gap;
        const frame = cam.zoom >= hb.frameZoom ? px : 0;
        this.bars.add(SPRITE.Bar, x - bw / 2 - frame, by, y, x + bw / 2 + frame, by, y, bh + 2 * frame, BAR_BACK, hb.backAlpha);
        this.bars.add(SPRITE.Bar, x - bw / 2, by, y, x - bw / 2 + bw * f, by, y, bh, rgb(healthColor(f)), 1);
      }
    }
  }

  private addStructures(game: Game): void {
    const w = game.world;
    const cam = game.cam;
    const px = 1 / cam.zoom;
    const b = cam.bounds(10);
    const st = S.structure;
    const found = rgb(st.foundation);
    for (const s of w.structures) {
      if (!s.alive) continue;
      if (s.x < b.x0 || s.x > b.x1 || s.y < b.y0 || s.y > b.y1) continue;
      const vis = game.structVisibility(s.id);
      if (!vis) continue;
      const col = this.team[s.owner];
      const light = this.teamLight[s.owner];
      const dim = (vis === 2 ? st.rememberedShade : 1) * (s.built ? 1 : st.unbuiltShade);
      const size = 2 * s.half;
      const full = st.height[s.type];
      const h = s.built ? full : full * Math.max(0.12, s.progress);
      if (this.forge) {
        if (this.forge.map.loaded) this.addForgeStructure(game, s, vis, dim);
        continue;
      }
      this.decals.add(DECAL.Disc, s.x + 0.4, 0.03, s.y - 0.2, s.half * 1.75, BLACK, S.shadow.alpha, 1, 0.55);
      this.boxes.add(s.x, 0, s.y, size + 0.5, 0.22, size + 0.5, 0, found, dim);
      this.boxes.add(s.x, 0.22, s.y, size, h, size, 0, col, st.wallShade * dim);
      const roof = 0.22 + h;
      this.boxes.add(s.x, roof, s.y, size * 0.84, 0.14, size * 0.84, 0, col, st.roofShade * dim);
      const top = roof + 0.14;
      if (s.type === ST.Bunker) {
        // the piece on the roof is the unit this bunker makes
        const ur = s.half * 0.42;
        const made = RING_SPAWN[s.ring];
        if (this.infantry?.has(made)) this.infantry.statue(made, s.x, top, s.y, 1.5, Math.PI / 2 - 0.5, col, dim);
        else this.units[made].add(s.x, top, s.y, ur, ur, ur, -Math.PI / 2, light, dim);
        const frac = spawnFraction(s);
        if (s.built && frac !== undefined && vis === 1) {
          const rr = s.half * 0.8;
          this.decals.add(DECAL.Ring, s.x, top + 0.02, s.y, rr, light, 0.95, frac, Math.max(1.5 * px, 0.22) / rr);
        }
      } else if (s.type === ST.Depot) {
        for (const k of [-1, 1]) this.boxes.add(s.x, top, s.y + k * s.half * 0.32, s.half * 1.2, 0.4, s.half * 0.36, 0, col, 0.75 * dim);
      } else if (s.type === ST.Sensor) {
        this.boxes.add(s.x, top, s.y, 0.28, 1.5, 0.28, 0, light, 0.8 * dim);
        this.boxes.add(s.x, top + 1.5, s.y, s.half * 1.3, 0.14, 0.4, s.built ? this.time * 2 : 0, light, dim);
      } else if (s.type === ST.Shield) {
        const bob = s.built ? Math.sin(this.time * 2 + s.x) * 0.12 : 0;
        this.gems.add(s.x, top + 1.0 + bob, s.y, s.half * 0.45, s.half * 0.7, s.half * 0.45, this.time, light, 1.2 * dim);
      }
      this.addStructureMarks(game, s, vis, top);
    }
  }

  /** Selection square, build progress and health bar. `top` is the height of the structure's roof. */
  private addStructureMarks(game: Game, s: World['structures'][number], vis: 0 | 1 | 2, top: number): void {
    const px = 1 / game.cam.zoom;
    const size = 2 * s.half;
    if (game.selStructs.has(s.id)) {
      const rr = s.half + 0.6;
      this.decals.add(DECAL.Square, s.x, 0.05, s.y, rr, rgb(S.selection), 1, 1, Math.max(1.5 * px, 0.15) / rr);
    }
    if (!s.built) {
      const z = s.y + s.half + 0.7;
      const bh = Math.max(3 * px, 0.32);
      this.bars.add(SPRITE.Bar, s.x - s.half, 0, z, s.x + s.half, 0, z, bh, BLACK, 0.6);
      this.bars.add(SPRITE.Bar, s.x - s.half, 0, z, s.x - s.half + size * s.progress, 0, z, bh, rgb('#e8f0ff'), 1);
    }
    if (s.type === ST.Bunker || s.hp < s.maxHp) {
      const f = Math.max(0, Math.min(1, s.hp / s.maxHp));
      const by = top + 1.2;
      const z = s.y - s.half;
      const bh = Math.max(3 * px, 0.36);
      this.bars.add(SPRITE.Bar, s.x - s.half - px, by, z, s.x + s.half + px, by, z, bh + 2 * px, BLACK, 0.65);
      this.bars.add(SPRITE.Bar, s.x - s.half, by, z, s.x - s.half + size * f, by, z, bh, rgb(healthColor(f)), vis === 2 ? 0.5 : 1);
    }
  }

  private addForgeStructure(game: Game, s: World['structures'][number], vis: 0 | 1 | 2, dim: number): void {
    const map = this.forge!.map;
    const px = 1 / game.cam.zoom;
    const light = this.teamLight[s.owner];
    map.addStructure(s.type, s.x, s.y, this.team[s.owner], dim, s.built ? 1 : s.progress, this.time);
    const top = map.roof(s.type);
    if (s.type === ST.Bunker && s.built) {
      // the piece on the turntable is the unit this bunker makes
      const ur = s.half * 0.32;
      const made = RING_SPAWN[s.ring];
      if (this.infantry?.has(made)) this.infantry.statue(made, s.x, top, s.y, 1.35, Math.PI / 2 - 0.5, this.team[s.owner], dim);
      else this.units[made].add(s.x, top, s.y, ur, ur, ur, -Math.PI / 2, light, dim);
      const frac = spawnFraction(s);
      if (frac !== undefined && vis === 1) this.decals.add(DECAL.Ring, s.x, top + 0.08, s.y, 1.5, light, 0.95, frac, Math.max(1.5 * px, 0.16) / 1.5);
    } else if (s.type === ST.Shield && s.built) {
      this.gems.add(s.x, 1.45 + Math.sin(this.time * 2 + s.x) * 0.1, s.y, 0.36, 0.56, 0.36, this.time, light, 1.2 * dim);
    }
    this.addStructureMarks(game, s, vis, top);
  }

  private addCrystals(game: Game): void {
    const b = game.cam.bounds(3);
    const px = 1 / game.cam.zoom;
    const t = this.time;
    for (const c of game.world.crystals) {
      if (c.x < b.x0 || c.x > b.x1 || c.y < b.y0 || c.y > b.y1) continue;
      const col = rgb(CRYSTALS[c.kind].color);
      // empty sockets show where crystals regrow
      this.decals.add(DECAL.Ring, c.x, 0.04, c.y, 0.9, col, 0.3, 1, Math.max(px, 0.08) / 0.9);
      if (!c.present || !game.isVisibleAt(c.x, c.y)) continue;
      const size = 0.55 + c.kind * 0.18;
      const bob = Math.sin(t * 2.2 + c.x) * 0.12;
      const pulse = 0.5 + 0.5 * Math.sin(t * 3 + c.y);
      if (this.forge) {
        if (this.forge.map.loaded) this.forge.map.addCrystal(c.kind, c.x, c.y, col, 0.9 + 0.2 * pulse);
        this.glow.add(DECAL.Disc, c.x, 0.05, c.y, size * 2.2, col, 0.12 + 0.06 * pulse, 1, 0);
        continue;
      }
      this.gems.add(c.x, size * 1.5 + bob, c.y, size * 0.7, size * 1.25, size * 0.7, t * 0.8 + c.x, col, S.crystalBrightness);
      this.decals.add(DECAL.Disc, c.x, 0.03, c.y, size * 0.9, BLACK, 0.35, 1, 0.3);
      this.glow.add(DECAL.Disc, c.x, 0.05, c.y, size * 2.6, col, 0.3 + 0.2 * pulse, 1, 0);
    }
  }

  private addWatchtower(w: World): void {
    const c = MAP.size / 2;
    const owner = w.watchtowerController();
    const col = owner >= 0 ? this.team[owner] : rgb('#cfd8e6');
    this.gems.add(c, (this.forge ? 4.1 : 3.3) + Math.sin(this.time * 2) * 0.1, c, 0.5, 0.7, 0.5, this.time, col, 1.4);
    this.glow.add(DECAL.Wedge, c, 0.06, c, 6, col, 0.2, 0.5, 0, this.time * 1.5);
  }

  private addProjectiles(game: Game, alpha: number): void {
    const w = game.world;
    const cam = game.cam;
    const px = 1 / cam.zoom;
    const b = cam.bounds(3);
    const tr = S.tracer;
    for (let i = 0; i < w.projHigh; i++) {
      const p = w.projectiles[i];
      if (!p.alive) continue;
      const x = p.px + (p.x - p.px) * alpha;
      const y = p.py + (p.y - p.py) * alpha;
      if (x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1) continue;
      if (!game.isVisibleAt(x, y)) continue;
      if (p.srcType === UT.Howitzer && this.forge?.siege.ready) continue;
      const col = this.teamLight[p.owner];
      const dx = p.tx - x;
      const dy = p.ty - y;
      const d = Math.hypot(dx, dy) || 1;
      if (p.splash > 0) {
        const r = Math.max(4 * px, tr.shellSize);
        this.sprites.add(SPRITE.Soft, x, tr.height + 0.6, y, x, tr.height + 0.6, y, r * 2.2, col, 0.9);
        this.sprites.add(SPRITE.Solid, x - (dx / d) * 1.2, tr.height + 0.6, y - (dy / d) * 1.2, x, tr.height + 0.6, y, r * 0.5, col, 0.6);
      } else {
        let len = UNIT_STATS[p.srcType].projectileSpeed * 0.018 * tr.length;
        // forge: the tail never reaches back past the muzzle and through the shooter
        if (this.forge) len = Math.min(len, Math.max(0, Math.hypot(x - p.sx, y - p.sy) - FORGE_UNITS.tracerGap));
        const wd = Math.max(1.5 * px, tr.width) * (this.forge ? 0.6 : 1);
        this.sprites.add(this.forge ? SPRITE.Soft : SPRITE.Solid, x - (dx / d) * len, tr.height, y - (dy / d) * len, x, tr.height, y, wd, col, 1);
        this.sprites.add(SPRITE.Soft, x, tr.height, y, x, tr.height, y, wd * 3.5, col, 0.55);
      }
    }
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
      // forge: round sparks stretched along their path instead of squares
      if (this.forge) this.sprites.add(SPRITE.Soft, x, 0.6, y, x - fx.vx[i] * 0.05, 0.6, y - fx.vy[i] * 0.05, s * 1.3, rgb(fx.color[i]), 1);
      else this.sprites.add(SPRITE.Solid, x, 0.6, y, x, 0.6, y, s, rgb(fx.color[i]), 1);
    }
  }

  /** A nuke leaves the list when it detonates; remember where, and leave a scorch mark. */
  private trackNukes(w: World): void {
    const now = new Set<string>();
    for (const n of w.nukes) {
      const key = `${n.launchTick}:${n.x}:${n.y}`;
      now.add(key);
      this.pendingNukes.set(key, { x: n.x, y: n.y });
    }
    for (const [key, n] of this.pendingNukes) {
      if (now.has(key)) continue;
      this.pendingNukes.delete(key);
      this.scorches.push({ x: n.x, y: n.y, born: this.time });
    }
  }

  private addScorches(): void {
    const sc = S.scorch;
    this.scorches = this.scorches.filter((s) => this.time - s.born < sc.seconds);
    for (const s of this.scorches) {
      const age = this.time - s.born;
      const fade = Math.min(1, (sc.seconds - age) / (sc.seconds * 0.4));
      this.decals.add(DECAL.Disc, s.x, 0.02, s.y, NUKE.radius * 0.95, BLACK, sc.alpha * fade, 1, 0.35);
      // embers cool over the first seconds
      const hot = Math.max(0, 1 - age / sc.emberSeconds);
      if (hot > 0) {
        this.glow.add(DECAL.Disc, s.x, 0.05, s.y, NUKE.radius * 0.7, rgb(sc.ember), 0.55 * hot, 1, 0.1);
        this.glow.add(DECAL.Ring, s.x, 0.05, s.y, NUKE.radius * 0.9, rgb(sc.ember), 0.5 * hot, 1, 0.06);
      }
    }
  }

  private updateFog(game: Game): void {
    if (game.revealAll) {
      this.overlay.fogCanvas = null;
      this.fogMesh.visible = false;
      return;
    }
    const changed = this.overlay.updateFogCanvas(game.world, game.human);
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
    o.clear();
    o.beginFrame(this.ky);
    o.drawCaptureRadius(f, w.watchtowerController(), WATCHTOWER.captureRadius);
    this.drawCrystalValues(game);
    o.drawStructureExtras(f, game);
    o.drawNukes(f, w);
    game.effects.drawMarkers(o.ctx, f, 1 / this.ky);
    // scenario markers (the tutorial) draw with plain 2D calls; the squashed context lays them on the ground
    game.scenario?.drawWorld?.(o.ctx, f);
    o.drawOverlay(f, game);
    o.beginFrame();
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
      if (!c.present || c.x < b.x0 || c.x > b.x1 || c.y < b.y0 || c.y > b.y1) continue;
      if (!game.isVisibleAt(c.x, c.y)) continue;
      ctx.save();
      ctx.translate(f.sx(c.x), f.sy(c.y + 1.5));
      ctx.scale(1, 1 / this.ky);
      ctx.fillText(String(CRYSTALS[c.kind].value), 0, 0);
      ctx.restore();
    }
  }
}
