import { SIM_HZ, ST, SPAWN, type UnitType } from '../config';
import type { Skins } from '../collection/catalog';
import type { Game } from '../game';
import { screenShake } from '../settings/list';
import type { SimEvent, Structure } from '../sim/entities';
import type { World } from '../sim/world';
import type { Camera } from './camera';
import { drawProjectiles, drawUnits } from './drawUnits';
import { report } from '../report';
import { drawSignals } from '../team/draw';
import { Renderer } from './renderer';
import { FX } from './three/combat/style';
import type { BackgroundName } from './three/backgrounds/style';
import type { Studio } from './three/studio/studio';
import { ThreeView } from './three/threeView';

export interface ViewStats {
  /** Name of the graphics card, as far as the browser tells. */
  gpu: string;
  /** Size of the picture in real pixels. */
  width: number;
  height: number;
  calls: number;
  triangles: number;
}

/**
 * The one interface the game talks to for drawing the world. The simulation never sees it.
 * Screen-to-world conversion stays on `Camera`, which every view keeps in sync with what it draws.
 */
export interface WorldView {
  readonly name: '2d' | 'three';
  /** True once everything a match needs to look right has downloaded, or has failed and has a stand-in. */
  readonly ready: boolean;
  /** How much of that is here, 0 to 1. */
  readonly progress: number;
  /** Seconds of animation time, advanced by the game. */
  time: number;
  /** Fog image shared with the minimap, or null when fog is off. */
  readonly fogCanvas: HTMLCanvasElement | null;
  resize(cam: Camera): void;
  /** Called when a match restarts with a new world. */
  setWorld(world: World): void;
  render(game: Game, alpha: number): void;
  /** Player colors changed during a match. */
  repaint(): void;
  /** Dresses the units of one player. Call after `setWorld`, and when the choice changes. Views without models leave it out. */
  wear?(player: number, skins: Skins): void;
  /** What stands around the board when it is seen from low down. Views that only look from above leave it out. */
  background?(name: BackgroundName): void;
  /** Shows units from close by, outside of a match. Views without models leave it out. */
  readonly studio?: Studio;
  /** Sees each simulation event first. Returns true when it draws the effect itself, so the default one is skipped. */
  onSimEvent?(ev: SimEvent, game: Game): boolean;
  /** What the last frame cost, for the frame rate display. */
  stats?(): ViewStats;
  /** True when this unit type is drawn with its own muzzle flash and death animation. */
  animates?(type: UnitType): boolean;
  /** How far a soldier or a building reaches up the screen from the ground it stands on, in world units. Clicks follow the picture. */
  unitRise(type: UnitType): number;
  roofRise(s: Pick<Structure, 'type' | 'look'>): number;
}

/** Only for the picture, as a camera offset in world units: applied before drawing and removed after. Shaking, and room for the settings. */
export function viewOffset(game: Game): [number, number] {
  const [x, y] = shakeOffset(game);
  return [x - game.cam.aside / 2 / game.cam.zoom, y];
}

function shakeOffset(game: Game): [number, number] {
  const shake = game.effects.shake;
  if (shake <= 0 || !screenShake.value) return [0, 0];
  // a smooth sway that dies out, not a new random spot every frame
  const S = FX.shake;
  const t = game.view.time * S.rate;
  const a = (S.pixels * Math.min(1.2, shake)) / game.cam.zoom;
  return [Math.sin(t * 6.1) * a * 0.6 + Math.sin(t * 3.7 + 1) * a * 0.4, Math.cos(t * 5.3) * a * 0.6 + Math.sin(t * 4.1 + 2) * a * 0.4];
}

/** Fraction of the way to a bunker's next spawn, or undefined for other structures. */
export function spawnFraction(s: { type: number; retired: boolean; makesUnits: boolean; spawnTimer: number }): number | undefined {
  if (s.type !== ST.Bunker) return undefined;
  if (s.retired || !s.makesUnits) return 0;
  return Math.max(0, 1 - s.spawnTimer / (SPAWN.every * SIM_HZ));
}

/** The original renderer: everything drawn with Canvas 2D, straight top-down. */
export class Canvas2DView implements WorldView {
  readonly name = '2d';
  readonly ready = true;
  readonly progress = 1;
  time = 0;
  private r: Renderer;

  constructor(canvas: HTMLCanvasElement, world: World) {
    this.r = new Renderer(canvas, world);
  }

  get fogCanvas(): HTMLCanvasElement | null {
    return this.r.fogCanvas;
  }

  resize(cam: Camera): void {
    cam.ky = 1;
    this.r.resize(cam);
  }

  setWorld(world: World): void {
    this.r.setWorld(world);
  }

  repaint(): void {
    // reads the palette every frame
  }

  unitRise(): number {
    return 0; // seen from straight above
  }

  roofRise(): number {
    return 0;
  }

  render(game: Game, alpha: number): void {
    const r = this.r;
    const cam = game.cam;
    const w = game.world;
    r.time = this.time;
    r.bars = !game.scenic;
    r.words = game.hud?.words ?? [];
    r.beginFrame();
    const [ox, oy] = viewOffset(game);
    cam.x += ox;
    cam.y += oy;
    r.drawGround(cam);
    game.effects.drawBurns(r.ctx, cam);
    r.drawCrystals(cam, w, (x, y) => game.isVisibleAt(x, y));
    r.drawRocks(cam);
    r.drawWatchtower(cam, w.watchtowerController());
    const b = cam.bounds(8);
    for (const s of w.structures) {
      if (!s.alive) continue;
      if (s.x < b.x0 || s.x > b.x1 || s.y < b.y0 || s.y > b.y1) continue;
      const vis = game.structVisibility(s.id);
      if (!vis) continue;
      r.drawStructure(cam, s, { mark: game.markOf(s), remembered: vis === 2, spawnFrac: spawnFraction(s) });
    }
    r.drawVents(cam);
    if (!game.scenic) r.drawStructureExtras(cam, game);
    drawUnits(r.ctx, w, cam, alpha, game.unitDrawn, (u) => game.markOf(u), game.unitSensorOnly, r.time, r.words);
    drawProjectiles(r.ctx, w, cam, alpha, (x, y) => game.isVisibleAt(x, y), game.effects.shots);
    if (!game.revealAll) r.drawFog(cam, w, game.human);
    else r.liftFog();
    r.drawNukes(cam, w);
    r.drawReaches(cam, game);
    game.effects.draw(r.ctx, cam, r.words);
    game.scenario?.drawWorld?.(r.ctx, cam);
    r.drawOverlay(cam, game);
    drawSignals(r.ctx, game);
    if (game.input.box) r.drawSelectionBox(game.input.box);
    cam.x -= ox;
    cam.y -= oy;
  }
}

/**
 * True when WebGL2 is missing or runs on a software rasterizer (no GPU acceleration).
 * Canvas 2D is the faster choice there.
 */
export function webglIsSlowOrMissing(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /swiftshader|llvmpipe|software/i.test(name);
  } catch {
    return true;
  }
}

/**
 * Picks the renderer. three.js is the default (Noah's decision V5, 2026-11-28).
 * Canvas 2D is used when the browser has no GPU-accelerated WebGL2, or when forced.
 * `?renderer=2d` forces Canvas 2D and `?renderer=three` forces three.js even on software WebGL.
 */
export function createView(canvas: HTMLCanvasElement, world: World, choice: string | null): WorldView {
  const useThree = choice === 'three' || (choice !== '2d' && !webglIsSlowOrMissing());
  if (useThree) {
    try {
      return new ThreeView(canvas, world);
    } catch (err) {
      report('renderer', err);
      console.warn('three.js renderer unavailable, using Canvas 2D instead:', err);
    }
  }
  return new Canvas2DView(canvas, world);
}
