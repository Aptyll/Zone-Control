import type { Mode } from './config';
import type { Camera } from './render/camera';
import type { Reach, Square } from './render/reach';
import type { SimEvent } from './sim/entities';
import type { World } from './sim/world';

/**
 * A scripted mode layered on a normal match (the tutorial today, maybe challenges later).
 * Game calls these hooks; every one is optional. Keep scenario code in its own folder.
 */
export interface Scenario {
  readonly id: string;
  /** Which map layout and team setup it is written for. */
  readonly mode: Mode;
  /** It explains everything by itself: no tips while it runs, and no words about an order that was just picked. */
  readonly hidesTips?: boolean;
  /** Leave the expert switch out of the upgrades. */
  readonly hidesExpert?: boolean;
  /** The player can signal a partner now. Without it, a scenario has no signals and no buttons for them. */
  readonly signals?: boolean;
  /** Called right after the world is created, before the first step. */
  setupWorld?(world: World): void;
  /** Called after each simulation step, once that step's events have been handled. */
  afterStep?(world: World): void;
  /** Called for each sim event before Game handles it. Return true to skip Game's default handling. */
  onEvent?(ev: SimEvent): boolean | void;
  /** A player action such as 'army', 'move', 'attack', 'rally', 'builder', 'upgrades', 'placed'. */
  onAction?(name: string): void;
  /** Once per frame. dt is 0 while the match is paused or not playing. */
  update?(dt: number): void;
  /** Marks that lie on the floor, under everybody who stands there. */
  circles?(): Reach[];
  squares?(): Square[];
  /** Names and arrows over everything on the board. The context is upright, in window pixels. */
  drawWorld?(ctx: CanvasRenderingContext2D, cam: Camera): void;
  /** Remove DOM and listeners. Called when the scenario ends or a new match starts. */
  dispose?(): void;
}
