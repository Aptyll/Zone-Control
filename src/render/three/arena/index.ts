import {
  BackSide, Color, Matrix4, Mesh, PMREMGenerator, Scene, ShaderMaterial, SphereGeometry, Vector3,
  type BufferGeometry, type Texture, type WebGLRenderer,
} from 'three';
import { MAP, RING_SPAWN, ST } from '../../../config';
import { WATCHTOWER_RADIUS, ringAt } from '../../../sim/map';
import type { Camera } from '../../camera';
import { noisePicture } from '../backgrounds/noise';
import { DISH_Y, LIFT_DEPTH, PLANS, depotUpgradeGeometry, towerGeometry } from './buildings';
import { BUNKER, barrelGeometry, bunkerGeometry, eliteGeometry, shutterGeometry } from './bunker';
import { scarClose } from './bunkerClose';
import { refine, shade, shadowBy } from './closeup';
import { Floor, symbolAtlas } from './floor';
import { GhostLayer } from './ghosts';
import { CLOSE, charred, PieceLayer, apronLayer, crystalGeometry, pieceMaterial, scarGeometry } from './pieces';
import { RigLayer } from './rig';
import { ARENA } from './style';

const NEUTRAL = [0.62, 0.66, 0.72] as const;

/** How another place lights the board: what the lamp and the light from all around are multiplied with, and what shines from low down on the side where the viewer is. */
export interface PlaceLight {
  lamp: Color;
  air: Color;
  front: Color;
  side: Vector3;
}

/**
 * What shiny things mirror: a dim, cool hall with one large warm lamp where the key light is and a cool strip low on the
 * player's side, which keeps the fronts of buildings and units from going black. `place` is for a board that stands
 * somewhere else.
 */
export function studioLight(gl: WebGLRenderer, place?: PlaceLight): { map: Texture; intensity: number; dispose(): void } {
  const pm = new PMREMGenerator(gl);
  const R = ARENA.room;
  const { lamp: lampTint, air: airTint, front, side } = place ?? {
    lamp: new Color(1, 1, 1), air: new Color(1, 1, 1), front: new Color(R.rim).multiplyScalar(R.rimPower), side: new Vector3(R.rimFrom[0], 0, R.rimFrom[1]).normalize(),
  };
  const hall = new Scene();
  const lamp = new Vector3(...ARENA.sun.from).normalize();
  const walls = new Mesh(new SphereGeometry(10, 48, 24), new ShaderMaterial({
    side: BackSide,
    uniforms: {
      uBase: { value: new Color(R.base).multiply(airTint) },
      uFloor: { value: new Color(R.floor).multiply(airTint) },
      uLamp: { value: new Color(R.lamp).multiplyScalar(R.lampPower).multiply(lampTint) },
      uRim: { value: front },
      uAt: { value: lamp },
      uRimAt: { value: side },
    },
    vertexShader: 'varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform vec3 uBase; uniform vec3 uFloor; uniform vec3 uLamp; uniform vec3 uRim; uniform vec3 uAt; uniform vec3 uRimAt;
      varying vec3 vD;
      void main() {
        vec3 d = normalize(vD);
        vec3 c = mix(uFloor, uBase, smoothstep(-0.15, 0.75, d.y));
        c += uLamp * smoothstep(0.86, 0.95, dot(d, uAt));
        c += uRim * smoothstep(0.2, 0.9, dot(normalize(d.xz + 1e-4), uRimAt.xz)) * smoothstep(0.02, 0.16, d.y) * smoothstep(0.6, 0.35, d.y);
        gl_FragColor = vec4(c, 1.0);
      }`,
  }));
  hall.add(walls);
  const seen = pm.fromScene(hall, 0.02);
  walls.geometry.dispose();
  walls.material.dispose();
  pm.dispose();
  return { map: seen.texture, intensity: ARENA.fill, dispose: () => seen.dispose() };
}

/**
 * Light Lines, the game's normal look: a dim training-simulator floor and the buildings on it.
 * Everything is made in code, so it is ready at once and downloads nothing.
 */
export class ArenaMap {
  readonly loaded = true;
  readonly ready = Promise.resolve();
  private floor: Floor;
  private bunkers: PieceLayer;
  private barrels: PieceLayer;
  /** One draw call per building type, whole or in pieces. Whole bunkers are apart, because they have lights the pieces do not. */
  private rigs: Record<number, RigLayer>;
  private ghosts: Record<number, GhostLayer>;
  private m = new Matrix4();
  private scars: PieceLayer;
  private aprons = apronLayer(64);
  private shutters: PieceLayer;
  private depotUpgrades: PieceLayer;
  private elites: PieceLayer;
  private tower: PieceLayer;
  private crystals: PieceLayer[];
  private layers: PieceLayer[];
  /** Layers that have another shape for a look from close by. It is made when the first one of them is seen like that. */
  private closer: Map<PieceLayer, { usual: BufferGeometry; make: () => BufferGeometry; close?: BufferGeometry }>;

  /** `team` holds the color of each corner in linear RGB. */
  constructor(private gl: WebGLRenderer, scene: Scene, team: ReadonlyArray<readonly number[]>) {
    const symbols = symbolAtlas();
    const mat = pieceMaterial(symbols);
    this.floor = new Floor(symbols, team);
    this.bunkers = new PieceLayer(bunkerGeometry(), mat, 64);
    this.barrels = new PieceLayer(barrelGeometry(), mat, 512);
    this.rigs = Object.fromEntries(Object.entries(PLANS).map(([type, plan]) => [type, new RigLayer(plan, symbols, 128)]));
    this.ghosts = Object.fromEntries(Object.entries(this.rigs).map(([type, rig]) => [type, new GhostLayer(rig, 32)]));
    this.scars = new PieceLayer(scarGeometry(), mat, 512, false);
    this.shutters = new PieceLayer(shutterGeometry(), mat, 64);
    this.depotUpgrades = new PieceLayer(depotUpgradeGeometry(), mat, 96);
    this.elites = new PieceLayer(eliteGeometry(), mat, 64);
    this.tower = new PieceLayer(towerGeometry(WATCHTOWER_RADIUS), mat, 1);
    this.crystals = [1, 3, 5].map((n) => new PieceLayer(crystalGeometry(n), mat, 64));
    this.layers = [this.bunkers, this.barrels, ...Object.values(this.rigs), ...Object.values(this.ghosts), this.scars, this.aprons, this.shutters, this.depotUpgrades, this.elites, this.tower, ...this.crystals];
    const fine = (shape: BufferGeometry) => shade(refine(shape));
    this.closer = new Map(([
      [this.bunkers, () => shadowBy(shade(bunkerGeometry(true)), bunkerGeometry())],
      ...Object.values(this.rigs).map((rig) => [rig, () => rig.closeUp()]),
      [this.barrels, () => fine(barrelGeometry())], [this.scars, () => fine(scarClose())], [this.shutters, () => fine(shutterGeometry())],
      [this.depotUpgrades, () => fine(depotUpgradeGeometry())], [this.elites, () => fine(eliteGeometry())], [this.tower, () => fine(towerGeometry(WATCHTOWER_RADIUS))],
    ] as Array<[PieceLayer, () => BufferGeometry]>).map(([layer, make]) => [layer, { usual: layer.mesh.geometry, make }]));
    scene.add(this.floor.mesh, ...this.layers.map((l) => l.mesh));
  }

  /** New corner colors, when a match with other teams starts. */
  setCorners(team: ReadonlyArray<readonly number[]>): void {
    this.floor.setCorners(team);
  }

  /** Draws bunkers with everything that only shows from close by, or without. */
  closeUp(on: boolean): void {
    if (on === (CLOSE.uClose.value === 1)) return;
    CLOSE.uClose.value = on ? 1 : 0;
    CLOSE.uNoise.value ??= noisePicture(this.gl, 1);
    for (const layer of this.closer.keys()) this.reshape(layer);
  }

  /** Gives a layer its shape for the present look, unless nothing of it is there. */
  private reshape(layer: PieceLayer): void {
    const shapes = this.closer.get(layer), on = CLOSE.uClose.value === 1;
    if (!shapes || (on && !shapes.close && layer.empty)) return;
    if (on) shapes.close ??= shapes.make();
    layer.reshape(on ? shapes.close! : shapes.usual);
  }

  /** Color that the far end of the board sinks into when it is seen from low down. */
  get horizon(): Color {
    return this.floor.haze.value;
  }

  /** Start of a frame: call before anything is added. */
  begin(): void {
    this.floor.begin();
    for (const l of this.layers) l.begin();
  }

  /** `half` is half the footprint. `rise` is construction progress 0..1. `ready` is how close a bunker is to its next unit, 0..1. `slits` has one bit per lit slit. A turret's gun jumps back by `kick`, and `lift` is its height while it is dropped in. */
  addStructure(type: number, x: number, z: number, half: number, col: readonly number[], tone: number, rise: number, time: number, ready = 0, state: { elite?: boolean; retired?: boolean; upgraded?: boolean; aim?: number; kick?: number; lift?: number } = {}, slits = 0): void {
    const k = half / PLANS[type].half;
    const h = 0.1 + 0.9 * rise;
    if (type === ST.Bunker) {
      this.bunkers.add(x, 0, z, k, h, 0, col, tone, RING_SPAWN[ringAt(x, z)], state.retired ? 0 : ready, slits);
      if (rise >= 1) this.aprons.add(x, 0.015, z, k, 1, 0, col, tone);
      if (state.retired && !slits) this.shutters.add(x, 0, z, k, h, 0, col, tone);
      if (state.elite) this.elites.add(x, 0, z, k, h, 0, col, tone);
      this.floor.hold(x, z, col, tone * rise);
      return;
    }
    const rig = this.rigs[type];
    // a Howitzer's lift is there from the start; progress brings the gun up through it
    const site = type === ST.GunSite;
    rig.add(x, state.lift ?? 0, z, k, site ? 1 : h, 0, col, site ? 1 : tone);
    if (type === ST.Depot && state.upgraded) this.depotUpgrades.add(x, 0, z, k, h, 0, col, tone);
    if (type === ST.Sensor) rig.pose('dish', this.m.makeRotationY(-time * ARENA.dishTurn).setPosition(0, DISH_Y, 0));
    if (type === ST.Turret) {
      const aim = state.aim ?? 0;
      const back = (state.kick ?? 0) / k;
      rig.pose('gun', this.m.makeRotationY(-aim).setPosition(-Math.cos(aim) * back, PLANS[type].pieces.gun.pivot[1], -Math.sin(aim) * back));
    }
    if (site) {
      const reach = Math.sin(time * ARENA.gantry.speed) * ARENA.gantry.reach;
      rig.pose('hull', this.m.makeTranslation(0, 0.2 - LIFT_DEPTH * (1 - rise), 0));
      rig.pose('gantry', this.m.makeTranslation(reach, PLANS[type].pieces.gantry.pivot[1], 0), false);
    }
  }

  /**
   * A building that does not stand yet, all in one color. A bunker marks the tile it is going to hold. `up` and `near`
   * are where it is drawn if that is not on the floor at `z`: closer to the camera, in front of what is in its way.
   */
  addGhost(type: number, x: number, z: number, half: number, col: readonly number[], alpha: number, holds: readonly number[] | null, up = 0, near = z): void {
    this.ghosts[type].add(x, 0.02 + up, near, half / PLANS[type].half, 1, 0, col, alpha, RING_SPAWN[ringAt(x, z)], 0);
    if (holds && type === ST.Bunker) this.floor.hold(x, z, holds, alpha);
  }

  /** Starts a building in pieces. `symbol` is the unit on a bunker's roof, `slits` its lit slits. */
  openPieces(type: number, col: readonly number[], tone: number, symbol: number, slits = 0): void {
    this.rigs[type].open(col, tone, symbol, slits);
  }

  /** Puts one piece of the building opened last in its place. `index` is its place in the blueprint's order. */
  addPiece(type: number, index: number, matrix: Matrix4): void {
    this.rigs[type].piece(index, matrix);
  }

  /** Shade on the floor around a bunker in pieces, and the line round its tile. */
  addSite(x: number, z: number, half: number, col: readonly number[], shade: number, line: number): void {
    this.aprons.add(x, 0.015, z, half / BUNKER.half, 1, 0, col, shade);
    if (line > 0) this.floor.hold(x, z, col, line);
  }

  /** A burnt hole in a building's armor. */
  addScar(matrix: Matrix4, tone: number): void {
    this.scars.place(matrix, NEUTRAL, tone, 0, 1, CLOSE.uClose.value && charred(0, 1));
  }

  /** A gun sticking out of a bunker's slit. `y` is its height. */
  addBarrel(x: number, y: number, z: number, scale: number, yaw: number, col: readonly number[]): void {
    this.barrels.add(x, y, z, scale, 1, yaw, col, 1);
  }

  /** Height of a structure's roof, where health bars sit. */
  roof(type: number, half: number): number {
    return (PLANS[type].roof * half) / PLANS[type].half;
  }

  addCrystal(kind: number, x: number, z: number, col: readonly number[], glow: number): void {
    this.crystals[kind].add(x, 0, z, 0.9 + kind * 0.12, 1, x * 1.7 + z, col, glow);
  }

  /** The watchtower in the middle. `col` is its holder's color, or null when nobody holds it. */
  addTower(col: readonly number[] | null): void {
    const c = MAP.size / 2;
    this.tower.add(c, 0, c, 1, 1, 0, col ?? NEUTRAL, 1);
  }

  end(_time: number, cam: Camera): void {
    this.floor.end(1 / (cam.zoom * this.gl.getPixelRatio()), cam.shot);
    for (const l of this.layers) {
      if (CLOSE.uClose.value && !l.empty && !this.closer.get(l)?.close) this.reshape(l);
      l.end();
    }
  }
}
