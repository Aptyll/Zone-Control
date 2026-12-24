import { PMREMGenerator, type Matrix4, type Scene, type Texture, type WebGLRenderer } from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MAP, RING_SPAWN, ST } from '../../../config';
import { WATCHTOWER_RADIUS, ringAt } from '../../../sim/map';
import type { Camera } from '../../camera';
import { BUNKER, PIECES, barrelGeometry, bunkerGeometry, eliteGeometry, pieceGeometry, scarGeometry, shutterGeometry, type PieceName } from './bunker';
import { Floor, symbolAtlas } from './floor';
import {
  DISH_HEIGHT, PieceLayer, apronLayer, crystalGeometry, depotGeometry, dishGeometry, pieceMaterial, sensorGeometry, shieldGeometry,
  LIFT_DEPTH, depotUpgradeGeometry, gantryGeometry, gunHullGeometry, gunSiteGeometry, towerGeometry, turretGeometry, turretGunGeometry,
} from './pieces';
import { ARENA } from './style';

const ROOF: Record<number, number> = { [ST.Bunker]: BUNKER.roof, [ST.Depot]: 1.25, [ST.Sensor]: 2.8, [ST.Shield]: 2.0, [ST.Turret]: 2.2, [ST.GunSite]: 2.9 };
/** Half the footprint each building was modeled at. A building with another footprint is drawn scaled to match. */
const MODEL_HALF: Record<number, number> = { [ST.Bunker]: BUNKER.half, [ST.Depot]: 2, [ST.Sensor]: 1.5, [ST.Shield]: 1.5, [ST.Turret]: 2.4, [ST.GunSite]: 2.4 };
const NEUTRAL = [0.62, 0.66, 0.72] as const;

/** Soft, even studio light for reflections. */
export function studioLight(gl: WebGLRenderer): { map: Texture; intensity: number } {
  const pm = new PMREMGenerator(gl);
  const map = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  pm.dispose();
  return { map, intensity: ARENA.fill };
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
  /** Loose bunker pieces. They only cost a draw call while a bunker is going up or coming down. */
  private pieces = {} as Record<PieceName, PieceLayer>;
  private scars: PieceLayer[];
  private aprons = apronLayer(64);
  private depots: PieceLayer;
  private sensors: PieceLayer;
  private dishes: PieceLayer;
  private shields: PieceLayer;
  private turrets: PieceLayer;
  private turretGuns: PieceLayer;
  private gunSites: PieceLayer;
  private gunHulls: PieceLayer;
  private gantries: PieceLayer;
  private shutters: PieceLayer;
  private depotUpgrades: PieceLayer;
  private elites: PieceLayer;
  private tower: PieceLayer;
  private crystals: PieceLayer[];
  private layers: PieceLayer[];

  /** `team` holds the color of each corner in linear RGB. */
  constructor(private gl: WebGLRenderer, scene: Scene, team: ReadonlyArray<readonly number[]>) {
    const symbols = symbolAtlas();
    const mat = pieceMaterial(symbols);
    this.floor = new Floor(symbols, team);
    this.bunkers = new PieceLayer(bunkerGeometry(), mat, 64);
    this.barrels = new PieceLayer(barrelGeometry(), mat, 512);
    for (const name of Object.keys(PIECES) as PieceName[]) this.pieces[name] = new PieceLayer(pieceGeometry(name), mat, name === 'rib' || name === 'side' ? 256 : 32);
    this.scars = [scarGeometry(0), scarGeometry(1)].map((g) => new PieceLayer(g, mat, 64, false));
    this.depots = new PieceLayer(depotGeometry(), mat, 96);
    this.sensors = new PieceLayer(sensorGeometry(), mat, 64);
    this.dishes = new PieceLayer(dishGeometry(), mat, 64);
    this.shields = new PieceLayer(shieldGeometry(), mat, 64);
    this.turrets = new PieceLayer(turretGeometry(), mat, 64);
    this.turretGuns = new PieceLayer(turretGunGeometry(), mat, 64);
    this.gunSites = new PieceLayer(gunSiteGeometry(), mat, 32);
    this.gunHulls = new PieceLayer(gunHullGeometry(), mat, 32);
    this.gantries = new PieceLayer(gantryGeometry(), mat, 32);
    this.shutters = new PieceLayer(shutterGeometry(), mat, 64);
    this.depotUpgrades = new PieceLayer(depotUpgradeGeometry(), mat, 96);
    this.elites = new PieceLayer(eliteGeometry(), mat, 64);
    this.tower = new PieceLayer(towerGeometry(WATCHTOWER_RADIUS), mat, 1);
    this.crystals = [1, 3, 5].map((n) => new PieceLayer(crystalGeometry(n), mat, 64));
    this.layers = [this.bunkers, this.barrels, ...Object.values(this.pieces), ...this.scars, this.aprons, this.depots, this.sensors, this.dishes, this.shields, this.turrets, this.turretGuns, this.gunSites, this.gunHulls, this.gantries, this.shutters, this.depotUpgrades, this.elites, this.tower, ...this.crystals];
    scene.add(this.floor.mesh, ...this.layers.map((l) => l.mesh));
  }

  /** New corner colors, when a match with other teams starts. */
  setCorners(team: ReadonlyArray<readonly number[]>): void {
    this.floor.setCorners(team);
  }

  /** Start of a frame: call before anything is added. */
  begin(): void {
    this.floor.begin();
    for (const l of this.layers) l.begin();
  }

  /** `half` is half the footprint. `rise` is construction progress 0..1. `ready` is how close a bunker is to its next unit, 0..1. `slits` has one bit per lit slit. */
  addStructure(type: number, x: number, z: number, half: number, col: readonly number[], tone: number, rise: number, time: number, ready = 0, state: { elite?: boolean; retired?: boolean; upgraded?: boolean; aim?: number } = {}, slits = 0): void {
    const k = half / MODEL_HALF[type];
    const h = 0.1 + 0.9 * rise;
    if (type === ST.Bunker) {
      this.bunkers.add(x, 0, z, k, h, 0, col, tone, RING_SPAWN[ringAt(x, z)], state.retired ? 0 : ready, slits);
      if (rise >= 1) this.aprons.add(x, 0.015, z, k, 1, 0, col, tone);
      if (state.retired && !slits) this.shutters.add(x, 0, z, k, h, 0, col, tone);
      if (state.elite) this.elites.add(x, 0, z, k, h, 0, col, tone);
      this.floor.hold(x, z, col, tone * rise);
    } else if (type === ST.Depot) {
      this.depots.add(x, 0, z, k, h, 0, col, tone);
      if (state.upgraded) this.depotUpgrades.add(x, 0, z, k, h, 0, col, tone);
    } else if (type === ST.Sensor) {
      this.sensors.add(x, 0, z, k, h, 0, col, tone);
      if (rise >= 1) this.dishes.add(x, DISH_HEIGHT * k, z, k, 1, time * 0.7, col, tone);
    } else if (type === ST.Turret) {
      this.turrets.add(x, 0, z, k, h, 0, col, tone);
      this.turretGuns.add(x, 0, z, k, h, state.aim ?? 0, col, tone);
    } else if (type === ST.GunSite) {
      // the lift is there from the start; progress brings the gun up through it
      this.gunSites.add(x, 0, z, k, 1, 0, col, 1);
      this.gunHulls.add(x, (0.2 - LIFT_DEPTH * (1 - rise)) * k, z, k, 1, 0, col, 1);
      this.gantries.add(x + Math.sin(time * ARENA.gantry.speed) * ARENA.gantry.reach * k, 0, z, k, 1, 0, col, 1);
    } else {
      this.shields.add(x, 0, z, k, h, 0, col, tone);
    }
  }

  /** One loose bunker piece. `symbol` is the unit on the roof. */
  addPiece(name: PieceName, matrix: Matrix4, col: readonly number[], tone: number, symbol: number, slits = 0): void {
    this.pieces[name].place(matrix, col, tone, symbol, 0, slits);
  }

  /** Shade on the floor around a bunker in pieces, and the line round its tile. */
  addSite(x: number, z: number, half: number, col: readonly number[], shade: number, line: number): void {
    this.aprons.add(x, 0.015, z, half / BUNKER.half, 1, 0, col, shade);
    if (line > 0) this.floor.hold(x, z, col, line);
  }

  /** Burnt holes in a bunker's armor. `stage` 1 is worse than 0. */
  addScars(stage: number, x: number, z: number, half: number, tone: number): void {
    for (let i = 0; i <= stage; i++) this.scars[i].add(x, 0, z, half / BUNKER.half, 1, 0, NEUTRAL, tone);
  }

  /** A gun sticking out of a bunker's slit. `y` is its height. */
  addBarrel(x: number, y: number, z: number, scale: number, yaw: number, col: readonly number[]): void {
    this.barrels.add(x, y, z, scale, 1, yaw, col, 1);
  }

  /** Height of a structure's roof, where health bars sit. */
  roof(type: number, half: number): number {
    return (ROOF[type] * half) / MODEL_HALF[type];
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
    this.floor.end(1 / (cam.zoom * this.gl.getPixelRatio()));
    for (const l of this.layers) l.end();
  }
}
